/**
 * StreamElements tips (S-07-streamelements, decision 65), through its websocket gateway, Astro, with the
 * JWT the streamer copies from their StreamElements dashboard. What the gateway says and sends is read in
 * streamelements-messages.ts.
 *
 * - The JWT is a key to the whole StreamElements account. It is kept only in the secret store (Windows'
 *   secure store), handed to the log's redactor, and only ever sent to the gateway, inside a subscribe
 *   message. It is never in the settings, the state, an error or a log line.
 * - Only `channel.tips` and `channel.tips.moderation` are subscribed to, and any other topic is
 *   ignored: StreamElements also forwards Twitch's events, which ShowSteward hears from Twitch.
 * - A tip plays when it went through and is allowed. One StreamElements holds for the streamer to
 *   approve is counted as held, and plays when its moderation message says "allowed". A tip is handed
 *   on once, by its `_id`, whichever topic brings it (the framework drops repeats too).
 * - The gateway pings every 30 seconds and closes a client that does not answer within 70; `ws`
 *   answers by itself. Nothing heard for longer than that means the line is dead, and it is opened again.
 * - "reconnect" (the gateway is shutting down) carries a token: the next connection uses it, and the
 *   gateway puts the subscriptions back by itself. A token it refuses closes that connection at once,
 *   and the next one subscribes afresh.
 * - A connection refused with 429 waits as long as Retry-After says (2 seconds in the documents); 502
 *   (a gateway being drained) and any other failure wait longer each time, from 1 second to 5 minutes.
 * - The gateway keeps nothing for later: a tip made while ShowSteward is closed or cut off never
 *   reaches it, and the page says so.
 */
import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import type { AppMethodHandlers, DonationOutcome, DonationStatus } from "@showsteward/protocol";
import { steadyNow, systemSchedule, type Clock, type Logger, type Schedule, type SecretStore } from "../ports/index.js";
import { retryAfterMs } from "./service-http.js";
import type { ServiceMode } from "./service-environment.js";
import {
  looksLikeJwt,
  MODERATION_TOPIC,
  readGatewayMessage,
  readTip,
  STREAMELEMENTS_GATEWAY,
  subscribeMessage,
  TIP_TOPICS,
  TIPS_TOPIC,
  type GatewayError,
  type TipRead,
} from "./streamelements-messages.js";
import type { AdapterState, DonationAdapter, DonationSink } from "./types.js";

const SECRET = "donations.streamelements";

/** Waits before each new try after the line is lost; the last repeats. Each is spread by a third. */
export const STREAMELEMENTS_WAITS_MS: readonly number[] = [1_000, 2_000, 5_000, 15_000, 30_000, 60_000, 120_000, 300_000];
/** A line has to last this long for the waits to start again from the first. */
const STEADY_AFTER_MS = 30_000;
/** "Retry-After: 2" when the documents' connection limit is reached. */
const BUSY_MS = 2_000;
/** The gateway pings every 30 seconds and gives up after 70: nothing heard for this long means the line is dead. */
export const SILENCE_MS = 75_000;
/** No welcome this long after opening. */
const WELCOME_MS = 10_000;
/** A subscribe with no answer this long. */
const ANSWER_MS = 15_000;
/** "1 command per 100 ms". */
const COMMAND_GAP_MS = 150;
/** A refused JWT is tried again this often all the same: a refusal needs an end (lesson 15). */
export const REFUSED_AGAIN_MS = 30 * 60_000;
/** A line that drops and comes straight back is not worth a warning; one that stays down this long is. */
const GRACE_MS = 8_000;
const HANDSHAKE_MS = 10_000;
/** `ws` waits 30 seconds for a closing line to say so (lesson 66). */
const CLOSE_MS = 1_000;
/** A tip is a few hundred bytes. */
const MAX_MESSAGE_BYTES = 256 * 1024;
/** Tips already handed on, so the second topic that brings one is ignored. */
const HANDED_MAX = 2_000;

type SocketOptions = WebSocket.ClientOptions & { closeTimeout: number };

