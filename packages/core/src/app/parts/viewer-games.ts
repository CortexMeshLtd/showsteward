/**
 * Viewer points, the games they are played with, and giveaways.
 */
import { ALERT_TYPES, DONATED_EVENTS, GIVEAWAY_CARD_WIDGET, giveawayCardSettings, HEIST_CARD_WIDGET, WHEEL_WIDGET } from "@showsteward/protocol";
import { createGames, createPoints, createPointsHandlers, createPointsTakeAction, runPlays } from "../../points/index.js";
import { createGiveaways, createGiveawaysHandlers, registerGiveawayActions } from "../../giveaways/index.js";
import { settingsImportArea } from "../../settings-import/index.js";
import { type createStreamStatus, streamStatusArea } from "../../stream-status/index.js";
import type { createActivity } from "../../activity/index.js";
import type { createAlerts } from "../../alerts/index.js";
import type { createChat } from "../../chat/index.js";
import type { createChatPins } from "../../chat-pin/index.js";
import type { createCommandWords, createCommands } from "../../commands/index.js";
import type { createEngine } from "../../engine/index.js";
import type { createHelixClient } from "../../helix/index.js";
import type { createModeration } from "../../moderation/index.js";
import type { createNodeFileSystem } from "../../settings/index.js";
import type { createOverlay } from "../../overlay/index.js";
import type { createRegulars } from "../../regulars/index.js";
import type { createRehearsal } from "../../rehearsal/index.js";
import type { createRewards } from "../../rewards/index.js";
import type { createScheduler } from "../../scheduler/index.js";
import type { createSounds } from "../../sounds/index.js";
import type { createTwitchAuth } from "../../twitch-auth/index.js";
import type { createWheels } from "../../wheels/index.js";
import { partTopic } from "../state-topics.js";
import type { createFollowerCheck } from "../follower-check.js";
import { usualLimits } from "../test-limits.js";
import type { Shared } from "./shared.js";

export interface ViewerGamesNeeds {
  /** Writes a giveaway's list of who entered. */
  files: Pick<ReturnType<typeof createNodeFileSystem>, "writeAtomic">;
  twitch: Pick<ReturnType<typeof createTwitchAuth>, "state" | "subscribe">;
  helix: ReturnType<typeof createHelixClient>;
  broadcasterId: () => string | null;
  rehearsal: ReturnType<typeof createRehearsal>;
  activity: ReturnType<typeof createActivity>;
  engine: ReturnType<typeof createEngine>;
  scheduler: ReturnType<typeof createScheduler>;
  chat: ReturnType<typeof createChat>;
  chatPins: ReturnType<typeof createChatPins>;
  moderation: ReturnType<typeof createModeration>;
  /** Says it in chat as the sender named, with that sender's limit. */
  replyInChat: (from: { id: string; name: string }, text: string, replyTo: string | null, typed: string | undefined, rehearsing: boolean) => Promise<void>;
  overlayLayout: ReturnType<typeof createOverlay>;
  streamStatus: ReturnType<typeof createStreamStatus>;
  followerCheck: ReturnType<typeof createFollowerCheck>;
  commands: ReturnType<typeof createCommands>;
  commandWords: ReturnType<typeof createCommandWords>;
  sounds: ReturnType<typeof createSounds>;
  alerts: ReturnType<typeof createAlerts>;
  wheels: ReturnType<typeof createWheels>;
  regulars: ReturnType<typeof createRegulars>;
  /** The channel's own rewards, made further down. */
  rewards: () => ReturnType<typeof createRewards>;
  donationCurrency: () => string;
}

