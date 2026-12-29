/**
 * S-M13 Audio routing: the two paths the music takes, the two volumes, "ShowSteward Music" in OBS with
 * Repair (and its scenes, one by one, on the OBS page, S-05), "Exclude music from VODs" and OBS's tracks (VodCard), how the streamer hears the music, and the test tone that tries both paths.
 */
import { useId, useRef, useState, type ReactElement } from "react";
import { findSoundDevice, type MusicOutcome, type MusicSettingsView } from "@showsteward/protocol";
import { Banner, Button, Dialog, Icon, PageColumns, SettingRow, Switch, useToaster, type IconName } from "@showsteward/ui";
import type { ConnectionState } from "../../../bridge/api.js";
import { useBridge } from "../../bridge.js";
import { useMusicActions } from "../actions.js";
import { musicFailure } from "../failure.js";
import { LevelSlider, useLevels } from "../levels.js";
import { useMusicLive } from "../live.js";
import { PartHead } from "../page-parts.js";
import { DEFAULT_DEVICE, useOutputDevices } from "./output-devices.js";
import { NotYet } from "./setup-ui.js";
import { silentScenes, sourceLook } from "./settings-format.js";
import { useMusicSettings } from "./use-settings.js";
import { useVod, VodRows } from "./vod-setting.js";

interface ToneResult {
  /** The music was playing, so the tone stopped it for a moment. */
  paused: boolean;
  stream: MusicOutcome;
  /** Null: the streamer has chosen not to hear it. */
  listen: MusicOutcome | null;
  sentTo: string;
}

