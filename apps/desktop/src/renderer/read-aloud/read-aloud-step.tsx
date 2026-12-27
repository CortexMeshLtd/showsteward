/**
 * The Read aloud step (decision record 40), the same card in the command editor (S-13), the alert
 * editor (S-10) and the rule editor (S-17): the voice in three groups plus "Your usual voice", Test,
 * speed, volume, what to read, the words with values to insert, and the clean-up line that links to
 * S-31, where the clean-up is set once.
 *
 * Also the pieces the Read aloud screens share: the `readAloud.state` topic, hearing a line here
 * (`readAloud.say` where "here", played once from /assets/<id> in this window) and opening S-31.
 */
import { useId, useLayoutEffect, useState, type ReactElement, type ReactNode } from "react";
import { assetPath, READ_ALOUD_LIMITS, type ReadAloudState, type ReadAloudStep, type ReadAloudVoice } from "@showsteward/protocol";
import { Button, Chip, Icon, Segmented, sliderFill, useToaster } from "@showsteward/ui";
import { useSoundPlayer } from "../assets/media.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { VarText } from "../shell/var-text.js";
import { cleanUpLine, percentText, READ_ALOUD_ROUTE, speedText, valueHelp, VOICE_SAMPLE, voiceGroups, voiceLabel } from "./read-aloud-format.js";

/** Read aloud's state: the voices, the settings, the overlay and what is being read; null until it arrives. */
export function useReadAloud(): ReadAloudState | null {
  return useTopic("readAloud.state");
}

/** Opens a Studio page: here in the Studio window, otherwise in it. */
export function useOpenStudio(): (route: string) => void {
  const bridge = useBridge();
  return (route) => {
    if (location.pathname.endsWith("/studio.html")) location.hash = route;
    else void bridge.windows.open("studio", route);
  };
}

export interface SayHere {
  /** The key of the line being made or played now, or null. */
  busy: string | null;
  playing: string | null;
  /** Reads `text` here and plays it once; pressed again while it plays, stops it. */
  say(key: string, params: { text: string; voice: string | null; speed: number | null; volume?: number; clean?: boolean }): Promise<void>;
}

/** Test and Listen: the Core makes the line on this PC and this window plays it, never on stream. */
export function useSayHere(): SayHere {
  const bridge = useBridge();
  const toaster = useToaster();
  const player = useSoundPlayer();
  const [busy, setBusy] = useState<string | null>(null);
  return {
    busy,
    playing: player.playing,
    async say(key, params) {
      if (player.playing === key) return player.stop();
      if (!params.text.trim()) {
        toaster.show({ kind: "problem", title: "Nothing to read", text: "Type something to hear it." });
        return;
      }
      setBusy(key);
      try {
        const result = await bridge.request("readAloud.say", { ...params, where: "here" });
        if (!result.ok) {
          toaster.show({ kind: "problem", title: "Not read", text: result.reason || "The voice couldn't read it." });
          return;
        }
        if (result.asset) player.toggle(key, assetPath(result.asset), 1);
        else toaster.show({ kind: "problem", title: "Nothing to read", text: "After the clean-up, there was nothing left to read." });
      } catch (err) {
        toaster.show({ kind: "problem", title: "Not read", text: failureText(err, "change") });
      } finally {
        setBusy(null);
      }
    },
  };
}

/** "Test in OBS": read on the overlay in OBS, as a test, after any alert in front of it. */
export function useSayInObs(): {
  busy: boolean;
  say: (params: { text: string; voice: string | null; speed: number | null; volume?: number; clean?: boolean }, done: string) => Promise<void>;
} {
  const bridge = useBridge();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  return {
    busy,
    async say(params, done) {
      setBusy(true);
      try {
        const result = await bridge.request("readAloud.say", { ...params, where: "obs" });
        if (result.ok) toaster.show({ kind: "done", title: done, text: result.said ? `"${result.said}"` : undefined });
        else toaster.show({ kind: "problem", title: "Not read in OBS", text: result.reason || "The overlay couldn't read it." });
      } catch (err) {
        toaster.show({ kind: "problem", title: "Not read in OBS", text: failureText(err, "change") });
      } finally {
        setBusy(false);
      }
    },
  };
}

