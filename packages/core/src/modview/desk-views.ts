/**
 * What each mod view shows and what each question answers (decision record 64, MV-03 to MV-16), built from the Core's
 * own state. A view or answer is sent only to a mod with its tick (MOD_VIEW_TICKS, MOD_ASK_TICK), and is read with its
 * schema before it goes: what doesn't fit is left out with a warning, never sent half-checked.
 *
 * Never sent: a viewer's chat messages in their record (MV-11), the streamer's own notes without "See your notes",
 * what a caught message said until that mod pressed Show, and Activity's lines that aren't about the stream
 * (desk-activity.ts).
 */
import {
  MODVIEW_LIMITS,
  MOD_ASK_ANSWER,
  MOD_ASK_TICK,
  MOD_VIEW_TICKS,
  modChatLineSchema,
  modLoginSchema,
  modUserIdSchema,
  modViewDataSchema,
  type ChatPanelEntry,
  type ChatPanelLogChange,
  type DeckButton,
  type ModAsk,
  type ModChatLine,
  type ModView,
  type ModViewData,
  type ModWho,
  type RegularPerson,
  type Reward,
} from "@showsteward/protocol";
import { forMods, wordsForMods } from "./desk-activity.js";
import type { GiveawayDesk } from "./desk-giveaways.js";
import type { ModMixer } from "./desk-mixer.js";
import { ANY_PART, deckPressNever, type RuleLookup } from "./desk-never.js";
import { gamesVersion, modGamesOf, modRewardOf, modWheelOf, rewardVersion, wheelVersion } from "./desk-parts.js";
import { clip, plural } from "./desk-words.js";
import type { ModDeskDeps } from "./desk.js";
import type { ModActor, ModAnswer } from "./types.js";
import type { Clock, Logger } from "../ports/index.js";

/** The chat panel's lines, and their changes as they come (chat-ipc's feed). */
export interface ChatFeed {
  entries(): ChatPanelEntry[];
  subscribe(listener: (change: ChatPanelLogChange) => void): () => void;
}

export interface DeskViewsDeps extends Pick<
  ModDeskDeps,
  "call" | "activity" | "wheels" | "games" | "points" | "quotes" | "regulars" | "chatFilters" | "deck" | "live" | "streamer"
> {
  chat: ChatFeed;
  /** Giveaways' view, search and Home line (desk-giveaways.ts). */
  giveaways: Pick<GiveawayDesk, "view" | "find" | "phase" | "summary">;
  /** MV-20; undefined while the mixer isn't carrying the sound. */
  mixer: () => ModMixer | undefined;
  rules: RuleLookup;
  deckKey: (form: string, pageId: string, slot: number, button: DeckButton) => string;
  rewards: () => Promise<Reward[]>;
  streamVersion: (info: { title: string; category: { id: string } | null }) => number;
  caught: () => { id: string; at: number; login: string; userId: string; text: string; why: string }[];
  shown: (userId: string) => ReadonlySet<string>;
  bans: (login: string) => { at: number; by: string } | null;
  today: (userId: string) => { at: number; words: string }[];
  suggestions: (userId: string) => { channel: { userId: string; login: string; name: string }; at: number; answer: "waiting" | "raided" | "not-now" }[];
  clock: Clock;
  logger: Logger;
}

export interface DeskViews {
  view(actor: ModActor, view: ModView): Promise<ModViewData | null>;
  ask(actor: ModActor, ask: ModAsk): Promise<ModAnswer>;
  chat(): ModChatLine[];
  subscribeChat(listener: (lines: ModChatLine[]) => void): () => void;
  start(): () => void;
}

const BADGES = { broadcaster: "broadcaster", moderator: "mod", vip: "vip", subscriber: "sub" } as const;
const HERE_MS = 10 * 60 * 1000;
const ICON_KIND: Readonly<Record<string, "points" | "redemption" | "quote" | "timeout" | "ban" | "raid" | "game" | "role" | "other">> = {
  coin: "points",
  gift: "redemption",
  quote: "quote",
  clock: "timeout",
  ban: "ban",
  send: "raid",
  repeat: "game",
  dice: "game",
  user: "role",
};
const isViewer = (id: string, login: string): boolean => modUserIdSchema.safeParse(id).success && modLoginSchema.safeParse(login).success;
const startOfDay = (at: number): number => new Date(new Date(at).toDateString()).getTime();

