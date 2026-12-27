/**
 * S-A05's Simple view: what opens first. A big preview with Play, Play on repeat, the scrubber,
 * "Try it with" and Game / Plain below it; on the right a handful of friendly controls, each mapped
 * onto the same document the timeline edits (editor-simple.ts says which layer each one changes).
 *
 * Dimmed until their screens exist: "More" beside the volume (S-A09), "Full preview" (S-A12).
 * "More text options" opens S-A10 (text/text-screen.tsx); "Match my theme" turns the theme's colours
 * into theme colours (text/match-theme.ts).
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import type { Asset } from "@showsteward/protocol";
import { Banner, Button, Icon, Segmented, sliderFill, spell, spelt } from "@showsteward/ui";
import { oneDecimal, shortProgress } from "./editor-format.js";
import {
  colourSlots,
  heldSlots,
  lengthRange,
  mainTextLayer,
  opaque,
  placeOnScreen as placeOnScreenCommand,
  PRESET_WORDS,
  presetAllowed,
  presetOf,
  screenCell,
  setLength,
  setPreset,
  setSize,
  setSlotColour,
  setSound,
  setSoundVolume,
  setText,
  SIMPLE_PRESETS,
  sizeIndex,
  SIZES,
  smallLineLayer,
  soundLayer,
  type ColourSlot,
} from "./editor-simple.js";
import { EditorStage } from "./editor-stage.js";
import { togglePlay } from "./editor-timeline.js";
import { ScreenLink } from "./editor-ui.js";
import { hearSound, stopHearing } from "./sound/sound-audio.js";
import { useEditorState, type EditorApi } from "./use-editor.js";
import { VariableTextbox, type VariableTextboxHandle } from "./variable-textbox.js";
import { matchMyTheme } from "./text/match-theme.js";

/**
 * UX-078: the stage fills its column (16 px round it, 16:9 kept). Where the view is under 1,100 px
 * wide (a portrait window), the stage goes to the top at the full width with the transport straight
 * under it, and the controls under that in two columns; the whole view then scrolls (app.css
 * "Simple view, stacked").
 */
export function SimpleView({ editor, onDuplicate }: { editor: EditorApi; onDuplicate: () => void }): ReactElement {
  return (
    <div className="as-body ed-simple-body">
      <div className="ed-simple-cols">
        <div className="centre">
          <EditorStage editor={editor} variant="simple" />
          <SimpleTransport editor={editor} />
        </div>
        <SimplePane editor={editor} onDuplicate={onDuplicate} />
      </div>
    </div>
  );
}

function SimpleTransport({ editor }: { editor: EditorApi }): ReactElement {
  const { store } = editor;
  const playing = useEditorState(store, (s) => s.playing);
  const loop = useEditorState(store, (s) => s.loop);
  const playhead = useEditorState(store, (s) => s.playhead);
  const duration = useEditorState(store, (s) => s.doc.durationMs);
  const tryId = useId();
  return (
    <div className="transport ed-simple-transport">
      <div className="ed-tr-play">
        <button
          type="button"
          className="btn primary icon"
          aria-label={playing ? "Pause" : "Play"}
          title={playing ? "Pause" : "Play"}
          onClick={() => togglePlay(editor)}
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
          className="slider accent"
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
        <span className="num small muted ed-tr-time">{shortProgress(playhead, duration)}</span>
      </div>
      <div className="ed-tr-try">
        <label className="label" htmlFor={tryId}>
          Try it with
        </label>
        <select id={tryId} className="select ed-try" value={editor.tryIndex} onChange={(e) => editor.setTry(Number(e.currentTarget.value))}>
          {editor.tries.map((t, i) => (
            <option key={t.label} value={i}>
              {t.label}
            </option>
          ))}
        </select>
        <Segmented
          label="Background"
          options={[{ label: "Game" }, { label: "Plain" }]}
          value={editor.backdrop === "game" ? 0 : 1}
          onChange={(i) => editor.setBackdrop(i === 0 ? "game" : "plain")}
        />
        <ScreenLink editor={editor} screen="preview">
          <button type="button" className="btn ghost sm">
            <Icon name="expand" size="sm" /> Full preview
          </button>
        </ScreenLink>
      </div>
    </div>
  );
}

