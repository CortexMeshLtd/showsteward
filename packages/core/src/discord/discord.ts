/**
 * Discord posts (S-47; decision record 58). One webhook, pasted in, and four posts: you went live, the
 * recap, a change to your schedule, a new clip. Each has its own switch and words; all start off.
 *
 * - The address is in the secure store, and goes nowhere else: not to settings, windows or logs.
 * - Posts wait in a list kept in settings, so a restart loses none. One goes at a time. If Discord
 *   doesn't answer, it is tried again for 10 minutes from its first try, then Activity says it didn't
 *   go. Nothing else waits for it. A post's age is checked before each try too: one more than 10
 *   minutes old (ShowSteward was closed meanwhile), or about a stream that has started, is not sent
 *   late; Activity says so.
 * - The post that you went live goes a minute in, so the stream's picture is there. It is made once
 *   for each stream: a stream that comes back within 10 minutes is the same one (stream status decides).
 *   While stream status is still finding out (just after a start), or the stream has dropped, it waits.
 * - A new clip is posted only when the streamer made it: a dashboard, hotkey or deck press, or their own
 *   !clip. A viewer's !clip and a rule's clip are not (S-47: "When you make one").
 * - While a rehearsal runs, nothing goes to Discord: the list waits, and goes when it ends. What is added meanwhile
 *   is real (a rehearsal's own posts are listed instead, as its rule steps are, and its stream start is never
 *   one), so it is kept: going live ends a rehearsal, and that stream's post must not be lost (D-47). Only what the
 *   streamer presses on the page (Test, Connect, Post to Discord) is refused while one runs.
 * - A webhook deleted in Discord answers 404: posting stops, and the page asks for a new address.
 * - The Post to Discord step (decision record 34, S-17-discord) posts at once through the same webhook, tried once (and
 *   once more when Discord asks for a wait of a few seconds); a step that didn't go fails with the reason, as any step.
 *   It is listed, not posted, in a rehearsal (rehearsal/listed.ts lists every "discord." action), in Test this rule and
 *   in a replay; only the step's own Test posts it, and not while a rehearsal runs.
 */
import { randomUUID } from "node:crypto";
import {
  DISCORD_ACTION,
  DISCORD_LINK_VARIABLES,
  DISCORD_LIMITS,
  DISCORD_POST_WORDS,
  discordStepSchema,
  type DiscordStep,
  type StepTestResult,
  type DiscordMessage,
  type DiscordPost,
  type DiscordResult,
  type DiscordSaveParams,
  type DiscordState,
} from "@showsteward/protocol";
import { renderTemplate, type ActionContext, type ActionDefinition } from "../engine/index.js";
import { systemSchedule, type Clock, type HttpClient, type HttpResponse, type Logger, type Schedule, type SecretStore } from "../ports/index.js";
import type { Rehearsal } from "../rehearsal/index.js";
import type { Settings } from "../settings/index.js";
import type { ClipBy } from "../stream-info/index.js";
import { parseWebhookAddress, webhookAddress, type WebhookAddress } from "./address.js";
import { discordArea, type DiscordNewPost, type DiscordRecap, type DiscordSettings, type DiscordWaiting, type ScheduleChange } from "./area.js";
import { bodyOf, clipMessage, discordTime, liveMessage, notALink, recapMessage, scheduleMessage, type Built } from "./messages.js";

/** Discord's API. Tests give a fake's address. */
export const DISCORD_API = "https://discord.com/api/v10";
/** The webhook's address, in the secure store. */
export const DISCORD_SECRET = "discord-webhook";
/** The post that you went live waits this long into the stream, for its picture. */
export const LIVE_POST_AFTER_MS = 60_000;
/** Waits between tries when Discord doesn't answer; the last repeats until 10 minutes have passed. */
export const RETRY_DELAYS_MS: readonly number[] = [5_000, 15_000, 30_000, 60_000, 120_000];
/** How soon a post that can't be known yet (the post that you went live while stream status is finding out) is looked at again. */
const LATER_MS = 5_000;

export const REHEARSAL_WORDS = "Nothing goes to Discord during a rehearsal. Try again once it has ended.";
const OFF_WORDS = "Posting to Discord is switched off in this copy of ShowSteward.";
const NOT_CONNECTED = "Discord isn't connected. Paste a webhook address in the Studio, under Integrations, Discord.";
const NO_ANSWER = "Discord didn't answer. Check this PC is online, then try again.";
const WAIT_WORDS = "Discord asked ShowSteward to wait. Try again in a minute.";
const NEEDS_WORDS: Readonly<Record<"gone" | "missing", string>> = {
  gone: "Discord says this address is gone: someone deleted it in Discord. Paste a new one.",
  missing: "The address isn't in this PC's secure store any more. Paste it again.",
};

