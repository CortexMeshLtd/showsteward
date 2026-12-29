/**
 * The page of an animation that is a video (S-O88): which file, where on the screen, how big and how loud, and whether a name tag
 * says who set it off. It saves as it goes, and beside it is how it looks over a stand-in for the game.
 */
import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { ANIMATION_LIMITS, type AnimationEntry, type Asset, type PlayerTheme, type VideoAnimation } from "@showsteward/protocol";
import { Banner, Button, Chip, PageHeader, Slider, Switch, type Crumb } from "@showsteward/ui";
import { TimeLine, useAlertClock } from "../alert-looks/time-line.js";
import { AssetPicker } from "../assets/asset-picker.js";
import { useBridge } from "../bridge.js";
import { useFormSaver } from "../shell/form-saver.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { ChangedElsewhere, clashReason } from "../shell/newer-version.js";
import { DocumentStage } from "./document-stage.js";
import { HideHeldButton } from "./held-test.js";
import { sameWork } from "./html-editor-format.js";
import { useSendTest } from "./send-test.js";
import { boxFor, fileWords, PLACE_SIZES, placeOf, PLACES, shapeOf, SMALLEST, type VideoPlace } from "./video-format.js";

const SAVE_MS = 700;
/** After the last change, before it is drawn again: a slider is dragged through every size. */
const DRAW_MS = 150;
/** Where it is, when that isn't one of the choices. */
const OWN_PLACE = "own";

/** The newest saved version. */
export interface OpenedVideo {
  readonly document: VideoAnimation;
  readonly updatedAt: number;
}

