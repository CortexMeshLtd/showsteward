/**
 * A counter's own chat command (decision 36, S-28 "Change it from chat"), and "Start each stream at".
 *
 * One command with four forms, for a counter whose command is "deaths":
 *
 *   !deaths        replies with the count                      (who can ask)
 *   !deaths +      adds one step; "+3" or "+ 3" adds 3          (who can change it)
 *   !deaths -      takes one step away; "-3" takes 3 away
 *   !deaths 20     sets it to 20
 *
 * Anything else after the command is read as asking. Someone who may not change it is ignored,
 * with no reply (S-28). The streamer always may. A change from chat waits `waitSeconds` after the
 * counter's last change of any kind, so two mods typing "+" for the same death count it once; the
 * window, hotkeys and deck buttons never wait. Asking is answered at most once per `waitSeconds`
 * since the counter's last reply, whoever asks, so viewers cannot fill the chat with it. After a change, and when asked, the reply is sent
 * with {count} (the count now), {user} (who typed it) and {label} (the text on stream, or the name).
 *
 * It listens to the bus's `chat.command` events, which the engine makes from chat messages, so
 * ShowSteward's own messages never run it. Test events change nothing (tests never change a real
 * count). `stream.started` for a new stream puts every counter with "Start each stream at" to that
 * number, also when ShowSteward was opened after going live.
 */
import type { StreamEvent } from "@showsteward/protocol";
import { payloadOf, personOf, renderTemplate, streamStartOf, type DeliveryMeta, type EventBus, type EventPerson, type FollowerCheck } from "../engine/index.js";
import { steadyNow, type Clock, type Logger } from "../ports/index.js";
import type { Counters } from "./counters.js";
import { COUNTER_LIMITS, type Counter, type CounterChatSettings } from "./definitions.js";

export interface CounterChatDeps {
  counters: Counters;
  bus: Pick<EventBus, "subscribe">;
  /**
   * Sends a reply as an automatic message (the bot account if there is one), as a reply to `replyTo`.
   * `rehearsal`: the command came from a rehearsal's pretend audience (D-47), so it never reaches Twitch.
   * `typed`: the streamer's own line, not filled in.
   */
  reply(text: string, replyTo: string | null, rehearsal: boolean, typed: string): Promise<void>;
  /** Whether a viewer follows, for "Followers"; undefined when Twitch cannot say (then they may not). */
  followerCheck?: FollowerCheck;
  clock: Clock;
  logger: Logger;
}

/** What a viewer asked for. */
export type CounterRequest = { kind: "ask" } | { kind: "add" | "subtract"; amount: number | null } | { kind: "set"; value: number };

/**
 * Reads what follows the command: "" asks, "+", "+3", "+ 3" add, "-", "-3" take away, "20" sets.
 * Null for an amount it cannot use ("+lots", "+0", a number over the limits): ignored.
 */
export function readCounterRequest(argsText: string): CounterRequest | null {
  const text = argsText.trim();
  const change = /^([+\-−–])\s*(\S*)$/.exec(text);
  if (change) {
    const kind = change[1] === "+" ? "add" : "subtract";
    const digits = change[2] ?? "";
    if (digits === "") return { kind, amount: null };
    if (!/^\d{1,7}$/.test(digits)) return null;
    const amount = Number(digits);
    return amount >= 1 && amount <= COUNTER_LIMITS.maxAmount ? { kind, amount } : null;
  }
  if (/^\d{1,12}$/.test(text)) {
    const value = Number(text);
    return value <= COUNTER_LIMITS.maxValue ? { kind: "set", value } : null;
  }
  return { kind: "ask" };
}

const BADGE_LEVEL: Readonly<Record<CounterChatSettings["changeBy"], readonly string[]>> = {
  everyone: [],
  followers: ["subscriber", "vip", "moderator", "broadcaster"],
  subscribers: ["subscriber", "vip", "moderator", "broadcaster"],
  vips: ["vip", "moderator", "broadcaster"],
  moderators: ["moderator", "broadcaster"],
};

