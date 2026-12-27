/**
 * D-59: the Mixer panel (decision 81), one the streamer adds with Edit layout. Each sound heard in the scene on air: on Stream its mute, its
 * level and its volume for viewers, on You the same sound in their headphones. At the foot the scene, or what is lower while they talk; off or
 * stopped, it says so. Everything else is on S-64.
 */
import { useContext, useId, useRef, useState, type ReactElement } from "react";
import type { MixerState } from "@showsteward/protocol";
import { Icon, Segmented } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { PanelFrameContext, PanelHead, type HeadAction } from "../dashboard/panel-frame.js";
import type { Meters } from "./meters.js";
import { heardNow, onAirWords, shortName, talkingWords } from "./mixer-format.js";
import { useMeters, useTalkingInSight } from "./mixer-meter.js";
import { EarsButton, EarsFader, Fader, MuteButton } from "./mixer-rows.js";
import { useMixer } from "./use-mixer.js";

type Side = "stream" | "you";
const SIDES: readonly { id: Side; icon: "tv" | "headphones"; label: string; tip: string }[] = [
  { id: "stream", icon: "tv", label: "Stream", tip: "What viewers hear" },
  { id: "you", icon: "headphones", label: "You", tip: "What you hear" },
];
/** The side the panel was left on, kept for each window it is in (D-61), so it is there after a restart. */
const sideKey = (owner: string): string => `showsteward.${owner}.mixer-side`;

export function MixerPanel({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const title = useId();
  const mixer = useMixer();
  const meters = useMeters();
  const { state } = mixer;
  const works = state !== null && state.supported && state.on && state.running !== "stopped";
  const heard = works ? state.channels.filter((c) => heardNow(c, state.onAir)) : [];
  const key = sideKey(useContext(PanelFrameContext)?.owner ?? "dashboard");
  const [side, setSide] = useState<Side>(() => (localStorage.getItem(key) === "you" ? "you" : "stream"));
  const turn = (to: Side): void => {
    setSide(to);
    localStorage.setItem(key, to);
  };
  const disabled = connection !== "connected";
  const actions: HeadAction[] = works
    ? [
        {
          key: "side",
          priority: 10,
          shortens: true,
          render: (short) => (
            <Segmented
              label="Whose volumes"
              className="mx-panel-side"
              value={SIDES.findIndex((s) => s.id === side)}
              options={SIDES.map((s) => ({
                tooltip: s.tip,
                label: (
                  <>
                    <Icon name={s.icon} size="sm" /> <span className={short ? "sr-only" : undefined}>{s.label}</span>
                  </>
                ),
              }))}
              onChange={(i) => turn(SIDES[i]!.id)}
            />
          ),
          menu: () =>
            SIDES.map((s, i) => ({
              label: s.label,
              hint: s.tip,
              checked: s.id === side,
              ...(i === 0 ? { group: "Whose volumes" } : {}),
              onSelect: () => turn(s.id),
            })),
        },
      ]
    : [];
  const open = (): void => void bridge.windows.open("studio", "#mixer");
  return (
    <section className="panel mx-panel live-data" aria-labelledby={title}>
      <PanelHead titleId={title} title="Mixer" actions={actions} extra={[{ label: "Open the mixer", icon: "sliders", onSelect: open }]} />
      <div className="mx-panel-body">
        {works && heard.length === 0 && <p className="small muted mx-panel-note">No sounds are heard in this scene.</p>}
        {heard.length > 0 && (
          <ul className="mx-panel-rows" aria-label={side === "you" ? "Sounds in this scene, in your headphones" : "Sounds in this scene, on stream"}>
            {heard.map((c) => (
              <li key={c.id} className={side === "stream" && c.muted ? "mx-panel-row mx-quiet" : "mx-panel-row"} data-channel={c.id}>
                {side === "you" ? (
                  <EarsButton mixer={mixer} channel={c} disabled={disabled} />
                ) : (
                  <MuteButton mixer={mixer} channel={c} disabled={disabled} ownIcon />
                )}
                <span className="mx-panel-name" title={c.name}>
                  {shortName(c)}
                </span>
                {side === "you" ? (
                  <EarsFader mixer={mixer} channel={c} disabled={disabled} />
                ) : (
                  <Fader mixer={mixer} meters={meters} channel={c} disabled={disabled} />
                )}
                <span className="mx-value" aria-hidden="true">
                  {side === "you" ? c.ears.volume : c.volume}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Foot state={state} meters={meters} onOpen={open} />
      </div>
    </section>
  );
}

function Foot({ state, meters, onOpen }: { state: MixerState | null; meters: Meters; onOpen: () => void }): ReactElement {
  if (!state) return <div className="mx-panel-foot">One moment…</div>;
  if (!state.supported) return <div className="mx-panel-foot">{state.why ?? "The mixer can't run on this computer."}</div>;
  if (!state.on)
    return (
      <div className="mx-panel-foot">
        <span>
          The mixer is off.{" "}
          <button type="button" className="music-link" onClick={onOpen}>
            {state.setUp ? "Open it" : "Set it up"}
          </button>
        </span>
      </div>
    );
  if (state.running === "stopped")
    return (
      <div className="mx-panel-foot" role="status">
        <Icon name="alert" size="sm" />
        <span>{state.obs ? "Stopped. OBS is using your microphone directly." : "The mixer stopped."}</span>
      </div>
    );
  return <OnAir state={state} meters={meters} />;
}

function OnAir({ state, meters }: { state: MixerState; meters: Meters }): ReactElement {
  const foot = useRef<HTMLDivElement>(null);
  const low = useTalkingInSight(meters, foot) ? talkingWords(state) : null;
  return (
    <div className="mx-panel-foot" ref={foot}>
      {low ? (
        <>
          <Icon name="mic" size="sm" className="mx-low" /> <span>{low}</span>
        </>
      ) : state.running === "starting" ? (
        "Starting…"
      ) : (
        onAirWords(state)
      )}
    </div>
  );
}
