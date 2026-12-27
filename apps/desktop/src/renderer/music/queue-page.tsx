/** S-M06: what is playing, what is up next (its order changed by dragging or with the keyboard), and what has played. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import type { MusicQueue, MusicTrack } from "@showsteward/protocol";
import { Button, EmptyState, Icon, Tabs, useConfirm, useToaster } from "@showsteward/ui";
import { copyText } from "../app-pages/app-pages-data.js";
import { useBridge } from "../bridge.js";
import { timeOfDay } from "../clock.js";
import { useMusicActions } from "./actions.js";
import { artistLine, countWords, lastsWords, moved, numberWords, playlistHref, queueName, trackKey } from "./music-format.js";
import { useKept } from "./library.js";
import { PageHead, Waiting } from "./page-parts.js";
import { timeWords, TrackRow, TrackTable, useMusicState, type TrackColumns } from "./shared.js";
import { useMusicTopic } from "./topics.js";
import { NameDialog } from "./track-menu.js";

/**
 * The queue, with the streamer's own changes shown at once. While one is on its way the Core's
 * messages are from before it, so they wait; then the queue is read again and they count once more.
 */
function useQueue(): {
  queue: MusicQueue | null;
  change: (edit: (items: MusicQueue["items"]) => MusicQueue["items"], send: () => Promise<unknown>) => Promise<void>;
} {
  const bridge = useBridge();
  const sent = useMusicTopic("music.queue");
  const [own, setOwn] = useState<MusicQueue | null>(null);
  const shown = own ?? sent;
  const latest = useRef(shown);
  latest.current = shown;
  const waiting = useRef(0);
  const line = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (waiting.current === 0) setOwn(null);
  }, [sent]);
  const change: ReturnType<typeof useQueue>["change"] = async (edit, send) => {
    const was = latest.current;
    if (!was) return;
    waiting.current++;
    const next = { ...was, items: edit(was.items) };
    latest.current = next;
    setOwn(next);
    const mine = line.current.then(send);
    line.current = mine.catch(() => undefined);
    try {
      await mine;
    } finally {
      waiting.current--;
      if (waiting.current === 0) {
        const fresh = await bridge.request("music.getQueue", {}).catch(() => null);
        if (waiting.current === 0) setOwn(fresh);
      }
    }
  };
  return { queue: shown, change };
}

/** The queue's own width from which Played is a column beside Up next: a 1,600 px window (UX-089). */
const WIDE_QUEUE = 1300;

/** Whether the queue is wide enough for Played beside Up next, by its own width; give `setBox` to its element as its ref. */
function useWide(): [wide: boolean, setBox: (el: HTMLDivElement | null) => void] {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    if (!box) return;
    const read = (): void => setWide(box.clientWidth >= WIDE_QUEUE);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(box);
    return () => watch.disconnect();
  }, [box]);
  return [wide, setBox];
}

