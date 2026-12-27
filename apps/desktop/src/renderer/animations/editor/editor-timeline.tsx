/**
 * Play and pause for the editor's views (the Simple view's transport, the timeline's bar, Effects,
 * Space anywhere in the editor). The Timeline view's timeline itself, at both heights, is
 * timeline-detail/detail-timeline.tsx (UX-023: one timeline component), laid out by
 * timeline-detail/timeline-detail.tsx.
 */
import type { EditorApi } from "./use-editor.js";

/**
 * Play or pause where it is. Play starts again from the start when at the end, and from just before
 * a changed entrance or exit after one was changed (the store's replayFrom), so the change is seen.
 */
export function togglePlay(editor: EditorApi): void {
  const s = editor.store.getState();
  if (s.playing) {
    editor.store.setPlaying(false);
    return;
  }
  if (s.replayFrom !== null) editor.store.seek(s.replayFrom);
  else if (s.playhead >= s.doc.durationMs) editor.store.seek(0);
  editor.store.setPlaying(true);
}
