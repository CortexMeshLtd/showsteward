/**
 * The streamer's own notes and labels on music sources (`musicLibrary.setNote` and `setLabel`). A Plex
 * library's note is found by its name, because its source's id is the Core's own; with two of the same
 * name neither can be told apart here, so the note is left out rather than put on the wrong one.
 */
import type { MusicLabel, MusicSource } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import { useBridge } from "../../bridge.js";
import type { SaveText } from "../../shell/saved-text.js";
import { musicFailure } from "../failure.js";
import type { Live } from "../live.js";
import { usePatchSaver } from "../patch-saver.js";

export interface Notes {
  /** The sources with the labels being saved over them; null until they are known. */
  sources: MusicSource[] | null;
  note: (source: MusicSource) => { text: string; save: SaveText };
  forPlex: (library: string) => { text: string; save: SaveText } | undefined;
  setLabel: (source: string, label: MusicLabel) => void;
}

export function useNotes(live: Live<{ sources: MusicSource[] }>): Notes {
  const bridge = useBridge();
  const toaster = useToaster();
  const labels = usePatchSaver<Record<string, MusicLabel>>(
    async (patch) => {
      for (const [source, label] of Object.entries(patch)) if (label) await bridge.request("musicLibrary.setLabel", { source, label });
      await live.refresh();
    },
    (err) => toaster.show({ kind: "problem", title: "The label was not changed", text: musicFailure(err) }),
  );
  const sources = live.value?.sources.map((s) => ({ ...s, label: labels.waiting[s.id] ?? s.label })) ?? null;
  const note: Notes["note"] = (source) => ({
    text: source.note,
    save: async (text) => {
      try {
        await bridge.request("musicLibrary.setNote", { source: source.id, note: text.trim() });
        await live.refresh();
        return null;
      } catch (err) {
        return musicFailure(err);
      }
    },
  });
  return {
    sources,
    note,
    forPlex: (library) => {
      const found = sources?.filter((s) => s.provider === "plex" && s.name === library) ?? [];
      return found.length === 1 ? note(found[0]!) : undefined;
    },
    setLabel: (source, label) => labels.change({ [source]: label }),
  };
}
