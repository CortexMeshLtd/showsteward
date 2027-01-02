/**
 * What each thing that happens says in the dashboard's Activity list (D-19, D-28, D-31, X-18), in
 * the mock-ups' words: "alexplays gifted 5 Tier 1 subs", "!hype · tin_can_tom", "Rookwood redeemed
 * Hydrate! · 300 points", "Stream started". Pure: an event (or a rule run, a skipped reading, a
 * recording line) in, an entry out, or null for what Activity leaves out (chat lines, a gifted sub's
 * own sub event, hype train progress, OBS scene changes...).
 */
import {
  ACTIVITY_LIMITS,
  CAUGHT_WHAT,
  CATCH_UP_EVENT,
  POINTS_EVENTS,
  SHOW_EVENTS,
  TWITCH_POWER_UP_WORDS,
  SUPPORTER_EVENTS,
  WHEEL_LANDED_EVENT,
  donationServiceName,
  catchUpSummary,
  type TwitchPowerUp,
  donorDid,
  donorPayment,
  supportEvery,
  wishlistGift,
  wishlistLine,
  wishlistOnStream,
  type ActivityEntry,
  type ActivityGroup,
  type ActivityIcon,
  type ActivityOffer,
  type ActivityTone,
  type ActivityWord,
  type CatchUpPayload,
  type ChatCaught,
  type DonationKind,
  type ObsRecordingActivity,
  type ReadAloudActivity,
  type StreamEvent,
} from "@showsteward/protocol";
import { formatMoney, payloadOf, type EngineActivity, type RunReport } from "../engine/index.js";
import type { MusicSourceNote } from "./activity.js";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A viewer's name as shown: their display name, else their login; null when there is none (anonymous). */
export function nameOf(user: unknown): string | null {
  if (!isObj(user)) return null;
  return str(user.displayName) || str(user.login) || null;
}

const clip = (text: string, max: number = ACTIVITY_LIMITS.maxWordLength): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
/** What a viewer wrote, quoted and shortened for one line: ' · "for the nether fund"'. Empty for nothing. */
const quoted = (text: string, max = 120): string => {
  const one = text.replace(/\s+/g, " ").trim();
  return one ? ` · "${clip(one, max)}"` : "";
};
const plural = (n: number, one: string, many: string): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

/** Builds the words: a string is plain, `[text]` is bold. Empty pieces are dropped; at most ACTIVITY_LIMITS.maxWords. */
export function words(...parts: (string | [string] | null | undefined | false)[]): ActivityWord[] {
  const out: ActivityWord[] = [];
  for (const part of parts) {
    if (!part) continue;
    const bold = Array.isArray(part);
    const text = clip(bold ? part[0] : part);
    if (!text) continue;
    const last = out[out.length - 1];
    // Two plain pieces in a row join, so long lines still fit the limit.
    if (last && !last.bold && !bold) last.text = clip(last.text + text);
    else out.push({ text, bold });
  }
  if (out.length > ACTIVITY_LIMITS.maxWords) {
    const rest = out.splice(ACTIVITY_LIMITS.maxWords - 1);
    out.push({ text: clip(rest.map((w) => w.text).join("")), bold: false });
  }
  return out.length > 0 ? out : [{ text: "Something happened", bold: false }];
}

interface Look {
  group: ActivityGroup;
  icon: ActivityIcon;
  tone: ActivityTone | null;
  words: ActivityWord[];
  forMods?: ActivityWord[];
  offer?: ActivityOffer | null;
}

const look = (group: ActivityGroup, icon: ActivityIcon, tone: ActivityTone | null, w: ActivityWord[]): Look => ({ group, icon, tone, words: w });
const alert = (icon: ActivityIcon, w: ActivityWord[]): Look => look("alerts", icon, "alert", w);
const tierWords = (tier: unknown): string => {
  const n = num(tier);
  return n !== null && n > 1 ? ` at Tier ${n}` : "";
};

