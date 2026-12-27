/**
 * S-A12 Preview with sample data, at #animations/<id>/preview: the Timeline view's "Preview" and
 * the Simple view's "Full preview" open it.
 *
 *   Stage      the real player (preview-player.ts) at the document's real stage size, scaled to
 *              fit; behind it a sample game, a bright or a dark scene, or the see-through checks;
 *              16:9 (the whole stage) or Vertical (the 1080 x 1920 frame a phone crop keeps), and
 *              the vertical safe area over it.
 *   Transport  Play again, Play on repeat, the scrubber, 16:9 / Vertical, Vertical safe area,
 *              Game / Bright / Dark / Checks, Sound. It moves the editor's own playhead, so Space
 *              plays and pauses here as in the editor.
 *   Try it     the awkward samples (a short name, a very long one, a big amount, an emoji message,
 *              the longest message when the words show one, and the streamer's own words).
 *   Checks     preview-model.ts, from what the player found for the sample on show; each one about
 *              a layer opens it in the editor.
 *   Header     "OBS connected" and "Send to OBS as a test": the document as it is now, saved or
 *              not, with the sample's words, played once on the overlay page through the Core
 *              (`animations.test`). The result says how many overlay pages got it, so when none is
 *              open the screen says that nothing played. One that stays until hidden (S-A02 Lower
 *              third) holds like the real thing, and "Hide it" shows until it is hidden
 *              (held-test.tsx; the Core hides it after an hour).
 *
 * Keys: the editor's (Space, Ctrl Z, Ctrl Y). Keys that change layers (Delete, K, Ctrl D, Ctrl G)
 * do nothing here: nothing on this screen shows which layer is selected.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactElement } from "react";
import { checkFlashing, verticalSafeArea } from "@showsteward/player";
import type { Asset } from "@showsteward/protocol";
import { Chip, Icon, Segmented, sliderFill, Tooltip, type IconName } from "@showsteward/ui";
import { useTopic } from "../../../bridge.js";
import { forgetHeldTest, HideHeldButton, markHeldTest } from "../../held-test.js";
import { shortProgress } from "../editor-format.js";
import { editorScreen, registerEditorScreen } from "../editor-registry.js";
import { useEditorState, type EditorApi } from "../use-editor.js";
import { createPreviewPlayer, type PreviewLaidOut, type PreviewPlayer } from "./preview-player.js";
import {
  isWide,
  ownStart,
  previewChecks,
  checkGroups,
  previewFrame,
  previewSamples,
  rectInFrame,
  sentWords,
  type CheckTone,
  type OwnWords,
  type CheckGroup,
  type PreviewCheck,
  type PreviewSample,
  type PreviewShape,
  type SampleId,
} from "./preview-model.js";

// ---------- what the screen and its header share ----------

export type Backdrop = "game" | "bright" | "dark" | "checks";

interface PreviewSettings {
  readonly sample: SampleId;
  /** "My own": null until the streamer types, then their words. */
  readonly own: OwnWords | null;
  readonly shape: PreviewShape;
  readonly safeArea: boolean;
  readonly backdrop: Backdrop;
  readonly sound: boolean;
  /** Overlay pages the last test reached; null before the first. */
  readonly lastPages: number | null;
}

/** How often the Core is asked whether an overlay page is open again, while the chip says none is. */
const OVERLAY_LOOK_EVERY_MS = 2_000;

let settings: PreviewSettings = { sample: "long", own: null, shape: "wide", safeArea: true, backdrop: "game", sound: false, lastPages: null };
const listeners = new Set<() => void>();
const setSettings = (change: Partial<PreviewSettings>): void => {
  settings = { ...settings, ...change };
  for (const l of [...listeners]) l();
};
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const usePreviewSettings = (): PreviewSettings => useSyncExternalStore(subscribe, () => settings);

