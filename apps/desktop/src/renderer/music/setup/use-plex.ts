/**
 * Plex as the set-up screens use it: what the Core last said, and the changes, each with its own words
 * when it fails. Libraries are saved as the whole list to include (`plex.setLibraries`), so a change to
 * one is put over the newest list the Core has given, never over the list as it was drawn.
 */
import { useRef, useState } from "react";
import type { MusicLabel, PlexState } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../../bridge/api.js";
import { useBridge } from "../../bridge.js";
import { musicFailure } from "../failure.js";
import { useMusicLive, type Live } from "../live.js";
import { usePatchSaver } from "../patch-saver.js";
import type { PlexLibrary } from "./plex-format.js";

type LibraryChange = Partial<{ included: boolean; label: MusicLabel }>;
type Options = Pick<PlexState, "tellPlex" | "showPlaylists">;

/** The libraries with the changes not answered yet over them. */
export function withChanges(libraries: readonly PlexLibrary[], changes: Readonly<Record<string, LibraryChange | undefined>>): PlexLibrary[] {
  return libraries.map((library) => ({ ...library, ...changes[library.key] }));
}

/** What `plex.setLibraries` takes: every library to include, with its label. */
export const toInclude = (libraries: readonly PlexLibrary[]): { key: string; label: MusicLabel }[] =>
  libraries.filter((l) => l.included).map(({ key, label }) => ({ key, label }));

export interface Plex {
  live: Live<PlexState>;
  /** As the Core has them, with what is being saved over them. */
  libraries: PlexLibrary[];
  options: Options;
  changeLibrary: (key: string, change: LibraryChange) => void;
  changeOptions: (change: Partial<Options>) => void;
  /**
   * Runs one action at a time; `busy` names it. True once it is done; false when it failed, which has
   * been said: in a notice, or by `say` on a page that has its own place for it (W-13).
   */
  run: (name: string, title: string, act: () => Promise<void>, say?: (why: string) => void) => Promise<boolean>;
  busy: string | null;
}

export function usePlex(connection: ConnectionState | null): Plex {
  const bridge = useBridge();
  const toaster = useToaster();
  const live = useMusicLive("plex.state", connection);
  const newest = useRef<PlexState | null>(null);
  newest.current = live.value;
  const [busy, setBusy] = useState<string | null>(null);
  const notSaved = (err: unknown): number => toaster.show({ kind: "problem", title: "Not saved", text: musicFailure(err) });

  const changes = useRef<Record<string, LibraryChange | undefined>>({});
  const saver = usePatchSaver<Record<string, LibraryChange | undefined>>(async () => {
    const libraries = withChanges(newest.current?.libraries ?? [], changes.current);
    await bridge.request("plex.setLibraries", { libraries: toInclude(libraries) });
    await live.refresh();
  }, notSaved);
  changes.current = saver.waiting;

  const options = usePatchSaver<Options>(async (patch) => {
    await bridge.request("plex.setOptions", patch);
    await live.refresh();
  }, notSaved);

  return {
    live,
    libraries: withChanges(live.value?.libraries ?? [], saver.waiting),
    options: { tellPlex: live.value?.tellPlex ?? true, showPlaylists: live.value?.showPlaylists ?? true, ...options.waiting },
    changeLibrary: (key, change) => {
      const merged = { ...changes.current[key], ...change };
      changes.current = { ...changes.current, [key]: merged };
      saver.change({ [key]: merged });
    },
    changeOptions: options.change,
    busy,
    run: async (name, title, act, say = (text) => void toaster.show({ kind: "problem", title, text })) => {
      setBusy(name);
      try {
        await act();
        return true;
      } catch (err) {
        say(musicFailure(err));
        return false;
      } finally {
        setBusy(null);
      }
    },
  };
}
