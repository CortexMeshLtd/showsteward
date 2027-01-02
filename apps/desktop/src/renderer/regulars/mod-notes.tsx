/**
 * Notes from mods on a viewer (decision record 64: S-46-mods in Viewers, D-09-mods in the viewer card). A mod allowed
 * "Add notes of their own" (S-55) writes one from the mod view (MV-11). Here each shows under the streamer's own
 * note, in the mod colour with the mod's name and "(mod view)", never as the streamer's, with Delete
 * (`modView.removeNote`) and its Undo in the toast (`modView.restoreNote`), as the other deletes have. With none, the part isn't drawn at all. A note's words are the mod's, so they only ever go
 * in as text.
 */
import { useId, useState, type ReactElement } from "react";
import type { RegularPerson } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { NO_ANSWER } from "./roles.js";
import { dateLocale } from "../language.js";
import { whyNot } from "../shell/why-not.js";

export type ModNote = NonNullable<RegularPerson["modNotes"]>[number];

/** How long a deleted note's Undo stays in its toast. */
const UNDO_MS = 10_000;

/** "PixelWarden (mod view)": whose a note is, always with "(mod view)". */
export const modNoteBy = (note: Pick<ModNote, "byName" | "byLogin">): string => `${note.byName || note.byLogin} (mod view)`;

/** "today", "yesterday", "20 Dec", "20 Dec 2025": when the note was last written. */
export function modNoteWhen(at: number, now: number): string {
  const day = (ms: number): number => {
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const days = Math.round((day(now) - day(at)) / (24 * 60 * 60_000));
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Date(at).toLocaleDateString(dateLocale(), { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

/** S-46-mods' line in the list: "PixelWarden (mod view): Doesn't want Zelda spoilers, warn others kindly." */
export function ModNoteLines({ notes }: { notes: readonly ModNote[] | undefined }): ReactElement | null {
  if (!notes || notes.length === 0) return null;
  return (
    <>
      {notes.map((note) => (
        <div key={note.byUserId} className="small vw-mod-line" title={`${modNoteBy(note)}: ${note.text}`}>
          {modNoteBy(note)}: {note.text}
        </div>
      ))}
    </>
  );
}

/** D-09-mods and S-46-mods' "From your mods", under the streamer's note, each with Delete. */
export function ModNotesPart({
  viewerId,
  notes,
  now = Date.now(),
}: {
  viewerId: string;
  notes: readonly ModNote[] | undefined;
  now?: number;
}): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const id = useId();
  // Deleted here and answered by the Core: gone until the next read of the person has it gone too.
  const [deleted, setDeleted] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const shown = (notes ?? []).filter((n) => !deleted.includes(n.byUserId));
  if (shown.length === 0) return null;
  const putBack = async (note: ModNote): Promise<void> => {
    try {
      const answer = await bridge.request("modView.restoreNote", { viewerId, byUserId: note.byUserId });
      if (answer.ok) {
        setDeleted((d) => d.filter((by) => by !== note.byUserId));
        toaster.show({ kind: "done", title: `${note.byName || note.byLogin}'s note is back` });
      } else toaster.show({ kind: "problem", title: "Not put back", text: answer.message ?? NO_ANSWER });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not put back", text: whyNot(err, NO_ANSWER) });
    }
  };
  const remove = async (note: ModNote): Promise<void> => {
    setBusy(note.byUserId);
    try {
      const answer = await bridge.request("modView.removeNote", { viewerId, byUserId: note.byUserId });
      if (answer.ok) {
        setDeleted((d) => [...d, note.byUserId]);
        toaster.show({
          kind: "done",
          title: `${note.byName || note.byLogin}'s note deleted`,
          action: { label: "Undo", run: () => void putBack(note) },
          lifetimeMs: UNDO_MS,
        });
      } else toaster.show({ kind: "problem", title: "Not deleted", text: answer.message ?? NO_ANSWER });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not deleted", text: whyNot(err, NO_ANSWER) });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="col vw-mod-notes" role="group" aria-labelledby={`${id}-h`}>
      <span className="label" id={`${id}-h`}>
        From your mods
      </span>
      {shown.map((note) => (
        <div key={note.byUserId} className="vw-mod-note">
          <span className="vw-mod-text">{note.text}</span>
          <div className="row">
            <span className="grow vw-mod-by">
              {modNoteBy(note)} · {modNoteWhen(note.at, now)}
            </span>
            <button
              type="button"
              className="btn ghost sm danger"
              aria-label={`Delete ${note.byName || note.byLogin}'s note`}
              disabled={busy === note.byUserId}
              onClick={() => void remove(note)}
            >
              Delete
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
