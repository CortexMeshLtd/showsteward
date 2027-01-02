/**
 * X-19 "The overlay is muted in OBS": whether the overlay's source is muted in OBS's mixer. Read
 * when OBS connects and when the source appears or is renamed; kept current by OBS's
 * InputMuteStateChanged event. Null while OBS isn't connected or the source isn't found.
 */
import type { Obs, ObsData } from "../obs/index.js";
import type { Logger } from "../ports/index.js";

export interface OverlayMuteWatch {
  start(): void;
  stop(): void;
  /** The scene on air was looked at: read again where the overlay's source is another one now, or is known at last. */
  look(): void;
  muted(): boolean | null;
}

const READ_AGAIN_ON: ReadonlySet<string> = new Set(["CurrentSceneCollectionChanged", "InputCreated", "InputRemoved", "InputNameChanged"]);

export function createOverlayMuteWatch(deps: {
  obs: Pick<Obs, "state" | "subscribe" | "onEvent" | "call">;
  /** The overlay source's name in OBS (it may have been found by its address under another name). */
  sourceName: () => string;
  onChange: () => void;
  logger: Logger;
}): OverlayMuteWatch {
  let value: boolean | null = null;
  let generation = 0;
  /** The source it was last read of. */
  let readOf: string | null = null;
  let wasConnected = false;
  const offs: (() => void)[] = [];
  const connected = (): boolean => deps.obs.state().status === "connected";

  function set(next: boolean | null): void {
    if (next === value) return;
    value = next;
    deps.onChange();
  }

  async function read(): Promise<void> {
    const mine = ++generation;
    readOf = null;
    if (!connected()) return set(null);
    readOf = deps.sourceName();
    try {
      const answer = await deps.obs.call("GetInputMute", { inputName: readOf });
      if (mine === generation) set(typeof answer.inputMuted === "boolean" ? answer.inputMuted : null);
    } catch {
      // No such source (yet): unknown, not muted.
      if (mine === generation) set(null);
    }
  }

  return {
    start() {
      wasConnected = connected();
      offs.push(
        deps.obs.subscribe(() => {
          const now = connected();
          if (now === wasConnected) return;
          wasConnected = now;
          void read();
        }),
        deps.obs.onEvent((type: string, data: ObsData) => {
          if (type === "InputMuteStateChanged" && data.inputName === deps.sourceName() && typeof data.inputMuted === "boolean") {
            generation++;
            set(data.inputMuted);
          } else if (READ_AGAIN_ON.has(type)) void read();
        }),
      );
      if (wasConnected) void read();
    },
    stop() {
      generation++;
      for (const off of offs.splice(0)) off();
    },
    look() {
      if (readOf !== null && deps.sourceName() !== readOf) void read();
    },
    muted: () => (connected() ? value : null),
  };
}