const WORDS = {
  off: "StreamElements can't be used in this copy of ShowSteward.",
  notJwt:
    "That isn't a JWT. On StreamElements, open your channel's page from your picture at the top right and copy the token called JWT. The Overlay Token won't work.",
  refusedNew: "StreamElements didn't accept that token. Copy the JWT from StreamElements again, with the right channel chosen, and paste it here.",
  refused:
    "StreamElements no longer accepts your JWT, so tips don't play here. It may have been changed on StreamElements. Paste the JWT again to put it right.",
  unreachable: "ShowSteward couldn't reach StreamElements. Check your internet connection, then try again.",
  busyNew: "StreamElements asked ShowSteward to wait a moment. Try again in a few seconds.",
  down: "ShowSteward can't reach StreamElements just now. It keeps trying by itself. Tips made meanwhile still reach StreamElements, but don't play here.",
  busy: "StreamElements asked ShowSteward to wait before connecting again. It carries on by itself.",
  notKept: "ShowSteward couldn't keep your JWT in Windows' secure store, so it isn't connected. Try again.",
  notRead: "ShowSteward couldn't read your JWT from Windows' secure store. It tries again by itself, or press Try now.",
  notRemoved: "ShowSteward couldn't delete your JWT from Windows' secure store, so StreamElements is still connected. Try again.",
  stopped: "ShowSteward stopped connecting to StreamElements.",
} as const;

export interface StreamElementsDeps {
  secrets: SecretStore;
  registerSecret: (value: string) => void;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  /** "off" (tests, and any Core not told otherwise): never contacted. A fake gateway's http:// or ws:// address takes the real one's place. */
  mode: ServiceMode;
  random?: () => number;
}

export interface StreamElements extends DonationAdapter<"streamelements"> {
  readonly handlers: Pick<AppMethodHandlers, "donations.streamElementsConnect">;
}

interface Saved {
  jwt: string;
  /** The channel's id, as the gateway gave it back: no secret. "" until it has. */
  channel: string;
}

/** A JWT being tried from the Connect button: the connection that tries it becomes the feed when it works. */
interface Trial {
  jwt: string;
  settle(outcome: DonationOutcome): void;
}

function readSaved(text: string | null): Saved | null {
  if (text === null) return null;
  try {
    const value = JSON.parse(text) as unknown;
    if (typeof value === "object" && value !== null && typeof (value as Saved).jwt === "string" && (value as Saved).jwt !== "")
      return { jwt: (value as Saved).jwt, channel: typeof (value as Saved).channel === "string" ? (value as Saved).channel.slice(0, 200) : "" };
  } catch {
    // Read as nothing kept below; never written over until the streamer connects again.
  }
  return null;
}

