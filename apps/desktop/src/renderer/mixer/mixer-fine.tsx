/** S-64's "Fine-tune…": a slider for each number a voice stands for, heard as it moves, and the way back to the voice as it comes. */
import { useId, useRef, type ReactElement } from "react";
import { Button, Dialog } from "@showsteward/ui";
import { FINE_ROWS, fineOf, voiceName, withFine, type ChannelView } from "./mixer-format.js";
import { HeldSlider } from "./mixer-rows.js";
import type { Mixer } from "./use-mixer.js";

export function FineTune({
  mixer,
  channel,
  disabled,
  onClose,
  fallbackFocus,
}: {
  mixer: Mixer;
  channel: ChannelView;
  disabled: boolean;
  onClose: () => void;
  fallbackFocus: () => HTMLElement | null;
}): ReactElement | null {
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const { id, voice, even } = channel;
  if (!voice) return null;
  const now = (): NonNullable<ChannelView["voice"]> => mixer.now(id)?.voice ?? voice;
  const fine = fineOf(voice);
  return (
    <Dialog ref={dialog} size="wide" labelledBy={`${ids}-title`} describedBy={`${ids}-text`} onClose={onClose} fallbackFocus={fallbackFocus}>
      <h2 id={`${ids}-title`}>Fine-tune your voice</h2>
      <p id={`${ids}-text`}>Viewers hear each change as you make it. It starts from {voiceName(voice.preset)}.</p>
      <div className="mx-fine">
        {FINE_ROWS.map((row) => {
          const off = row.key === "evenness" && !even;
          const value = fine[row.key];
          return (
            <div className="mx-fine-row" key={row.key} data-fine={row.key}>
              <div>
                <b id={`${ids}-${row.key}`}>{row.title}</b>
                <span id={`${ids}-${row.key}-text`}>{off ? "Switch on Keep my voice level to use it" : row.text}</span>
              </div>
              <HeldSlider
                mixer={mixer}
                id={id}
                value={value}
                min={row.min}
                max={row.max}
                step={row.step}
                disabled={disabled || off}
                aria-labelledby={`${ids}-${row.key}`}
                aria-describedby={`${ids}-${row.key}-text`}
                aria-valuetext={row.words(value)}
                held={() => ({ voice: now() })}
                change={(to) => mixer.change(id, { voice: withFine(now(), { [row.key]: to }) })}
              />
              <span className="mx-value" aria-hidden="true">
                {row.words(value)}
              </span>
            </div>
          );
        })}
      </div>
      <div className="row end">
        <Button
          label={`Back to ${voiceName(voice.preset)}`}
          icon="refresh"
          variant="ghost"
          disabled={disabled || voice.fine === null}
          onClick={() => mixer.change(id, { voice: { ...now(), fine: null } })}
        />
        <Button label="Close" variant="primary" onClick={() => dialog.current?.close()} />
      </div>
    </Dialog>
  );
}