/** The samples for this document, and the one on show. */
function useSamples(editor: EditorApi): { samples: PreviewSample[]; sample: PreviewSample; own: OwnWords } {
  const doc = useEditorState(editor.store, (s) => s.doc);
  const { sample: chosen, own: typed } = usePreviewSettings();
  const own = useMemo(() => typed ?? ownStart(doc), [typed, doc]);
  const samples = useMemo(() => previewSamples(doc, own), [doc, own]);
  const sample = samples.find((s) => s.id === chosen) ?? samples[1]!;
  return { samples, sample, own };
}

/** Opens the layer a check is about: in the screen that fixes it if that is built, else the timeline. */
function openLayer(editor: EditorApi, layer: string, screen?: "text" | "sound" | "timeline"): void {
  editor.store.select([layer]);
  editor.openScreen(screen && screen !== "timeline" && editorScreen(screen) ? screen : "timeline");
}

// ---------- the screen ----------

function PreviewScreen({ editor }: { editor: EditorApi }): ReactElement {
  const { store, bridge } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const { samples, sample, own } = useSamples(editor);
  const [laidOut, setLaidOut] = useState<PreviewLaidOut>({ layout: null, problems: [] });
  const [assets, setAssets] = useState<readonly Asset[] | null>(null);

  // Plays from the start, on repeat, as it opens; the editor gets its own repeat setting back after.
  useEffect(() => {
    const before = store.getState().loop;
    store.setLoop(true);
    store.seek(0);
    store.setPlaying(true);
    return () => {
      store.setPlaying(false);
      store.setLoop(before);
    };
  }, [store]);

  // The media library, for missing files, sound labels and heavy files.
  useEffect(() => {
    let current = true;
    bridge.request("assets.list", {}).then(
      (list) => current && setAssets(list.assets),
      () => current && setAssets(null),
    );
    return () => {
      current = false;
    };
  }, [bridge]);

  useLayerKeysOff();

  const flashing = useMemo(() => checkFlashing(doc), [doc]);
  const checks = useMemo(() => previewChecks({ doc, layout: laidOut.layout, flashing, assets, problems: laidOut.problems }), [doc, laidOut, flashing, assets]);

  return (
    <div className="as-body pv-body">
      <div className="centre">
        <PreviewStage editor={editor} variables={sample.variables} onLaidOut={setLaidOut} />
        <PreviewTransport editor={editor} />
      </div>
      <aside className="pane r pv-pane" aria-label="Try it with, and checks">
        <div className="pane-h">
          <h3 aria-level={2}>Try it with</h3>
        </div>
        <div className="pane-b grow pv-pane-b">
          <SamplePicker samples={samples} chosen={sample.id} own={own} />
          <div className="sec">
            <h4 aria-level={3}>Checks</h4>
            <ul className="col small pv-checks" aria-live="polite">
              {checkGroups(checks).map((group) =>
                group.summary === null ? (
                  <CheckRow key={group.id} editor={editor} check={group.checks[0]!} />
                ) : (
                  <CheckFold key={group.id} editor={editor} group={group} />
                ),
              )}
            </ul>
          </div>
          <span className="spacer" />
          <p className="small dim">
            {doc.untilHidden
              ? "A test shows in the scene on air, through its layout's overlay source, straight away, ahead of anything waiting, and stays until you press Hide it (at most an hour), as it will on stream."
              : "A test plays once in the scene on air, through its layout's overlay source, straight away, ahead of anything waiting."}{" "}
            It is marked as a test, is not sent to Twitch, and does not count in your stats. If you are live, viewers will see it.
          </p>
        </div>
      </aside>
    </div>
  );
}

/** Keys that change layers do nothing here (Space, undo and redo still work). Runs before the editor's own keys. */
function useLayerKeysOff(): void {
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      const key = event.key.toLowerCase();
      const mod = event.ctrlKey || event.metaKey;
      if (key === "delete" || key === "backspace" || (key === "k" && !mod) || (mod && (key === "d" || key === "g"))) event.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}

// ---------- the stage ----------