export function createStreamElements(deps: StreamElementsDeps): StreamElements {
  const log = deps.logger.child("streamelements");
  const schedule = deps.schedule ?? systemSchedule;
  const random = deps.random ?? Math.random;
  const now = (): number => deps.clock.now().getTime();
  const steady = steadyNow(deps.clock);
  const base = deps.mode === "off" ? null : deps.mode === "on" ? STREAMELEMENTS_GATEWAY : deps.mode.fake.replace(/^http/, "ws").replace(/\/$/, "");

  let sink: DonationSink | null = null;
  /** Between start and stop: nothing connects outside it. */
  let running = false;
  let saved: Saved | null = null;
  /** The secret store could not be read: nothing is known, and nothing is written over. */
  let unreadable = false;
  let refused = false;
  let trouble: string | null = null;
  let checkedAt: number | null = null;
  /** The Connect button is trying a JWT, with nothing connected before. */
  let checking = 0;
  /** Held for approval on StreamElements, by `_id`. */
  const held = new Set<string>();
  const handed = new Set<string>();
  let work: Promise<void> = Promise.resolve();

  // ---------------------------------------------------------------- the line

  /** Goes up with every connection, every stop and every disconnect: what an older one still says is ignored. */
  let turn = 0;
  let socket: WebSocket | null = null;
  let tries = 0;
  let reconnectToken: string | null = null;
  let trial: Trial | null = null;
  const timers = new Map<string, () => void>();
  const cancel = (name: string): void => {
    timers.get(name)?.();
    timers.delete(name);
  };
  const later = (name: string, ms: number, run: () => void): void => {
    cancel(name);
    timers.set(
      name,
      schedule(() => {
        timers.delete(name);
        run();
      }, ms),
    );
  };
  const changed = (): void => sink?.changed();

  /** Lets go of the connection, if any, and everything that belonged to it. */
  function drop(): void {
    turn++;
    for (const name of [...timers.keys()]) if (name !== "trouble") cancel(name);
    const old = socket;
    socket = null;
    old?.terminate();
  }

  function setTrouble(words: string | null): void {
    cancel("trouble");
    if (trouble === words) return;
    trouble = words;
    changed();
  }
  /** Said only if it is still so after a moment; the latest words win. Already said: changed at once. */
  let soon: string | null = null;
  function troubleSoon(words: string): void {
    if (trouble !== null) return setTrouble(words);
    soon = words;
    if (!timers.has("trouble")) later("trouble", GRACE_MS, () => setTrouble(soon));
  }

  function again(ms?: number): void {
    const wait = STREAMELEMENTS_WAITS_MS[Math.min(tries, STREAMELEMENTS_WAITS_MS.length - 1)] ?? 300_000;
    tries++;
    later("again", ms ?? Math.round(wait * (1 + (random() - 0.5) * 0.66)), () => connect());
  }

  /** The Connect button's try ended. The feed goes back to the JWT that was kept, if there is one. */
  function endTrial(outcome: DonationOutcome): void {
    const t = trial;
    trial = null;
    if (!t) return;
    if (!outcome.ok) {
      drop();
      if (saved) connect();
    }
    t.settle(outcome);
  }

  function refuse(): void {
    if (trial) return endTrial({ ok: false, message: WORDS.refusedNew });
    drop();
    log.warn("StreamElements refused the JWT; tips don't play until it is pasted again");
    refused = true;
    setTrouble(null);
    changed();
    later("again", REFUSED_AGAIN_MS, () => connect());
  }

  /** Subscribed to tips: the line works. */
  function working(channel: string): void {
    refused = false;
    setTrouble(null);
    checkedAt = now();
    if (channel && saved && channel !== saved.channel) {
      saved = { ...saved, channel };
      void keep(saved).catch(() => log.warn("Could not keep the StreamElements channel's id"));
    }
    changed();
  }

  async function keep(value: Saved): Promise<void> {
    deps.registerSecret(value.jwt);
    await deps.secrets.set(SECRET, JSON.stringify(value));
  }

  function connect(): void {
    drop();
    const jwt = trial?.jwt ?? saved?.jwt ?? null;
    if (jwt === null || base === null || !running) return;
    const mine = turn;
    const current = (): boolean => mine === turn;
    const resuming = trial === null ? reconnectToken : null;
    reconnectToken = null;
    const opened = steady();
    const options: SocketOptions = { handshakeTimeout: HANDSHAKE_MS, closeTimeout: CLOSE_MS, perMessageDeflate: false, maxPayload: MAX_MESSAGE_BYTES };
    const ws = new WebSocket(resuming ? `${base}/?reconnect_token=${encodeURIComponent(resuming)}` : `${base}/`, options);
    socket = ws;
    let greeted = false;
    let subscribed = false;
    /** Subscribes sent and not answered, by nonce. */
    const asked = new Map<string, string>();

    const heard = (): void => {
      checkedAt = now();
      later("silence", SILENCE_MS, () => current() && lost("it went quiet"));
    };
    const send = (text: string): boolean => {
      if (!current() || ws.readyState !== WebSocket.OPEN) return false;
      ws.send(text);
      return true;
    };
    const subscribe = (topic: string, delay = 0): void =>
      later(`subscribe ${topic}`, delay, () => {
        const nonce = randomUUID();
        if (!send(subscribeMessage(topic, nonce, jwt))) return;
        asked.set(nonce, topic);
        later(`answer ${topic}`, ANSWER_MS, () => current() && topic === TIPS_TOPIC && lost("it didn't answer the subscribe"));
      });

    const lost = (why: string): void => {
      if (!current()) return;
      const lasted = subscribed && steady() - opened >= STEADY_AFTER_MS;
      drop();
      if (trial) return endTrial({ ok: false, message: WORDS.unreachable });
      if (lasted) tries = 0;
      log.info("the line to StreamElements was lost; trying again", { why });
      if (subscribed) troubleSoon(WORDS.down);
      else setTrouble(WORDS.down);
      again();
    };

    const answered = (topic: string, error: GatewayError | null, room: string): void => {
      cancel(`answer ${topic}`);
      if (error === null) {
        if (topic !== TIPS_TOPIC) return;
        subscribed = true;
        if (trial) {
          const t = trial;
          const next = { jwt: t.jwt, channel: room };
          void keep(next).then(
            () => {
              if (!current() || trial !== t) return;
              saved = next;
              held.clear();
              trial = null;
              working(room);
              t.settle({ ok: true });
            },
            () => {
              if (current() && trial === t) endTrial({ ok: false, message: WORDS.notKept });
            },
          );
          subscribe(MODERATION_TOPIC, COMMAND_GAP_MS);
          return;
        }
        working(room);
        return;
      }
      if (error === "err_unauthorized") {
        if (topic === TIPS_TOPIC) return refuse();
        // Tips still play; one held for approval waits until it comes on channel.tips again, if it does.
        log.warn("StreamElements refused the tips moderation topic: held tips can't be followed");
        return;
      }
      if (error === "err_deadline_exceeded") return subscribe(topic, 1_000);
      if (topic === TIPS_TOPIC) lost(`it refused the subscribe: ${error}`);
      else log.warn("StreamElements refused the tips moderation topic", { error });
    };

    ws.on("open", () => current() && later("welcome", WELCOME_MS, () => lost("it didn't say welcome")));
    ws.on("ping", () => current() && heard());
    ws.on("pong", () => current() && heard());

    ws.on("message", (data, binary) => {
      if (!current() || binary) return;
      heard();
      const text = (Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data)).toString("utf8");
      const message = readGatewayMessage(text);
      switch (message.type) {
        case "welcome": {
          if (greeted) return;
          greeted = true;
          cancel("welcome");
          if (resuming) {
            // "The new server verifies the token and restores all subscriptions."
            subscribed = true;
            working("");
          } else {
            subscribe(TIPS_TOPIC);
            if (!trial) subscribe(MODERATION_TOPIC, COMMAND_GAP_MS);
          }
          return;
        }
        case "response": {
          if (message.nonce === null) {
            // A refusal without a nonce is the command limit: what has no answer yet is asked again.
            if (message.error === "rate_limit_exceeded")
              for (const [nonce, topic] of [...asked]) {
                asked.delete(nonce);
                subscribe(topic, 1_000);
              }
            return;
          }
          const topic = asked.get(message.nonce);
          if (topic === undefined) return;
          asked.delete(message.nonce);
          return answered(topic, message.error, message.room);
        }
        case "reconnect": {
          if (trial) return;
          deps.registerSecret(message.token);
          reconnectToken = message.token;
          log.info("StreamElements asked ShowSteward to connect again");
          connect();
          return;
        }
        case "message":
          if (TIP_TOPICS.includes(message.topic)) take(readTip(message.data, now()));
          return;
        case "unknown":
          log.debug("StreamElements sent something this version doesn't read");
          return;
      }
    });

    // Refused before there is a connection: too many connections (429), a gateway being drained (502).
    ws.on("unexpected-response", (_request, response) => {
      const status = response.statusCode ?? 0;
      const header = response.headers["retry-after"];
      response.destroy();
      if (!current()) return;
      drop();
      const wait = retryAfterMs(typeof header === "string" ? header : null, now(), status === 429 ? BUSY_MS : 0);
      if (trial) return endTrial({ ok: false, message: status === 429 ? WORDS.busyNew : WORDS.unreachable });
      log.info("StreamElements turned the connection away", { status });
      if (status === 429) {
        troubleSoon(WORDS.busy);
        return again(wait);
      }
      setTrouble(WORDS.down);
      const backoff = STREAMELEMENTS_WAITS_MS[Math.min(tries, STREAMELEMENTS_WAITS_MS.length - 1)] ?? 300_000;
      again(Math.max(wait, backoff));
    });
    // An error is always followed by a close.
    ws.on("error", () => undefined);
    ws.on("close", (code) => {
      if (!current()) return;
      // A reconnect token that was refused closes the line at once: the next one subscribes afresh, straight away.
      if (resuming && !greeted) {
        log.info("StreamElements didn't take the reconnect token; subscribing again");
        drop();
        troubleSoon(WORDS.down);
        return again(0);
      }
      lost(`closed with ${code}`);
    });
  }

  /** What a tip message means, done in order. */
  function take(read: TipRead): void {
    if (read === null) return log.warn("A StreamElements tip couldn't be read and was left out");
    switch (read.kind) {
      case "skip":
        return log.info("A StreamElements tip was left out", { why: read.why });
      case "held":
        if (handed.has(read.id) || held.has(read.id)) return;
        held.add(read.id);
        return changed();
      case "rejected":
        if (held.delete(read.id)) changed();
        return;
      case "tip": {
        const was = held.delete(read.id);
        if (handed.has(read.id)) return;
        handed.add(read.id);
        if (handed.size > HANDED_MAX) handed.delete(handed.values().next().value as string);
        const to = sink;
        const donation = read.donation;
        work = work.then(async () => {
          try {
            await to?.receive(donation);
          } catch (err) {
            log.warn("A StreamElements tip couldn't be kept", { reason: err instanceof Error ? err.message : "unknown" });
          }
        });
        if (was) changed();
        return;
      }
    }
  }

  // ---------------------------------------------------------------- connecting

  async function load(): Promise<void> {
    try {
      const text = await deps.secrets.get(SECRET);
      unreadable = false;
      saved = readSaved(text);
      if (text !== null && saved === null) log.warn("The StreamElements JWT that was kept can't be read; connect again");
    } catch {
      unreadable = true;
      log.warn("Could not read the StreamElements JWT from the secret store");
    }
    if (saved) deps.registerSecret(saved.jwt);
    changed();
  }

  async function begin(): Promise<void> {
    await load();
    if (!saved || base === null) return;
    refused = false;
    tries = 0;
    // A feed that never says it works is not "on" (lesson 8): said once a first try has had its chance.
    troubleSoon(WORDS.down);
    connect();
  }

  function connectWith({ token }: { token: string }): Promise<DonationOutcome> {
    const jwt = token.trim();
    if (base === null || !running) return Promise.resolve({ ok: false, message: WORDS.off });
    if (!looksLikeJwt(jwt)) return Promise.resolve({ ok: false, message: WORDS.notJwt });
    deps.registerSecret(jwt);
    // A try already under way gives way to this one.
    endTrial({ ok: false, message: WORDS.stopped });
    const fresh = saved === null;
    if (fresh) checking++;
    changed();
    return new Promise<DonationOutcome>((resolve) => {
      trial = {
        jwt,
        settle(outcome) {
          if (fresh) checking--;
          changed();
          resolve(outcome);
        },
      };
      connect();
    });
  }

  function status(): DonationStatus {
    if (!saved) return checking > 0 ? "connecting" : unreadable ? "trouble" : "off";
    if (refused) return "needs-you";
    return trouble ? "trouble" : "on";
  }

  return {
    provider: "streamelements",
    connectedTo: () => saved?.channel ?? "",
    state(): AdapterState<"streamelements"> {
      const now = status();
      return {
        provider: "streamelements",
        status: now,
        problem: now === "needs-you" ? WORDS.refused : now === "trouble" ? (unreadable ? WORDS.notRead : trouble) : null,
        account: saved?.channel ?? "",
        checkedAt,
        held: held.size,
        ...(now === "needs-you" ? { needs: "token" as const } : {}),
      };
    },
    async start(to) {
      sink = to;
      running = true;
      await begin();
    },
    async stop() {
      running = false;
      endTrial({ ok: false, message: WORDS.stopped });
      drop();
      cancel("trouble");
      await work;
      sink = null;
    },
    retry() {
      if (unreadable) return void begin();
      if (!saved || trial) return;
      tries = 0;
      connect();
    },
    async disconnect() {
      try {
        await deps.secrets.delete(SECRET);
      } catch {
        return { ok: false, message: WORDS.notRemoved };
      }
      saved = null;
      endTrial({ ok: false, message: WORDS.stopped });
      drop();
      cancel("trouble");
      unreadable = false;
      refused = false;
      trouble = null;
      checkedAt = null;
      reconnectToken = null;
      held.clear();
      changed();
      return { ok: true };
    },
    handlers: { "donations.streamElementsConnect": connectWith },
  };
}