export function QueuePage(): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const { attempt, setMode, open } = useMusicActions();
  const state = useMusicState({ tick: false });
  const { queue, change } = useQueue();
  const live = useMusicTopic("stream.live")?.live ?? false;
  const [confirm, confirmDialog] = useConfirm();
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useKept("queue:tab", 0);
  const [wide, setBox] = useWide();
  if (!queue || !state) return <Waiting />;
  const { items, played } = queue;
  const track = state.status === "idle" || state.status === "stopped" ? null : state.track;
  const upNext = items.reduce((ms, { track: t, skipped }) => ms + (skipped || t.excluded ? 0 : t.durationMs), 0);

  const move = (from: number, to: number): void => {
    const item = items[from];
    if (!item) return;
    void attempt("The order did not change", () =>
      change(
        (list) => {
          const at = list.findIndex((i) => i.key === item.key);
          return at < 0 ? list : moved(list, at, Math.min(to, list.length - 1));
        },
        () => bridge.request("music.queueMove", { key: item.key, toIndex: to }),
      ),
    );
  };

  /** Takes tracks out of the queue, with one Undo for all of them. */
  const remove = async (gone: readonly MusicQueue["items"][number][]): Promise<void> => {
    if (gone.length === 0) return;
    const keys = new Set(gone.map((i) => i.key));
    const one = gone.length === 1 ? gone[0]!.track.title : countWords(gone.length, "track");
    const done = await attempt(`${one} ${gone.length === 1 ? "was" : "were"} not removed`, () =>
      change(
        (list) => list.filter((i) => !keys.has(i.key)),
        async () => {
          for (const item of gone) await bridge.request("music.queueRemove", { key: item.key });
        },
      ),
    );
    if (!done) return;
    toaster.show({
      kind: "done",
      title: "Removed from the queue",
      text: one,
      lifetimeMs: 10_000,
      action: {
        label: "Undo",
        run: () =>
          void attempt(`${one} ${gone.length === 1 ? "was" : "were"} not put back`, async () => {
            for (const item of gone) await bridge.request("music.queueRestore", { key: item.key });
          }),
      },
    });
  };

  const clear = async (): Promise<void> => {
    const sure = await confirm({
      title: "Clear the queue?",
      body: [
        items.length === 1 ? "The track that is up next is removed." : `The ${countWords(items.length, "track")} that are up next are removed.`,
        track ? "The track that's playing carries on." : null,
      ]
        .filter(Boolean)
        .join(" "),
      confirmLabel: "Clear queue",
      tone: "primary",
    });
    if (!sure) return;
    const done = await attempt("The queue was not cleared", () =>
      change(
        () => [],
        () => bridge.request("music.queueClear", {}),
      ),
    );
    if (done) toaster.show({ kind: "done", title: "Queue cleared" });
  };

  const save = (name: string): void =>
    void attempt("The playlist was not saved", async () => {
      const made = await bridge.request("music.queueSave", { name });
      toaster.show({
        kind: "done",
        title: `Saved as ${name}`,
        text: countWords(made.added, "track"),
        action: { label: "Open it", run: () => open(playlistHref(made.id)) },
      });
    });

  const copy = async (): Promise<void> => {
    const lines = played.filter((p) => p.skippedWhy === null).map((p) => `${timeOfDay(p.at)} ${p.track.artist ? `${p.track.artist} - ` : ""}${p.track.title}`);
    const ok = await copyText(lines.join("\n"));
    toaster.show(ok ? { kind: "done", title: "Track list copied" } : { kind: "problem", title: "The track list was not copied", text: "Try again." });
  };

  const savable = items.length + (track ? 1 : 0);
  const nextPanel = (
    <section aria-labelledby="mus-next" className="stack mus-q-next">
      <div className="row mus-part mus-q-head">
        <h2 id="mus-next" className="sec-title">{`Up next · ${numberWords(items.length)}`}</h2>
        {items.length > 0 && <span className="small muted">{[lastsWords(upNext), queue.from && `from ${queue.from}`].filter(Boolean).join(" · ")}</span>}
      </div>
      {track && <NowRow track={track} from={queue.from} />}
      {items.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="layers"
            title="Nothing is up next"
            text="Play an album or a playlist, or choose Add to queue in a track's menu."
            action={
              <a className="btn" href="#music/playlists">
                Choose a playlist
              </a>
            }
          />
        </div>
      ) : (
        <TrackTable
          label="Up next"
          count={items.length}
          itemKey={(i) => items[i]?.key ?? null}
          trackAt={(i) => items[i]?.track}
          columns={UP_NEXT}
          onMove={move}
          barMore={(ticked, untick) => (
            <Button
              label="Remove from queue"
              icon="x"
              size="sm"
              onClick={() => {
                untick();
                void remove(ticked.map((row) => items[row.index]!).filter(Boolean));
              }}
            />
          )}
        >
          {(i, tab, tick) => {
            const item = items[i]!;
            const { track: t, skipped } = item;
            return (
              <TrackRow
                track={t}
                tick={tick}
                number={numberWords(i + 1)}
                grip
                note={
                  skipped
                    ? t.available
                      ? "will be skipped because you're live"
                      : (t.why ?? "can't play now, so it will be skipped")
                    : !t.available
                      ? t.why
                      : t.excluded
                        ? "passed over"
                        : null
                }
                dimmed={skipped || !t.available || t.excluded}
                tab={tab}
                end={
                  <Button
                    label={`Remove ${t.title} from the queue`}
                    asWritten
                    title="Remove from queue"
                    icon="x"
                    iconOnly
                    variant="ghost"
                    size="sm"
                    tabIndex={tab}
                    data-col="remove"
                    onClick={() => void remove([item])}
                  />
                }
              />
            );
          }}
        </TrackTable>
      )}
      {queue.afterwards && <p className="small dim mus-under">{queue.afterwards}</p>}
    </section>
  );
  const playedPanel = (
    <section aria-labelledby="mus-done" className="stack mus-q-played">
      <div className="row mus-part mus-q-head">
        <h2 id="mus-done" className="sec-title">{`${live ? "Played this stream" : "Played since ShowSteward started"} · ${numberWords(played.length)}`}</h2>
        <span className="spacer" />
        {played.length > 0 && <span className="small muted">newest first</span>}
        <Button label="Copy track list" icon="copy" variant="ghost" size="sm" disabled={played.length === 0} onClick={() => void copy()} />
      </div>
      {played.length === 0 ? (
        <div className="card">
          <EmptyState icon="clock" title="Nothing has played yet" text="Each track shows here once it has played, with the time it started." />
        </div>
      ) : (
        <TrackTable
          label="Played"
          count={played.length}
          itemKey={(i) => (played[i] ? `${played[i].at} ${trackKey(played[i].track)}` : null)}
          trackAt={(i) => played[i]?.track}
          columns={PLAYED}
        >
          {(i, tab) => {
            const p = played[i]!;
            return (
              <TrackRow
                track={p.track}
                number={timeOfDay(p.at)}
                note={p.skippedWhy ?? (p.requestedBy ? `requested by ${p.requestedBy}` : null)}
                dimmed={p.skippedWhy !== null}
                tab={tab}
                // A track the web player played is on its site, not in the library: there is nothing here to play.
                {...(p.track.provider === "web" ? { onPlay: null } : {})}
              />
            );
          }}
        </TrackTable>
      )}
    </section>
  );
  return (
    <div className="stack-lg">
      <PageHead crumb="Queue" title="Queue" text="What's playing, what's coming, and what has played this stream.">
        <Button label="Shuffle" icon="shuffle" pressed={state.shuffle} onClick={() => void setMode({ shuffle: !state.shuffle })} />
        <Button label="Save as playlist" icon="save" disabled={savable === 0} onClick={() => setSaving(true)} />
        <Button label="Clear" icon="trash" variant="ghost" disabled={items.length === 0} onClick={() => void clear()} />
      </PageHead>

      {/* Two tabs; from 1,600 px wide, Played is a column beside Up next instead (UX-089, app.css .mus-queue). */}
      <div className={wide ? "mus-queue wide" : "mus-queue"} ref={setBox}>
        {wide ? (
          <>
            {nextPanel}
            {playedPanel}
          </>
        ) : (
          <Tabs
            label="The queue"
            value={tab}
            onChange={setTab}
            panelClassName="mus-q-panel"
            tabs={[
              { label: `Up next · ${numberWords(items.length)}`, panel: nextPanel },
              { label: `Played · ${numberWords(played.length)}`, panel: playedPanel },
            ]}
          />
        )}
      </div>

      {saving && (
        <NameDialog
          title="Save the queue as a playlist"
          text={saveWords(track !== null, items.length)}
          value={queueName(new Date())}
          confirmLabel="Save playlist"
          onDone={(name) => {
            setSaving(false);
            if (name) save(name);
          }}
        />
      )}
      {confirmDialog}
    </div>
  );
}