/** What an event says, or null when Activity leaves it out. */
export function describeEvent(event: StreamEvent, deps: { ruleName?: (id: string) => string | null } = {}): Look | null {
  const payment = donorPayment(event);
  if (payment) {
    const { value, currency } = payment.amount;
    return look(
      "alerts",
      DONOR_ICONS[payment.kind],
      "don",
      words([payment.donorName], ` ${donorDid(payment, formatMoney(value, currency))}`, quoted(payment.message)),
    );
  }
  const gift = wishlistGift(event);
  if (gift) {
    const money = gift.amount ? formatMoney(gift.amount.value, gift.amount.currency) : "";
    const { who, did } = wishlistLine(gift, money);
    // What a gift cost and its message are for the streamer alone (decision 110): a moderator has what viewers see.
    const seen = wishlistOnStream(gift, money);
    return { ...look("alerts", DONOR_ICONS[gift.kind], "don", words([who], ` ${did}`, quoted(gift.message))), forMods: words([seen.who], ` ${seen.did}`) };
  }
  const supporter = describeSupporter(event);
  if (supporter) return supporter;
  const p = payloadOf(event);
  const who = nameOf(p.user);
  const name = (fallback: string): [string] => [who ?? fallback];
  switch (event.type) {
    case "twitch.follow":
      return alert("heart", words(name("Someone"), " followed"));
    case "twitch.sub":
      // A gifted sub: the gift itself (twitch.gift.*) is listed instead.
      if (p.isGift === true) return null;
      return alert("star", words(name("Someone"), " subscribed", tierWords(p.tier)));
    case "twitch.resub":
      return alert("star", words(name("Someone"), " resubscribed · ", plural(num(p.months) ?? 1, "month", "months"), quoted(str(p.message))));
    case "twitch.gift.single":
      return alert("gift", words(name("Anonymous"), " gifted a sub to ", [nameOf(p.recipient) ?? "someone"]));
    case "twitch.gift.batch": {
      const n = num(p.count) ?? 1;
      return alert("gift", words(name("Anonymous"), ` gifted ${plural(n, `Tier ${num(p.tier) ?? 1} sub`, `Tier ${num(p.tier) ?? 1} subs`)}`));
    }
    case "twitch.cheer":
      return alert("zap", words(name("Anonymous"), ` cheered ${plural(num(p.bits) ?? 0, "bit", "bits")}`, quoted(str(p.message))));
    case "twitch.raid":
      return alert("send", words(name("A channel"), ` raided with ${plural(num(p.viewers) ?? 0, "viewer", "viewers")}`));
    case "twitch.raid.outgoing":
      return look("other", "send", null, words("You raided ", name("a channel"), ` with ${plural(num(p.viewers) ?? 0, "viewer", "viewers")}`));
    case "twitch.reward.redeemed": {
      const reward = isObj(p.reward) ? p.reward : {};
      const cost = num(reward.cost);
      return look(
        "other",
        "award",
        null,
        words(
          name("Someone"),
          " redeemed ",
          [str(reward.title) || "a reward"],
          cost === null ? "" : ` · ${plural(cost, "point", "points")}`,
          quoted(str(p.input)),
        ),
      );
    }
    // Twitch's own rewards and Power-ups (gap fixes 2026-12-22).
    case "twitch.reward.builtin": {
      const reward = isObj(p.reward) ? p.reward : {};
      const cost = num(reward.cost);
      const emote = isObj(p.emote) ? str(p.emote.name) : null;
      return look(
        "other",
        "award",
        null,
        words(
          name("Someone"),
          " used ",
          [str(reward.title) || "one of Twitch's rewards"],
          emote ? ` · ${emote}` : "",
          cost === null ? "" : ` · ${plural(cost, "point", "points")}`,
          quoted(str(p.input)),
        ),
      );
    }
    case "twitch.power_up": {
      const kind = typeof p.kind === "string" ? TWITCH_POWER_UP_WORDS[p.kind as TwitchPowerUp] : undefined;
      const emote = isObj(p.emote) ? str(p.emote.name) : null;
      return alert(
        "zap",
        words(
          name("Anonymous"),
          ` used ${kind ?? "a Power-up"}`,
          emote ? ` on ${emote}` : "",
          ` · ${plural(num(p.bits) ?? 0, "bit", "bits")}`,
          quoted(str(p.message)),
        ),
      );
    }
    case "twitch.hype_train.begin":
      return alert("bolt", words(["Hype Train"], " started", p.shared === true ? " · shared with other channels" : ""));
    case "twitch.hype_train.end":
      return alert("bolt", words(["Hype Train"], ` ended at level ${num(p.level) ?? 1}`, p.record === true ? " · a new record" : ""));
    case "twitch.watch_streak":
      return alert("eye", words(name("Someone"), ` shared a watch streak of ${plural(num(p.streak) ?? 1, "stream", "streams")}`));
    case "twitch.sub.upgraded":
      return alert("star", words(name("Someone"), p.kind === "prime" ? " upgraded from Prime" : " upgraded their gifted sub", tierWords(p.tier)));
    case "twitch.pay_it_forward": {
      const to = nameOf(p.recipient);
      return alert("gift", words(name("Someone"), " paid a gifted sub forward", to ? " to " : "", to ? [to] : ""));
    }
    case "twitch.bits_badge":
      return alert("zap", words(name("Someone"), ` reached the ${(num(p.badge) ?? 0).toLocaleString("en-GB")} bits badge`));
    case "twitch.mod_anniversary":
      return alert("shield", words(name("Someone"), ` has been a mod for ${plural(num(p.months) ?? 1, "month", "months")}`));
    case "twitch.shoutout.received":
      return alert("megaphone", words(name("A channel"), ` shouted you out to ${plural(num(p.viewers) ?? 0, "viewer", "viewers")}`));
    case "twitch.ban": {
      const by = nameOf(p.moderator);
      const minutes = num(p.durationSeconds);
      const what = p.permanent === true ? " was banned" : ` was timed out${minutes === null ? "" : ` for ${durationWords(minutes)}`}`;
      return look("mod", p.permanent === true ? "ban" : "shield", null, words(name("Someone"), what, by ? " by " : "", by ? [by] : "", quoted(str(p.reason))));
    }
    case "chat.message.deleted":
      return look("mod", "shield", null, words("A message from ", name("someone"), " was deleted"));
    case "chat.cleared":
      return look("mod", "shield", null, words("Chat was cleared"));
    case "chat.user.cleared":
      return look("mod", "shield", null, words(name("Someone"), "'s messages were removed"));
    case "twitch.ad_break.started": {
      const seconds = num(p.durationSeconds) ?? 0;
      return look("system", "megaphone", null, words(`Ad break started · ${durationWords(seconds)}`, p.automatic === true ? ", scheduled by Twitch" : ""));
    }
    case "twitch.channel.updated": {
      const by = typeof p.changedByRule === "string" && p.changedByRule ? deps.ruleName?.(p.changedByRule) : null;
      const category = isObj(p.category) ? str(p.category.name) : "";
      const title = str(p.title);
      const parts: (string | [string])[] = [];
      if (p.categoryChanged === true && category === "") {
        if (p.titleChanged === true) parts.push("Title changed to ", [clip(title, 140)], ", and the category taken off");
        else parts.push("Category taken off");
      } else if (p.titleChanged === true && p.categoryChanged === true) parts.push("Title and category changed: ", [clip(title, 140)], " · ", [category]);
      else if (p.titleChanged === true) parts.push("Title changed to ", [clip(title, 140)]);
      else if (p.categoryChanged === true) parts.push("Category changed to ", [category]);
      else return null;
      return look("system", "edit", null, words(...parts, by ? ` · by the rule "${by}"` : ""));
    }
    case "twitch.goal.begin":
      return look(
        "other",
        "flag",
        null,
        words("Twitch goal started: ", [str(p.description) || "a goal"], ` · ${num(p.current) ?? 0} of ${num(p.target) ?? 0}`),
      );
    case "twitch.goal.end":
      return look(
        "other",
        "flag",
        null,
        words(
          "Twitch goal ",
          p.achieved === true ? "reached: " : "ended: ",
          [str(p.description) || "a goal"],
          ` · ${num(p.current) ?? 0} of ${num(p.target) ?? 0}`,
        ),
      );
    case "stream.started":
      // Found already running: nothing started just now.
      if (p.late === true) return null;
      return look("system", "play", null, words("Stream started"));
    case "stream.ended":
      return look("system", "stop", null, words("Stream ended"));
    case CATCH_UP_EVENT: {
      const kinds = Array.isArray(p.kinds) ? (p.kinds as CatchUpPayload["kinds"]) : [];
      return alert("history", words(["Catch-up"], kinds.length > 0 ? ` · ${catchUpSummary(kinds, "window")}` : ""));
    }
    case "obs.connected":
      return look("system", "obs", null, words("Connected to OBS", str(p.obsVersion) ? ` ${str(p.obsVersion)}` : ""));
    case "obs.disconnected":
      return look("system", "obs", "err", words("Lost the connection to OBS"));
    case WHEEL_LANDED_EVENT: {
      // S-44: "tin_can_tom spun Forfeits: No armour".
      const wheel = isObj(p.wheel) ? str(p.wheel.name) : "";
      // Decision record 64: a mod spun it from the mod view.
      const mod = isObj(p.mod) ? str(p.mod.name) : "";
      const by: string | [string] = mod ? [mod] : p.via === "you" ? "You" : who ? [who] : "A rule";
      const unseen = p.shown === false ? ` · Viewers didn't see it${str(p.why) ? `: ${str(p.why)}` : ""}` : "";
      return look("other", "repeat", unseen ? "warn" : null, words(by, ` spun ${wheel || "a wheel"}: `, [str(p.result)], unseen));
    }
    // Decision record 60 (S-09-wins): the two big wins, as alerts.
    case POINTS_EVENTS.slotsJackpot: {
      const currency = str(p.currency) || "Coins";
      return alert(
        "dice",
        words(
          name("Someone"),
          " hit the slots jackpot: ",
          [`${(num(p.won) ?? 0).toLocaleString("en-GB")} ${currency}`],
          ` on a bet of ${(num(p.bet) ?? 0).toLocaleString("en-GB")}`,
        ),
      );
    }
    case POINTS_EVENTS.bigHeist: {
      const currency = str(p.currency) || "Coins";
      const crew = num(p.crew) ?? 0;
      return alert(
        "users",
        words(
          name("Someone"),
          "'s heist took home ",
          [`${(num(p.won) ?? 0).toLocaleString("en-GB")} ${currency}`],
          ` · ${crew.toLocaleString("en-GB")} got away`,
        ),
      );
    }
    // Decision record 55: the running order writes its own lines ("The show "Friday" started from the dashboard."),
    // with who pressed what; its events for rules add nothing to them.
    case SHOW_EVENTS.started:
    case SHOW_EVENTS.partStarted:
    case SHOW_EVENTS.ended:
      return null;
    default:
      return null;
  }
}

