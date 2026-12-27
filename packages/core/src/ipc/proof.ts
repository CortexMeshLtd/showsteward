/**
 * Who is at the other end of the pipe. A pipe's name can be worked out and taken by any program while no Core runs (endpoint.ts), and
 * Node can't ask Windows whose it is. So before a window or the Core says anything else, each proves that it has the key in the data
 * folder (key.ts):
 *
 *   Core    prove  its random number
 *   window  prove  its own random number, and its proof
 *   Core    proof  its own; from here on both speak as if none of this had happened (session.ts, client.ts)
 *
 * A proof is an HMAC of both numbers, the endpoint and which end it is: the key never goes over the pipe, and a proof is worth nothing
 * a second time, at another endpoint or sent back. The window says nothing at all until the Core has spoken.
 *
 * PROTOCOL_VERSION is not raised for this, as the pages in OBS go by it too. A window or a Core from before it says hello instead of
 * `prove`: a window is told that the versions differ, so it asks to be started again, and a Core counts as one of another version,
 * which is asked to quit and replaced (core-launch/stale-core.ts). Nothing else is ever said to a Core that proved nothing.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { helloMessage, PROTOCOL_VERSION } from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import type { ChannelHandlers, IpcChannel } from "./channel.js";

const NONCE = /^[0-9a-f]{64}$/;
/** A hello, a proof: nothing said this early is longer. */
const LONGEST = 1024;
/** Whoever hears it takes the other end for one of another version. */
const ANOTHER_VERSION = helloMessage(PROTOCOL_VERSION + 1);

type End = "core" | "window";
interface Said {
  kind: string;
  nonce: string;
  proof: string;
}

const newNonce = (): string => randomBytes(32).toString("hex");
const proofOf = (key: string, end: End, endpoint: string, core: string, window: string): string =>
  createHmac("sha256", key).update(`showsteward-ipc ${end} ${endpoint} ${core} ${window}`).digest("hex");
function same(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}
function read(text: string): Said {
  let value: Record<string, unknown> = {};
  try {
    if (text.length <= LONGEST) value = (JSON.parse(text) ?? {}) as Record<string, unknown>;
  } catch {
    // Not JSON: it says nothing.
  }
  const of = (name: string): string => (typeof value[name] === "string" ? value[name] : "");
  return { kind: of("kind"), nonce: of("nonce"), proof: of("proof") };
}

interface Gate {
  /** Sends this now, ahead of what waits. */
  say(message: unknown): void;
  /** The other end has proved who it is: what waited goes out, and everything that comes is passed on. */
  open(): void;
  /** Passes this on as if the other end had said it. */
  pass(text: string): void;
  close(force?: boolean): void;
}
/** A channel that carries nothing, either way, until `heard` opens it. */
function gated(channel: IpcChannel, heard: (said: Said, text: string, gate: Gate) => void, begin?: (gate: Gate) => void): IpcChannel {
  let handlers: ChannelHandlers | null = null;
  let isOpen = false;
  const waiting: string[] = [];
  const gate: Gate = {
    say: (message) => void channel.send(JSON.stringify(message)),
    open() {
      isOpen = true;
      for (const text of waiting.splice(0)) channel.send(text);
    },
    pass: (text) => handlers?.message(text),
    close: (force) => channel.close(force),
  };
  return {
    start(h) {
      handlers = h;
      channel.start({ message: (text) => (isOpen ? h.message(text) : heard(read(text), text, gate)), close: (reason) => h.close(reason) });
      begin?.(gate);
    },
    send(text) {
      if (isOpen) return channel.send(text);
      waiting.push(text);
      return true;
    },
    close: (force) => channel.close(force),
    bufferedBytes: () => channel.bufferedBytes(),
  };
}

/** The Core's end of a connection, to a window that has yet to prove itself. */
export function proveWindow(channel: IpcChannel, o: { key: string; endpoint: string; logger: Logger; onRefused: () => void }): IpcChannel {
  const nonce = newNonce();
  return gated(
    channel,
    (said, _text, gate) => {
      if (said.kind === "hello") {
        o.logger.warn("IPC client refused: a window from before an update");
        gate.say(ANOTHER_VERSION);
        return gate.close();
      }
      if (said.kind !== "prove" || !NONCE.test(said.nonce) || !same(said.proof, proofOf(o.key, "window", o.endpoint, nonce, said.nonce))) {
        o.logger.warn("IPC client refused: it could not prove that it has this data folder's key");
        gate.close(true);
        return o.onRefused();
      }
      gate.say({ kind: "proof", proof: proofOf(o.key, "core", o.endpoint, nonce, said.nonce) });
      gate.open();
    },
    (gate) => gate.say({ kind: "prove", nonce }),
  );
}

/** A window's end. `older`: goes on with a Core from before all this; only to ask it to quit. */
export function proveCore(channel: IpcChannel, o: { key: () => string | null; endpoint: string; logger: Logger; older?: boolean }): IpcChannel {
  const nonce = newNonce();
  let expected: string | null = null;
  return gated(channel, (said, text, gate) => {
    if (expected !== null) {
      if (said.kind === "proof" && same(said.proof, expected)) return gate.open();
      o.logger.error("What answers at the Core's address could not prove that it is ShowSteward: nothing is said to it");
      return gate.close(true);
    }
    if (said.kind === "hello") {
      if (!o.older) return gate.pass(JSON.stringify(ANOTHER_VERSION));
      gate.open();
      return gate.pass(text);
    }
    // Read only now: the Core has it in its file before it speaks.
    const key = o.key();
    if (said.kind !== "prove" || !NONCE.test(said.nonce)) return gate.close(true);
    if (key === null) {
      // It can prove nothing, and neither can the other end: a real Core puts the file back when it hears this.
      o.logger.warn("The key of the Core's address isn't in the data folder");
      expected = newNonce();
      return gate.say({ kind: "prove", nonce, proof: "" });
    }
    expected = proofOf(key, "core", o.endpoint, said.nonce, nonce);
    gate.say({ kind: "prove", nonce, proof: proofOf(key, "window", o.endpoint, said.nonce, nonce) });
  });
}
