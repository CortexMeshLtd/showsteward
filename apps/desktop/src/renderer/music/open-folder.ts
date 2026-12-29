/** Opening a music folder in the computer's own file manager, from the Library and from Settings (S-M02, S-M10). */
import { useBridge } from "../bridge.js";
import { useMusicActions } from "./actions.js";

export function useOpenFolder(): [words: string, open: (source: string, path?: string) => void] {
  const bridge = useBridge();
  const { attempt } = useMusicActions();
  return [
    navigator.platform.startsWith("Mac") ? "Show in Finder" : "Open in File Explorer",
    (source, path = "") => void attempt("The folder did not open", () => bridge.music.openFolder(source, path)),
  ];
}