/** The alerts' own icons (S-09). */
const DONOR_ICONS: Readonly<Record<DonationKind, ActivityIcon>> = {
  donation: "dollar",
  membership: "star",
  "shop-order": "package",
  commission: "edit",
  "chat-gift": "gift",
  "wishlist-gift": "gift",
  "wishlist-chip-in": "gift",
  "wishlist-funded": "gift",
};

/** Decision record 65: what a supporter did that plays no alert. A membership that changed or ended, or a gift draw on Fourthwall. */
export function describeSupporter(event: StreamEvent): Look | null {
  const p = payloadOf(event);
  const service = donationServiceName(str(p.provider));
  const who: [string] = [str(p.donorName) || "Someone"];
  const tier = str(p.tier);
  const item = str(p.item);
  const count = num(p.count) ?? 0;
  const gifts = item ? `${count.toLocaleString("en-GB")} × ${item}` : plural(count, "gift", "gifts");
  switch (event.type) {
    case SUPPORTER_EVENTS.changed: {
      const amount = isObj(p.amount) ? formatMoney(num(p.amount.value) ?? 0, str(p.amount.currency)) : "";
      const how = p.change === "up" ? " moved up" : p.change === "down" ? " moved down" : " changed their membership";
      return look("other", "star", null, words(who, how, tier ? ` to ${tier}` : "", ` on ${service}`, amount ? ` · ${amount}` : ""));
    }
    case SUPPORTER_EVENTS.ended: {
      const every = supportEvery(tier);
      if (every) return look("other", "star", null, words(who, ` stopped their ${every} support on ${service}`));
      return look(
        "other",
        "star",
        null,
        words(who, p.why === "expired" ? "'s membership ended" : " cancelled their membership", tier ? ` (${tier})` : "", ` on ${service}`),
      );
    }
    case SUPPORTER_EVENTS.drawStarted:
      return look("other", "gift", null, words(`A draw for ${gifts} started on ${service}`));
    case SUPPORTER_EVENTS.drawEnded: {
      const winners = str(p.winnersText);
      return look(
        "other",
        "gift",
        null,
        words(`The draw for ${gifts} ended on ${service}`, winners ? " · won by " : " · nobody won", winners ? [winners] : ""),
      );
    }
    default:
      return null;
  }
}

