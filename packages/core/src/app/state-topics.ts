/**
 * The topics a window gets the current state of as it subscribes, each described once: its name, its state now, and what
 * tells of a change. The first state and the later ones come from the same entry, so a topic can't have one without the
 * other (ARCH-01).
 */
import type { AppContract, TopicName, TopicPayload } from "@showsteward/protocol";
import type { TopicSnapshots } from "../ipc/index.js";

type Payload<T extends TopicName<AppContract>> = TopicPayload<AppContract, T>;
export type Publish = <T extends TopicName<AppContract>>(topic: T, payload: Payload<T>) => void;

export interface StateTopic {
  readonly name: TopicName<AppContract>;
  /** The state now. Undefined: nothing to say yet. */
  readonly get: () => unknown;
  /** Publishes each change from now on, until the function it returns is called. Null: its own part publishes it. */
  readonly follow: ((publish: Publish) => () => void) | null;
}

/**
 * One topic. `changes` subscribes `say` to the state's changes: `(say) => recaps.subscribe(say)`. Null only when the part
 * publishes it by itself, as it does more than pass a state on (at most once a second, only while running, only parts).
 */
export function stateTopic<T extends TopicName<AppContract>>(
  name: T,
  get: () => Payload<T> | undefined,
  changes: ((say: (state: Payload<T>) => void) => () => void) | null,
): StateTopic {
  return { name, get, follow: changes && ((publish) => changes((state) => publish(name, state))) };
}

/** The usual one: a part with a `state()` and a `subscribe()` that hands each new state on. */
export function partTopic<T extends TopicName<AppContract>>(
  name: T,
  part: { state(): Payload<T>; subscribe(say: (state: Payload<T>) => void): () => void },
): StateTopic {
  return stateTopic(
    name,
    () => part.state(),
    (say) => part.subscribe(say),
  );
}

/** Has something true to say while the Core is still reading its settings. */
const EARLY: ReadonlySet<TopicName<AppContract>> = new Set(["diagnostics.health"]);

/**
 * For the IPC server. Two entries for one topic are a mistake, so they throw. A window can connect before the settings are
 * open: until `ready` it gets no state, and the Core's start sends it what it follows (lesson early-window-gets-its-states).
 */
export function snapshotsOf(topics: readonly StateTopic[], ready: () => boolean): TopicSnapshots<AppContract> {
  const snapshots: Record<string, () => unknown> = {};
  for (const { name, get } of topics) {
    if (snapshots[name]) throw new Error(`The topic ${name} is described twice`);
    snapshots[name] = EARLY.has(name) ? get : () => (ready() ? get() : undefined);
  }
  return snapshots;
}

/** Publishes every topic's changes from now on. The functions it returns stop that. */
export const followTopics = (topics: readonly StateTopic[], publish: Publish): (() => void)[] =>
  topics.flatMap(({ follow }) => (follow ? [follow(publish)] : []));