export const USUAL_VOICE = "usual";

/** The voice list: Comes with ShowSteward, On this PC and Your voices, then "Your usual voice". */
export function VoiceSelect({
  id,
  state,
  value,
  onChange,
  label = "Voice",
  disabled,
  focusKey,
}: {
  id?: string;
  /** The rule editor's focus target (data-re-focus). */
  focusKey?: string;
  state: ReadAloudState | null;
  /** A voice id, or null for the usual voice. */
  value: string | null;
  onChange: (voice: string | null) => void;
  label?: string;
  disabled?: boolean;
}): ReactElement {
  const groups = state ? voiceGroups(state).filter((g) => g.voices.length > 0) : [];
  const known = state?.voices.some((v) => v.id === value) ?? false;
  const option = (v: ReadAloudVoice): ReactElement => (
    <option key={v.id} value={v.id} disabled={!v.available && v.id !== value}>
      {voiceLabel(v)}
    </option>
  );
  return (
    <select
      id={id}
      className="select ra-voice-select"
      aria-label={label}
      data-re-focus={focusKey}
      value={value ?? USUAL_VOICE}
      disabled={disabled}
      onChange={(event) => onChange(event.currentTarget.value === USUAL_VOICE ? null : event.currentTarget.value)}
    >
      {groups.map((g) => (
        <optgroup key={g.group} label={g.label}>
          {g.voices.map(option)}
        </optgroup>
      ))}
      {value !== null && !known && <option value={value}>{state ? "A voice that isn't here now" : "Loading the voices…"}</option>}
      <option value={USUAL_VOICE}>{state?.usualVoice ? `Your usual voice (${state.usualVoice.name})` : "Your usual voice"}</option>
    </select>
  );
}

export interface StepCardProps {
  step: ReadAloudStep;
  state: ReadAloudState | null;
  /** `now`: save at once (a choice); otherwise after typing stops. */
  onChange: (next: ReadAloudStep, now: boolean) => void;
  /** S-13 "What they typed"; S-10 and S-17 "Their message". */
  messageLabel: string;
  /** What "message" reads: "{input}" for a command, "{message}" otherwise. */
  messageToken: string;
  /** "Words of my own" starts with these when it was empty. */
  wordsStart: string;
  /** The values to insert ("{user}", "{input}"). */
  variables: readonly string[];
  /** "Their message" can't be chosen here: why (an alert with no message of the viewer's). */
  noMessage?: string;
  /** A line before the clean-up line (S-17 "Waits for any alert in front of it, then reads."). */
  note?: ReactNode;
  /** The first field takes focus when the card opens. */
  autoFocus?: boolean;
  /** The rule editor's focus target for the first field (data-re-focus). */
  focusKey?: string;
  disabled?: boolean;
  /** False when a switch row above already says "Read aloud" (S-10): the card's own title row is left out. */
  titled?: boolean;
}

