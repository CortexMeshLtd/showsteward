/**
 * What is on its way between one process of a test and another end: every connection Node makes in this one, and how much each end has
 * sent and read. For a pretend clock, which moves only when nothing is (../testing.ts). A test of the whole app has several processes:
 * each says what its own ends are (`endsNow`), and `betweenUs` puts them together. No Vitest here, as the app's programs run it too.
 */
import { subscribe } from "node:diagnostics_channel";
import type { Socket } from "node:net";
import type { AtWork } from "../at-work.js";

/** One end of a connection in this process. */
interface End {
  socket: Socket;
  /** "from>to", by port, once it is connected; a named pipe has none. */
  name: string | null;
  peer: string | null;
  asked: boolean;
}
const ends = new Set<End>();
let byName: Map<string, End> | null = null;
function gone(end: End): void {
  ends.delete(end);
  byName = null;
}
/** Named pipes have no port to know the other end by: each one taken is the longest waiting of those asked for. */
let pipes = 0;
const pipesAsked: End[] = [];
export const forgetsPipes = (): void => void (pipesAsked.length = 0);
const isPipe = (socket: Socket): boolean => (socket as unknown as { _handle?: object | null })._handle?.constructor.name === "Pipe";
/** A port of the test's own, by which it hears from the app's programs what they are doing: nothing of the app goes over it. */
let notTheApps = 0;
export const leaveOut = (port: number): void => void (notTheApps = port);
/** What drives a browser has a way of its own to each. */
const drives = (): boolean => /[\\/]playwright-core[\\/]/.test(new Error().stack ?? "");
function follow(socket: Socket, asked: boolean): void {
  if (asked ? drives() : notTheApps !== 0 && socket.localPort === notTheApps) return;
  const end: End = { socket, name: null, peer: null, asked };
  const named = (): void => {
    byName = null;
    if (socket.remotePort !== undefined) {
      end.name = `${socket.localPort}>${socket.remotePort}`;
      end.peer = `${socket.remotePort}>${socket.localPort}`;
      return;
    }
    if (asked) {
      if (end.name === null) pipesAsked.push(end);
      return;
    }
    // On a Mac the one taken can be told of before the one that asked hears that it is connected.
    const other = pipesAsked.shift() ?? [...ends].find((one) => one.name === null && one.socket.connecting && isPipe(one.socket));
    if (!other) return;
    end.name = other.peer = `pipe ${++pipes} taken`;
    end.peer = other.name = `pipe ${pipes} asked`;
  };
  if (asked) socket.once("connect", named);
  else named();
  ends.add(end);
}
// Node tells of every socket it makes, whoever asked for it (fetch, ws, http, https).
subscribe("net.client.socket", (message) => follow((message as { socket: Socket }).socket, true));
subscribe("net.server.socket", (message) => follow((message as { socket: Socket }).socket, false));

// A fetch asked for and not yet sent: on a connection kept from the last one, that takes a moment in which nothing else goes on.
const unsent = new Set<unknown>();
const ofRequest = (message: unknown): unknown => (message as { request: unknown }).request;
subscribe("undici:request:create", (message) => unsent.add(ofRequest(message)));
subscribe("undici:client:sendHeaders", (message) => unsent.delete(ofRequest(message)));
subscribe("undici:request:error", (message) => unsent.delete(ofRequest(message)));

/** Whether a request has been asked for and not sent. */
export const notSentYet = (): string | null => (unsent.size > 0 ? "a request not sent yet" : null);

/** What our own threads and programs are doing (at-work.ts), for a test whose time waits for them. */
const atWork = new Set<AtWork>();
subscribe("showsteward:at-work", (message) => atWork.add(message as AtWork));
/** How much of it has been finished, ever: one of a thousand songs read is a step on. */
let finished = 0;
export const finishedEver = (): number => finished;
export function working(): string | null {
  for (const job of atWork) {
    if (!job.done) return job.what;
    atWork.delete(job);
    finished++;
  }
  return null;
}

/** Bytes as they are on the wire: a TLS client counts them before they are encrypted, and the connection under it after. */
function onTheWire(socket: Socket): { sent: number; got: number } {
  const under = (socket as unknown as { _handle?: { _parent?: { bytesRead: number; bytesWritten: number } } })._handle?._parent;
  return { sent: under?.bytesWritten ?? socket.bytesWritten, got: under?.bytesRead ?? socket.bytesRead };
}

