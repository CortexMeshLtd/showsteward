/**
 * The Sounds widget's settings in Overlay layouts (S-O29; O-31, decision record 66): how a sound's video sits in its box, its
 * frame and the line under it, with the real overlay player as the preview. "Play a video sound" plays the most
 * played video sound in the preview only, as the page in OBS would (its small alert, its picture and its sound).
 * While the theme has HTML of its own for this widget, the preview is that instead, with a made-up sound (look-parts.tsx).
 * The sounds themselves are set on Sounds (S-56, S-57). While the theme in use has HTML of its own for the small alert, that
 * is laid over the player, as on Sounds, and the player leaves the built-in one out.
 *
 * The layout editor's "Try a video" (S-O02-sounds) is here too: it plays that sound's video in the widget's
 * dashed box on the editor's canvas, with its sound, in this window only.
 */
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { assetPath, SOUND_ALERT_MS, type PlayerState, type PlayerTheme, type PlayerWidget, type StreamEvent } from "@showsteward/protocol";
import { Button, buttonClass, Chip, Icon, Segmented, SettingRow, Switch, useToaster } from "@showsteward/ui";
import { useTopic } from "../bridge.js";
import { SmallAlertNow, useSoundAlertHtml } from "../sounds/sounds-preview.js";
import type { PreviewPlayer } from "./preview-player.js";
import {
  layoutsLine,
  mostPlayedVideo,
  previewPlay,
  SAMPLE_SOUND,
  SAMPLE_VIEWER,
  soundsPreviewState,
  soundsSettingsOf,
  videosLine,
  withoutSmallAlert,
} from "./sounds-widget-format.js";
import { htmlDrawn } from "./widget-html.js";
import { Help } from "./widget-rows.js";
import { WidgetSplit } from "./widget-split.js";

/** Where the Sounds page is (S-56). */
const SOUNDS_ROUTE = "#sounds";

type PlayerModule = { mountPreview: (host: HTMLElement) => PreviewPlayer };
let loading: Promise<PlayerModule> | null = null;
const loadPlayer = (): Promise<PlayerModule> => (loading ??= import("./preview-player.js"));

/** The real player, drawing `state`, and playing `play` when it changes. */
function SoundsStage({ state, play, label }: { state: PlayerState; play: StreamEvent | null; label: string }): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  const preview = useRef<PreviewPlayer | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void loadPlayer().then(
      (m) => {
        if (!live || !host.current) return;
        preview.current = m.mountPreview(host.current);
        setReady(true);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
      // Disposing ends a video playing in it, with its sound.
      preview.current?.dispose();
      preview.current = null;
    };
  }, []);

  const key = JSON.stringify(state);
  useEffect(() => {
    if (!ready || !preview.current) return;
    setFailed(!preview.current.player.applyState(state).ok);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key holds everything in the state
  }, [ready, key]);

  useEffect(() => {
    if (ready && play) preview.current?.player.emit(play);
  }, [ready, play]);

  return (
    <div className="stage game ovs-player-stage" role="img" aria-label={label}>
      <div className="op-player" ref={host} />
      {failed && (
        <p className="op-note" role="status">
          The preview could not start. Close the Studio and open it again.
        </p>
      )}
    </div>
  );
}

// ---------- the layout editor (S-O02-sounds): "Try a video" ----------

/** A video sound played in the editor's dashed box: which widget, and the part of which file. */
export interface TriedVideo {
  readonly widget: string;
  readonly asset: string;
  readonly startMs: number;
  readonly durationMs: number;
  readonly volume: number;
  /** A new one each press, so pressing again starts it again. */
  readonly n: number;
}

let tries = 0;

/**
 * The selected Sounds widget's lines in the layout editor: what it does, and "Try a video", which plays the most
 * played video sound in its box on the editor's canvas (not on stream).
 */
export function SoundsWidgetTry({ widget, onTry }: { widget: PlayerWidget; onTry: (video: TriedVideo) => void }): ReactElement {
  const sounds = useTopic("sounds.state");
  const toaster = useToaster();
  const video = mostPlayedVideo(sounds?.sounds ?? null);
  return (
    <div className="row ol-sounds-try">
      <span className="small muted grow">
        {video === null
          ? "Shows a sound's video while it plays; empty otherwise. None of your sounds is a video yet."
          : "Shows a sound's video while it plays; empty otherwise."}
      </span>
      <Button
        size="sm"
        variant="ghost"
        label="Try a video"
        disabled={video === null}
        onClick={() => {
          if (!video) return;
          onTry({
            widget: widget.id,
            asset: video.sound.asset,
            startMs: video.sound.startMs,
            durationMs: Math.max(100, video.sound.endMs - video.sound.startMs),
            volume: video.sound.volumePercent / 100,
            n: ++tries,
          });
          toaster.show({ kind: "done", title: `#${video.sound.name} played in the editor` });
        }}
      />
    </div>
  );
}

/** How long a video that never starts is waited for before the box is left empty again. */
const TRY_GRACE_MS = 2000;