/** The same line for an event that was only listed (decision record 51): no alert played, and this says so. */
export const listedOnly = (l: Look): Look => {
  const only = (line: ActivityWord[]): ActivityWord[] => words(...line.map((w): string | [string] => (w.bold ? [w.text] : w.text)), " · Listed only");
  return { ...l, words: only(l.words), ...(l.forMods ? { forMods: only(l.forMods) } : {}) };
};

/** "10 minutes", "90 seconds", "1 hour 30 minutes". */
export function durationWords(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 120 && s % 60 !== 0) return plural(s, "second", "seconds");
  const minutes = Math.round(s / 60);
  if (minutes < 60) return plural(minutes, "minute", "minutes");
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours >= 24 && rest === 0 && hours % 24 === 0) return plural(hours / 24, "day", "days");
  return `${plural(hours, "hour", "hours")}${rest ? ` ${plural(rest, "minute", "minutes")}` : ""}`;
}

/**
 * A rule run: a command ("!hype · tin_can_tom"), a timer ("Timer · Socials reminder"), anything
 * played by hand ("Confetti burst · played by hand"), and a finished run whose steps could not all
 * run (S-17: "a step that can't run says why in the test result and in Activity"), and a rule that
 * kept setting itself off ("Scene swap ran 20 times in 10 seconds, so it is off for a minute"). Other runs are
 * left out: the event behind them is listed already.
 */
