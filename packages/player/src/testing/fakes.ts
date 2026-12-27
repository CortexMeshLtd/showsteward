/**
 * Fakes for the player's ports, shared by the unit tests. Not exported from the package.
 */
import type { AudioContextLike, AudioParamLike, GainNodeLike } from "../audio/audio-graph.js";
import type { Placement } from "../layout/layout.js";
import type { FeedSocketHandlers, FrameSource, OpenSocket, Timers } from "../ports.js";
import type { Surface } from "../widgets/host.js";

/** A manual clock: advance(ms) fires whatever falls due, in order. */
export function fakeTimers(start = 1_000_000): Timers & { advance(ms: number): void; pending(): number } {
  let now = start;
  let next = 1;
  const due = new Map<number, { at: number; run: () => void }>();
  return {
    now: () => now,
    set(run, ms) {
      const id = next++;
      due.set(id, { at: now + Math.max(0, ms), run });
      return id;
    },
    clear: (handle) => void due.delete(handle as number),
    advance(ms) {
      const until = now + ms;
      for (;;) {
        const first = [...due.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!first) break;
        due.delete(first[0]);
        now = first[1].at;
        first[1].run();
      }
      now = until;
    },
    pending: () => due.size,
  };
}

/** requestAnimationFrame by hand: frame(time) runs the callbacks requested so far. */
export function fakeFrames(): FrameSource & { frame(time: number): void; pending(): number; requested: number } {
  let next = 1;
  const waiting = new Map<number, (time: number) => void>();
  const frames = {
    requested: 0,
    request(onFrame: (time: number) => void) {
      frames.requested++;
      const id = next++;
      waiting.set(id, onFrame);
      return id;
    },
    cancel: (handle: number) => void waiting.delete(handle),
    frame(time: number) {
      const callbacks = [...waiting.values()];
      waiting.clear();
      for (const callback of callbacks) callback(time);
    },
    pending: () => waiting.size,
  };
  return frames;
}

export interface FakeSocket {
  readonly url: string;
  readonly sent: unknown[];
  closed: boolean;
  /** Server side: send a message (objects are turned into JSON). */
  receive(message: unknown): void;
  /** Server side: a frame exactly as given (e.g. binary). */
  receiveRaw(data: unknown): void;
  /** Server side: the connection drops. */
  drop(code?: number): void;
}

/** Every socket the feed client opens, newest last. */
export function fakeSockets(): { open: OpenSocket; all: FakeSocket[]; last(): FakeSocket } {
  const all: FakeSocket[] = [];
  const open: OpenSocket = (url, handlers: FeedSocketHandlers) => {
    const socket: FakeSocket = {
      url,
      sent: [],
      closed: false,
      receive: (message) => handlers.message(typeof message === "string" ? message : JSON.stringify(message)),
      receiveRaw: (data) => handlers.message(data),
      drop(code = 1006) {
        if (socket.closed) return;
        socket.closed = true;
        handlers.close(code, "");
      },
    };
    all.push(socket);
    return {
      send: (text) => void socket.sent.push(JSON.parse(text) as unknown),
      close: () => {
        socket.closed = true;
      },
    };
  };
  return {
    open,
    all,
    last: () => {
      const socket = all[all.length - 1];
      if (!socket) throw new Error("no socket opened");
      return socket;
    },
  };
}

export interface FakeElement {
  readonly id: string;
  readonly type: string;
  placement: Placement | null;
  removed: boolean;
  readonly textContent: string;
  readonly styles: Map<string, string>;
  readonly classes: Set<string>;
}

/** Widget containers as plain objects. `element(id)` finds the live one. */
export function fakeSurface(): Surface & { elements: FakeElement[]; element(id: string): FakeElement | undefined } {
  const elements: FakeElement[] = [];
  const asFake = (element: HTMLElement) => element as unknown as FakeElement;
  return {
    elements,
    element: (id) => elements.find((e) => e.id === id && !e.removed),
    create(id, type) {
      const styles = new Map<string, string>();
      const classes = new Set<string>();
      /** The text label's words are in an element of their own. */
      const parts: { textContent: string }[] = [];
      const element = {
        id,
        type,
        placement: null,
        removed: false,
        get textContent() {
          return parts.map((p) => p.textContent).join("");
        },
        ownerDocument: { createElement: () => ({ textContent: "" }) },
        append: (...added: { textContent: string }[]) => void parts.push(...added),
        styles,
        classes,
        style: { setProperty: (name: string, value: string) => void styles.set(name, value) },
        classList: { add: (...names: string[]) => names.forEach((n) => classes.add(n)) },
      };
      elements.push(element);
      return element as unknown as HTMLElement;
    },
    place(element, placement) {
      asFake(element).placement = placement;
    },
    remove(element) {
      asFake(element).removed = true;
    },
  };
}

type Automation =
  | { kind: "set"; value: number; time: number }
  | { kind: "linear"; value: number; time: number }
  | { kind: "target"; value: number; time: number; timeConstant: number };

/** An AudioParam that records its automation and can say what value it has at a time. */
export class FakeParam implements AudioParamLike {
  initial = 1;
  events: Automation[] = [];

  get value(): number {
    return this.initial;
  }
  set value(v: number) {
    this.initial = v;
    this.events = [];
  }
  setValueAtTime(value: number, time: number) {
    this.events.push({ kind: "set", value, time });
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.events.push({ kind: "linear", value, time });
  }
  setTargetAtTime(value: number, time: number, timeConstant: number) {
    this.events.push({ kind: "target", value, time, timeConstant });
  }
  cancelScheduledValues(time: number) {
    this.events = this.events.filter((e) => e.time < time);
  }

  /** The value at an audio time, following Web Audio's rules for set and linear ramp events. */
  at(time: number): number {
    let prevTime = 0;
    let prevValue = this.initial;
    for (const e of [...this.events].sort((a, b) => a.time - b.time)) {
      if (e.time > time) {
        if (e.kind === "linear") return prevValue + ((e.value - prevValue) * (time - prevTime)) / (e.time - prevTime);
        return prevValue;
      }
      prevTime = e.time;
      prevValue = e.value;
    }
    return prevValue;
  }
}

export interface FakeGain extends GainNodeLike {
  readonly gain: FakeParam;
  readonly connections: object[];
  disconnect(): void;
}

export class FakeAudioContext implements AudioContextLike<FakeGain> {
  currentTime = 10;
  state = "running";
  readonly destination = { name: "speakers" };
  readonly gains: FakeGain[] = [];
  readonly calls: string[] = [];
  private readonly listeners: (() => void)[] = [];

  createGain(): FakeGain {
    const node: FakeGain = {
      gain: new FakeParam(),
      connections: [],
      connect: (d: object) => node.connections.push(d),
      disconnect: () => void (node.connections.length = 0),
    };
    this.gains.push(node);
    return node;
  }
  resume() {
    this.calls.push("resume");
    this.setState("running");
    return Promise.resolve();
  }
  suspend() {
    this.calls.push("suspend");
    this.setState("suspended");
    return Promise.resolve();
  }
  close() {
    this.calls.push("close");
    this.setState("closed");
    return Promise.resolve();
  }
  addEventListener(_type: "statechange", listener: () => void) {
    this.listeners.push(listener);
  }
  setState(state: string) {
    if (this.state === state) return;
    this.state = state;
    for (const listener of this.listeners) listener();
  }
}
