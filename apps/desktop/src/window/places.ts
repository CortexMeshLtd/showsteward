/**
 * Where the streamer put each window, by the window's id, whether the dashboard is the compact strip now (D-03), and
 * which of the extra windows are open (D-61): kept in the Core's windows settings. window/memory.ts says when a place is the streamer's own.
 */
import type { WindowPlace, WindowsSettings } from "@showsteward/core";

export interface WindowPlacesDeps {
  /** What the Core has; null when it could not be read. */
  saved: WindowsSettings | null;
  /** Asks the Core again. */
  read: () => Promise<WindowsSettings>;
  save: (value: WindowsSettings) => Promise<unknown>;
  /** A save that failed. */
  notSaved: (err: unknown) => void;
}

export interface WindowPlaces {
  /** Where the streamer left this window; null when they never moved it. */
  home(id: string): WindowPlace | null;
  keep(id: string, place: WindowPlace): void;
  /** The dashboard is the compact strip. */
  compact(): boolean;
  setCompact(on: boolean): void;
  /** The extra windows that were open, by their own ids (window/extra-windows.ts). */
  openExtras(): readonly string[];
  setOpenExtras(ids: readonly string[]): void;
  /** Once every save so far was answered. */
  settled(): Promise<unknown>;
}

export function createWindowPlaces(deps: WindowPlacesDeps): WindowPlaces {
  let value: WindowsSettings = deps.saved ?? { places: {}, compactMode: false, openExtras: [] };
  /** False until what was saved before is known: until then a save would take the other windows' places away (lesson 6). */
  let known = deps.saved !== null;
  let modeChosen = false;
  let extrasChosen = false;
  const saves = new Set<Promise<void>>();

  const save = async (): Promise<void> => {
    if (!known) {
      const before = await deps.read();
      // What was changed here meanwhile is the newer.
      if (!known)
        value = {
          places: { ...before.places, ...value.places },
          compactMode: modeChosen ? value.compactMode : before.compactMode,
          openExtras: extrasChosen ? value.openExtras : before.openExtras,
        };
      known = true;
    }
    await deps.save(value);
  };
  const change = (next: WindowsSettings): void => {
    value = next;
    const saving = save().catch(deps.notSaved);
    saves.add(saving);
    void saving.finally(() => saves.delete(saving));
  };

  return {
    home: (id) => value.places[id] ?? null,
    keep(id, place) {
      // Last, as the one changed last: the Core lets the first ones go when there are too many.
      const { [id]: _before, ...others } = value.places;
      change({ ...value, places: { ...others, [id]: place } });
    },
    compact: () => value.compactMode,
    setCompact(on) {
      modeChosen = true;
      change({ ...value, compactMode: on });
    },
    openExtras: () => value.openExtras,
    setOpenExtras(ids) {
      extrasChosen = true;
      change({ ...value, openExtras: ids });
    },
    settled: () => Promise.all(saves),
  };
}