/** Up next: its place (its grip on hover), ticks, Title, Artist, Album, source, label, time, and Remove. */
const UP_NEXT: Partial<TrackColumns> = { ticks: true, num: "number" };
/** Played: the time it played, Title, Artist (under it in the narrow column), why it was passed over, time. */
const PLAYED: Partial<TrackColumns> = { num: "time", art: false, c: null, source: false };

function saveWords(playing: boolean, next: number): string {
  if (!playing) return next === 1 ? "Saves the track that is up next." : `Saves the ${next} tracks that are up next.`;
  if (next === 0) return "Saves the track that's playing.";
  return `Saves the track that's playing and the ${next === 1 ? "one that is" : `${next} that are`} up next.`;
}

/**
 * One line at the top of Up next for what is playing (UX-089): the player bar has its controls. Its own
 * component, so the position counting on does not draw the lists again every second.
 */
function NowRow({ track, from }: { track: MusicTrack; from: string | null }): ReactElement {
  const state = useMusicState();
  const paused = state?.status === "paused";
  const at = state && state.track && trackKey(state.track) === trackKey(track) ? state : null;
  const where = [
    at && at.durationSec > 0 ? `${timeWords(at.positionSec)} of ${timeWords(at.durationSec)}` : null,
    state?.requestedBy ? `requested by ${state.requestedBy}` : from ? `from ${from}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="card row mus-now-row" role="group" aria-label={paused ? "Paused" : "Now playing"}>
      <Icon name={paused ? "pause" : "volume"} size="sm" className="mus-playing" />
      <b>{paused ? "Paused:" : "Now:"}</b>
      <span className="truncate" title={[track.title, track.artist].filter(Boolean).join(" · ")}>
        {`${track.title} · ${artistLine(track, false)}`}
      </span>
      <span className="spacer" />
      {where && <span className="small muted num">{where}</span>}
    </div>
  );
}
