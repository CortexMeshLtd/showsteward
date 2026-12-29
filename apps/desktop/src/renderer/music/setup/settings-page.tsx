/**
 * S-M12 Music settings: what happens when the stream starts and ends, the !song command, crossfade and
 * levelling, whether headphones and keyboards control it, and how far the music goes down for an alert. Every change saves as it is made. Lowering
 * is set here and nowhere else (decision record 50); Taking turns on Alerts links here. Sections, each a heading above its
 * card (decision 62), in as many columns as there is room for (decision 98).
 */
import { useId, useState, type ReactElement, type ReactNode } from "react";
import { NOW_PLAYING_WIDGET, type BuiltinCommand } from "@showsteward/protocol";
import { Button, buttonClass, Icon, PageColumns, SettingRow, Slider, Switch, useToaster, spell, type SettingNames } from "@showsteward/ui";
import type { ConnectionState } from "../../../bridge/api.js";
import { useBridge, useTopic } from "../../bridge.js";
import { BUILTIN_ROUTE } from "../../commands/builtin-format.js";
import { MEDIA_BUTTONS } from "../../hotkeys/hotkeys-format.js";
import { layoutRoute } from "../../overlays/layouts-format.js";
import { useSavedText } from "../../shell/saved-text.js";
import { musicFailure } from "../failure.js";
import { useMusicLive } from "../live.js";
import { PartHead } from "../page-parts.js";
import { usePatchSaver } from "../patch-saver.js";
import { MUSIC_ROUTES, NotYet } from "./setup-ui.js";
import { crossfadeWords, fadeWords, percentWords, replyPreview } from "./settings-format.js";
import { useMusicSettings } from "./use-settings.js";

/** A heading above its card of setting rows. */
function Section({ title, children }: { title: string; children: ReactNode }): ReactElement {
  const id = useId();
  return (
    <section className="sec" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <div className="card setting-list">{children}</div>
    </section>
  );
}