/** S-13, S-10 and S-17's Read aloud card. */
export function ReadAloudStepCard({
  step,
  state,
  onChange,
  messageLabel,
  messageToken,
  wordsStart,
  variables,
  noMessage,
  note,
  autoFocus,
  focusKey,
  disabled,
  titled = true,
}: StepCardProps): ReactElement {
  const uid = useId();
  const sayHere = useSayHere();
  const openStudio = useOpenStudio();
  useLayoutEffect(() => {
    if (autoFocus) document.getElementById(`ra-voice-${uid}`)?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it is added
  }, []);
  const words = step.read === "words";
  const shownText = words ? step.text : messageToken;
  const testKey = `ra-test-${uid}`;
  const put = (changes: Partial<ReadAloudStep>, now: boolean): void => onChange({ ...step, ...changes }, now);
  const settings = state?.settings;

  return (
    <div className="card tts" role="group" aria-label="Read aloud">
      {titled && (
        <div className="row">
          <Icon name="mic" />
          <b className="grow">Read aloud</b>
          <Chip icon="tv">Viewers hear it</Chip>
        </div>
      )}
      <div className="row">
        <label className="small muted" htmlFor={`ra-voice-${uid}`}>
          Voice
        </label>
        <VoiceSelect
          id={`ra-voice-${uid}`}
          focusKey={focusKey}
          state={state}
          value={step.voice}
          disabled={disabled}
          onChange={(voice) => put({ voice }, true)}
        />
        <Button
          label={sayHere.playing === testKey ? "Stop" : "Test"}
          icon={sayHere.playing === testKey ? "stop" : "play"}
          variant="ghost"
          size="sm"
          aria-label={sayHere.playing === testKey ? "Stop the voice sample" : "Test the voice"}
          busy={sayHere.busy === testKey}
          disabled={disabled}
          onClick={() => void sayHere.say(testKey, { text: VOICE_SAMPLE, voice: step.voice, speed: step.speed, volume: step.volume, clean: false })}
        />
      </div>
      <div className="row">
        <label className="small muted" htmlFor={`ra-speed-${uid}`}>
          Speed
        </label>
        <input
          id={`ra-speed-${uid}`}
          className="slider ra-step-slider"
          type="range"
          min={READ_ALOUD_LIMITS.minSpeed}
          max={READ_ALOUD_LIMITS.maxSpeed}
          step={0.05}
          value={step.speed}
          style={sliderFill(step.speed, READ_ALOUD_LIMITS.minSpeed, READ_ALOUD_LIMITS.maxSpeed)}
          aria-valuetext={speedText(step.speed)}
          disabled={disabled}
          onChange={(event) => put({ speed: Number(event.currentTarget.value) }, false)}
        />
        <span className="num small ra-num" aria-hidden="true">
          {speedText(step.speed)}
        </span>
      </div>
      <div className="row">
        <label className="small muted" htmlFor={`ra-volume-${uid}`}>
          Volume
        </label>
        <input
          id={`ra-volume-${uid}`}
          className="slider ra-step-slider"
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(step.volume * 100)}
          style={sliderFill(step.volume * 100, 0, 100)}
          aria-valuetext={percentText(step.volume)}
          disabled={disabled}
          onChange={(event) => put({ volume: Number(event.currentTarget.value) / 100 }, false)}
        />
        <span className="num small ra-num" aria-hidden="true">
          {percentText(step.volume)}
        </span>
      </div>
      <div className="row">
        <span className="small muted" aria-hidden="true">
          Read
        </span>
        <Segmented
          label="What to read"
          value={words ? 1 : 0}
          options={[
            { label: messageLabel, disabled: disabled || Boolean(noMessage), ...(noMessage ? { tooltip: noMessage } : {}) },
            { label: "Words of my own", disabled },
          ]}
          onChange={(i) => {
            if (i === 1) put({ read: "words", text: step.text.trim() ? step.text : wordsStart }, true);
            else put({ read: "message" }, true);
          }}
        />
      </div>
      {/* The shared box that takes variables (decision 62, UX-122): it grows, and shows five chips, then more. */}
      <VarText
        label="Words to read"
        maxLength={READ_ALOUD_LIMITS.maxTextLength}
        readOnly={!words}
        disabled={disabled}
        chipsDisabled={!words}
        value={shownText}
        values={variables.map((token) => ({ token, help: valueHelp(token, words) }))}
        onChange={(text) => put({ text }, false)}
      />
      {note && <div className="small dim">{note}</div>}
      <div className="small muted ra-clean">
        <Icon name="filter" size="sm" />{" "}
        {settings
          ? cleanUpLine(settings)
          : "Cleaned up first, the same everywhere: links left out, long messages cut, blocked words never read, repeats shortened."}{" "}
        <a
          href={READ_ALOUD_ROUTE}
          onClick={(event) => {
            event.preventDefault();
            openStudio(READ_ALOUD_ROUTE);
          }}
        >
          Read aloud settings
        </a>
      </div>
    </div>
  );
}