/** The tried video in the widget's box, from its part's start for its length (counted from when it starts playing). */
export function SoundsWidgetTried({ video, onEnd }: { video: TriedVideo; onEnd: () => void }): ReactElement {
  const ref = useRef<HTMLVideoElement>(null);
  const ended = useRef(onEnd);
  useEffect(() => {
    ended.current = onEnd;
  });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let timer = setTimeout(() => ended.current(), video.durationMs + TRY_GRACE_MS);
    const playing = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => ended.current(), video.durationMs);
    };
    element.addEventListener("playing", playing, { once: true });
    element.volume = video.volume;
    element.currentTime = video.startMs / 1000;
    element.play().catch(() => ended.current());
    return () => {
      clearTimeout(timer);
      element.removeEventListener("playing", playing);
      element.pause();
    };
  }, [video]);
  return <video ref={ref} className="ol-sounds-video" src={assetPath(video.asset)} playsInline aria-hidden="true" onEnded={() => ended.current()} />;
}

export function SoundsWidgetPage({
  widget,
  theme,
  themeName,
  ownHtml,
  disabled,
  save,
}: {
  widget: PlayerWidget;
  theme: PlayerTheme;
  themeName: string;
  /** Its preview while its theme has HTML for it. */
  ownHtml: ReactNode;
  disabled: boolean;
  save: (patch: Record<string, unknown>) => Promise<boolean>;
}): ReactElement {
  const sounds = useTopic("sounds.state");
  const toaster = useToaster();
  const settings = soundsSettingsOf(widget);
  const video = mostPlayedVideo(sounds?.sounds ?? null);
  const [play, setPlay] = useState<StreamEvent | null>(null);
  const html = useSoundAlertHtml();
  const alert = sounds?.settings.alert ?? null;
  const ownAlert = alert?.on === true && htmlDrawn(html) !== "built-in";
  /** What the player is told: with HTML of its own the small alert isn't the player's to draw. */
  const drawn = sounds && (ownAlert ? withoutSmallAlert(sounds.settings) : sounds.settings);
  const state = soundsPreviewState(widget, theme, drawn);
  /** The sound just played, whose name the small alert has for as long as it would on stream. */
  const [named, setNamed] = useState<{ sound: string; ms: number } | null>(null);
  useEffect(() => {
    if (!named) return;
    const timer = setTimeout(() => setNamed(null), named.ms);
    return () => clearTimeout(timer);
  }, [named]);

  return (
    <WidgetSplit
      preview={
        ownHtml ?? (
          <div className="col ovs-live">
            <div className="row">
              <h3 className="ovs-cap">Live preview</h3>
              <Chip tone="accent">
                <>{themeName}</>
              </Chip>
            </div>
            <div className="sn-stage ovs-sounds-stage">
              <SoundsStage state={state} play={play} label={`${themeName} preview`} />
              {ownAlert && <SmallAlertNow html={html} place={alert.place} text={alert.text} user={SAMPLE_VIEWER} sound={named?.sound ?? SAMPLE_SOUND} />}
            </div>
            <div className="row">
              <Button
                size="sm"
                icon="play"
                label="Play a video sound"
                disabled={video === null}
                // A second press starts it again: a new play replaces the one before, as on stream.
                onClick={() => {
                  if (!video) return;
                  const { name, startMs, endMs } = video.sound;
                  setPlay(previewPlay(video, drawn, Date.now()));
                  setNamed({ sound: `#${name}`, ms: Math.min(SOUND_ALERT_MS.max, Math.max(SOUND_ALERT_MS.min, endMs - startMs)) });
                  toaster.show({ kind: "done", title: `#${video.sound.name} played in the preview` });
                }}
              />
              <span className="small muted">{video === null ? "None of your sounds is a video yet." : "The preview plays here only."}</span>
            </div>
          </div>
        )
      }
    >
      <div className="card ovs-settings">
        <SettingRow
          title="Fit the video"
          text={<Help uses="fit">Inside the box shows all of it; Fill the box crops the edges</Help>}
          control={
            <Segmented
              label="Fit the video"
              value={settings.fit === "fill" ? 1 : 0}
              options={[
                { label: "Inside the box", disabled },
                { label: "Fill the box", disabled },
              ]}
              onChange={(i) => void save({ fit: i === 1 ? "fill" : "inside" })}
            />
          }
        />
        <SettingRow
          toggles
          title="Frame from your theme"
          text={<Help uses="card">Off, the video sits on the game with no card around it</Help>}
          control={(names) => <Switch {...names} on={settings.frame} disabled={disabled} onChange={(on) => void save({ frame: on })} />}
        />
        <SettingRow
          toggles
          title="Name under it"
          text={<Help uses="caption">The sound's name and who played it</Help>}
          control={(names) => <Switch {...names} on={settings.caption} disabled={disabled} onChange={(on) => void save({ caption: on })} />}
        />
        <SettingRow title="When nothing is playing" text="Always empty and see-through on stream. In the layout editor it shows as a dashed box." />
      </div>
      <div className="card ovs-hint">
        <div className="row top">
          <Icon name="volume" size="sm" />
          <div className="grow small">
            <b>Your sounds</b>
            <div className="muted">{videosLine(sounds?.sounds ?? null)}</div>
          </div>
          <a className={buttonClass({ size: "sm" })} href={SOUNDS_ROUTE}>
            Sounds
          </a>
        </div>
      </div>
      <div className="card ovs-hint">
        <div className="row top">
          <Icon name="layers" size="sm" />
          <div className="grow small">
            <b>In your layouts</b>
            <div className="muted">{layoutsLine(sounds?.layouts ?? null)}</div>
          </div>
        </div>
      </div>
    </WidgetSplit>
  );
}