const BACKDROP_CLASS: Readonly<Record<Backdrop, string>> = { game: "game", bright: "pv-bright", dark: "pv-dark", checks: "checker" };
const BACKDROP_WORDS: Readonly<Record<Backdrop, string>> = {
  game: "over a sample game",
  bright: "over a bright scene",
  dark: "over a dark scene",
  checks: "on a see-through background",
};

function PreviewStage({
  editor,
  variables,
  onLaidOut,
}: {
  editor: EditorApi;
  variables: Readonly<Record<string, string>>;
  onLaidOut: (result: PreviewLaidOut) => void;
}): ReactElement {
  const { store } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const playing = useEditorState(store, (s) => s.playing);
  const { shape, safeArea, backdrop, sound } = usePreviewSettings();
  const wrap = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<PreviewPlayer | null>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const [broken, setBroken] = useState(false);
  const laidOut = useRef(onLaidOut);
  laidOut.current = onLaidOut;
  const wide = isWide(doc.stage);
  const view: PreviewShape = wide ? shape : "vertical";

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = (): void => {
      const style = getComputedStyle(el);
      setRoom({
        width: Math.max(0, el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)),
        height: Math.max(0, el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)),
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The player, following the editor's playhead.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const p = createPreviewPlayer(el, {
      onFinish: () => {
        const s = store.getState();
        if (s.loop) {
          p.seek(0);
          p.play();
          return;
        }
        store.setPlaying(false);
        store.tick(s.doc.durationMs);
      },
      onLaidOut: (result) => laidOut.current(result),
    });
    player.current = p;
    let last = { seek: store.getState().seekCount, playing: store.getState().playing };
    const stop = store.subscribe(() => {
      const s = store.getState();
      if (s.seekCount !== last.seek) p.seek(s.playhead);
      if (s.playing !== last.playing) {
        if (s.playing) p.play();
        else p.pause();
      }
      last = { seek: s.seekCount, playing: s.playing };
    });
    return () => {
      stop();
      p.stop();
      player.current = null;
    };
  }, [store]);

  // A changed document, sample or sound builds the stage again, at most once a frame.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const p = player.current;
      if (!p) return;
      try {
        p.show(doc, variables, store.getState().playhead, sound);
        if (store.getState().playing) p.play();
        setBroken(false);
      } catch {
        setBroken(true);
        laidOut.current({ layout: null, problems: [] });
      }
    });
    return () => cancelAnimationFrame(id);
  }, [doc, variables, sound, store]);

  // While playing, the playhead follows the player.
  useEffect(() => {
    if (!playing) return;
    let id = requestAnimationFrame(function follow() {
      const p = player.current;
      if (p) store.tick(p.time());
      id = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(id);
  }, [playing, store]);

  const frame = previewFrame(doc.stage, view, room);
  const safe = verticalSafeArea(doc.stage);
  const safeBox = safe && safeArea ? rectInFrame(safe, frame) : null;
  const stageBox = { left: frame.stageLeft, top: 0, width: frame.stageWidth, height: frame.stageHeight };
  const camera = rectInFrame({ x: doc.stage.width * 0.02, y: doc.stage.height * 0.8, width: doc.stage.width * 0.22, height: doc.stage.height * 0.16 }, frame);
  const size =
    view === "vertical"
      ? wide
        ? "1080 × 1920 (the middle of the stage, as a phone crop keeps it)"
        : `${doc.stage.width} × ${doc.stage.height}`
      : `${doc.stage.width} × ${doc.stage.height}`;

  return (
    <div className="stagewrap pv-wrap" ref={wrap}>
      <div
        className={`stage ${BACKDROP_CLASS[backdrop]} pv-stage`}
        style={{ width: frame.width, height: frame.height }}
        role="img"
        aria-label={`Preview of ${doc.name} ${BACKDROP_WORDS[backdrop]}, ${size}`}
        data-shape={view}
      >
        {backdrop === "game" && (
          <div className="ph pv-camera" style={camera} aria-hidden="true">
            your camera might be here
          </div>
        )}
        <div ref={host} className="pv-host" style={stageBox} />
        {safeBox && (
          <div className="safe pv-safe" style={safeBox} aria-hidden="true">
            Vertical safe area (9:16). Keep names inside this if you clip for phones.
          </div>
        )}
        {broken && (
          <p className="alerts-stage-note">
            This animation cannot be shown as it is. Go back to the editor and undo the last change, or fix the problem it names.
          </p>
        )}
      </div>
    </div>
  );
}

// ---------- the transport ----------

function PreviewTransport({ editor }: { editor: EditorApi }): ReactElement {
  const { store } = editor;
  const playing = useEditorState(store, (s) => s.playing);
  const loop = useEditorState(store, (s) => s.loop);
  const playhead = useEditorState(store, (s) => s.playhead);
  const duration = useEditorState(store, (s) => s.doc.durationMs);
  const stage = useEditorState(store, (s) => s.doc.stage);
  const { shape, safeArea, backdrop, sound } = usePreviewSettings();
  const wide = isWide(stage);
  const playAgain = (): void => {
    if (playing) {
      store.setPlaying(false);
      return;
    }
    store.seek(0);
    store.setPlaying(true);
  };
  const tall = `This animation's stage is ${stage.width} × ${stage.height}, already vertical, so it is shown whole.`;
  return (
    <div className="transport pv-transport">
      <button
        type="button"
        className="btn primary icon"
        aria-label={playing ? "Pause" : "Play again"}
        title={playing ? "Pause" : "Play again"}
        onClick={playAgain}
      >
        <Icon name={playing ? "pause" : "play"} />
      </button>
      <button
        type="button"
        className={loop ? "btn icon on" : "btn icon"}
        aria-label="Play on repeat"
        title="Play on repeat"
        aria-pressed={loop ? "true" : "false"}
        onClick={() => store.setLoop(!loop)}
      >
        <Icon name="repeat" />
      </button>
      <input
        type="range"
        className="slider accent pv-scrub"
        aria-label="Where it has got to"
        min={0}
        max={duration}
        step={10}
        value={playhead}
        style={sliderFill(playhead, 0, duration)}
        onChange={(e) => {
          store.setPlaying(false);
          store.seek(Number(e.currentTarget.value));
        }}
      />
      <span className="num small muted pv-time">{shortProgress(playhead, duration)}</span>
      <Segmented
        label="Shape of the preview"
        value={wide && shape === "wide" ? 0 : 1}
        onChange={(i) => setSettings({ shape: i === 0 ? "wide" : "vertical" })}
        options={[
          { label: "16:9", unavailable: !wide, tooltip: wide ? "The whole stage, as OBS shows it" : tall },
          { label: "Vertical", tooltip: wide ? "1080 × 1920: the middle of the stage, as a phone crop keeps it" : tall },
        ]}
      />
      <Tooltip text={wide ? "Show the area a vertical (9:16) crop keeps" : "A tall stage is already vertical: there is no crop to show."}>
        <button
          type="button"
          className={wide && safeArea ? "btn sm on" : "btn sm"}
          aria-pressed={wide && safeArea ? "true" : "false"}
          aria-disabled={wide ? undefined : "true"}
          onClick={() => wide && setSettings({ safeArea: !safeArea })}
        >
          Vertical safe area
        </button>
      </Tooltip>
      <Segmented
        label="What sits behind the animation"
        className="pv-backdrop"
        value={(["game", "bright", "dark", "checks"] as const).indexOf(backdrop)}
        onChange={(i) => setSettings({ backdrop: (["game", "bright", "dark", "checks"] as const)[i]! })}
        options={[
          { label: "Game", tooltip: "Over a sample game" },
          { label: "Bright", tooltip: "Over a bright scene, like a snowy or daylight game" },
          { label: "Dark", tooltip: "Over a dark scene, like a cave or night-time game" },
          { label: "Checks", tooltip: "On a see-through background: the checks show what is not covered" },
        ]}
      />
      <button
        type="button"
        className={sound ? "btn sm on" : "btn sm"}
        aria-pressed={sound ? "true" : "false"}
        title={sound ? "Sound is on: it plays through your speakers" : "Sound is off"}
        onClick={() => setSettings({ sound: !sound })}
      >
        <Icon name="volume" size="sm" /> Sound
      </button>
    </div>
  );
}

// ---------- "Try it with" ----------

function SamplePicker({ samples, chosen, own }: { samples: readonly PreviewSample[]; chosen: SampleId; own: OwnWords }): ReactElement {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const ids = { name: useId(), amount: useId(), message: useId() };
  const at = Math.max(
    0,
    samples.findIndex((s) => s.id === chosen),
  );
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    const jump = event.key === "Home" ? 0 : event.key === "End" ? samples.length - 1 : null;
    if (!step && jump === null) return;
    event.preventDefault();
    const next = jump ?? (at + step + samples.length) % samples.length;
    setSettings({ sample: samples[next]!.id });
    buttons.current[next]?.focus();
  };
  const type = (change: Partial<OwnWords>): void => setSettings({ own: { ...own, ...change } });
  return (
    <div className="col pv-samples" role="radiogroup" aria-label="Try it with" onKeyDown={onKeyDown}>
      {samples.map((s, i) => (
        <div key={s.id} className="col pv-sample">
          <button
            ref={(el) => {
              buttons.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={s.id === chosen ? "true" : "false"}
            tabIndex={i === at ? 0 : -1}
            className={s.id === chosen ? "card pick on pv-card" : "card pick pv-card"}
            onClick={() => setSettings({ sample: s.id })}
          >
            <b>{s.title}</b>
            <span className="small muted truncate">{s.id === "own" && chosen === "own" ? "Your words, as you type them" : s.detail}</span>
          </button>
          {s.id === "own" && chosen === "own" && (
            <div className="col pv-own">
              <div className="field">
                <label htmlFor={ids.name}>Name</label>
                <input id={ids.name} className="input" value={own.name} maxLength={500} onChange={(e) => type({ name: e.currentTarget.value })} />
              </div>
              <div className="field">
                <label htmlFor={ids.amount}>Amount</label>
                <input
                  id={ids.amount}
                  className="input"
                  value={own.amount}
                  maxLength={500}
                  placeholder="£5.00, 500 bits, 10 subs"
                  onChange={(e) => type({ amount: e.currentTarget.value })}
                />
              </div>
              <div className="field">
                <label htmlFor={ids.message}>Message</label>
                <textarea
                  id={ids.message}
                  className="input pv-message"
                  rows={2}
                  maxLength={500}
                  value={own.message}
                  onChange={(e) => type({ message: e.currentTarget.value })}
                />
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------- the checks ----------

const TONE_ICON: Readonly<Record<CheckTone, IconName>> = { good: "check", warn: "alert", bad: "alert", info: "info" };
const TONE_WORDS: Readonly<Record<CheckTone, string>> = { good: "Passed", warn: "Worth a look", bad: "Problem", info: "Note" };

function CheckRow({ editor, check }: { editor: EditorApi; check: PreviewCheck }): ReactElement {
  const layer = check.layer;
  return (
    <li className={`row top pv-check ${check.tone}`} title={check.note}>
      <Icon name={TONE_ICON[check.tone]} size="sm" label={TONE_WORDS[check.tone]} className="pv-check-icon" />
      <span>
        {layer ? (
          <button
            type="button"
            className="pv-layer-link"
            title={`Open this layer in the editor${check.note ? `. ${check.note}` : ""}`}
            onClick={() => openLayer(editor, layer)}
          >
            {check.text}
          </button>
        ) : (
          check.text
        )}
        {check.fix && layer && (
          <>
            {" "}
            <button type="button" className="pv-fix hit" onClick={() => openLayer(editor, layer, check.fix?.screen)}>
              {check.fix.label}
            </button>
          </>
        )}
      </span>
    </li>
  );
}

/** UX-139: checks of one kind on one line with a count; their own lines, links and fixes in a fold. */
function CheckFold({ editor, group }: { editor: EditorApi; group: CheckGroup }): ReactElement {
  const [open, setOpen] = useState(false);
  const fold = useId();
  return (
    <li className={`col pv-check pv-check-group ${group.tone}`}>
      <div className="row top">
        <Icon name={TONE_ICON[group.tone]} size="sm" label={TONE_WORDS[group.tone]} className="pv-check-icon" />
        <button type="button" className="pv-layer-link pv-fold" aria-expanded={open ? "true" : "false"} aria-controls={fold} onClick={() => setOpen(!open)}>
          {group.summary} <Icon name={open ? "up" : "down"} size="sm" />
        </button>
      </div>
      <ul className="col pv-checks pv-check-fold" id={fold} hidden={!open}>
        {group.checks.map((check) => (
          <CheckRow key={check.id} editor={editor} check={check} />
        ))}
      </ul>
    </li>
  );
}

// ---------- the header: OBS and the test ----------

function PreviewActions({ editor }: { editor: EditorApi }): ReactElement {
  const obs = useTopic("obs.state");
  const { lastPages } = usePreviewSettings();
  const { sample } = useSamples(editor);
  const [sending, setSending] = useState(false);
  // "No overlay page open" goes when one is open again, not at the next send: the Core is asked, as W-16 does.
  useEffect(() => {
    if (lastPages !== 0) return;
    let current = true;
    const look = (): void =>
      void editor.bridge.request("app.getStatus", {}).then(
        (status) => {
          if (current && status.overlayPage === true && settings.lastPages === 0) setSettings({ lastPages: null });
        },
        () => undefined,
      );
    const timer = setInterval(look, OVERLAY_LOOK_EVERY_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [editor.bridge, lastPages]);
  const send = useCallback(async (): Promise<void> => {
    if (sending) return;
    if (editor.problem) {
      editor.toaster.show({ kind: "problem", title: "Not sent: the animation needs a fix first", text: editor.problem });
      return;
    }
    setSending(true);
    try {
      const result = await editor.bridge.request("animations.test", { document: editor.store.getState().doc, variables: { ...sample.variables } });
      setSettings({ lastPages: result.pages });
      const id = editor.store.getState().doc.id;
      if (result.holds && result.pages > 0) markHeldTest(id);
      else if (result.holds) forgetHeldTest(id);
      const words = sentWords(result.pages, result.holds);
      editor.toaster.show(words.text ? { kind: words.kind, title: words.title, text: words.text } : { kind: words.kind, title: words.title });
    } catch (err) {
      editor.toaster.show({ kind: "problem", title: "The test was not sent", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSending(false);
    }
  }, [editor, sample, sending]);

  let chip: ReactElement | null = null;
  if (lastPages === 0) {
    chip = (
      <Chip tone="warn" dot className="pv-obs">
        No overlay page open
      </Chip>
    );
  } else if (obs?.status === "connected") {
    chip = (
      <Chip tone="good" dot className="pv-obs">
        OBS connected
      </Chip>
    );
  } else if (obs) {
    chip = (
      <Chip tone={obs.status === "off" ? "warn" : "info"} dot className="pv-obs">
        {obs.status === "off" ? "OBS not connected" : "Connecting to OBS"}
      </Chip>
    );
  }
  return (
    <>
      {chip}
      <HideHeldButton animation={editor.store.getState().doc.id} />
      <button type="button" className="btn primary" aria-busy={sending ? "true" : undefined} disabled={sending} onClick={() => void send()}>
        <Icon name="obs" size="sm" /> {sending ? "Sending…" : "Send to OBS as a test"}
      </button>
    </>
  );
}

registerEditorScreen({ id: "preview", crumb: "Preview", Component: PreviewScreen, HeaderActions: PreviewActions });