export function describeRun(
  activity: EngineActivity,
  deps: { actionLabel?: (name: string) => string | null; commandName?: (ruleId: string) => string | null },
): Look | null {
  if (activity.type === "fired") {
    if (activity.eventType === "manual.fired") {
      const where = str(payloadOf(activity.event).from);
      const app = str(payloadOf(activity.event).app);
      const how = app
        ? `from the ${app}`
        : where === "deck"
          ? "from a deck button"
          : where === "hotkey"
            ? "by a hotkey"
            : where === "assistant"
              ? "by an AI assistant"
              : where === "rule"
                ? "by another rule"
                : "played by hand";
      const label = deps.commandName?.(activity.rule.id) ?? activity.rule.name;
      return look("other", activity.rule.kind === "command" ? "command" : "play", null, words([label], ` · ${how}`));
    }
    if (activity.rule.kind === "command" && activity.eventType === "chat.command") {
      const p = payloadOf(activity.event);
      const command = str(p.command);
      const label = command ? `!${command}` : (deps.commandName?.(activity.rule.id) ?? activity.rule.name);
      const who = nameOf(p.user);
      return look("other", "command", null, words([label], who ? ` · ${who}` : ""));
    }
    if (activity.rule.kind === "timer" && activity.eventType === "timer.fired") return look("other", "clock", null, words("Timer · ", activity.rule.name));
    return null;
  }
  if (activity.type === "switched-off") return look("system", "alert", "warn", words([activity.rule.name], ` ${activity.reason}`));
  if (activity.type === "finished") return describeFailures(activity.report, deps.actionLabel) ?? describeHeldBack(activity.report, deps.actionLabel);
  return null;
}

/** A run that ended with steps that failed: the first one's reason, and how many more. */
export function describeFailures(report: RunReport, actionLabel?: (name: string) => string | null): Look | null {
  const [first] = report.failures;
  if (report.status === "cancelled" || !first) return null;
  const step = actionLabel?.(first.action) ?? first.action;
  const more = report.failures.length - 1;
  const reason = first.reason.replace(/\s+/g, " ").trim().replace(/\.$/, "");
  return look(
    "system",
    "alert",
    "err",
    words([report.rule.name], `: "${step}" didn't run: ${reason}`, more > 0 ? ` (and ${plural(more, "more step", "more steps")})` : ""),
  );
}