export function VideoPage({
  entry,
  opened,
  theme,
  crumbs,
  menu,
}: {
  entry: AnimationEntry;
  opened: OpenedVideo;
  theme: PlayerTheme | null;
  crumbs: readonly Crumb[];
  /** What else can be done with it. */
  menu: ReactNode;
}): ReactElement {
  const bridge = useBridge();
  const id = useId();
  const [doc, setDoc] = useState(opened.document);
  const latest = useRef(doc);
  latest.current = doc;
  const { saver, checkNewer } = useFormSaver<OpenedVideo>(bridge, {
    delayMs: SAVE_MS,
    opened,
    savedAt: opened.updatedAt,
    stamp: ({ updatedAt }) => updatedAt,
    same: (a, b) => sameWork(a.document, b.document),
    clash: clashReason("animation"),
    send: async (from) => {
      const document = { ...latest.current, name: entry.name };
      const madeFrom = from?.updatedAt ?? opened.updatedAt;
      const saved = await bridge.request("animations.save", { document, madeFrom });
      return { document, updatedAt: saved.updatedAt ?? madeFrom };
    },
    saved: () => undefined,
    show: ({ document }) => setDoc(document),
    read: async () => {
      const now = await bridge.request("animations.open", { id: entry.id });
      return now?.document.kind === "video" ? { document: now.document, updatedAt: now.updatedAt } : null;
    },
  });
  // Another window or an assistant changed it, or only its name.
  const checking = useRef(checkNewer);
  checking.current = checkNewer;
  useEffect(() => {
    if (entry.updatedAt !== null && entry.updatedAt !== saver.version?.updatedAt) checking.current(true);
  }, [entry.updatedAt, saver]);
  useLeaveGuard({ name: () => entry.name, dirty: saver.dirty, save: async () => (await saver.save(true)) || saver.why, discard: saver.discard, quiet: true });
  const change = (next: Partial<VideoAnimation>): void => {
    // Two changes before the next drawing are both kept.
    latest.current = { ...latest.current, ...next };
    setDoc(latest.current);
    saver.changed();
  };
  const changeVideo = (next: Partial<VideoAnimation["video"]>): void => change({ video: { ...latest.current.video, ...next } });

  const file = useVideoFile(doc.video.asset);
  const shape = shapeOf(file ?? undefined);
  const now = placeOf(doc.video.box, doc.stage, shape);
  const put = (place: VideoPlace, size: number, of = shape): void => changeVideo({ box: boxFor(place, size, doc.stage, of) });

  const [drawn, setDrawn] = useState(doc);
  useEffect(() => {
    if (drawn === doc) return;
    const timer = setTimeout(() => setDrawn(doc), DRAW_MS);
    return () => clearTimeout(timer);
  }, [doc, drawn]);
  const clock = useAlertClock();
  const [picking, setPicking] = useState(false);
  const { sending, send } = useSendTest();
  const pickFile = (next: Asset): void => {
    const { minDurationMs, maxDurationMs } = ANIMATION_LIMITS;
    const durationMs = Math.min(maxDurationMs, Math.max(minDurationMs, next.durationMs ?? doc.durationMs));
    // As big and in the same place, whatever its shape.
    const box = now ? boxFor(now.place, now.size, doc.stage, shapeOf(next)) : doc.video.box;
    change({ durationMs, leavesAt: doc.leavesAt === null ? null : durationMs, video: { ...doc.video, asset: next.id, trimStartMs: 0, box } });
  };

  const { state } = saver;
  return (
    <>
      <PageHeader
        crumbs={crumbs}
        title={<span translate="no">{entry.name}</span>}
        actions={
          <>
            <Chip icon="film">Video</Chip>
            <span className="small muted" role="status">
              {state === "pending" || state === "saving" ? "Saving…" : state === "failed" ? "Not saved" : "Saved"}
            </span>
            {menu}
          </>
        }
      />
      {saver.clash ? (
        <ChangedElsewhere what="animation" onShow={() => saver.take(saver.clash!)} onKeep={() => void saver.keepMine()} />
      ) : (
        saver.problem && (
          <div role="alert">
            <Banner
              tone="bad"
              icon="alert"
              title="Not saved"
              text={saver.problem}
              actions={<Button size="sm" label="Try again" onClick={() => void saver.save(true)} />}
            />
          </div>
        )
      )}
      <div className="af-video">
        <section className="af-video-rows" aria-label="Its settings">
          <div className="setting">
            <div className="grow">
              <b>Video</b>
              <span translate="no">{file ? fileWords(file) : file === null ? "Finding it…" : "It isn't in your media library any more"}</span>
            </div>
            <Button size="sm" label="Change…" onClick={() => setPicking(true)} />
          </div>
          <div className="setting">
            <div className="grow">
              <b id={`${id}-place`}>Where it shows</b>
            </div>
            <select
              className="select"
              aria-labelledby={`${id}-place`}
              value={now?.place ?? OWN_PLACE}
              onChange={(e) => {
                const chosen = PLACES.find((p) => p.place === e.currentTarget.value);
                if (chosen) put(chosen.place, PLACE_SIZES[chosen.place]);
              }}
            >
              {!now && <option value={OWN_PLACE}>A place of its own</option>}
              {PLACES.map(({ place, label }) => (
                <option key={place} value={place}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {now && <Share title="Size" value={now.size} least={SMALLEST} onChange={(size) => put(now.place, size)} />}
          <Share title="Volume" value={doc.video.volume} onChange={(volume) => changeVideo({ volume })} />
          <div className="setting">
            <div className="grow">
              <b id={`${id}-tag`}>Show who set it off</b>
              <span>A name tag in your theme's look, for a command or a reward</span>
            </div>
            <Switch on={doc.nameTag} aria-labelledby={`${id}-tag`} onChange={(nameTag) => change({ nameTag })} />
          </div>
        </section>
        <section className="af-video-see" aria-label="Preview">
          <DocumentStage doc={drawn} theme={theme} clock={clock} label={entry.name} />
          <TimeLine clock={clock} withPlay={false} label="Time in the video" />
          <div className="row wrap">
            <Button size="sm" variant="primary" icon="play" label="Play" title="Play from the start" onClick={() => clock.again()} />
            <Button size="sm" icon="obs" label="Test in OBS" busy={sending} onClick={() => void send(doc)} />
            <HideHeldButton animation={entry.id} className="sm" />
          </div>
        </section>
      </div>
      {picking && <AssetPicker kind="video" current={doc.video.asset} onPick={pickFile} onClose={() => setPicking(false)} />}
    </>
  );
}

/** A share from nothing to all of it, with how much it is. */
function Share({ title, value, least = 0, onChange }: { title: string; value: number; least?: number; onChange: (value: number) => void }): ReactElement {
  const id = useId();
  const percent = Math.round(value * 100);
  return (
    <div className="setting">
      <div className="grow">
        <b id={id}>{title}</b>
      </div>
      <Slider
        aria-labelledby={id}
        min={least * 100}
        max={100}
        value={percent}
        aria-valuetext={`${percent}%`}
        onChange={(e) => onChange(Number(e.currentTarget.value) / 100)}
      />
      <span className="num small af-percent">{percent}%</span>
    </div>
  );
}

/** Null while it is looked for; undefined when it isn't in the media library. */
function useVideoFile(asset: string): Asset | null | undefined {
  const bridge = useBridge();
  const [files, setFiles] = useState<readonly Asset[] | null>(null);
  // Again for each one chosen: it may have been added just now.
  useEffect(() => {
    let here = true;
    bridge.request("assets.list", { kind: "video" }).then(
      ({ assets }) => here && setFiles(assets),
      () => undefined,
    );
    return () => {
      here = false;
    };
  }, [bridge, asset]);
  return files === null ? null : files.find((f) => f.id === asset);
}
