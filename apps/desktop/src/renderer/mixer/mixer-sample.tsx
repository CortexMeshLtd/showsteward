/**
 * Hearing it first (decision 81): the microphone's "Record 5 seconds and listen" with "Play again", and "Preview mix", ten seconds of all that
 * viewers hear. Both play in the headphones only. What is going on is `mixer.state`'s `sample`, so every window shows the same, and pressing
 * the button of what is going on ends it.
 */
import { useRef, type ReactElement, type Ref } from "react";
import type { MixerSampleWhat, MixerState } from "@showsteward/protocol";
import { Button, Icon, type IconName } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { sampleWords, type SampleOf } from "./mixer-format.js";
import type { Mixer } from "./use-mixer.js";

const FAILED: Readonly<Record<MixerSampleWhat, string>> = {
  mic: "Your microphone wasn't recorded",
  again: "It wasn't played again",
  mix: "The mix wasn't recorded",
  stop: "It didn't stop",
};

const useSample = (mixer: Mixer): ((what: MixerSampleWhat) => void) => {
  const bridge = useBridge();
  return (what) => void mixer.run(FAILED[what], () => bridge.request("mixer.sample", { what }));
};

function SampleButton({
  of,
  named,
  sample,
  icon,
  disabled,
  ask,
  ref,
}: {
  of: SampleOf;
  /** What it says while nothing plays, in place of its own words. */
  named?: string;
  sample: MixerState["sample"];
  icon: IconName;
  disabled: boolean;
  ask: (what: MixerSampleWhat) => void;
  ref?: Ref<HTMLButtonElement>;
}): ReactElement {
  const words = sampleWords(sample.doing, of);
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="btn sm"
        title={words.stage === "recording" ? "Stop" : undefined}
        // One at a time: the other one is ended by its own button.
        disabled={disabled || words.stage === "other"}
        onClick={() => ask(words.stage === "recording" || words.stage === "playing" ? "stop" : of)}
      >
        {words.stage === "recording" ? <span className="dot bad" aria-hidden="true" /> : <Icon name={words.stage === "playing" ? "stop" : icon} size="sm" />}
        {named !== undefined && (words.stage === "ready" || words.stage === "other") ? named : words.label}
      </button>
      <span className="sr-only" role="status">
        {words.said}
      </span>
    </>
  );
}

/** Beside "On air", and at the foot of the Mixer icon's panel, where it says "Listen to the mix" (D-64). */
export function PreviewMix({ mixer, state, disabled, named }: { mixer: Mixer; state: MixerState; disabled: boolean; named?: string }): ReactElement {
  const ask = useSample(mixer);
  return <SampleButton of="mix" named={named} sample={state.sample} icon="headphones" disabled={disabled} ask={ask} />;
}

/** In the microphone's panel, with Fine-tune… beside them (`children`). */
export function MicSample({ mixer, state, disabled, children }: { mixer: Mixer; state: MixerState; disabled: boolean; children: ReactElement }): ReactElement {
  const ask = useSample(mixer);
  const record = useRef<HTMLButtonElement>(null);
  const { doing, kept } = state.sample;
  return (
    <div className="mx-side-foot">
      <div className="mx-side-buttons">
        <SampleButton of="mic" sample={state.sample} icon="mic" disabled={disabled} ask={ask} ref={record} />
        {kept && doing === null && (
          <Button
            label="Play again"
            icon="play"
            size="sm"
            disabled={disabled}
            onClick={() => {
              // It goes away while it plays, and the first button is Stop then (lesson 168).
              record.current?.focus();
              ask("again");
            }}
          />
        )}
        {children}
      </div>
      {kept && <p className="small muted mx-note">Change the voice while it plays to hear the same words another way.</p>}
    </div>
  );
}
