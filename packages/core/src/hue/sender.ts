/**
 * Commands to a Hue Bridge, never more than it can take (research 18, "limits and timing"): a room, a zone or a scene
 * (each a broadcast) at most once a second, single lights about ten a second. A command for a target that is still
 * waiting is merged into it, the newer values winning, so a burst of events never builds a queue of stale commands.
 * A bridge that says it is busy is given a second and one more try.
 */
import type { Schedule } from "../ports/index.js";
import { BridgeError, type BridgeAnswer } from "./bridge-link.js";

/** Milliseconds between commands, by kind. */
export const SEND_GAP_MS = { light: 100, group: 1_000 } as const;
const BUSY_WAIT_MS = 1_000;

export interface SenderDeps {
  /** PUT /clip/v2/resource/<path>. Throws a BridgeError when no answer came. */
  put(path: string, body: Record<string, unknown>): Promise<BridgeAnswer>;
  schedule: Schedule;
  /** Milliseconds that only go forward. */
  now: () => number;
}

export interface Sent {
  /** 207: some of it was done. */
  partly: boolean;
}

export interface Sender {
  /** `path`: "light/<id>", "grouped_light/<id>" or "scene/<id>". Resolves once the bridge has answered. */
  send(path: string, body: Record<string, unknown>): Promise<Sent>;
  /** Drops what waits, telling each sender why. */
  clear(reason: string): void;
}

interface Waiting {
  path: string;
  body: Record<string, unknown>;
  waiters: { resolve: (s: Sent) => void; reject: (e: Error) => void }[];
  retried: boolean;
}

type Lane = keyof typeof SEND_GAP_MS;
const laneOf = (path: string): Lane => (path.startsWith("light/") ? "light" : "group");

/** Newer values win; a colour and a colour temperature replace each other. */
function merge(older: Record<string, unknown>, newer: Record<string, unknown>): Record<string, unknown> {
  const out = { ...older, ...newer };
  if ("color" in newer && !("color_temperature" in newer)) delete out.color_temperature;
  if ("color_temperature" in newer && !("color" in newer)) delete out.color;
  return out;
}

const describe = (json: unknown): string => {
  const errors = (json as { errors?: { description?: unknown }[] } | null)?.errors;
  const said = Array.isArray(errors) ? errors.map((e) => (typeof e?.description === "string" ? e.description : "")).find((d) => d) : undefined;
  return said ? said.slice(0, 200) : "";
};

export function createSender(deps: SenderDeps): Sender {
  const lanes: Record<Lane, { queue: Waiting[]; busy: boolean; last: number; timer: (() => void) | null }> = {
    light: { queue: [], busy: false, last: -Infinity, timer: null },
    group: { queue: [], busy: false, last: -Infinity, timer: null },
  };

  function pump(name: Lane): void {
    const lane = lanes[name];
    if (lane.busy || lane.timer || lane.queue.length === 0) return;
    const wait = lane.last + SEND_GAP_MS[name] - deps.now();
    if (wait > 0) {
      lane.timer = deps.schedule(() => {
        lane.timer = null;
        pump(name);
      }, wait);
      return;
    }
    const item = lane.queue.shift()!;
    lane.busy = true;
    lane.last = deps.now();
    void deps.put(item.path, item.body).then(
      (answer) => {
        lane.busy = false;
        if (answer.status >= 200 && answer.status < 300) {
          for (const w of item.waiters) w.resolve({ partly: answer.status === 207 });
        } else if ((answer.status === 429 || answer.status === 503) && !item.retried) {
          item.retried = true;
          lane.queue.unshift(item);
          lane.last = deps.now() + BUSY_WAIT_MS - SEND_GAP_MS[name];
        } else {
          const said = describe(answer.json);
          const error =
            answer.status === 401 || answer.status === 403
              ? new BridgeError("key", "The bridge didn't accept ShowSteward's key.")
              : answer.status === 429 || answer.status === 503
                ? new BridgeError("busy", "The bridge was too busy to take it.")
                : new BridgeError("refused", `The bridge refused it${said ? `: ${said}` : ` (error ${answer.status})`}.`);
          for (const w of item.waiters) w.reject(error);
        }
        pump(name);
      },
      (err: unknown) => {
        lane.busy = false;
        const error = err instanceof Error ? err : new Error(String(err));
        for (const w of item.waiters) w.reject(error);
        pump(name);
      },
    );
  }

  return {
    send(path, body) {
      return new Promise((resolve, reject) => {
        const name = laneOf(path);
        const lane = lanes[name];
        const waiting = lane.queue.find((w) => w.path === path);
        if (waiting) {
          waiting.body = merge(waiting.body, body);
          waiting.waiters.push({ resolve, reject });
        } else lane.queue.push({ path, body, waiters: [{ resolve, reject }], retried: false });
        pump(name);
      });
    },
    clear(reason) {
      for (const lane of Object.values(lanes)) {
        lane.timer?.();
        lane.timer = null;
        for (const item of lane.queue.splice(0)) for (const w of item.waiters) w.reject(new Error(reason));
      }
    },
  };
}