/** The sounds S-A05's list offers: built-in and the streamer's own, from the media library. */
function useSounds(editor: EditorApi): readonly Asset[] {
  const [sounds, setSounds] = useState<readonly Asset[]>([]);
  useEffect(() => {
    let current = true;
    editor.bridge.request("assets.list", { kind: "sound" }).then(
      (list) => current && setSounds(list.assets.filter((a) => a.kind === "sound")),
      () => current && setSounds([]),
    );
    return () => {
      current = false;
    };
  }, [editor.bridge]);
  return sounds;
}

function SimplePane({ editor, onDuplicate }: { editor: EditorApi; onDuplicate: () => void }): ReactElement {
  const { store } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const readOnly = useEditorState(store, (s) => s.readOnly);
  const textbox = useRef<VariableTextboxHandle>(null);
  const sounds = useSounds(editor);
  const ids = { text: useId(), small: useId(), sound: useId(), length: useId(), entrance: useId(), exit: useId(), where: useId(), colours: useId() };

  // The line chosen when the view opened, whatever its words become ({user} taken out).
  const mainId = useRef<string | null>(null);
  const main = mainTextLayer(doc, mainId.current);
  mainId.current = main?.id ?? null;
  const small = smallLineLayer(doc, main);
  /** The swatches as they were when one of them was opened, until all of them are left. */
  const [held, setHeld] = useState<readonly ColourSlot[] | null>(null);
  const swatches = held ? heldSlots(doc, held) : colourSlots(doc);
  const sound = soundLayer(doc);
  const length = lengthRange(doc);
  const cell = screenCell(doc, main?.id);
  const size = sizeIndex(doc, main?.id);
  const basedOn = editor.entry?.basedOn;
  const copyOfBuiltIn =
    !readOnly && !!basedOn && (editor.library.state.kind === "ready" ? editor.library.state.list.animations.some((e) => e.id === basedOn && e.builtIn) : false);
  const variables = main ? [...new Set(["user", "message", ...Object.keys(doc.samples)])].slice(0, 2) : [];
  const [chosen, setChosen] = useState(0);

  useEffect(() => () => stopHearing(), []);
  // S-A09: heard as the stream hears it (trim, fades, volume).
  const hearIt = (): void => {
    if (sound) void hearSound(sound.id, doc, sound, (text) => editor.toaster.show({ kind: "problem", title: "The sound could not be played", text }));
  };

  const presetSelect = (kind: "entrance" | "exit", id: string): ReactElement => {
    const use = main ? presetOf(main, kind) : null;
    return (
      <div className="field">
        <label htmlFor={id}>{kind === "entrance" ? "Entrance" : "Exit"}</label>
        <select
          id={id}
          className="select"
          value={use?.preset ?? ""}
          disabled={!main || readOnly}
          onChange={(e) => main && editor.run(setPreset(main.id, kind, e.currentTarget.value as (typeof SIMPLE_PRESETS)["entrance"][number]))}
        >
          {!use && <option value="">None</option>}
          {SIMPLE_PRESETS[kind].map((p) => (
            <option key={p} value={p} disabled={!main || !presetAllowed(doc, main.id, kind, p)}>
              {PRESET_WORDS[p]}
            </option>
          ))}
        </select>
      </div>
    );
  };

  return (
    <aside className="pane r ed-simple" aria-label="Change it">
      <div className="pane-b grow">
        {readOnly ? (
          <div className="banner info ed-note">
            <Icon name="copy" size="sm" />
            <div className="grow">
              <span>This is a built-in animation, so it cannot be changed here. Make your own copy to change it; the original stays in the library.</span>
            </div>
            <Button label="Duplicate and edit" size="sm" onClick={onDuplicate} />
          </div>
        ) : (
          copyOfBuiltIn && (
            <div className="banner info ed-note">
              <Icon name="copy" size="sm" />
              <div className="grow">
                <span>This is your own copy of a built-in animation. The original stays in the library.</span>
              </div>
            </div>
          )
        )}
        {editor.problem && <Banner tone="bad" icon="alert" title="This change cannot be saved yet" text={editor.problem} asWritten className="ed-banner" />}

        <div className="field">
          <label id={ids.text}>Text</label>
          {main ? (
            <VariableTextbox
              ref={textbox}
              value={main.text}
              labelledBy={ids.text}
              disabled={readOnly}
              onChange={(text) => editor.run(setText(main.id, text))}
              onSettle={store.settle}
            />
          ) : (
            <div className="textbox ed-textbox" aria-labelledby={ids.text}>
              <span className="small dim">This animation has no words.</span>
            </div>
          )}
          <div className="row wrap ed-add-vars">
            <span className="small dim">Add:</span>
            {variables.map((v) => (
              <button key={v} type="button" className="vchip" disabled={!main || readOnly} onClick={() => textbox.current?.insert(v)} aria-label={`Add {${v}}`}>
                {`{${v}}`}
              </button>
            ))}
            <ScreenLink editor={editor} screen="text">
              <button type="button" className="ed-link small">
                More text options
              </button>
            </ScreenLink>
          </div>
        </div>

        <div className="field">
          <label htmlFor={ids.small}>Small line above</label>
          <input
            id={ids.small}
            className="input"
            value={small?.text ?? ""}
            disabled={!small || readOnly}
            placeholder={small ? undefined : "This animation has no small line"}
            maxLength={500}
            onChange={(e) => small && editor.run(setText(small.id, e.currentTarget.value))}
            onBlur={store.settle}
          />
        </div>

        <div className="field">
          <span className="ed-field-label" id={ids.colours}>
            {spell("Colours")}
          </span>
          <div
            className="row ed-swatches"
            role="group"
            aria-labelledby={ids.colours}
            onBlur={(e) => {
              store.settle();
              if (!e.currentTarget.contains(e.relatedTarget)) setHeld(null);
            }}
          >
            {swatches.map((slot, i) => (
              <label key={i} className={i === chosen ? "sw on" : "sw"} style={{ background: slot.colour }} title={slot.label} onClick={() => setChosen(i)}>
                <input
                  type="color"
                  className="sr-only"
                  aria-label={spelt`${slot.label} colour`}
                  value={opaque(slot.colour)}
                  disabled={readOnly}
                  onFocus={() => {
                    setChosen(i);
                    if (!held) setHeld(swatches);
                  }}
                  onChange={(e) => {
                    if (!held) setHeld(swatches);
                    editor.run(setSlotColour(slot, e.currentTarget.value));
                  }}
                />
              </label>
            ))}
            {swatches.length === 0 && <span className="small dim">{spell("No colours to change.")}</span>}
            <span className="spacer" />
            <button type="button" className="btn sm ghost" disabled={readOnly} onClick={() => matchMyTheme(editor)}>
              Match my theme
            </button>
          </div>
        </div>

        <div className="field">
          <label htmlFor={ids.sound}>Sound and volume</label>
          <div className="row">
            <button type="button" className="btn icon" aria-label="Hear it" title="Hear it" disabled={!sound} onClick={hearIt}>
              <Icon name="play" size="sm" />
            </button>
            <select
              id={ids.sound}
              className="select"
              value={sound?.asset ?? ""}
              disabled={readOnly}
              onChange={(e) => {
                const id = e.currentTarget.value;
                const asset = sounds.find((a) => a.id === id);
                editor.run(setSound(store.getState().doc, id === "" ? null : (asset ?? null)));
              }}
            >
              {sound && !sounds.some((a) => a.id === sound.asset) && <option value={sound.asset}>{sound.name}</option>}
              {sounds.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
              <option value="">No sound</option>
            </select>
          </div>
          <div className="row">
            <Icon name="volume" size="sm" />
            <input
              type="range"
              className="slider"
              aria-label="Volume"
              min={0}
              max={100}
              value={Math.round((sound?.volume ?? 0) * 100)}
              style={sliderFill(Math.round((sound?.volume ?? 0) * 100), 0, 100)}
              disabled={!sound || readOnly}
              onChange={(e) => sound && editor.run(setSoundVolume(sound.id, Number(e.currentTarget.value) / 100))}
              onPointerUp={store.settle}
              onBlur={store.settle}
            />
            <span className="num small muted ed-num">{sound ? `${Math.round(sound.volume * 100)}%` : "–"}</span>
            <ScreenLink editor={editor} screen="sound">
              <button type="button" className="ed-link small">
                More
              </button>
            </ScreenLink>
          </div>
        </div>

        <div className="field">
          <label htmlFor={ids.length}>Length</label>
          <div className="row">
            <input
              id={ids.length}
              type="range"
              className="slider"
              min={length.min}
              max={length.max}
              step={100}
              value={doc.durationMs}
              style={sliderFill(doc.durationMs, length.min, length.max)}
              disabled={readOnly}
              aria-describedby={`${ids.length}-help`}
              onChange={(e) => editor.run(setLength(Number(e.currentTarget.value)))}
              onPointerUp={store.settle}
              onBlur={store.settle}
            />
            <span className="num small muted ed-num-wide">{oneDecimal(doc.durationMs)}</span>
          </div>
          <span className="help" id={`${ids.length}-help`}>
            How long the name stays up. The entrance and exit keep their speed.
          </span>
        </div>

        <div className="row top ed-where">
          <div className="field">
            <span className="ed-field-label" id={ids.where}>
              Where on screen
            </span>
            <PlaceGrid
              labelledBy={ids.where}
              value={cell}
              disabled={readOnly || cell === null}
              onChange={(c) => editor.run(placeOnScreenCommand(c, main?.id))}
            />
          </div>
          <div className="field grow">
            <span className="ed-field-label">Size</span>
            <Segmented
              label="Size"
              options={SIZES.map((s) => ({ label: s.word, disabled: readOnly }))}
              value={size}
              onChange={(i) => editor.run(setSize(i, main?.id))}
            />
          </div>
        </div>

        <div className="grid g2 ed-pair">
          {presetSelect("entrance", ids.entrance)}
          {presetSelect("exit", ids.exit)}
        </div>

        <div className="card ed-more" data-toasts-above="">
          <div className="row">
            <Icon name="layers" />
            <div className="grow">
              <b>Want more control?</b>
              <div className="small muted">The timeline shows every layer, its timing and its movement.</div>
            </div>
            <button type="button" className="btn sm" onClick={() => editor.openScreen("timeline")}>
              Open timeline
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}

const PLACES = ["Top left", "Top", "Top right", "Left", "Middle", "Right", "Bottom left", "Bottom", "Bottom right"];

/** S-A05's nine places: a radio group, arrow keys move across and down. */
function PlaceGrid({
  labelledBy,
  value,
  disabled,
  onChange,
}: {
  labelledBy: string;
  value: number | null;
  disabled: boolean;
  onChange: (cell: number) => void;
}): ReactElement {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const focusable = value ?? 4;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const at = refs.current.findIndex((b) => b === document.activeElement);
    if (at < 0) return;
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 };
    const step = moves[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = at + step;
    if (next < 0 || next > 8 || (Math.abs(step) === 1 && Math.floor(next / 3) !== Math.floor(at / 3))) return;
    refs.current[next]?.focus();
    if (!disabled) onChange(next);
  };
  return (
    <div className="pos9" role="radiogroup" aria-labelledby={labelledBy} onKeyDown={onKeyDown}>
      {PLACES.map((label, i) => (
        <button
          key={label}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-label={label}
          aria-checked={value === i ? "true" : "false"}
          aria-disabled={disabled ? "true" : undefined}
          tabIndex={i === focusable ? 0 : -1}
          className={value === i ? "on" : undefined}
          onClick={() => !disabled && onChange(i)}
        />
      ))}
    </div>
  );
}
