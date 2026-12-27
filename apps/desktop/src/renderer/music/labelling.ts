/** Changing a source's label and its note (S-M02, S-M04). */
import { useCallback } from "react";
import { MUSIC_LABEL_WORDS, type MusicLabel, type MusicSource } from "@showsteward/protocol";
import { useToaster, spelt } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import type { SaveText } from "../shell/saved-text.js";
import { useMusicActions } from "./actions.js";
import { musicFailure } from "./failure.js";
import { folderName } from "./music-format.js";

export function useLabelling(): {
  /** The whole source, or a folder inside it; null gives that folder the label of the one it is in. */
  relabel: (source: MusicSource, path: string, label: MusicLabel | null) => void;
  note: (source: MusicSource) => { text: string; save: SaveText };
} {
  const bridge = useBridge();
  const toaster = useToaster();
  const { attempt } = useMusicActions();
  const relabel = useCallback(
    (source: MusicSource, path: string, label: MusicLabel | null): void =>
      void attempt("The label was not changed", async () => {
        await bridge.request("musicLibrary.setLabel", { source: source.id, ...(path ? { path } : {}), label });
        toaster.show({
          kind: "done",
          title: label ? spelt`Labelled ${MUSIC_LABEL_WORDS[label]}` : "It has its folder's label again",
          text: folderName(path || source.name),
        });
      }),
    [bridge, toaster, attempt],
  );
  const note = (source: MusicSource): { text: string; save: SaveText } => ({
    text: source.note,
    save: async (text) => {
      try {
        await bridge.request("musicLibrary.setNote", { source: source.id, note: text.trim() });
        return null;
      } catch (err) {
        return musicFailure(err);
      }
    },
  });
  return { relabel, note };
}