/** A change refused, with why, in words for the streamer. */
export class DiscordRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DiscordRefusal";
  }
}

export interface DiscordChannel {
  /** The channel's display name. */
  name: string;
  login: string;
  title: string;
  category: string;
}

export interface DiscordDeps {
  settings: Pick<Settings, "get" | "update" | "subscribe">;
  secrets: SecretStore;
  /** So the address never shows in a log. */
  registerSecret: (value: string) => void;
  http: HttpClient;
  /** Discord's API, or a fake's; null: posting is switched off in this copy. */
  base: string | null;
  rehearsal: Pick<Rehearsal, "active" | "subscribe">;
  /** The signed-in channel, with its title and category as last seen; null when nobody is signed in. */
  channel: () => DiscordChannel | null;
  /** Twitch's answer for the stream now: its title, category and picture. Null when Twitch doesn't list it. */
  liveNow: () => Promise<{ title: string; category: string; picture: string | null } | null>;
  /**
   * The stream running now, named by its channel and when it first went live; null while not live;
   * "checking" while stream status doesn't know yet (just after a start), which is not "not live" (DISC4-4).
   */
  stream: () => { channel: string; since: number } | null | "checking";
  /** A line in Activity: a post that didn't go. */
  note: (text: string) => void;
  /** A recap's post (given with its `recapId`) has been taken by Discord, at this time: the recap notes it (S-45). */
  recapPosted?: (recapId: string, at: number) => void;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
}

export interface Discord {
  state(): DiscordState;
  subscribe(listener: (state: DiscordState) => void): () => void;
  /** Starts sending what waits. Returns stop. */
  start(): () => void;
  /** Checks the address with Discord, keeps it, and posts a test. */
  connect(address: string): Promise<DiscordResult>;
  test(): Promise<DiscordResult>;
  /** Forgets the address and what waits. The switches and words stay. Throws a DiscordRefusal. */
  disconnect(): Promise<DiscordState>;
  /** Throws a DiscordRefusal. */
  save(params: DiscordSaveParams): Promise<DiscordState>;
  /** The post as it would look now; `words` are unsaved ones from the dialog. */
  preview(post: DiscordPost, words?: string): DiscordMessage;
  /** `stream.started` from the bus. */
  streamStarted(meta?: { test?: boolean; rehearsal?: boolean }): void;
  /** A clip made, with who asked for it: only the streamer's own are posted. */
  clipMade(clip: { url: string; by: ClipBy }): void;
  /** A stream added, moved or cancelled on the schedule from ShowSteward. */
  scheduleChanged(change: { change: ScheduleChange; title: string; category: string; startsAt: number | null; weekly: boolean }): void;
  /**
   * The recap, when the stream has ended (decision record 58: recaps join it at the merge). Names only, never
   * amounts. `byHand`: the recap page's Post to Discord, which posts whether or not the switch is on.
   * Answers whether it is on its way, not whether it has arrived: `recapPosted` says when it has, for the `recapId` given.
   */
  postRecap(recap: DiscordRecap, options?: { byHand?: boolean; recapId?: string }): { ok: true } | { ok: false; reason: string };
  /** The recaps (by the `recapId` given) waiting in the list to go. */
  recapsWaiting(): string[];
  /** Connected with an address this PC's secure store still holds (X-22 ticks Discord by itself). False when it can't be read. */
  addressKept(): Promise<boolean>;
  /** The Post to Discord step (S-17-discord). */
  readonly stepAction: ActionDefinition<DiscordStep>;
  /** S-17-discord "Test": posts the step now, for real, with these details. Never throws. */
  testStep(params: Record<string, unknown>, variables: Readonly<Record<string, string>>): Promise<StepTestResult>;
}

/** Why a step can't be chosen or run while Discord isn't connected (S-17-discord, as Hue's and Home Assistant's say it). */
export const STEP_NOT_CONNECTED = "Connect Discord first, in Integrations.";
/** How long a step waits when Discord asks it to, at most, before trying once more. */
const STEP_WAIT_MS = 5_000;

/**
 * What a step posts: the words with the event's details put in as typed, never Discord's formatting, a link or a ping
 * (lesson 152), apart from ShowSteward's own links ({clip_url}). Exported for tests.
 */
export function stepContent(words: string, variables: Readonly<Record<string, string>>): string {
  const encode = (value: string, name: string): string => (DISCORD_LINK_VARIABLES.includes(name) ? value : notALink(value));
  return renderTemplate(words, variables, { encode, max: DISCORD_LIMITS.content * 2 }).trim();
}