export function RoutingPage({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const state = useMusicLive("music.state", connection);
  const { setMode } = useMusicActions();
  const { live, settings, change } = useMusicSettings(connection);
  const levels = useLevels(state);
  const { connected } = live;
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<ToneResult | null>(null);

  const test = async (): Promise<void> => {
    if (!settings) return;
    setTesting(true);
    const paused = state.value?.status === "playing";
    const tone = (output: "stream" | "listen"): Promise<MusicOutcome> =>
      bridge.request("music.testTone", { output }).catch((err: unknown) => ({ ok: false, message: musicFailure(err) }));
    const [stream, listen] = await Promise.all([tone("stream"), settings.listenBy === "off" ? null : tone("listen")]);
    setTesting(false);
    setResult({ paused, stream, listen, sentTo: sentTo(settings) });
  };

  return (
    <section className="music-setup" data-stale={settings && !connected ? "true" : undefined}>
      <PartHead title="Audio routing" text="Where the music goes. It takes two paths: one to your stream, one to your ears. Each has its own volume.">
        <Button label="Play a test tone" icon="volume" variant="primary" disabled={!settings || !connected} busy={testing} onClick={() => void test()} />
      </PartHead>

      <PageColumns>
        <div className="col music-cards">
          <div className="card music-route-card">
            <Route />
          </div>
          <div className="card setting-list">
            <SettingRow
              toggles
              icon="tv"
              title="Send music to stream"
              text="Off, only you hear the music, whatever its label says."
              control={(names) => (
                <Switch
                  {...names}
                  on={state.value?.sendToStream ?? false}
                  disabled={!state.value || !state.connected}
                  onChange={(sendToStream) => void setMode({ sendToStream })}
                />
              )}
            />
          </div>
          <SourceCard connection={connection} />
        </div>
        <section className="sec" aria-labelledby={`${ids}-sliders`}>
          <h2 id={`${ids}-sliders`}>The two sliders</h2>
          <div className="card setting-list">
            <SettingRow
              icon="tv"
              title="Stream"
              text="How loud the music is for viewers. It doesn't change what you hear."
              control={(names) => (
                <div className="row music-slider-200">
                  <LevelSlider levels={levels} output="stream" names={names} />
                </div>
              )}
            />
            <SettingRow
              icon="headphones"
              title="Listen"
              text="How loud the music is for you. Viewers don't hear a difference."
              control={(names) => (
                <div className="row music-slider-200">
                  <LevelSlider levels={levels} output="listen" names={names} />
                </div>
              )}
            />
            <p className="small muted music-sliders-note">
              The same two sliders are on the player bar below and on the dashboard. The "ShowSteward Music" source also has its own slider in the OBS mixer.
              Leave that one where it is and use Stream here, unless you prefer mixing in OBS.
            </p>
          </div>
        </section>
        <VodCard connection={connection} />
        <div className="col music-cards">
          {settings ? <HowYouHear settings={settings} disabled={!connected} change={change} /> : <NotYet what="How you hear the music" live={live} />}
          <Banner
            tone="info"
            title="If viewers hear the music twice"
            text={
              'OBS may be capturing your desktop sound as well as the music source. Choose a "Play to" device that OBS doesn\'t capture, or switch to OBS monitoring.'
            }
          />
        </div>
      </PageColumns>
      {result && <ToneDialog result={result} onClose={() => setResult(null)} />}
    </section>
  );
}

const sentTo = (settings: MusicSettingsView): string =>
  settings.listenBy === "obs" ? "OBS's monitoring device" : (settings.listenDevice?.name ?? DEFAULT_DEVICE);

// ---------------------------------------------------------------- the diagram

function Route(): ReactElement {
  const lane = (wire: [IconName, string], middle: [IconName, string, string], end: [IconName, string, string]): ReactElement => (
    <div className="music-lane" role="listitem">
      <div className="music-wire music-wire-first" aria-hidden="true" />
      <span className="music-wire-label">
        <Icon name={wire[0]} size="sm" /> {wire[1]}
      </span>
      <div className="music-wire" aria-hidden="true" />
      <div className="music-node">
        <b>
          <Icon name={middle[0]} size="sm" /> {middle[1]}
        </b>
        <span>{middle[2]}</span>
      </div>
      <div className="music-wire music-wire-after" aria-hidden="true" />
      <div className="music-node music-node-end">
        <b>
          <Icon name={end[0]} size="sm" /> {end[1]}
        </b>
        <span>{end[2]}</span>
      </div>
    </div>
  );
  return (
    <div className="music-route">
      <div className="music-node music-node-me">
        <b>
          <Icon name="music" size="sm" /> ShowSteward
        </b>
        <span>Plays the track</span>
      </div>
      <div className="music-lanes" role="list" aria-label="Where the music goes">
        {lane(
          ["tv", "Stream volume"],
          ["obs", '"ShowSteward Music"', "A source in OBS, with its own slider in the OBS mixer"],
          ["users", "Your stream", "What viewers hear"],
        )}
        {lane(
          ["headphones", "Listen volume"],
          ["volume", "Listen in ShowSteward", "Or OBS monitoring, if you prefer"],
          ["headphones", "Your headphones", "What you hear"],
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the source in OBS

function SourceCard({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const live = useMusicLive("music.routing", connection);
  const [busy, setBusy] = useState<"repair" | "scenes" | null>(null);
  const { value: routing, connected } = live;
  if (!routing)
    return (
      <div className="card">
        <NotYet what='"ShowSteward Music"' live={live} />
      </div>
    );
  const look = connected
    ? sourceLook(routing)
    : { tone: null, title: '"ShowSteward Music" in OBS', text: "Not known while the background service is away.", action: null };
  const silent = connected ? silentScenes(routing) : null;

  const repair = async (which: "repair" | "scenes", scenes: "before" | string[]): Promise<void> => {
    setBusy(which);
    try {
      const { ok, message } = await bridge.request("music.repairSource", { scenes });
      toaster.show(
        ok
          ? { kind: "done", title: message ?? '"ShowSteward Music" is in place in OBS' }
          : { kind: "problem", title: '"ShowSteward Music" was not put right', text: message ?? "Check that OBS is open, then try again." },
      );
      await live.refresh();
    } catch (err) {
      toaster.show({ kind: "problem", title: '"ShowSteward Music" was not put right', text: musicFailure(err) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="card row" id="music-source">
      <span className={look.tone ? `dot ${look.tone}` : "dot"} aria-hidden="true" />
      <div className="grow">
        <b>{look.title}</b>
        <div className="small muted">{look.text}</div>
        {silent && (
          <div className="small muted">
            {silent}{" "}
            <button
              type="button"
              className="music-link"
              disabled={busy !== null}
              onClick={() =>
                void repair(
                  "scenes",
                  routing.missingScenes.filter((s) => !(routing.leftOut ?? []).includes(s)),
                )
              }
            >
              Add it there too
            </button>{" "}
            <a className="music-link" href="#obs">
              Choose scenes on the OBS page
            </a>
          </div>
        )}
        {routing.problem && connected && <div className="small muted">{routing.problem}</div>}
      </div>
      {look.action && (
        <Button
          label={look.action}
          size="sm"
          variant={look.action === "Repair" ? "ghost" : "primary"}
          busy={busy === "repair"}
          // Put right where it is; a source that has gone, or is in no scene, goes back where it was.
          onClick={() => void repair("repair", routing.source === "missing" || routing.scenes.length === 0 ? "before" : [])}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- tracks and Twitch's VOD track

/** "Exclude music from VODs" (vod-setting.tsx, shared with S-64), and which of OBS's six tracks "ShowSteward Music" feeds. */
function VodCard({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const vod = useVod(connection);
  const { routing, busy } = vod;
  const tracks = routing?.tracks ?? null;
  const set = (tracks: boolean[]): Promise<void> => vod.change(() => bridge.request("music.setTracks", { tracks }));

  return (
    <section className="sec" aria-labelledby={`${ids}-vod`} id="music-tracks">
      <h2 id={`${ids}-vod`}>Music in your VODs</h2>
      <div className="card setting-list">
        <VodRows vod={vod} text="Viewers hear the music live, and Twitch saves the VOD without it. ShowSteward sets up OBS for you." />
        <SettingRow
          id={`${ids}-tracks`}
          title="Tracks in OBS"
          text="Which of OBS's six audio tracks the music goes to. Your stream uses Track 1 unless you changed it in OBS."
          control={
            tracks ? (
              <div className="row music-tracks" role="group" aria-labelledby={`${ids}-tracks`}>
                {tracks.map((on, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`btn sm ${on ? "" : "ghost"}`.trim()}
                    aria-pressed={on}
                    aria-label={`Track ${i + 1}`}
                    disabled={busy || (on && tracks.filter(Boolean).length === 1)}
                    onClick={() => void set(tracks.map((t, j) => (j === i ? !t : t)))}
                  >
                    {i + 1}
                  </button>
                ))}
              </div>
            ) : (
              <span className="small muted">{routing?.source === "missing" ? 'Not while "ShowSteward Music" is missing' : "When OBS is connected"}</span>
            )
          }
        />
        <p className="small muted music-sliders-note">
          This switches on Twitch VOD Track in OBS (Settings, Output, Streaming) and keeps the music off that track. Switch it off and OBS goes back to how it
          was. Clips are cut from the live sound, so music can still be in clips.
        </p>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- how you hear it

function HowYouHear({
  settings,
  disabled,
  change,
}: {
  settings: MusicSettingsView;
  disabled: boolean;
  change: (patch: Partial<Pick<MusicSettingsView, "listenBy" | "listenDevice">>) => void;
}): ReactElement {
  const ids = useId();
  const { devices, problem } = useOutputDevices();
  const { listenBy, listenDevice } = settings;
  // By name when the id has changed: that is how the player finds it.
  const chosen = devices && listenDevice ? findSoundDevice(devices, listenDevice) : undefined;
  const away = listenDevice && !chosen ? listenDevice : null;
  const choice = (value: MusicSettingsView["listenBy"], title: string, text: string, more?: ReactElement): ReactElement => (
    <div className="setting music-setting-top">
      <input
        id={`${ids}-${value}`}
        className="radio"
        type="radio"
        name={`${ids}-listen`}
        checked={listenBy === value}
        disabled={disabled}
        aria-describedby={`${ids}-${value}-about`}
        onChange={() => change({ listenBy: value })}
      />
      <div className="grow">
        <label htmlFor={`${ids}-${value}`}>{title}</label>
        <span id={`${ids}-${value}-about`}>{text}</span>
        {more}
      </div>
    </div>
  );
  return (
    <section className="sec">
      <h2 id={`${ids}-title`}>How you hear the music</h2>
      <div className="card setting-list" role="radiogroup" aria-labelledby={`${ids}-title`}>
        {choice(
          "app",
          "Listen in ShowSteward",
          "ShowSteward plays the music straight to the device you choose. Simple, and the Listen slider controls it.",
          <div className="field music-play-to">
            <label htmlFor={`${ids}-device`}>Play to</label>
            <select
              id={`${ids}-device`}
              className="select"
              value={chosen?.id ?? listenDevice?.id ?? ""}
              disabled={disabled || listenBy !== "app"}
              onChange={(event) => {
                const id = event.currentTarget.value;
                const device = devices?.find((d) => d.id === id);
                if (id === "") change({ listenDevice: null });
                else if (device) change({ listenDevice: { id: device.id, name: device.name } });
              }}
            >
              {devices?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
              {away && <option value={away.id}>{devices ? `${away.name} (not plugged in)` : away.name}</option>}
              <option value="">{DEFAULT_DEVICE}</option>
            </select>
            {problem && <span className="help">Your devices could not be listed, so only the default is offered. Open this page again to try once more.</span>}
          </div>,
        )}
        {choice(
          "obs",
          "Listen through OBS monitoring",
          'OBS plays the "ShowSteward Music" source to its monitoring device, so you hear exactly what goes to the stream. ShowSteward switches monitoring on for that source. The Listen slider is not used; set your level in OBS.',
        )}
        {choice("off", "Don't play it to me", "Music goes to the stream only.")}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- the test tone

function ToneDialog({ result, onClose }: { result: ToneResult; onClose: () => void }): ReactElement {
  const id = useId();
  const toaster = useToaster();
  const dialog = useRef<HTMLDialogElement>(null);
  const { stream, listen } = result;
  return (
    <Dialog ref={dialog} labelledBy={id} onClose={onClose}>
      <h2 id={id}>Test tone</h2>
      <p>
        {listen ? "A soft tone played for two seconds on both paths." : "A soft tone played for two seconds on the path to your stream."}
        {result.paused ? " Music was paused and has started again." : ""}
      </p>
      <Banner
        tone={stream.ok ? "good" : "bad"}
        title={stream.ok ? "It reached OBS" : "It didn't reach OBS"}
        text={
          stream.message ??
          (stream.ok
            ? 'The "ShowSteward Music" meter moved in OBS, so viewers would hear it.'
            : 'Check that OBS is open and "ShowSteward Music" is in the scene on air.')
        }
        asWritten
      />
      {listen === null ? (
        <Banner tone="neutral" icon="headphones" title="It wasn't played to you" text={'"Don\'t play it to me" is chosen on this page.'} />
      ) : listen.ok ? (
        <Banner
          tone="neutral"
          icon="headphones"
          title="Did you hear it?"
          text={listen.message ?? `It was sent to ${result.sentTo}. ShowSteward can't check your ears for you.`}
          asWritten
        />
      ) : (
        <Banner
          tone="bad"
          icon="headphones"
          title="It couldn't be played to you"
          text={listen.message ?? 'Choose another "Play to" device and try again.'}
          asWritten
        />
      )}
      <div className="row end">
        {listen?.ok && (
          <Button
            label="I didn't hear it"
            variant="ghost"
            onClick={() => {
              dialog.current?.close();
              toaster.show({ kind: "problem", title: 'Check the "Play to" device and the Listen slider' });
            }}
          />
        )}
        <Button label={listen?.ok ? "I heard it" : "Close"} variant="primary" onClick={() => dialog.current?.close()} />
      </div>
    </Dialog>
  );
}
