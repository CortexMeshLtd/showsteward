/** D-16, the Music panel's queue: what is up next, dragged into another order by its grip (or with Alt and the arrow keys), taken out, saved as a playlist or cleared. */
import { useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import { MUSIC_LIMITS, type MusicQueue } from "@showsteward/protocol";
import { Button, Dialog, Field, useConfirm, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { musicFailure } from "../music/failure.js";
import type { Live } from "../music/live.js";
import { Artwork, ExcludedChip, lengthWords, SourceChip } from "../music/shared.js";
import { Grip, TRACK_ROW, Windowed } from "../music/windowed.js";
import { countWords } from "../music/setup/plex-format.js";
import type { MusicPlayer } from "./music-player.js";

export function QueueTab({ player, live }: { player: MusicPlayer; live: Live<MusicQueue> }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const [saving, setSaving] = useState(false);
  const items = live.value?.items ?? [];
  const usable = live.connected;

  const move = async (from: number, toIndex: number): Promise<void> => {
    const key = items[from]?.key;
    if (key === undefined || !usable) return;
    if (await player.act("The queue was not changed", () => bridge.request("music.queueMove", { key, toIndex }))) await live.refresh();
  };

  const remove = async (key: string): Promise<void> => {
    if (await player.act("The track was not removed", () => bridge.request("music.queueRemove", { key }))) {
      toaster.show({ kind: "done", title: "Removed from the queue" });
      await live.refresh();
    }
  };
  const clear = async (): Promise<void> => {
    const sure = await confirm({
      title: "Clear the queue?",
      body: `The ${countWords(items.length, "track")} that ${items.length === 1 ? "is" : "are"} up next ${items.length === 1 ? "is" : "are"} removed. The track that's playing carries on.`,
      confirmLabel: "Clear queue",
      tone: "primary",
    });
    if (sure && (await player.act("The queue was not cleared", () => bridge.request("music.queueClear", {})))) {
      toaster.show({ kind: "done", title: "Queue cleared" });
      await live.refresh();
    }
  };

  return (
    <div className="panel-body flush scroll music-queue" id="music-queue">
      <div className="row music-queue-head">
        <b>Up next</b>
        <span className="spacer" />
        <Button label="Save as playlist" size="sm" variant="ghost" disabled={!usable || items.length === 0} onClick={() => setSaving(true)} />
        <Button label="Clear" size="sm" variant="ghost" disabled={!usable || items.length === 0} onClick={() => void clear()} />
      </div>
      {items.length === 0 ? (
        <p className="small muted music-queue-none">{live.value ? live.value.afterwards || "Nothing is up next." : (live.problem ?? "One moment…")}</p>
      ) : (
        <Windowed count={items.length} label="Up next" itemKey={(i) => items[i]!.key} row={TRACK_ROW} onMove={(from, to) => void move(from, to)}>
          {(i, tab) => {
            const { key, track, skipped } = items[i]!;
            const why = skipped
              ? "will be skipped because you're live"
              : !track.available
                ? (track.why ?? "can't be played now")
                : track.excluded
                  ? "passed over"
                  : null;
            return (
              <div className={skipped || track.excluded ? "item hover music-skip" : "item hover"}>
                <Grip name={track.title} tab={tab} disabled={!usable} />
                <Artwork src={track.artwork} of={track.album ?? track.title} size={32} />
                <div className="grow">
                  <div className="t truncate">{track.title}</div>
                  <div className="s truncate">{[track.artist, why].filter(Boolean).join(" · ")}</div>
                </div>
                {track.excluded ? <ExcludedChip /> : <SourceChip provider={track.provider} />}
                <span className="dim num music-length">{lengthWords(track.durationMs)}</span>
                <Button
                  label={`Remove ${track.title}`}
                  asWritten
                  title="Remove from queue"
                  icon="x"
                  iconOnly
                  size="sm"
                  variant="ghost"
                  tabIndex={tab}
                  data-col="remove"
                  disabled={!usable}
                  onClick={() => void remove(key)}
                />
              </div>
            );
          }}
        </Windowed>
      )}
      {saving && <SaveQueue count={items.length} playing={player.state?.track != null} onClose={() => setSaving(false)} />}
      {confirmDialog}
    </div>
  );
}

/** "Save the queue as a playlist" (S-M06's words). */
function SaveQueue({ count, playing, onClose }: { count: number; playing: boolean; onClose: () => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const wanted = name.trim();
    if (!wanted) return setProblem("Give it a name.");
    if (busy) return;
    setBusy(true);
    try {
      await bridge.request("music.queueSave", { name: wanted });
      toaster.show({ kind: "done", title: `Saved as ${wanted}` });
      dialog.current?.close();
    } catch (err) {
      setProblem(musicFailure(err));
    } finally {
      setBusy(false);
    }
  };
  const next = `${count} that ${count === 1 ? "is" : "are"} up next`;
  return (
    <Dialog ref={dialog} labelledBy={id} onClose={onClose}>
      <form className="col" onSubmit={(event) => void submit(event)}>
        <h2 id={id}>Save the queue as a playlist</h2>
        <p>{playing ? `Saves the track that's playing and the ${next}.` : `Saves the ${next}.`}</p>
        <Field label="Name" error={problem ?? undefined}>
          <input className="input" maxLength={MUSIC_LIMITS.playlistName} value={name} onChange={(event) => setName(event.currentTarget.value)} />
        </Field>
        <div className="row end">
          <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close()} />
          <Button label="Save playlist" variant="primary" type="submit" busy={busy} />
        </div>
      </form>
    </Dialog>
  );
}