/** Decision records 60 and 68: viewer points (S-50, D-09), games (S-51) and giveaways (S-62, S-63), which know of each other. */
export function assembleViewerGames({ deps, settings, clock, logger, bus, actions, steps, cleanups }: Shared, needs: ViewerGamesNeeds) {
  const { files, twitch, helix, broadcasterId, rehearsal, activity, engine, scheduler, chat, chatPins, moderation, replyInChat } = needs;
  const { overlayLayout, streamStatus, followerCheck, commands, commandWords, sounds, alerts, wheels, regulars, donationCurrency } = needs;
  // Viewer points (S-50, D-09) and games (S-51): balances by Twitch user id, earned while live; only on this PC.
  const pointsStream = (): number | null => {
    const last = settings.get(streamStatusArea).last;
    return streamStatus.state().state === "live" && last !== null && last.channel === broadcasterId() ? last.since : null;
  };
  const pointsStreamer = (): { id: string; login: string; displayName: string } | null => {
    const b = twitch.state().broadcaster;
    return b.status === "signed-in" && b.account ? { id: b.account.userId, login: b.account.login, displayName: b.account.displayName } : null;
  };
  const points = createPoints({
    settings,
    logger,
    clock,
    channel: broadcasterId,
    watchChannel: (listener) => twitch.subscribe(() => listener()),
    streamer: pointsStreamer,
    stream: pointsStream,
    // The read of the list that watch time is counted from too (PERF-06).
    chatters: () => moderation.chattersToCount(),
    // Always a real viewer's: the pretend audience's commands and prices are left out before anything is said.
    say: (text, replyTo, typed) => replyInChat({ id: "viewer-points", name: "Viewer points" }, text, replyTo, typed, false),
    money: donationCurrency,
    followerCheck,
    activity,
    imported: () => {
      const last = settings.get(settingsImportArea).last;
      return last && !last.undone && last.source === "firebot" && last.points ? { at: last.at, channel: last.channel ?? null, ...last.points } : null;
    },
    pricedIn: (currency) =>
      commands
        .listCommands()
        .filter((c) => c.price?.currency === currency)
        .map((c) => `!${c.name}`),
    gamesIn: (currency) => games.usingCurrency(currency),
    words: commandWords,
    // !give, !addpoints, !setpoints and !duel reach anyone on Twitch, by id (PTS5-5, PTS5-11).
    lookup: async (login) => {
      const { body } = await helix.request<{ data?: { id?: unknown; login?: unknown; display_name?: unknown }[] } | null>("broadcaster", {
        path: "users",
        query: { login },
      });
      const user = body?.data?.[0];
      if (!user || typeof user.id !== "string") return null;
      const found = typeof user.login === "string" && user.login ? user.login : login;
      return { id: user.id, login: found, name: typeof user.display_name === "string" && user.display_name ? user.display_name : found };
    },
    // ShowSteward's own bot account earns nothing (PTS5-10).
    botAccount: () => {
      const bot = twitch.state().bot;
      return bot.status === "signed-in" ? (bot.account?.userId ?? null) : null;
    },
  });
  // S-10: the Big heist alerts' "Only for"; with none switched on, the amount a new one starts at, so rules on the event still run.
  const bigHeistOnlyFor = (): number => alerts.bigHeistOnlyFor() ?? ALERT_TYPES.find((t) => t.key === "big-heist")?.onlyFor?.start ?? 5_000;
  const games = createGames({
    settings,
    points,
    bus,
    logger,
    clock,
    // A heist's bets kept from another channel's balances go back once that channel is signed in again.
    watchChannel: (listener) => twitch.subscribe(() => listener()),
    stream: pointsStream,
    say: (text, replyTo, typed, pretend) => replyInChat({ id: "games", name: "Games" }, text, replyTo, typed, pretend),
    bigHeistOnlyFor,
    // O-28 "Show the result for": the longest of the Heist card widgets'.
    heistResultSeconds: () => {
      let most: number | null = null;
      for (const layout of overlayLayout.saved().layouts)
        for (const w of layout.widgets) {
          const seconds = w.type === HEIST_CARD_WIDGET ? w.props.resultSeconds : undefined;
          if (typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0) most = Math.max(most ?? 0, Math.min(seconds, 120));
        }
      return most;
    },
    flush: () => points.flush(),
    words: commandWords,
    followerCheck,
    // Decision 68: the Coins raffle never runs while a giveaway is open; the channel and bots never join; a rehearsal's is pretend.
    giveawayOpen: () => giveaways.isOpen(),
    neverJoins: (who) => giveaways.neverEnters(who),
    rehearsing: () => rehearsal.active(),
    note: (line) => activity.noteGiveaway(line),
    ...deps.chanceForTests,
  });
  // A priced command none of whose plays was seen gives the price back, and Activity says so (PTS5-4, lesson 146).
  actions.register(
    createPointsTakeAction(points, {
      async plays(runId) {
        const report = await engine.whenDone(runId);
        // A command's animation plays after its rule is over: the rule doesn't wait for it.
        return runPlays(await scheduler.runPlayed(runId), report?.status ?? null);
      },
      refund: (paid) => games.refundPrice(paid),
      refunded({ who, amount, currency, command, when }) {
        const sum = `${amount.toLocaleString("en-GB")} ${points.currency(currency)?.name ?? "points"}`;
        activity.notePoints({
          words: [[who.name], when === "now" ? ` got ${sum} back` : ` gets ${sum} back once the channel they paid on is signed in again`],
          detail: `${command} didn't play on stream`,
          person: { id: who.id, login: who.login, name: who.name },
        });
      },
    }),
  );
  // Decision 68: giveaways (S-62, S-63, D-55 to D-57, O-32, O-33). Entries by command, reward or a word anywhere; the
  // draw is made here with node:crypto's randomInt; the reward waits in Twitch's queue and is refunded when it doesn't count.
  /** Asks Twitch one list about one viewer; null when it couldn't say. */
  const askAboutViewer = async <T>(path: string, query: Record<string, string>, feature: "alerts" | "vips"): Promise<T[] | null> => {
    try {
      const { body } = await helix.request<{ data?: T[] } | null>("broadcaster", { path, query, feature, background: true });
      return Array.isArray(body?.data) ? body.data : null;
    } catch (err) {
      logger.debug("a giveaway's question about a viewer went unanswered", { path, error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  };
  const timeOfTwitch = (value: unknown): number | null => {
    const t = typeof value === "string" ? Date.parse(value) : NaN;
    return Number.isFinite(t) ? t : null;
  };
  /** Every layout's Giveaway card widgets. */
  const giveawayCards = () => overlayLayout.saved().layouts.map((l) => l.widgets.filter((w) => w.type === GIVEAWAY_CARD_WIDGET));
  const giveaways = createGiveaways({
    closeMinuteMs: () => (deps.limits ?? usualLimits)("giveawayMinuteMs", 60_000),
    settings,
    bus,
    clock,
    logger,
    draw: deps.chanceForTests?.draw,
    streamer: () => {
      const b = twitch.state().broadcaster;
      return b.status === "signed-in" && b.account ? { id: b.account.userId, login: b.account.login, name: b.account.displayName } : null;
    },
    bot: () => {
      const b = twitch.state().bot;
      return b.status === "signed-in" && b.account ? { id: b.account.userId, login: b.account.login } : null;
    },
    live: () => streamStatus.state().state === "live",
    rehearsing: () => rehearsal.active(),
    // Always a real one's: a pretend giveaway says nothing (D-55).
    say: (text, replyTo, typed) => replyInChat({ id: "giveaways", name: "Giveaways" }, text, replyTo, typed, false),
    // S-63 "Say it as an announcement": Twitch's coloured announcement; false sends it as a plain line.
    announce: async (text, colour) => (await moderation.moderate({ action: "announce", message: text.slice(0, 500), colour }, { background: true })).ok,
    // S-63 "Pin a message while entries are open": sent from the streamer's account, then pinned.
    pin: async (text) => {
      const sent = await chat.send({ text, kind: "automatic", as: "streamer" });
      const id = sent.ok ? sent.messageIds[0] : undefined;
      if (!id) return null;
      const pinned = await chatPins.pin(id, { by: "rule", rule: "Giveaways", fallback: { user: null, text } });
      return pinned.ok ? id : null;
    },
    unpin: async (messageId) => {
      if (chatPins.state().pinned?.entry.messageIds.includes(messageId)) await chatPins.unpin();
    },
    twitch: {
      followedAt: async (userId) => {
        const me = broadcasterId();
        if (!me) return undefined;
        const follows = await askAboutViewer<{ followed_at?: unknown }>("channels/followers", { broadcaster_id: me, user_id: userId }, "alerts");
        if (follows === null) return undefined;
        return follows.length === 0 ? null : (timeOfTwitch(follows[0]?.followed_at) ?? undefined);
      },
      createdAt: async (userId) => {
        const users = await askAboutViewer<{ created_at?: unknown }>("users", { id: userId }, "alerts");
        return timeOfTwitch(users?.[0]?.created_at) ?? undefined;
      },
      roles: async (userId) => {
        const me = broadcasterId();
        if (!me) return undefined;
        const [mods, vips] = await Promise.all([
          askAboutViewer<unknown>("moderation/moderators", { broadcaster_id: me, user_id: userId }, "vips"),
          askAboutViewer<unknown>("channels/vips", { broadcaster_id: me, user_id: userId }, "vips"),
        ]);
        return mods === null || vips === null ? undefined : { mod: mods.length > 0, vip: vips.length > 0 };
      },
      chatters: async () => {
        const answer = await moderation.chatters();
        return answer.ok ? answer.chatters.map((c) => ({ id: c.id, login: c.login, name: c.displayName || c.login })) : null;
      },
      canHaveRewards: () => {
        const b = twitch.state().broadcaster;
        if (b.status !== "signed-in") return null;
        const type = b.broadcasterType ?? null;
        return type === null ? null : type === "affiliate" || type === "partner";
      },
    },
    // The reward is made like a sound's (decision 66): ShowSteward's own, its redemptions waiting in Twitch's queue.
    rewards: {
      make: async ({ title, cost, paused }) =>
        (
          await needs.rewards().handlers["rewards.save"]({
            reward: {
              title,
              cost,
              prompt: "",
              colour: "#9147FF",
              userInput: false,
              enabled: true,
              paused,
              cooldownSeconds: null,
              maxPerStream: null,
              maxPerUserPerStream: null,
              skipQueue: false,
            },
          })
        ).id,
      change: async (id, change) => {
        const page = await needs.rewards().handlers["rewards.list"]({});
        const was = page.status === "ready" ? page.rewards.find((r) => r.id === id) : undefined;
        if (!was)
          throw new Error(
            page.status === "ready"
              ? "Twitch no longer has this giveaway's reward. Switch the reward off and on to make it again."
              : (page.message ?? "Twitch couldn't be asked just now."),
          );
        await needs.rewards().handlers["rewards.save"]({
          id,
          reward: {
            title: change.title ?? was.title,
            cost: change.cost ?? was.cost,
            prompt: was.prompt,
            colour: was.colour,
            userInput: was.userInput,
            enabled: was.enabled,
            paused: change.paused ?? was.paused,
            cooldownSeconds: was.cooldownSeconds,
            maxPerStream: was.maxPerStream,
            maxPerUserPerStream: was.maxPerUserPerStream,
            skipQueue: false,
          },
        });
      },
      remove: async (id) => {
        await needs.rewards().handlers["rewards.remove"]({ id });
      },
      resolve: async (rewardId, ids, status) => needs.rewards().handlers["rewards.resolve"]({ rewardId, ids: [...ids], status }),
      waiting: async (rewardId) => {
        const page = await needs.rewards().handlers["rewards.requests"]({});
        if (page.unavailable !== null) return null;
        return page.requests
          .filter((r) => r.rewardId === rewardId)
          .map((r) => ({ redemptionId: r.id, user: { id: r.user.id, login: r.user.login, name: r.user.name || r.user.login } }));
      },
    },
    points: {
      on: () => points.on(),
      currency: (id) => points.currency(id),
      currencies: () => points.state().currencies.map((c) => ({ id: c.id, name: c.name })),
      take: (who, currency, amount) => points.take(who, currency, amount),
      give: (who, currency, amount) => points.give(who, currency, amount),
      bookOwner: () => points.bookOwner(),
      // Kept with the heist's bets, and given back with them once their channel is signed in.
      giveBackLater: (run, owed) =>
        games.giveBackLater(
          owed.map(({ user, currency, amount, channel }) => ({
            game: "giveaway" as const,
            id: run,
            userId: user.id,
            login: user.login,
            name: user.name,
            currency,
            amount,
            at: clock.now().getTime(),
            channel,
          })),
        ),
      flush: () => points.flush(),
    },
    words: commandWords,
    soundNamed: (name) => sounds.state().sounds.some((s) => s.sound.on && s.sound.name.toLowerCase() === name.toLowerCase()),
    // S-63 "Watched at least": this stream's minutes from ShowSteward's own watch time (Viewers).
    watchMinutes: (userId) => regulars.person(userId).person?.streamMinutes ?? null,
    rolesOf: (userId) => regulars.rolesOf(userId),
    roleName: (id) => regulars.roleName(id),
    raffleRunning: () => games.raffleRunning(),
    // O-33: names on the wheel only when the layout on air has a Wheel.
    wheelOnAir: () => {
      const saved = overlayLayout.saved();
      const id = overlayLayout.onAirLayout() ?? saved.defaultLayout;
      return saved.layouts.find((l) => l.id === id)?.widgets.some((w) => w.type === WHEEL_WIDGET) ?? false;
    },
    spinNames: (spin) => wheels.spinNames(spin),
    cardLayouts: () => giveawayCards().filter((cards) => cards.length > 0).length,
    // O-32 "How long the winner stays": the longest of the Giveaway cards'.
    cardWinnerSeconds: () => {
      let most: number | null = null;
      for (const cards of giveawayCards())
        for (const w of cards) {
          const seconds = giveawayCardSettings(w.props)?.winnerSeconds;
          if (typeof seconds === "number") most = Math.max(most ?? 0, seconds);
        }
      return most;
    },
    note: (line) => activity.noteGiveaway(line),
    writeFile: (file, text) => files.writeAtomic(file, text),
  });
  registerGiveawayActions(actions, giveaways);
  actions.register(games.raffleAction);

  // [60 points] Bets from a heist that never ended are given back as it starts; a heist under way gives them back as it stops.
  const startPoints = (): (() => Promise<void>) => {
    points.start();
    void games.start();
    return async () => {
      await games.stop();
      await points.stop();
    };
  };
  let giveawayWasOpen = false;
  let giveawayHistoryWas = -1;
  let raffleWasRunning = false;
  /** Viewer points on, and their currencies: S-63's Entering costs Coins reads them. */
  let giveawayPointsWere = "";

  return {
    points,
    games,
    giveaways,
    handlers: { ...createPointsHandlers(points, games), ...createGiveawaysHandlers(giveaways) },
    topics: [partTopic("points.state", points), partTopic("games.state", games), partTopic("giveaways.state", giveaways)],
    /** `changed` draws the overlay again: the Leaderboard, the Heist card and the Giveaway card follow these. */
    async start(changed: () => void): Promise<void> {
      cleanups.push(
        points.subscribe((state) => {
          // Decision 68: points switched on or off, or a currency added or renamed, changes what a giveaway's price offers.
          const now = JSON.stringify([state.on, state.currencies.map((c) => [c.id, c.name])]);
          if (now !== giveawayPointsWere) {
            giveawayPointsWere = now;
            giveaways.refresh();
          }
        }),
        // The Leaderboard's board and the Heist card's heist.
        points.onBoard(changed),
        games.onCard(changed),
        bus.subscribe((event, meta) => points.heard(event, meta), {
          types: [
            "chat.message",
            "chat.command",
            "twitch.follow",
            "twitch.sub",
            "twitch.resub",
            "twitch.gift.single",
            "twitch.gift.batch",
            "twitch.cheer",
            "twitch.power_up",
            "twitch.raid",
            ...DONATED_EVENTS,
          ],
        }),
        bus.subscribe((event, meta) => games.heard(event, meta), { types: ["chat.command"] }),
      );
      await steps.start("Viewer points", () => void cleanups.push(startPoints()));
      cleanups.push(
        // Decision 68: giveaways. Each tells the other when it starts or ends, as a raffle and a giveaway never run together.
        giveaways.subscribe((state) => {
          // S-46's "Won a giveaway" counts History's winners.
          if (state.historyCount !== giveawayHistoryWas) {
            if (giveawayHistoryWas !== -1) regulars.winnersChanged();
            giveawayHistoryWas = state.historyCount;
          }
          const open = giveaways.isOpen();
          if (open !== giveawayWasOpen) {
            giveawayWasOpen = open;
            games.refresh();
          }
        }),
        games.subscribe(() => {
          const running = games.raffleRunning();
          if (running !== raffleWasRunning) {
            raffleWasRunning = running;
            giveaways.refresh();
          }
        }),
        // A rehearsal lets a raffle start offline (S-51): the games state says so as it starts and ends (lesson 56).
        rehearsal.subscribe(() => games.refresh()),
        // The Giveaway card's giveaway, and names on the wheel.
        giveaways.onCard(changed),
        bus.subscribe((event, meta) => giveaways.heard(event, meta), { types: ["chat.message", "chat.command", "twitch.reward.redeemed"] }),
        // Its stop keeps the one that is open, and pauses its reward.
        () => giveaways.stop(),
      );
    },
    /**
     * Decision 68: a giveaway open when ShowSteward closed opens again with its entries. Once Twitch is signed in and chat is
     * there: one that was being drawn says who won, and its reward is opened again.
     */
    startGiveaways: () =>
      steps.start("Giveaways", () => {
        // Not waited for: Twitch is asked who redeemed meanwhile.
        void giveaways.start().catch((err: unknown) => logger.warn("giveaways didn't start well", { error: err instanceof Error ? err.message : String(err) }));
      }),
  };
}
