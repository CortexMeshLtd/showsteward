/**
 * Taking a watched folder out of the library, from any list that shows one. No file is touched.
 *
 *   const [remove, dialog] = useRemoveFolder();   render {dialog}; <RemoveFolderButton …> or a menu item calls remove(source)
 */
import { useCallback, type ReactElement, type ReactNode } from "react";
import type { MusicSource } from "@showsteward/protocol";
import { Button, useConfirm, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { useMusicActions } from "./actions.js";
import { countWords, folderName } from "./music-format.js";

export function useRemoveFolder(): [remove: (source: MusicSource) => Promise<boolean>, dialog: ReactNode] {
  const bridge = useBridge();
  const toaster = useToaster();
  const { attempt } = useMusicActions();
  const [confirm, dialog] = useConfirm();
  const remove = useCallback(
    async (source: MusicSource): Promise<boolean> => {
      const tracks = source.tracks === 1 ? "Its track leaves" : `Its ${countWords(source.tracks, "track")} leave`;
      const sure = await confirm({
        title: `Remove "${folderName(source.name)}"?`,
        body: `ShowSteward stops watching it. ${tracks} your library. The files stay exactly where they are on your disk. Playlists keep their place for those tracks, in case you add the folder again.`,
        confirmLabel: "Remove folder",
      });
      if (!sure) return false;
      const done = await attempt("The folder was not removed", () => bridge.request("musicLibrary.removeFolder", { id: source.id }));
      if (done) toaster.show({ kind: "done", title: "Folder removed from your library" });
      return Boolean(done);
    },
    [attempt, bridge, confirm, toaster],
  );
  return [remove, dialog];
}

export function RemoveFolderButton({ source, disabled, onRemove }: { source: MusicSource; disabled?: boolean; onRemove: () => void }): ReactElement {
  return (
    <Button
      label={`Remove ${folderName(source.name)}`}
      asWritten
      title="Remove this folder"
      icon="x"
      iconOnly
      size="sm"
      variant="ghost"
      disabled={disabled ?? false}
      onClick={onRemove}
    />
  );
}