/** Whether a viewer is at `level` or above: each level includes the ones after it; the streamer always is. */
export async function counterRoleAllows(level: CounterChatSettings["changeBy"], person: EventPerson, followerCheck?: FollowerCheck): Promise<boolean> {
  if (level === "everyone") return true;
  const roles = person.roles ?? [];
  if (roles.includes("broadcaster")) return true;
  if (BADGE_LEVEL[level].some((role) => roles.includes(role as never))) return true;
  if (level !== "followers") return false;
  if (person.isFollower !== undefined) return person.isFollower;
  try {
    return (await followerCheck?.(person.id)) === true;
  } catch {
    return false;
  }
}

/** The reply for a counter, filled in. Empty when the counter has none. */
export function counterReply(counter: Counter, user: string): string {
  const template = counter.chat.reply.trim();
  if (!template) return "";
  return renderTemplate(template, { count: counter.value.toLocaleString("en-GB"), user, label: counter.label || counter.name }).trim();
}

/** Starts listening. Returns a function that stops. */
export function startCounterChat(deps: CounterChatDeps): () => void {
  const { counters, clock } = deps;
  const log = deps.logger.child("counter-chat");
  const steady = steadyNow(clock);
  /** When each counter last replied in chat. */
  const repliedAt = new Map<string, number>();

  const findByCommand = (command: string): Counter | undefined => counters.list().find((c) => c.chat.enabled && c.chat.command === command);

  async function onCommand(event: StreamEvent, rehearsal: boolean): Promise<void> {
    const p = payloadOf(event);
    if (typeof p.command !== "string") return;
    const counter = findByCommand(p.command);
    const person = personOf(event);
    if (!counter || !person) return;
    const request = readCounterRequest(typeof p.argsText === "string" ? p.argsText : "");
    if (!request) return;
    const messageId = typeof p.messageId === "string" ? p.messageId : null;
    const answer = async (now: Counter): Promise<void> => {
      const text = counterReply(now, person.displayName);
      if (!text) return;
      repliedAt.set(now.id, steady());
      await deps.reply(text, messageId, rehearsal, now.chat.reply);
    };

    if (request.kind === "ask") {
      if (!(await counterRoleAllows(counter.chat.askBy, person, deps.followerCheck))) return;
      const last = repliedAt.get(counter.id);
      if (last !== undefined && steady() - last < counter.chat.waitSeconds * 1000) {
        log.debug("a counter was asked for again within the wait, so it did not reply", { counter: counter.id });
        return;
      }
      // Read again: the follower check may have taken a moment.
      await answer(counters.get(counter.id) ?? counter);
      return;
    }
    if (!(await counterRoleAllows(counter.chat.changeBy, person, deps.followerCheck))) {
      log.debug("a viewer who may not change the counter tried to", { counter: counter.id });
      return;
    }
    // Read again: the follower check may have taken a moment, and another change may have landed.
    const current = counters.get(counter.id);
    if (!current) return;
    const waitMs = current.chat.waitSeconds * 1000;
    // Below zero: the computer's clock was set back since the last change.
    const sinceLast = current.last ? clock.now().getTime() - current.last.at : Infinity;
    if (sinceLast >= 0 && sinceLast < waitMs) {
      log.debug("a change from chat came within the wait, so it was not counted", { counter: current.id });
      return;
    }
    const who = { by: person.displayName, via: "chat" as const, ...(rehearsal ? { pretend: true } : {}) };
    const changed =
      request.kind === "set"
        ? await counters.set(current.id, request.value, who)
        : request.kind === "add"
          ? await counters.add(current.id, request.amount ?? undefined, who)
          : await counters.subtract(current.id, request.amount ?? undefined, who);
    await answer(changed);
  }

  async function onStreamStarted(): Promise<void> {
    for (const counter of counters.list()) {
      if (counter.startAt === null) continue;
      await counters.set(counter.id, counter.startAt, { via: "stream" }).catch((err: unknown) => {
        log.warn("could not set a counter for the new stream", { counter: counter.id, error: err instanceof Error ? err.message : String(err) });
      });
    }
  }

  return deps.bus.subscribe(
    (event: StreamEvent, meta: DeliveryMeta) => {
      if (meta.test) return;
      if (event.type === "stream.started" && !streamStartOf(event).newStream) return;
      const run = event.type === "stream.started" ? onStreamStarted() : onCommand(event, meta.rehearsal === true);
      return run.catch((err: unknown) => {
        log.warn("a counter command did not work", { error: err instanceof Error ? err.message : String(err) });
      });
    },
    { types: ["chat.command", "stream.started"] },
  );
}