export function createDeskViews(deps: DeskViewsDeps): DeskViews {
  const now = (): number => deps.clock.now().getTime();
  const streamerName = (): string | null => deps.streamer()?.name ?? null;

  // ------------------------------------------------------------ chat lines (MV-04)

  const lines = new Map<string, ModChatLine>();
  const chatListeners = new Set<(lines: ModChatLine[]) => void>();

  function rolesOf(person: RegularPerson | null): { name: string; colour: string }[] {
    if (!person) return [];
    const roles = deps.regulars.state().roles;
    return person.roles.flatMap((id) => {
      const role = roles.find((r) => r.id === id);
      return role ? [{ name: role.name, colour: role.colour }] : [];
    });
  }

  function lineOf(entry: ChatPanelEntry): ModChatLine | null {
    const id = entry.messageIds[0];
    const user = entry.user;
    if (!id || !user || entry.test || entry.rehearsal || entry.notice || entry.caught || entry.source) return null;
    const login = user.login.toLowerCase();
    if (!isViewer(user.id, login)) return null;
    const person = deps.regulars.person(user.id).person;
    const colour = entry.display?.color ? entry.display.color : null;
    const line = {
      id,
      at: entry.at,
      viewer: { id: user.id, login, name: user.displayName || login },
      colour,
      text: entry.text.slice(0, 1000),
      badges: [...new Set(user.roles.map((r) => BADGES[r]))].slice(0, 4),
      regular: person?.regular ?? false,
      newHere: entry.firstTime === true,
      roles: rolesOf(person).slice(0, 10),
      deleted: entry.deleted,
    };
    const parsed = modChatLineSchema.safeParse(line);
    return parsed.success ? parsed.data : null;
  }

  function took(change: ChatPanelLogChange): void {
    if (change.replace) lines.clear();
    const sent: ModChatLine[] = [];
    for (const entry of change.entries) {
      const line = lineOf(entry);
      if (!line) continue;
      lines.delete(line.id);
      lines.set(line.id, line);
      sent.push(line);
    }
    while (lines.size > MODVIEW_LIMITS.chatLines) lines.delete(lines.keys().next().value!);
    if (sent.length === 0) return;
    for (const listener of chatListeners)
      for (let i = 0; i < sent.length; i += 50) {
        try {
          listener(sent.slice(i, i + 50));
        } catch (err) {
          deps.logger.warn("a mod view chat listener failed", { error: err instanceof Error ? err.message : String(err) });
        }
      }
  }

  // ------------------------------------------------------------ helpers

  const may = (actor: ModActor, view: ModView): boolean => view === "home" || MOD_VIEW_TICKS[view].some((t) => actor.ticks.has(t));
  const currency = () => {
    const state = deps.points.state();
    return state.currencies[0]!;
  };

  async function liveView(actor: ModActor): Promise<ModViewData> {
    const queues = await deps.call("queues.getState", {});
    const lane = queues.lanes.find((l) => l.id === "alerts");
    const lastPlayed = lane?.recent.find((r) => !r.test && (r.outcome === "played" || r.outcome === "skipped"));
    const lastEntry = lastPlayed ? deps.activity.list().find((e) => e.eventId === lastPlayed.eventId) : undefined;
    const readAloud = actor.ticks.has("live.readAloud") ? await deps.call("readAloud.get", {}) : null;
    const reading = readAloud?.reading ?? null;
    const music = actor.ticks.has("live.music") ? await deps.call("music.get", {}) : null;
    const counters = actor.ticks.has("live.counters") ? (await deps.call("counters.list", {})).counters : [];
    const shows = actor.ticks.has("live.runningOrder") ? await deps.call("shows.get", {}) : null;
    const panic = await deps.call("panic.get", {});
    const mixer = actor.ticks.has("live.mixer") ? deps.mixer() : undefined;
    let show: Extract<ModViewData, { view: "live" }>["show"] = null;
    const running = shows?.running ?? null;
    const runningShow = running ? shows?.shows.find((s) => s.show.id === running.show)?.show : undefined;
    if (running && runningShow) {
      const index = runningShow.parts.findIndex((p) => p.id === running.part);
      const part = runningShow.parts[index];
      if (part) {
        const partSeconds = part.minutes === null ? null : part.minutes * 60;
        show = {
          partId: part.id,
          part: clip(part.name, 100),
          index,
          parts: runningShow.parts.length,
          next: runningShow.parts[index + 1] ? clip(runningShow.parts[index + 1]!.name, 100) : null,
          leftSeconds: partSeconds === null ? null : Math.round(partSeconds - (now() - running.partStartedAt) / 1000),
          showName: clip(runningShow.name, 100),
          partSeconds,
        };
      }
    }
    return {
      view: "live",
      alerts: {
        playing: lane?.running[0]?.label ?? null,
        waiting: lane?.queued.length ?? 0,
        paused: lane?.paused ?? false,
        lastEntryId: actor.ticks.has("live.activity") ? (lastEntry?.id ?? null) : null,
      },
      readAloud: { reading: reading && !reading.test ? clip(reading.label, 600) : null, paused: readAloud?.paused === true },
      music:
        music && music.track
          ? {
              title: clip(music.track.title, 200),
              detail: clip(music.track.artist, 600),
              playing: music.status === "playing",
              positionSeconds: music.positionSec,
              lengthSeconds: music.durationSec,
              volume: Math.round(music.streamVolume * 100),
            }
          : null,
      ...(mixer ? { mixer } : {}),
      counters: counters.slice(0, 50).map((c) => ({ id: c.id, name: clip(c.name, 60), value: c.value })),
      show,
      panic: { on: panic.phase === "on" || panic.phase === "running", by: null },
    };
  }

  async function homeView(actor: ModActor): Promise<ModViewData> {
    const waiting: Extract<ModViewData, { view: "home" }>["waiting"] = [];
    const summary: Extract<ModViewData, { view: "home" }>["summary"] = [];
    if (actor.ticks.has("rewards.redemptions")) {
      const requests = (await deps.call("rewards.requests", {})).requests;
      if (requests.length > 0)
        waiting.push({
          view: "rewards",
          title: `${plural(requests.length, "redemption", "redemptions")} to check`,
          detail: clip(`${requests[0]!.rewardTitle} from ${requests[0]!.user.name}`, 600),
        });
    }
    for (const s of deps
      .suggestions(actor.who.userId)
      .filter((s) => s.answer !== "waiting")
      .slice(0, 3)) {
      const streamer = deps.streamer()?.name ?? "The streamer";
      waiting.push({
        view: "stream",
        title: s.answer === "not-now" ? `${streamer} said not this time.` : `${streamer} raided ${s.channel.name}.`,
        detail: `Your suggestion: ${s.channel.name}`,
      });
    }
    if (may(actor, "wheels")) {
      const wheels = deps.wheels.state().wheels;
      summary.push({ view: "wheels", line: `${plural(wheels.length, "wheel", "wheels")}, ${wheels.filter((w) => w.wheel.on).length} on` });
    }
    if (may(actor, "quotes")) summary.push({ view: "quotes", line: plural(deps.quotes.state().count, "quote", "quotes") });
    if (may(actor, "games")) {
      const g = deps.games.state().settings;
      summary.push({ view: "games", line: `Slots ${g.slots.on ? "on" : "off"}, Heist ${g.heist.on ? "on" : "off"}, Duel ${g.duel.on ? "on" : "off"}` });
    }
    if (may(actor, "giveaways")) summary.push({ view: "giveaways", line: clip(deps.giveaways.summary(), 600) });
    if (may(actor, "points")) {
      const c = currency();
      summary.push({ view: "points", line: `${c.name} · ${plural(deps.points.state().totals[c.id]?.viewers ?? 0, "viewer", "viewers")}` });
    }
    if (may(actor, "viewers")) summary.push({ view: "viewers", line: plural(deps.regulars.state().all, "viewer kept", "viewers kept") });
    return {
      view: "home",
      waiting: waiting.slice(0, 10),
      summary,
      today: deps
        .today(actor.who.userId)
        .filter((d) => d.at >= startOfDay(now()))
        .slice(0, 50),
      ...(may(actor, "giveaways") ? { giveaway: deps.giveaways.phase() } : {}),
    };
  }

  async function build(actor: ModActor, view: ModView): Promise<ModViewData> {
    switch (view) {
      case "home":
        return homeView(actor);
      case "chat": {
        const [settings, chatters, shield] = await Promise.all([
          deps.call("chat.getSettings", {}),
          deps.call("chat.getChatters", {}).catch(() => null),
          deps.call("shield.get", {}),
        ]);
        const all = [...lines.values()];
        return {
          view: "chat",
          inChat: chatters?.ok ? chatters.total : 0,
          lines: all,
          slowSeconds: settings.modes?.slowSeconds ?? 0,
          followersOnly: settings.modes ? settings.modes.followersMinutes !== null : false,
          shield: shield.active === true,
          replace: true,
        };
      }
      case "viewers": {
        const state = deps.regulars.state();
        const people = deps.regulars.list({ find: "", show: "all", role: null, order: "last" }).people;
        const t = now();
        return {
          view: "viewers",
          roles: state.roles.slice(0, 50).map((r) => ({ id: r.id, name: r.name, colour: r.colour })),
          hereNow: people.filter((p) => p.lastHere !== null && t - p.lastHere <= HERE_MS).length,
          newToday: people.filter((p) => p.firstChat !== null && p.firstChat >= startOfDay(t)).length,
        };
      }
      case "quotes": {
        const state = deps.quotes.state();
        return { view: "quotes", count: state.count, version: state.version };
      }
      case "filters": {
        const shown = deps.shown(actor.who.userId);
        const caught = actor.ticks.has("chat.filters")
          ? deps
              .caught()
              .filter((c) => isViewer(c.userId, c.login))
              .slice(-100)
              .map((c) => ({ id: c.id, at: c.at, viewer: { id: c.userId, login: c.login }, text: shown.has(c.id) ? c.text.slice(0, 1000) : "", why: c.why }))
          : [];
        const words = actor.ticks.has("chat.blockedWords") ? (await deps.call("blockedWords.list", {})).words : null;
        return {
          view: "filters",
          caught,
          blockedWords: words ? words.slice(0, 1000).map((w) => ({ id: w.id, word: w.text })) : null,
          familyFriendly: deps.chatFilters.state().family.on,
        };
      }
      case "wheels": {
        const state = deps.wheels.state();
        // One that is off is only for a mod who can switch it on.
        const wheels = actor.ticks.has("wheels.change") ? state.wheels : state.wheels.filter((e) => e.wheel.on);
        return {
          view: "wheels",
          wheels: wheels.slice(0, 50).map((e) => ({ ...modWheelOf(e.wheel), version: wheelVersion(e.wheel), lastSpin: lastSpinOf(e.wheel.name) })),
          spinning: state.spinning ? { wheelId: state.spinning.wheel, waiting: state.waiting.length } : null,
        };
      }
      case "games": {
        const settings = deps.games.state().settings;
        const points = deps.points.state();
        return {
          view: "games",
          games: modGamesOf(settings),
          version: gamesVersion(settings),
          currency: points.currencies.find((c) => c.id === settings.slots.currency)?.name ?? currency().name,
        };
      }
      case "giveaways":
        return deps.giveaways.view(actor);
      case "points": {
        const c = currency();
        const rows = deps.points.list({ currency: c.id, find: "", order: "most" }).rows;
        return {
          view: "points",
          currency: c.name,
          top: rows
            .filter((r) => isViewer(r.userId, r.login.toLowerCase()))
            .slice(0, 10)
            .map((r) => ({ viewer: { id: r.userId, login: r.login.toLowerCase(), name: clip(r.name, 64) || r.login }, balance: r.balance })),
          viewersWithPoints: deps.points.state().totals[c.id]?.viewers ?? 0,
        };
      }
      case "rewards": {
        const rewards = await deps.rewards();
        const waiting = actor.ticks.has("rewards.redemptions") ? (await deps.call("rewards.requests", {})).requests : [];
        return {
          view: "rewards",
          waiting: waiting
            .filter((r) => isViewer(r.user.id, r.user.login.toLowerCase()))
            .slice(0, 100)
            .map((r) => ({
              redemptionId: r.id,
              rewardId: r.rewardId,
              reward: clip(r.rewardTitle, 45),
              viewer: { id: r.user.id, login: r.user.login.toLowerCase(), name: r.user.name || r.user.login },
              input: r.input.slice(0, 500),
              at: r.redeemedAt,
              cost: r.cost,
            })),
          rewards: rewards
            .filter((r) => r.cost >= 1 && r.title.trim() !== "")
            .slice(0, 50)
            .map((r) => ({ ...modRewardOf(r), title: clip(r.title, 45), version: rewardVersion(r), managed: r.madeHere })),
        };
      }
      case "stream": {
        // Twitch may not say what the title is (no permission yet): the rest of the view still goes.
        const [info, polls] = await Promise.all([deps.call("streamInfo.get", {}).catch(() => ({ title: "", category: null })), deps.call("polls.get", {})]);
        const poll = polls.poll && polls.poll.status === "running" ? polls.poll : null;
        const prediction = polls.prediction && (polls.prediction.status === "open" || polls.prediction.status === "locked") ? polls.prediction : null;
        return {
          view: "stream",
          title: info.title.slice(0, 140),
          category: info.category ? { id: info.category.id.slice(0, 32), name: clip(info.category.name, 100) } : null,
          version: deps.streamVersion(info),
          poll: poll
            ? { title: clip(poll.question, 60), choices: poll.choices.map((c) => ({ title: clip(c.title, 25), votes: c.votes })), endsAt: poll.endsAt }
            : null,
          prediction: prediction
            ? {
                title: clip(prediction.question, 45),
                status: prediction.status === "locked" ? "locked" : "active",
                outcomes: prediction.outcomes.map((o) => ({ id: o.id, title: clip(o.title, 25), points: o.points })),
                locksAt: prediction.locksAt,
              }
            : null,
          suggestions: deps
            .suggestions(actor.who.userId)
            .slice(0, 10)
            .map((s) => ({ channel: { id: s.channel.userId, login: s.channel.login, name: s.channel.name }, at: s.at, answer: s.answer })),
        };
      }
      case "live":
        return liveView(actor);
      case "activity":
        return {
          view: "activity",
          entries: deps.activity
            .list()
            .filter(forMods)
            .slice(0, 100)
            .map((e) => ({
              id: e.id,
              at: e.at,
              group: e.group,
              words: clip(wordsForMods(e, streamerName()), 600),
              replay: e.group === "alerts" && e.eventId !== null,
            })),
        };
      case "deck":
        return {
          view: "deck",
          buttons: deckButtonsForMods().slice(0, 100),
        };
    }
  }

  function deckButtonsForMods(): { key: string; label: string; icon: string; colour: string; askFirst: boolean }[] {
    const settings = deps.deck();
    const found: ReturnType<typeof deckButtonsForMods> = [];
    for (const form of ["phone", "tablet"] as const)
      for (const page of settings[form].pages)
        page.buttons.forEach((button, slot) => {
          if (!button || button.forMods !== true || deckPressNever(button, deps.rules, ANY_PART) !== null) return;
          found.push({
            key: deps.deckKey(form, page.id, slot, button),
            label: button.label,
            icon: button.icon,
            colour: button.colour,
            askFirst: button.askFirst,
          });
        });
    return found;
  }

  /** S-44's landing line, "Rookwood spun Punishments: Talk like a pirate": its choice is the bold word after the wheel's name. */
  function lastSpinOf(wheel: string): { at: number; choice: string } | null {
    const tail = ` spun ${wheel}: `;
    for (const e of deps.activity.list()) {
      if (e.test || e.icon !== "repeat") continue;
      const at = e.words.findIndex((w) => !w.bold && w.text.endsWith(tail));
      const choice = at >= 0 ? e.words[at + 1] : undefined;
      if (choice?.bold) return { at: e.at, choice: clip(choice.text, 600) };
    }
    return null;
  }

  // ------------------------------------------------------------ questions

  function personFor(viewer: { id?: string | undefined; login: string }): RegularPerson | null {
    if (viewer.id) return deps.regulars.person(viewer.id).person;
    return (
      deps.regulars.list({ find: viewer.login, show: "all", role: null, order: "last" }).people.find((p) => p.login.toLowerCase() === viewer.login) ?? null
    );
  }

  async function twitchUser(viewer: { id?: string | undefined; login: string }) {
    const found = await deps.call("chat.getUser", { user: viewer.id ? { id: viewer.id } : { login: viewer.login } }).catch(() => null);
    return found?.ok && found.user.login.toLowerCase() === viewer.login ? found.user : null;
  }

  /** For whoever may look a viewer up (decisions 64 and 108): changing them is another matter ("points.change"). */
  function balanceOf(actor: ModActor, userId: string): number | null {
    if (!actor.ticks.has("viewers.look") && !actor.ticks.has("points.change")) return null;
    const viewer = deps.points.viewer(userId);
    return viewer.on ? (viewer.balances[0]?.balance ?? 0) : null;
  }

  async function answer(actor: ModActor, ask: ModAsk): Promise<unknown> {
    const t = now();
    switch (ask.type) {
      case "viewers.find": {
        const listed = deps.regulars.list({ find: ask.find, show: ask.show === "regulars" ? "regulars" : "all", role: null, order: "last" });
        let people = listed.people.filter((p) => isViewer(p.id, p.login.toLowerCase()));
        if (ask.show === "here") people = people.filter((p) => p.lastHere !== null && t - p.lastHere <= HERE_MS);
        if (ask.show === "new") people = people.filter((p) => p.firstChat !== null && p.firstChat >= startOfDay(t));
        return {
          viewers: people.slice(0, MODVIEW_LIMITS.found).map((p) => ({
            viewer: { id: p.id, login: p.login.toLowerCase(), name: clip(p.name, 64) || p.login },
            regular: p.regular,
            newHere: p.firstChat !== null && p.firstChat >= startOfDay(t),
            hereNow: p.lastHere !== null && t - p.lastHere <= HERE_MS,
            roles: rolesOf(p).slice(0, 10),
            firstSeen: p.firstSeen,
            watchMinutes: p.watchMinutes,
            messages: p.messages,
            banned: deps.bans(p.login.toLowerCase()),
          })),
          total: ask.show === "here" || ask.show === "new" ? people.length : listed.found,
        };
      }
      case "viewers.record": {
        const person = personFor(ask.viewer);
        const user = person ? null : await twitchUser(ask.viewer);
        if (!person && !user) throw new Error(`ShowSteward knows nothing of ${ask.viewer.login} yet.`);
        const id = person?.id ?? user!.id;
        const login = (person?.login ?? user!.login).toLowerCase();
        const name = person?.name ?? user!.displayName;
        const notes: { by: string; byStreamer: boolean; mine: boolean; text: string; at: number | null }[] = [];
        if (person && person.note !== "" && actor.ticks.has("viewers.yourNotes"))
          notes.push({ by: deps.streamer()?.name ?? "The streamer", byStreamer: true, mine: false, text: person.note.slice(0, 2000), at: null });
        for (const n of person?.modNotes ?? []) notes.push({ by: n.byName, byStreamer: false, mine: n.byUserId === actor.who.userId, text: n.text, at: n.at });
        const history = deps.activity
          .list()
          .filter((e) => !e.test && e.person?.id === id && !e.id.startsWith("caught:"))
          .slice(0, 100)
          .map((e) => ({ at: e.at, words: clip(wordsForMods(e, streamerName()), 600), kind: ICON_KIND[e.icon] ?? "other" }));
        const points = deps.points.state();
        return {
          viewer: { id, login, name: clip(name, 64) || login },
          firstSeen: person?.firstSeen ?? null,
          lastHere: person?.lastHere ?? null,
          watchMinutes: person?.watchMinutes ?? 0,
          messages: person?.messages ?? 0,
          points: balanceOf(actor, id),
          regular: person?.regular ?? false,
          roles: (person?.roles ?? []).flatMap((rid) => {
            const role = deps.regulars.state().roles.find((r) => r.id === rid);
            return role ? [{ id: role.id, name: role.name, colour: role.colour }] : [];
          }),
          notes,
          history,
          hereNow: person?.lastHere !== null && person?.lastHere !== undefined && t - person.lastHere <= HERE_MS,
          streams: person?.streams ?? 0,
          currency: points.currencies[0]?.name ?? "",
        };
      }
      case "chat.card": {
        const person = personFor(ask.viewer);
        const user = await twitchUser(ask.viewer);
        if (!person && !user) throw new Error(`${ask.viewer.login} couldn't be found.`);
        const id = person?.id ?? user!.id;
        const login = (person?.login ?? user!.login).toLowerCase();
        const name = person?.name ?? user!.displayName;
        return {
          viewer: { id, login, name: clip(name, 64) || login },
          regular: person?.regular ?? false,
          newHere: person?.firstChat !== null && person?.firstChat !== undefined && person.firstChat >= startOfDay(t),
          roles: rolesOf(person),
          firstSeen: person?.firstSeen ?? null,
          lastHere: person?.lastHere ?? null,
          watchMinutes: person?.watchMinutes ?? 0,
          messages: person?.messages ?? 0,
          points: balanceOf(actor, id),
          currency: deps.points.state().currencies[0]?.name ?? "",
          followingSince: user?.follow.state === "following" ? user.follow.since : null,
          streams: person ? person.streams : null,
          accountMadeAt: user?.createdAt ?? null,
        };
      }
      case "quotes.find": {
        const state = deps.quotes.state();
        const listed = deps.quotes.list({ find: ask.find, order: "newest", limit: MODVIEW_LIMITS.found });
        const streamer = deps.streamer()?.name.toLowerCase() ?? "";
        return {
          quotes: listed.quotes.map((q) => ({
            number: q.id,
            text: q.text.slice(0, 500),
            who: q.by.slice(0, 25),
            game: q.game.slice(0, 100),
            at: q.at ?? 0,
            addedBy: q.addedBy && q.addedBy.toLowerCase() !== streamer ? clip(q.addedBy, 64) : null,
          })),
          total: listed.found,
          version: state.version,
        };
      }
      case "points.find": {
        const c = currency();
        const rows = deps.points.list({ currency: c.id, find: ask.find, order: "most" }).rows;
        return {
          currency: c.name,
          viewers: rows
            .filter((r) => isViewer(r.userId, r.login.toLowerCase()))
            .slice(0, MODVIEW_LIMITS.found)
            .map((r) => ({ viewer: { id: r.userId, login: r.login.toLowerCase(), name: clip(r.name, 64) || r.login }, balance: r.balance })),
        };
      }
      case "stream.categories": {
        const found = await deps.call("streamInfo.searchCategories", { query: ask.find });
        return { categories: found.categories.slice(0, MODVIEW_LIMITS.found).map((c) => ({ id: c.id.slice(0, 32), name: clip(c.name, 100) })) };
      }
      case "raids.candidates": {
        const suggestions = await deps.call("raids.suggestions", {});
        if (!suggestions.ok) throw new Error(suggestions.reason);
        const seen = new Set<string>();
        const channels: { channel: { id: string; login: string; name: string }; game: string; viewers: number; why: string | null }[] = [];
        const lists: [typeof suggestions.following, string | null][] = [
          [suggestions.history, "raided before"],
          [suggestions.favourites, "a favourite"],
          [suggestions.following, "followed by the streamer"],
          [suggestions.similar, null],
        ];
        for (const [list, why] of lists) {
          if (!list.ok) continue;
          for (const c of list.channels) {
            const login = c.login.toLowerCase();
            if (seen.has(login) || !isViewer(c.id, login)) continue;
            seen.add(login);
            channels.push({ channel: { id: c.id, login, name: clip(c.name, 64) || login }, game: clip(c.game, 100), viewers: c.viewers, why });
          }
        }
        return { channels: channels.slice(0, MODVIEW_LIMITS.found) };
      }
      case "giveaways.find":
        return deps.giveaways.find(actor, ask.find);
    }
  }

  const who = (actor: ModActor): ModWho => actor.who;
  void who;

  return {
    async view(actor, view) {
      if (!may(actor, view)) return null;
      const data = await build(actor, view);
      const parsed = modViewDataSchema.safeParse(data);
      if (!parsed.success) {
        deps.logger.warn("a mod view didn't fit its shape, so it wasn't sent", { view, issues: parsed.error.issues.slice(0, 3).map((i) => i.path.join(".")) });
        return null;
      }
      return parsed.data;
    },

    async ask(actor, ask) {
      const tick = MOD_ASK_TICK[ask.type];
      if (!actor.ticks.has(tick)) return { ok: false, refusal: "not-allowed", words: "The streamer hasn't given you that." };
      let raw: unknown;
      try {
        raw = await answer(actor, ask);
      } catch (err) {
        return { ok: false, refusal: "not-found", words: err instanceof Error && err.message ? clip(err.message, 600) : "That couldn't be found." };
      }
      const parsed = MOD_ASK_ANSWER[ask.type].safeParse(raw);
      if (!parsed.success) {
        deps.logger.warn("a mod view answer didn't fit its shape, so it wasn't sent", {
          ask: ask.type,
          issues: parsed.error.issues.slice(0, 3).map((i) => i.path.join(".")),
        });
        return { ok: false, refusal: "failed", words: "That couldn't be answered." };
      }
      return { ok: true, answer: parsed.data };
    },

    chat: () => [...lines.values()],

    subscribeChat(listener) {
      chatListeners.add(listener);
      return () => void chatListeners.delete(listener);
    },

    start() {
      took({ replace: true, entries: deps.chat.entries() });
      return deps.chat.subscribe(took);
    },
  };
}