/** A run with steps the panic button kept from being done (decision 69): the first one, why, and how many more. */
function describeHeldBack(report: RunReport, actionLabel?: (name: string) => string | null): Look | null {
  const [first, ...more] = report.steps.filter((step) => step.heldBack);
  if (report.status === "cancelled" || !first?.action) return null;
  const step = actionLabel?.(first.action) ?? first.action;
  return look(
    "system",
    "alert",
    "warn",
    words(
      [report.rule.name],
      `: "${step}" wasn't done. ${first.note ?? ""}`,
      more.length > 0 ? ` (And ${plural(more.length, "more step", "more steps")}.)` : "",
    ),
  );
}

/** X-18 "What Activity shows": "Didn't read !tts from alexplays: no voices", with a way to the Read aloud page. */
export function describeReading(line: ReadAloudActivity): Look {
  return { ...look("system", "micoff", "warn", words(line.text)), offer: line.reason === "no-voices" || line.reason === "overlay-away" ? "read-aloud" : null };
}

/** D-31 "What Activity shows afterwards": the recording module's line, its bold part first, and its button. */
export function describeRecording(line: ObsRecordingActivity): Look {
  const failed = line.outcome === "failed";
  const icon: ActivityIcon = failed ? "alert" : line.kind === "chapter" ? "list" : line.kind === "replay" ? "history" : "disc";
  const bold = line.kind === "recording" && line.outcome === "done";
  const offer: ActivityOffer | null =
    line.offer === "start" ? "start-recording" : line.offer === "stop" ? "stop-recording" : failed && line.kind === "recording" ? "obs-settings" : null;
  return {
    ...look(
      "system",
      icon,
      failed ? "err" : bold ? "rec" : null,
      words(bold ? [line.title] : line.title, line.detail ? (failed ? `: ${line.detail}` : ` · ${line.detail}`) : ""),
    ),
    offer,
  };
}

/** D-40: "Deleted a link from alexplays and timed them out for 10 minutes". Never what the message said. */
export function describeCaught(caught: ChatCaught): Look {
  const what = CAUGHT_WHAT[caught.filter];
  if (caught.status === "failed")
    return look("mod", "alert", "warn", words(`Twitch did not delete ${what} from `, [caught.name], caught.reason ? `: ${caught.reason}` : ""));
  const { timeoutSeconds } = caught;
  return look(
    "mod",
    "shield",
    null,
    words(`Deleted ${what} from `, [caught.name], timeoutSeconds > 0 && ` and timed them out for ${durationWords(timeoutSeconds)}`),
  );
}

/** Longest folder path in a line; a longer one loses its beginning (lesson 59), so the folder's own name stays. */
const PATH_SHOWN = 80;
const shownPath = (path: string): string => (path.length <= PATH_SHOWN ? path : `…${path.slice(-(PATH_SHOWN - 1))}`);

/** D-01: "Plex server "Attic" went offline. Its tracks were skipped." with Fix, and "Plex server "Attic" is back." */
export function describeMusicSource(note: Pick<MusicSourceNote, "kind" | "name" | "change">): Look {
  const what = note.kind === "plex" ? `Plex server "${note.name}"` : `Music folder "${shownPath(note.name)}"`;
  if (note.change !== "away") return look("system", "disc", null, words(what, " is back."));
  const went = note.kind === "plex" ? " went offline." : " can't be reached.";
  return { ...look("system", "alert", "err", words(what, went, " Its tracks were skipped.")), offer: note.kind === "plex" ? "plex" : "music-folder" };
}

export function describeFlood(): Look {
  return { ...look("mod", "alert", "warn", words("Too many messages at once for the chat filters to delete them all")), offer: "shield-mode" };
}

/** Turns a look into an entry. */
export function entryOf(id: string, at: number, test: boolean, eventId: string | null, l: Look): ActivityEntry {
  return {
    id: clip(id, 80),
    at: Math.max(0, Math.round(at)),
    group: l.group,
    icon: l.icon,
    tone: l.tone,
    words: l.words,
    ...(l.forMods ? { forMods: l.forMods } : {}),
    test,
    eventId,
    offer: l.offer ?? null,
  };
}