export function MusicSettingsPage({ connection }: { connection: ConnectionState | null }): ReactElement {
  const { live, settings: s, change } = useMusicSettings(connection);
  const playlists = useMusicLive("music.playlists", connection);
  const disabled = !live.connected;

  const list = playlists.value?.playlists ?? [];
  const gone = s?.startPlaylist != null && !list.some((p) => p.id === s.startPlaylist);
  return (
    <section className="music-setup" data-stale={s && disabled ? "true" : undefined}>
      <PartHead title="Playing" text="How music behaves from the start of a stream to the end. Changes are saved as you make them." />
      <NotYet what="Music settings" live={live} />
      {s && (
        <PageColumns>
          <Section title="When you go live">
            <SettingRow
              toggles
              title="Start playing when the stream starts"
              text="Music begins by itself when OBS starts streaming."
              control={(names) => <Switch {...names} on={s.startWithStream} disabled={disabled} onChange={(startWithStream) => change({ startWithStream })} />}
            />
            <SettingRow
              title="Default playlist"
              text="What plays first. You can also set this from a playlist's own page."
              control={(names) => (
                <select
                  {...names}
                  className="select music-select"
                  value={s.startPlaylist ?? ""}
                  disabled={disabled}
                  onChange={(event) => change({ startPlaylist: event.currentTarget.value || null })}
                >
                  {list.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                  {gone && <option value={s.startPlaylist!}>{playlists.value ? "A playlist that has gone" : "One moment…"}</option>}
                  <option value="">Carry on where I left off</option>
                </select>
              )}
            />
            <SettingRow
              toggles
              title="Start in a random order"
              text="The stream's playlist starts shuffled. The Shuffle button on the player changes it while you play."
              control={(names) => <Switch {...names} on={s.startShuffled} disabled={disabled} onChange={(startShuffled) => change({ startShuffled })} />}
            />
            <SettingRow
              toggles
              title="Pause when the stream ends"
              text="Music fades out when you stop streaming."
              control={(names) => (
                <Switch {...names} on={s.pauseWhenStreamEnds} disabled={disabled} onChange={(pauseWhenStreamEnds) => change({ pauseWhenStreamEnds })} />
              )}
            />
          </Section>
          <Section title="Sound">
            <SettingRow
              title="Crossfade"
              text="Blend the end of one track into the start of the next."
              control={(names) => (
                <SliderValue
                  names={names}
                  min={0}
                  max={12}
                  step={1}
                  value={s.crossfadeSec}
                  words={crossfadeWords}
                  disabled={disabled}
                  onChange={(crossfadeSec) => change({ crossfadeSec })}
                />
              )}
            />
            <SettingRow
              toggles
              title="Loudness levelling"
              text="Keeps quiet and loud tracks at a similar volume. Your files are not changed."
              control={(names) => <Switch {...names} on={s.levelling} disabled={disabled} onChange={(levelling) => change({ levelling })} />}
            />
          </Section>
          <MediaButtons connection={connection} />
          <Section title="During alerts">
            <SettingRow
              toggles
              title="Lower music during alerts"
              text="The music dips while an alert with sound plays, then comes back."
              control={(names) => <Switch {...names} on={s.duck} disabled={disabled} onChange={(duck) => change({ duck })} />}
            />
            <SettingRow
              title="Lower it by"
              text="How much quieter the music gets."
              control={(names) => (
                <SliderValue
                  names={names}
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={s.duckBy}
                  words={percentWords}
                  disabled={disabled || !s.duck}
                  onChange={(duckBy) => change({ duckBy: Math.round(duckBy * 100) / 100 })}
                />
              )}
            />
            <SettingRow
              title="Fade"
              text="How quickly it dips and returns."
              control={(names) => (
                <SliderValue
                  names={names}
                  min={0}
                  max={3}
                  step={0.1}
                  value={s.duckFadeSec}
                  words={fadeWords}
                  disabled={disabled || !s.duck}
                  onChange={(duckFadeSec) => change({ duckFadeSec: Math.round(duckFadeSec * 10) / 10 })}
                />
              )}
            />
            <TestAlert disabled={disabled} />
          </Section>
          <SongCommand connection={connection} />
          <Section title="On stream">
            <SettingRow
              title="Now playing card"
              text="What it shows and when is set with the card itself."
              control={(names) => (
                <a className={buttonClass({ size: "sm" })} href={layoutRoute({ widget: NOW_PLAYING_WIDGET })} aria-describedby={names["aria-labelledby"]}>
                  Open it in Overlay layouts
                </a>
              )}
            />
          </Section>
          <div className="card row">
            <Icon name="lock" className="dim" />
            <div className="grow">
              <b>{spell(`Tracks labelled "Do not stream" are skipped while you're live`)}</b>
              <div className="small muted">
                This is always on and can't be switched off here. To play a track on stream, change the label of its folder or Plex library in{" "}
                <a href={MUSIC_ROUTES.sources}>Sources</a>.
              </div>
            </div>
          </div>
        </PageColumns>
      )}
    </section>
  );
}

function SliderValue({
  names,
  min,
  max,
  step,
  value,
  words,
  disabled,
  onChange,
}: {
  /** The row's title and line, which name and describe the slider. */
  names: SettingNames;
  min: number;
  max: number;
  step: number;
  value: number;
  words: (value: number) => string;
  disabled: boolean;
  onChange: (value: number) => void;
}): ReactElement {
  return (
    <div className="row music-slider">
      <Slider
        {...names}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={words(value)}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
      <span className="num small" aria-hidden="true">
        {words(value)}
      </span>
    </div>
  );
}

/** The same switch as on Hotkeys (S-20), which may not be in the Studio's menu. */
function MediaButtons({ connection }: { connection: ConnectionState | null }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const state = useTopic("hotkeys.state");
  if (!state) return null;
  const set = (on: boolean): void => {
    void bridge
      .request("hotkeys.setMediaKeys", { on })
      .catch((err: unknown) => toaster.show({ kind: "problem", title: "Could not change the media buttons", text: musicFailure(err) }));
  };
  return (
    <Section title="Headphones and keyboard">
      <SettingRow
        toggles
        title={MEDIA_BUTTONS.title}
        text={MEDIA_BUTTONS.text}
        control={(names) => <Switch {...names} on={state.mediaKeys} disabled={connection !== "connected"} onChange={set} />}
      />
    </Section>
  );
}

function TestAlert({ disabled }: { disabled: boolean }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  const play = async (): Promise<void> => {
    setBusy(true);
    try {
      const { played, message } = await bridge.request("alerts.test", { kind: "follow" });
      toaster.show(played.length > 0 ? { kind: "done", title: "Playing a test alert over the music" } : { kind: "problem", title: message });
    } catch (err) {
      toaster.show({ kind: "problem", title: "ShowSteward could not send the test", text: musicFailure(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="row wrap music-test-alert">
      <Button label="Hear it with a test alert" icon="play" size="sm" disabled={disabled} busy={busy} onClick={() => void play()} />
      <span className="small muted">Applies to the stream and to what you hear.</span>
    </div>
  );
}

/**
 * The !song command, which is one of the built-in commands (S-12, S-29): the same settings as there, the
 * two a streamer is most likely to want from here. The card is left out on a Core without the command.
 */
function SongCommand({ connection }: { connection: ConnectionState | null }): ReactElement | null {
  const song = useTopic("builtinCommands.state")?.commands.find((c) => c.name === "song");
  return song ? <SongCard command={song} connected={connection === "connected"} /> : null;
}

function SongCard({ command, connected }: { command: BuiltinCommand; connected: boolean }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const id = useId();
  const [saved, setSaved] = useState<{ command: BuiltinCommand; over: BuiltinCommand } | null>(null);
  // The answer to a save shows until the Core next says something itself.
  const now = saved?.over === command ? saved.command : command;
  const saver = usePatchSaver<{ enabled: boolean }>(
    async (patch) => setSaved({ command: await bridge.request("builtinCommands.save", { id: command.id, ...patch }), over: command }),
    (err) => toaster.show({ kind: "problem", title: "Not saved", text: musicFailure(err) }),
  );
  const reply = useSavedText(
    now.reply,
    async (text) => {
      try {
        setSaved({ command: await bridge.request("builtinCommands.save", { id: command.id, reply: text }), over: command });
        return null;
      } catch (err) {
        return musicFailure(err);
      }
    },
    "The !song reply",
  );
  return (
    <Section title="Chat">
      <SettingRow
        toggles
        title="!song command"
        text="Viewers can ask what's playing. ShowSteward replies in chat."
        control={(names) => (
          <Switch {...names} on={saver.waiting.enabled ?? now.enabled} disabled={!connected} onChange={(enabled) => saver.change({ enabled })} />
        )}
      />
      <div className="field music-reply">
        <label htmlFor={`${id}-reply`}>Reply</label>
        <input id={`${id}-reply`} className="input" disabled={!connected} aria-describedby={`${id}-preview`} {...reply.bind} />
        {reply.error ? (
          <span className="error" id={`${id}-preview`} role="alert">
            <Icon name="alert" size="sm" />
            {reply.error}
          </span>
        ) : (
          <span className="help" id={`${id}-preview`}>
            Preview: "{replyPreview(reply.value)}". Edit the command itself under <a href={`${BUILTIN_ROUTE}/${command.id}`}>Commands</a>.
          </span>
        )}
      </div>
    </Section>
  );
}
