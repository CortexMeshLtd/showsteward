/**
 * The Alerts widget's page in Widgets (S-O03, the Alerts element), for the layout being edited: "How long
 * they show" (the layout's default length for an alert that has no time of its own on S-10) and "Where they
 * enter from", with the name tag switch it had before. The mock-up's words: "Alerts set how long they show
 * and where they enter from." The gap between alerts stays on Queues (S-18), and each alert's own time on
 * its page (S-10). Copy to other layouts (S-O21) copies both with the rest of the widget's settings.
 *
 * The preview is the real overlay player with just this widget, playing a sample follow alert with this
 * layout's length and entrance; it plays again when either changes, and on "Play a sample alert".
 */
import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { ALERT_WIDGET_LIMITS, type AlertWidgetSettings, type PlayerState, type PlayerTheme, type PlayerWidget, type StreamEvent } from "@showsteward/protocol";
import { Button, Chip, Segmented, SettingRow, Switch } from "@showsteward/ui";
import { useTopic } from "../bridge.js";
import { HowItLooks } from "./how-it-looks.js";
import { htmlOf, widgetHtmlWords } from "./widget-html.js";
import { stopEvent } from "./preview-format.js";
import type { PreviewPlayer } from "./preview-player.js";
import { alertsPreviewState, alertsSettingsOf, ENTRANCE_CHOICES, entranceHelp, lengthHelp, previewWords, samplePlay } from "./alerts-widget-format.js";
import { ChoiceRow, helpOrWrong, useTypedNumber } from "./widget-rows.js";

type Save = (patch: Record<string, unknown>) => Promise<boolean>;

type PlayerModule = { mountPreview: (host: HTMLElement) => PreviewPlayer };
let loading: Promise<PlayerModule> | null = null;
const loadPlayer = (): Promise<PlayerModule> => (loading ??= import("./preview-player.js"));

/** The real player drawing `state`, playing `play` when it changes (the one before is taken off first). */
function AlertsStage({ state, play, label }: { state: PlayerState; play: StreamEvent | null; label: string }): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  const preview = useRef<PreviewPlayer | null>(null);
  const last = useRef<string | null>(null);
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
      preview.current?.dispose();
      preview.current = null;
      last.current = null;
    };
  }, []);

  // Drawn before the play below, in the same turn, so a play takes the entrance just chosen.
  const key = JSON.stringify(state);
  useEffect(() => {
    if (!ready || !preview.current) return;
    setFailed(!preview.current.player.applyState(state).ok);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key holds everything in the state
  }, [ready, key]);

  useEffect(() => {
    const player = preview.current?.player;
    if (!ready || !player || !play) return;
    if (last.current) player.emit(stopEvent(last.current, Date.now()));
    player.emit(play);
    last.current = (play.payload as { id: string }).id;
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

/** "How long they show": as long as the animation, or a set time in seconds (S-10's range). */
function LengthRow({ settings, disabled, save }: { settings: AlertWidgetSettings; disabled: boolean; save: Save }): ReactElement {
  const { minDurationMs, maxDurationMs, firstSetMs } = ALERT_WIDGET_LIMITS;
  const set = settings.durationMs !== null;
  const min = minDurationMs / 1000;
  const max = maxDurationMs / 1000;
  const { box, wrong } = useTypedNumber({
    name: "How long they show",
    value: (settings.durationMs ?? firstSetMs) / 1000,
    min,
    max,
    waits: set,
    onCommit: (seconds) => void save({ durationMs: Math.round(seconds * 1000) }),
  });
  return (
    <SettingRow
      title="How long they show"
      text={helpOrWrong(lengthHelp(settings), set ? wrong : null)}
      control={
        <>
          <Segmented
            label="How long they show"
            value={set ? 1 : 0}
            options={[
              { label: "As long as the animation", disabled },
              { label: "Set a time", disabled },
            ]}
            onChange={(i) => {
              if ((i === 1) !== set) void save({ durationMs: i === 1 ? firstSetMs : undefined });
            }}
          />
          {set && (
            <>
              <input className="input num-in ovs-num" inputMode="decimal" aria-label={`Seconds they show, ${min} to ${max}`} disabled={disabled} {...box} />
              <span className="small muted" aria-hidden="true">
                seconds
              </span>
            </>
          )}
        </>
      }
    />
  );
}

export function AlertsWidgetPage({
  widget,
  theme,
  themeName,
  canvas,
  note,
  disabled,
  save,
}: {
  widget: PlayerWidget;
  theme: PlayerTheme;
  themeName: string;
  /** The layout's canvas, so the preview shows the widget where it is. */
  canvas: { width: number; height: number } | null;
  /** Under the preview: which layout these settings are for. */
  note?: ReactNode;
  disabled: boolean;
  save: Save;
}): ReactElement {
  const settings = alertsSettingsOf(widget);
  const looks = useTopic("widgetLooks.state");
  const html = looks && htmlOf({ id: widget.id, type: "alert" }, looks);
  const [presses, setPresses] = useState(0);
  const state = alertsPreviewState(widget, theme, canvas);
  // A new sample whenever the length, the entrance or the look changes, and on each press.
  const sample = useMemo(
    () => samplePlay(theme.look, settings, Date.now()),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the settings are their two values
    [theme.look, settings.durationMs, settings.entrance, presses],
  );

  return (
    <div className="ovs-split">
      <div className="col wl-settings">
        <div className="card ovs-settings">
          <LengthRow settings={settings} disabled={disabled} save={save} />
          <ChoiceRow
            title="Where they enter from"
            help={entranceHelp(settings.entrance)}
            value={settings.entrance}
            choices={ENTRANCE_CHOICES}
            disabled={disabled}
            onChange={(entrance) => void save({ entrance })}
          />
          <SettingRow
            toggles
            title="Name tag"
            text="Who it is for, in a tag under the animation, in your theme"
            control={(names) => <Switch {...names} on={widget.props.nameTag !== false} disabled={disabled} onChange={(on) => void save({ nameTag: on })} />}
          />
          <p className="small muted ovs-note">
            How long the gap between alerts is, and what happens when many arrive, is on the <a href="#queues">Queues</a> page. Each alert's animation, and a
            time of its own, are chosen on the <a href="#alerts">Alerts</a> page.
          </p>
        </div>
        {html && <HowItLooks theme={html.theme} at={html.place} text={widgetHtmlWords(html, "alert")} disabled={disabled} />}
      </div>
      <div className="col ovs-live">
        <div className="row">
          <h2 className="ovs-cap">Live preview</h2>
          <Chip tone="accent">
            <>{themeName}</>
          </Chip>
          <span className="spacer" />
          <Button size="sm" icon="play" label="Play a sample alert" onClick={() => setPresses((n) => n + 1)} />
        </div>
        <AlertsStage state={state} play={sample.event} label={`Alerts, as they come in and stay in ${themeName}`} />
        <p className="small muted" role="status">
          {previewWords(settings, sample.lengthMs)}
        </p>
        {note}
      </div>
    </div>
  );
}