/** Nobody is reading what comes in at this end: never begun, or paused, or what it has read already is still there (`fetch` always reads by asking). */
const unwanted = (socket: Socket): boolean => socket.readableFlowing !== true && (socket.listenerCount("readable") === 0 || socket.readableLength > 0);

/** What is on its way now: a request about to be sent, a connection being made or ending, or bytes one end has sent and the other hasn't read. Null: nothing. */
export function onItsWay(): string | null {
  if (unsent.size > 0) return "a request not sent yet";
  // Asked twenty times for each timer that goes off, so it is kept until an end comes, goes or gets its name.
  const names = (byName ??= new Map([...ends].flatMap((end) => (end.name === null ? [] : [[end.name, end] as const]))));
  for (const end of ends) {
    const { socket, name, peer } = end;
    if (name === null) {
      // One to another program is nothing to wait for here.
      if (socket.destroyed) gone(end);
      else if (socket.connecting) return "a connection being made";
      continue;
    }
    const other = names.get(peer ?? "");
    if (!other) {
      if (!socket.destroyed) return `a connection ${name} the other end hasn't taken`;
      gone(end);
    } else if (socket.destroyed && other.socket.destroyed) {
      gone(end);
      gone(other);
    } else if (unwanted(other.socket)) {
      continue; // Like an answer not given yet.
    } else if (socket.destroyed) return `the end of ${name}`;
    else if (onTheWire(socket).sent !== onTheWire(other.socket).got) return `bytes sent by ${name}`;
  }
  return null;
}

/** The disk (closing a file is its own thing to Node), or a computer's address: asked for, and not back yet. */
export const beside = (): string | null => process.getActiveResourcesInfo().find((r) => /^(FSReq|CloseReq|GetAddrInfo)/.test(r)) ?? null;

// ------------------------------------------------------------ several processes

/** One end of a connection, as its process has it now. */
export interface EndNow {
  /** "from>to" by port, and what its other end is called; null for a named pipe. */
  name: string | null;
  peer: string | null;
  asked: boolean;
  connecting: boolean;
  gone: boolean;
  sent: number;
  got: number;
  /** Nobody reads what comes in. */
  unread: boolean;
}

/** The ends in this process. One that is over is told of until both of its ends are: `over` has their names. */
export function endsNow(over: readonly string[] = []): EndNow[] {
  const all: EndNow[] = [];
  for (const end of ends) {
    const { socket, name, peer, asked } = end;
    if (socket.destroyed && (name === null || over.includes(name))) gone(end);
    else all.push({ name, peer, asked, connecting: socket.connecting, gone: socket.destroyed, ...onTheWire(socket), unread: unwanted(socket) });
  }
  return all;
}

const inOrder = (all: readonly string[]): string => [...all].sort().join(" ");
/**
 * What is on its way between these processes, or null. A browser's end is in none of them: what asks from there is left out, and the page
 * says by itself what it waits for. Pipes have no names, so as many bytes have to be read from each as were written to one.
 */
export function betweenUs(all: readonly EndNow[]): string | null {
  const named = new Map(all.flatMap((end) => (end.name === null ? [] : [[end.name, end] as const])));
  const pipes: { asked: string[]; taken: string[] } = { asked: [], taken: [] };
  for (const end of all) {
    if (end.connecting) return "a connection being made";
    if (end.name === null) {
      if (end.asked) pipes.asked.push(`${end.sent}>${end.got}`);
      else pipes.taken.push(`${end.got}>${end.sent}`);
      continue;
    }
    const other = named.get(end.peer ?? "");
    if (!other) {
      if (end.asked && !end.gone) return `a connection ${end.name} the other end hasn't taken`;
    } else if ((end.gone && other.gone) || other.unread) continue;
    else if (end.gone) return `the end of ${end.name}`;
    else if (end.sent !== other.got) return `bytes sent by ${end.name}`;
  }
  const [asked, taken] = [inOrder(pipes.asked), inOrder(pipes.taken)];
  return asked === taken ? null : `something said over a pipe (${asked || "none"} and ${taken || "none"})`;
}
/** Those both of whose ends are over, or whose other end is nowhere: nobody needs to hear of them again. */
export function overNow(all: readonly EndNow[]): string[] {
  const named = new Map(all.flatMap((end) => (end.name === null ? [] : [[end.name, end] as const])));
  return all.flatMap(({ name, peer, gone }) => (name !== null && gone && (named.get(peer ?? "")?.gone ?? true) ? [name] : []));
}