type Outcome = { kind: "sent" } | { kind: "gone" } | { kind: "wait"; ms: number } | { kind: "trouble"; reason: string } | { kind: "refused"; reason: string };

/** What Discord's answer means for a post. */
function outcomeOf(response: HttpResponse): Outcome {
  const { status } = response;
  if (status >= 200 && status < 300) return { kind: "sent" };
  if (status === 404 || status === 401) return { kind: "gone" };
  let said: { message?: unknown; retry_after?: unknown } = {};
  try {
    said = JSON.parse(response.body) as typeof said;
  } catch {
    // no words from Discord
  }
  if (status === 429) {
    const seconds = typeof said.retry_after === "number" && Number.isFinite(said.retry_after) ? said.retry_after : Number(response.headers["retry-after"]) || 5;
    return { kind: "wait", ms: Math.min(Math.max(seconds * 1000, 1_000), 120_000) };
  }
  if (status >= 500) return { kind: "trouble", reason: `Discord had trouble (error ${status}).` };
  const message = typeof said.message === "string" ? said.message.slice(0, 150) : `error ${status}`;
  return { kind: "refused", reason: `Discord refused it (${message}).` };
}

const postName = (post: DiscordPost): string => DISCORD_POST_WORDS[post].title;

export function createDiscord(deps: DiscordDeps): Discord {
  const log = deps.logger.child("discord");
  const later = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();
  const get = (): DiscordSettings => deps.settings.get(discordArea);
  const update = (change: (s: DiscordSettings) => DiscordSettings): Promise<void> => deps.settings.update(discordArea, change);
  const listeners = new Set<(state: DiscordState) => void>();

  /**
   * When each waiting post may be tried again, how many tries it has had, and what Discord said last. Only
   * while running: a restart tries at once, if the post isn't too old by then.
   */
  const retry = new Map<string, { at: number; tries: number; said?: string }>();
  let started = false;
  let running = false;
  let cancelTimer: (() => void) | null = null;
  let testing: Promise<DiscordResult> | null = null;

  function state(): DiscordState {
    const s = get();
    return {
      hook: s.hook && { name: s.hook.name, ending: s.hook.ending },
      needs: s.needs,
      posts: s.posts,
      ping: s.ping,
      waiting: s.hook ? s.waiting.length : 0,
      failed: s.failed,
      available: deps.base !== null,
    };
  }

  /** The address, checked against the webhook the settings name; null when it isn't there. Throws when the store can't be read. */
  async function address(hookId: string): Promise<WebhookAddress | null> {
    const kept = await deps.secrets.get(DISCORD_SECRET);
    const hook = kept === null ? null : parseWebhookAddress(kept);
    // After a restart the log's redactor learns the address here, as after a connect (DISC4-9).
    if (hook) {
      deps.registerSecret(webhookAddress(hook));
      deps.registerSecret(hook.token);
    }
    return hook && hook.id === hookId ? hook : null;
  }

  function send(hook: WebhookAddress, body: Record<string, unknown>): Promise<HttpResponse> {
    return deps.http.request({
      method: "POST",
      url: `${deps.base!}/webhooks/${hook.id}/${hook.token}`,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  // ------------------------------------------------------------ the waiting posts

  const canSend = (): boolean => {
    const s = get();
    return started && deps.base !== null && s.hook !== null && s.needs === null && !deps.rehearsal.active();
  };
  const dueAt = (w: DiscordWaiting): number => Math.max(w.post === "live" ? w.notBefore : 0, retry.get(w.id)?.at ?? 0);

  function plan(): void {
    cancelTimer?.();
    cancelTimer = null;
    if (running || !canSend()) return;
    const waiting = get().waiting;
    if (waiting.length === 0) return;
    const next = Math.min(...waiting.map(dueAt));
    cancelTimer = later(
      () => {
        cancelTimer = null;
        void run();
      },
      Math.max(0, next - now()),
    );
  }

  async function run(): Promise<void> {
    if (running) return;
    running = true;
    try {
      while (canSend()) {
        const item = get().waiting.find((w) => dueAt(w) <= now());
        if (!item) break;
        await attempt(item);
      }
    } catch (err) {
      log.error("posting to Discord stopped", { error: err instanceof Error ? err.message : String(err) });
    } finally {
      running = false;
      plan();
    }
  }

  const still = (id: string): boolean => get().waiting.some((w) => w.id === id);
  const without = (id: string) => (s: DiscordSettings) => ({ ...s, waiting: s.waiting.filter((w) => w.id !== id) });
  const saved = (work: Promise<void>): void => void work.catch((err: unknown) => log.warn("could not keep the Discord settings", { error: String(err) }));

  /**
   * Why a post is too old to go now, before it is tried (DISC4-6): more than 10 minutes since its first try,
   * or since it was made when it was never tried (ShowSteward was closed, a rehearsal ran); or a stream on
   * the schedule that has started. Null when it may go.
   */
  function tooOld(item: DiscordWaiting): { reason: string; line: string } | null {
    const name = postName(item.post);
    if (item.post === "schedule" && (!item.weekly || item.change === "cancelled") && item.startsAt !== null && item.startsAt <= now())
      return {
        reason: "The stream it was about had started.",
        line: `“${name}” wasn't posted to Discord: the stream it was about had started by the time it could go.`,
      };
    if (now() - (item.firstTry ?? item.madeAt) < DISCORD_LIMITS.tryForMs) return null;
    const said = retry.get(item.id)?.said;
    if (said) return { reason: said, line: notTaken(item, said) };
    if (item.post === "live" && deps.stream() === null)
      return { reason: "The stream had ended.", line: `“${name}” wasn't posted to Discord: the stream had ended before it could go.` };
    return {
      reason: "It waited more than 10 minutes.",
      line: `“${name}” wasn't posted to Discord: it waited more than 10 minutes, so it would have been out of date.`,
    };
  }

  /** One try at one post. */
  async function attempt(item: DiscordWaiting): Promise<void> {
    const hookId = get().hook!.id;
    const old = tooOld(item);
    if (old) return giveUp(item, old.reason, old.line);
    const first = item.firstTry ?? now();
    if (item.firstTry === null) saved(update((s) => ({ ...s, waiting: s.waiting.map((w) => (w.id === item.id ? { ...w, firstTry: first } : w)) })));
    let outcome: Outcome;
    try {
      const hook = await address(hookId);
      if (get().hook?.id !== hookId || !still(item.id)) return;
      if (hook === null) return lose("missing", item);
      const made = await build(item);
      if (get().hook?.id !== hookId || !still(item.id)) return;
      if (made.kind === "later") {
        // Not a try: Discord wasn't asked. Its age still counts, so it can't wait for ever.
        retry.set(item.id, { ...retry.get(item.id), at: now() + LATER_MS, tries: retry.get(item.id)?.tries ?? 0 });
        return;
      }
      if (made.kind === "drop") {
        retry.delete(item.id);
        if (made.line) deps.note(made.line);
        saved(update(without(item.id)));
        return;
      }
      outcome = outcomeOf(await send(hook, bodyOf(made.built, item.post === "live" ? get().ping : null)));
    } catch (err) {
      log.warn("Discord didn't answer", { post: item.post, error: err instanceof Error ? err.message : String(err) });
      outcome = { kind: "trouble", reason: "Discord didn't answer." };
    }
    // Disconnected, or another address pasted, while it was on its way: what Discord said is about the old one.
    if (get().hook?.id !== hookId || !still(item.id)) return;
    switch (outcome.kind) {
      case "sent":
        retry.delete(item.id);
        log.info("posted to Discord", { post: item.post });
        if (item.post === "recap" && item.recapId !== null) {
          try {
            deps.recapPosted?.(item.recapId, now());
          } catch (err) {
            log.error("could not note the recap as posted", { error: err instanceof Error ? err.message : String(err) });
          }
        }
        saved(
          update((s) => ({
            ...without(item.id)(s),
            failed: null,
            live: item.post === "live" && s.live?.channel === item.channel && s.live.since === item.since ? { ...s.live, posted: true } : s.live,
          })),
        );
        return;
      case "gone":
        return lose("gone", item);
      case "wait":
      case "trouble": {
        const tries = (retry.get(item.id)?.tries ?? 0) + 1;
        const reason = outcome.kind === "wait" ? "Discord kept asking ShowSteward to wait." : outcome.reason;
        if (now() - first >= DISCORD_LIMITS.tryForMs) return giveUp(item, reason, notTaken(item, reason));
        const ms = outcome.kind === "wait" ? outcome.ms : RETRY_DELAYS_MS[Math.min(tries - 1, RETRY_DELAYS_MS.length - 1)]!;
        // The next try may come after the 10 minutes: then it isn't made, and Activity gives this reason.
        retry.set(item.id, { at: now() + ms, tries, said: reason });
        return;
      }
      case "refused":
        return giveUp(item, outcome.reason, `“${postName(item.post)}” wasn't posted to Discord. ${outcome.reason}`);
    }
  }

  function notTaken(item: DiscordWaiting, reason: string): string {
    return `Discord didn't take “${postName(item.post)}” for 10 minutes, so it wasn't posted. ${reason}`;
  }

  function giveUp(item: DiscordWaiting, reason: string, line: string): void {
    retry.delete(item.id);
    log.warn("a Discord post was given up", { post: item.post, reason });
    deps.note(line);
    saved(update((s) => ({ ...without(item.id)(s), failed: { what: postName(item.post), reason, at: now() } })));
  }

  /** The address no longer works: nothing more is sent until a new one is pasted, so what waits is dropped. */
  function lose(needs: "gone" | "missing", item: DiscordWaiting): void {
    const others = get().waiting.length - 1;
    const what = `“${postName(item.post)}”${others > 0 ? ` and ${others} more` : ""}`;
    retry.clear();
    log.warn("the Discord address doesn't work", { needs });
    deps.note(
      needs === "gone"
        ? `Discord says the address for your posts is gone, so ${what} wasn't posted. Paste a new one in the Studio, under Integrations, Discord.`
        : `The Discord address isn't in this PC's secure store any more, so ${what} wasn't posted. Paste it again in the Studio, under Integrations, Discord.`,
    );
    saved(update((s) => ({ ...s, needs, waiting: [], failed: { what: postName(item.post), reason: NEEDS_WORDS[needs], at: now() } })));
  }

  const examplePicture = (url: string): string => `${url.replace("{width}", "1280").replace("{height}", "720")}?t=${now()}`;

  /**
   * What a waiting post says now. "later": it can't be known yet, so it waits without a try. "drop": it
   * should no longer go, with a line for Activity when the streamer would expect it.
   */
  async function build(item: DiscordWaiting): Promise<{ kind: "post"; built: Built } | { kind: "later" } | { kind: "drop"; line: string | null }> {
    const s = get();
    const byHand = item.post === "recap" && item.byHand;
    // Switched off meanwhile: the streamer's own choice, so no line.
    if (!byHand && !s.posts[item.post].on) return { kind: "drop", line: null };
    const words = s.posts[item.post].words;
    const post = (built: Built) => ({ kind: "post" as const, built });
    switch (item.post) {
      case "live": {
        const stream = deps.stream();
        // Stream status doesn't know yet (just started), or the stream has dropped: if it comes back within
        // 10 minutes it is the same stream. The post waits; its age decides when it is given up (DISC4-4).
        if (stream === "checking" || stream === null) return { kind: "later" };
        if (stream.channel !== item.channel || stream.since !== item.since)
          return { kind: "drop", line: `“${postName("live")}” for an earlier stream wasn't posted to Discord: another stream has started since.` };
        const channel = deps.channel();
        if (!channel) return { kind: "later" };
        const info = await deps.liveNow().catch(() => null);
        return post(
          liveMessage(words, {
            name: channel.name,
            login: channel.login,
            title: info?.title || channel.title,
            category: info?.category || channel.category,
            picture: info?.picture ? examplePicture(info.picture) : null,
          }),
        );
      }
      case "clip":
        return post(clipMessage(words, item));
      case "schedule":
        return post(scheduleMessage(words, item, discordTime));
      case "recap":
        return post(recapMessage(words, item.recap));
    }
  }

  /** Adds a post to the list. False when it can't go: not connected. During a rehearsal it waits for its end. */
  function add(post: DiscordNewPost): boolean {
    const s = get();
    if (deps.base === null || s.hook === null || s.needs !== null) return false;
    const item = { ...post, id: randomUUID(), firstTry: null, madeAt: now() } as DiscordWaiting;
    saved(update((k) => ({ ...k, waiting: [...k.waiting, item].slice(-DISCORD_LIMITS.waiting) })));
    plan();
    return true;
  }

  // ------------------------------------------------------------ the page

  async function test(): Promise<DiscordResult> {
    const refused = (reason: string): DiscordResult => ({ ok: false, state: state(), reason, kept: false });
    if (deps.base === null) return refused(OFF_WORDS);
    if (deps.rehearsal.active()) return refused(REHEARSAL_WORDS);
    const hookId = get().hook?.id;
    if (!hookId) return refused(NOT_CONNECTED);
    let response: HttpResponse;
    try {
      const hook = await address(hookId);
      if (get().hook?.id !== hookId) return refused("Another address was pasted meanwhile.");
      if (hook === null) {
        await update((s) => ({ ...s, needs: "missing", waiting: [] }));
        return refused(NEEDS_WORDS.missing);
      }
      response = await send(hook, { content: "ShowSteward is connected. Its posts will appear in this channel.", allowed_mentions: { parse: [] } });
    } catch (err) {
      log.warn("the Discord test didn't arrive", { error: err instanceof Error ? err.message : String(err) });
      return refused(NO_ANSWER);
    }
    if (get().hook?.id !== hookId) return refused("Another address was pasted meanwhile.");
    const outcome = outcomeOf(response);
    switch (outcome.kind) {
      case "sent":
        await update((s) => ({ ...s, failed: null }));
        return { ok: true, state: state() };
      case "gone":
        retry.clear();
        await update((s) => ({ ...s, needs: "gone", waiting: [] }));
        return refused(NEEDS_WORDS.gone);
      case "wait":
        return refused(WAIT_WORDS);
      case "trouble":
        return refused(`${outcome.reason} Try again in a minute.`);
      case "refused":
        return refused(outcome.reason);
    }
  }

  async function connect(text: string): Promise<DiscordResult> {
    // Nothing pasted was kept: the page keeps the box open with the reason, whatever address was there before (DISC4-8).
    const refused = (reason: string): DiscordResult => ({ ok: false, state: state(), reason, kept: false });
    if (deps.base === null) return refused(OFF_WORDS);
    if (deps.rehearsal.active()) return refused(REHEARSAL_WORDS);
    const hook = parseWebhookAddress(text);
    if (!hook)
      return refused(
        "That isn't a Discord webhook address. In Discord, press Copy Webhook URL and paste it here: it starts https://discord.com/api/webhooks/.",
      );
    deps.registerSecret(webhookAddress(hook));
    deps.registerSecret(hook.token);
    let response: HttpResponse;
    try {
      response = await deps.http.request({ method: "GET", url: `${deps.base}/webhooks/${hook.id}/${hook.token}` });
    } catch (err) {
      log.warn("Discord didn't answer about a webhook", { error: err instanceof Error ? err.message : String(err) });
      return refused(NO_ANSWER);
    }
    const outcome = outcomeOf(response);
    if (outcome.kind === "gone")
      return refused("Discord doesn't know this address. It may have been deleted: copy it again from the channel's Integrations, Webhooks.");
    if (outcome.kind === "wait") return refused(WAIT_WORDS);
    if (outcome.kind === "trouble") return refused(`${outcome.reason} Try again in a minute.`);
    if (outcome.kind === "refused") return refused(`Discord couldn't check the address. ${outcome.reason}`);
    let name = "";
    try {
      const said = JSON.parse(response.body) as { name?: unknown };
      if (typeof said.name === "string") name = said.name.slice(0, DISCORD_LIMITS.name);
    } catch {
      // Discord said yes without a name: the page shows none.
    }
    try {
      await deps.secrets.set(DISCORD_SECRET, webhookAddress(hook));
    } catch (err) {
      log.warn("could not keep the Discord address", { error: err instanceof Error ? err.message : String(err) });
      return refused("The address couldn't be kept in this PC's secure store, so nothing was changed. Try again.");
    }
    const was = get().hook?.id;
    retry.clear();
    await update((s) => ({
      ...s,
      hook: { id: hook.id, name, ending: hook.token.slice(-4) },
      needs: null,
      failed: null,
      // What waited for another channel isn't sent to this one.
      waiting: was === hook.id ? s.waiting : [],
    }));
    log.info("Discord connected");
    plan();
    const tested = await test();
    return tested.ok ? tested : { ...tested, reason: `Connected, but the test didn't arrive. ${tested.reason}`, kept: true };
  }

  // ------------------------------------------------------------ the preview

  function example(): DiscordChannel {
    const channel = deps.channel();
    return {
      name: channel?.name || "Your channel",
      login: channel?.login || "yourchannel",
      title: channel?.title || "Your stream's title",
      category: channel?.category || "Just Chatting",
    };
  }
  const readable = (ms: number): string =>
    new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(ms);

  function preview(post: DiscordPost, typed?: string): DiscordMessage {
    const s = get();
    const words = typed ?? s.posts[post].words;
    const c = example();
    let built: Built;
    switch (post) {
      case "live":
        built = liveMessage(words, { ...c, picture: "example" });
        break;
      case "recap":
        built = recapMessage(words, { title: c.title, category: c.category, durationMinutes: 192, newFollowers: 14, thanks: ["DeeDeeBricks", "Sam", "Kit"] });
        break;
      case "schedule": {
        const day = new Date(now() + 2 * 86_400_000);
        day.setHours(19, 0, 0, 0);
        built = scheduleMessage(words, { change: "moved", title: c.title, category: c.category, startsAt: day.getTime(), weekly: false }, readable);
        break;
      }
      case "clip":
        built = clipMessage(words, { link: "https://clips.twitch.tv/YourNewClip", title: c.title });
        break;
    }
    const body = bodyOf(built, post === "live" ? s.ping : null) as { content: string };
    return {
      name: s.hook?.name || "ShowSteward",
      content: body.content,
      embed: built.embed && { title: built.embed.title, url: built.embed.url, fields: built.embed.fields, picture: built.embed.picture !== null },
    };
  }

  // ------------------------------------------------------------ the Post to Discord step (S-17-discord)

  /** Why a step can't post now, or null. */
  function stepProblem(): string | null {
    const s = get();
    if (deps.base === null) return OFF_WORDS;
    if (s.hook === null) return STEP_NOT_CONNECTED;
    if (s.needs !== null) return NEEDS_WORDS[s.needs];
    return null;
  }

  const quoted = (content: string): string => `“${Array.from(content).length > 120 ? `${Array.from(content).slice(0, 119).join("")}…` : content}”`;

  /** Posts a step's words now. Throws with the reason, in words, when Discord didn't take it. */
  async function postStep(step: DiscordStep, content: string, sleep: (ms: number) => Promise<boolean>): Promise<void> {
    const why = stepProblem();
    if (why) throw new Error(why);
    if (content === "") throw new Error("The step has no words to post.");
    if (step.ping === "role" && step.role === null) throw new Error("Paste the role's id first. In Discord, right-click the role and press Copy Role ID.");
    const hookId = get().hook!.id;
    const hook = await address(hookId);
    if (get().hook?.id !== hookId) throw new Error("Another Discord address was pasted meanwhile, so nothing was posted.");
    if (hook === null) {
      await update((s) => ({ ...s, needs: "missing", waiting: [] }));
      throw new Error(NEEDS_WORDS.missing);
    }
    const body = bodyOf({ content, embed: null }, { who: step.ping, role: step.role });
    for (let tries = 0; ; tries++) {
      let response: HttpResponse;
      try {
        response = await send(hook, body);
      } catch (err) {
        log.warn("Discord didn't answer a step", { error: err instanceof Error ? err.message : String(err) });
        // Whether it arrived is not known after no answer (lesson 11).
        throw new Error("Discord didn't answer, so ShowSteward doesn't know whether it was posted.", { cause: err });
      }
      const outcome = outcomeOf(response);
      switch (outcome.kind) {
        case "sent":
          if (get().failed) saved(update((s) => ({ ...s, failed: null })));
          return;
        case "gone":
          retry.clear();
          await update((s) => ({ ...s, needs: "gone", waiting: [] }));
          throw new Error(NEEDS_WORDS.gone);
        case "wait":
          if (tries === 0 && outcome.ms <= STEP_WAIT_MS && (await sleep(outcome.ms))) continue;
          throw new Error(WAIT_WORDS);
        case "trouble":
          throw new Error(`${outcome.reason} Nothing was posted.`);
        case "refused":
          throw new Error(outcome.reason);
      }
    }
  }

  const stepAction: ActionDefinition<DiscordStep> = {
    name: DISCORD_ACTION,
    label: "Post to Discord",
    timeoutMs: 30_000,
    outsideEffects: true,
    parse(params) {
      const parsed = discordStepSchema.safeParse(params);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new Error(`${issue?.path.join(".") || "The step"}: ${issue?.message ?? "it can't be read."}`);
      }
      return parsed.data;
    },
    problem: (step) => stepProblem() ?? (step.ping === "role" && step.role === null ? "Paste the role's id, under Who gets pinged." : null),
    async run(step: DiscordStep, ctx: ActionContext) {
      const content = stepContent(step.words, ctx.variables);
      // Test this rule, a replay and a rehearsal list it: only the step's own Test posts (S-17-discord).
      if (ctx.test || ctx.rehearsal) {
        const why = ctx.rehearsal ? "Rehearsal: listed, not posted" : ctx.replay ? "Replay: not posted again" : "Test run: listed, not posted";
        ctx.note(`${why}. Would post to Discord ${quoted(content)}`);
        return;
      }
      await postStep(step, content, (ms) => ctx.sleep(ms));
      ctx.note(`Posted to Discord ${quoted(content)}`);
    },
  };

  async function testStep(params: Record<string, unknown>, variables: Readonly<Record<string, string>>): Promise<StepTestResult> {
    const started = now();
    const result = (ok: boolean, words: string): StepTestResult => ({
      ok,
      words: words.slice(0, 600),
      ms: Math.max(0, now() - started),
      reply: null,
      ran: null,
    });
    if (deps.rehearsal.active()) return result(false, REHEARSAL_WORDS);
    let step: DiscordStep;
    try {
      step = stepAction.parse(params);
    } catch (err) {
      return result(false, err instanceof Error ? err.message : String(err));
    }
    try {
      await postStep(step, stepContent(step.words, variables), (ms) => new Promise<boolean>((resolve) => later(() => resolve(true), ms)));
      return result(true, "Posted to Discord");
    } catch (err) {
      return result(false, err instanceof Error ? err.message : String(err));
    }
  }

  // ------------------------------------------------------------ the whole

  let last = "";
  const emit = (): void => {
    const next = state();
    const key = JSON.stringify(next);
    if (key === last) return;
    last = key;
    for (const listener of listeners) listener(next);
  };

  return {
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    start() {
      started = true;
      const stops = [
        deps.settings.subscribe(discordArea, () => {
          emit();
          plan();
        }),
        // A rehearsal holds the list; it goes when the rehearsal ends.
        deps.rehearsal.subscribe(() => plan()),
      ];
      plan();
      return () => {
        started = false;
        cancelTimer?.();
        cancelTimer = null;
        for (const stop of stops) stop();
      };
    },

    connect,

    test() {
      testing ??= test().finally(() => {
        testing = null;
      });
      return testing;
    },

    async disconnect() {
      try {
        await deps.secrets.delete(DISCORD_SECRET);
      } catch (err) {
        log.warn("could not remove the Discord address", { error: err instanceof Error ? err.message : String(err) });
        throw new DiscordRefusal("The address couldn't be removed from this PC's secure store, so Discord is still connected. Try again.");
      }
      retry.clear();
      await update((s) => ({ ...s, hook: null, needs: null, waiting: [], failed: null }));
      log.info("Discord disconnected");
      return state();
    },

    async save(params) {
      if (params.post?.words !== undefined && params.post.words.trim() === "") throw new DiscordRefusal("Type the words to post.");
      if (params.ping?.who === "role" && params.ping.role === null)
        throw new DiscordRefusal("Paste the role's id first. In Discord, right-click the role and press Copy Role ID.");
      const { post, ping } = params;
      await update((s) => ({
        ...s,
        posts: post ? { ...s.posts, [post.post]: { on: post.on ?? s.posts[post.post].on, words: post.words ?? s.posts[post.post].words } } : s.posts,
        ping: ping ? { who: ping.who, role: ping.who === "role" ? ping.role : (ping.role ?? s.ping.role) } : s.ping,
      }));
      return state();
    },

    preview,

    streamStarted(meta) {
      if (meta?.test || meta?.rehearsal) return;
      const stream = deps.stream();
      if (!stream || stream === "checking") return;
      const s = get();
      const same = s.live?.channel === stream.channel && s.live.since === stream.since;
      const waits = s.waiting.some((w) => w.post === "live" && w.channel === stream.channel && w.since === stream.since);
      if (same && (s.live!.posted || waits)) return;
      if (!same) saved(update((k) => ({ ...k, live: { channel: stream.channel, since: stream.since, posted: false } })));
      if (!s.posts.live.on) return;
      add({ post: "live", channel: stream.channel, since: stream.since, notBefore: stream.since + LIVE_POST_AFTER_MS });
    },

    clipMade(clip) {
      // S-47: "When you make one". A viewer's !clip or a rule's clip is not the streamer's (DISC4-2).
      if (clip.by !== "streamer" || !get().posts.clip.on) return;
      add({ post: "clip", link: clip.url, title: deps.channel()?.title ?? "" });
    },

    scheduleChanged(change) {
      if (!get().posts.schedule.on) return;
      add({ post: "schedule", ...change });
    },

    async addressKept() {
      const s = get();
      if (s.hook === null || s.needs !== null) return false;
      try {
        return (await address(s.hook.id)) !== null;
      } catch {
        return false;
      }
    },

    recapsWaiting() {
      return get().hook === null ? [] : get().waiting.flatMap((w) => (w.post === "recap" && w.recapId !== null ? [w.recapId] : []));
    },

    postRecap(recap, options = {}) {
      const byHand = options.byHand === true;
      const s = get();
      // The automatic one is the real stream's, made 10 minutes after it: it waits for the rehearsal's end (RECAP4-9).
      if (byHand && deps.rehearsal.active()) return { ok: false, reason: REHEARSAL_WORDS };
      if (deps.base === null) return { ok: false, reason: OFF_WORDS };
      if (s.hook === null) return { ok: false, reason: NOT_CONNECTED };
      if (s.needs !== null) return { ok: false, reason: NEEDS_WORDS[s.needs] };
      if (!byHand && !s.posts.recap.on) return { ok: false, reason: "The recap's switch is off on the Discord page." };
      const thanks = recap.thanks.slice(0, DISCORD_LIMITS.thanks);
      return add({ post: "recap", recap: { ...recap, thanks }, byHand, recapId: options.recapId ?? null })
        ? { ok: true }
        : { ok: false, reason: NOT_CONNECTED };
    },

    stepAction,
    testStep,
  };
}
