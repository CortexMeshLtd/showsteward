/**
 * S-A10, "Text and variables" (mock-up docs/v2/mockups/animation.html #S-A10), at
 * #animations/<id>/text: S-A05's "More text options" and the inspector's "Text, font and
 * variables" open it.
 *
 *   Stage           the animation over a sample game with the sample values, the text's box, and
 *                   what the player found ("Shrunk to 62% to fit the box")
 *   Sample values   one row per variable: its chip, a field of about 420 px and what it is beside it,
 *                   in two columns where there is room (UX-143); "Try it with" a very long name, emoji
 *                   or right-to-left words; Reset
 *   Head            the text's name once: with more than one text, the chooser across the head is it
 *   Right           the words with their chips and "Click to add"; how a number reads ("1 month",
 *                   "14 months"); the warning when an alert or command that plays it has no value
 *                   for a chip; font (built in, this computer, mine, "Add a font…"), size, weight,
 *                   italic, slant, letter spacing, line height; colour (fixed or the theme's), alignment,
 *                   capitals; outline and shadow; what happens to words too long for the box
 *                   (the card grows with them, then shrink, wrap or cut with "…")
 *
 * Every change is an editor command (text-model.ts), so it can be undone and is saved.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from "react";
import { ANIMATION_LIMITS, animationUsedBy, offeredVariables, type GroupLayer, type Rule, type TextLayer } from "@showsteward/protocol";
import { fillText } from "@showsteward/player";
import { Icon, Segmented, sliderFill, spell } from "@showsteward/ui";
import { addLayer, newTextLayer } from "../editor-commands.js";
import { LAYER_KIND } from "../editor-format.js";
import { layerRows } from "../editor-model.js";
import { registerEditorScreen } from "../editor-registry.js";
import { mainTextLayer, setText } from "../editor-simple.js";
import { primaryId } from "../editor-store.js";
import { useEditorState, type EditorApi } from "../use-editor.js";
import { VariableTextbox, type VariableTextboxHandle } from "../variable-textbox.js";
import { ColourPicker } from "./colour-picker.js";
import { FontPicker } from "./font-picker.js";
import { choiceFor, systemChoice, useFontLists } from "./text-fonts.js";
import {
  alertTypeOf,
  andList,
  blankWarning,
  countExample,
  countUses,
  cutSample,
  previewSamples,
  slantWords,
  resetSamples,
  suggestedForms,
  TEXT_TRIES,
  textVariables,
  variableChoices,
  variableWords,
  weightWords,
  type CountUse,
  type TextUser,
} from "./text-format.js";
import {
  DEFAULT_OUTLINE,
  DEFAULT_SHADOW,
  setAlign,
  setCardMaxWidth,
  setCase,
  setCountForms,
  setFlow,
  setFont,
  setFontSize,
  setItalic,
  setLetterSpacing,
  setLineHeight,
  setMaxLines,
  setOutline,
  setOverflow,
  setSample,
  setSamples,
  setShadow,
  setSlant,
  setTextColour,
  setWeight,
  shadowOf,
} from "./text-model.js";
import { TextStage } from "./text-stage.js";

/** The alerts, commands and rewards that play this animation, and what their events give. */
function useTextUsers(editor: EditorApi): readonly TextUser[] {
  const [users, setUsers] = useState<readonly TextUser[]>([]);
  useEffect(() => {
    let live = true;
    editor.bridge.request("rules.list", {}).then(
      (list) => {
        if (!live) return;
        const rules: Rule[] = list.rules.map((v) => v.rule);
        setUsers(
          animationUsedBy(rules, editor.id).map((use) => {
            const rule = rules.find((r) => r.id === use.id);
            return {
              where: use.where,
              name: use.name,
              alertType: rule?.kind === "alert" ? alertTypeOf(rule.meta.tags, rule.triggers[0]?.event) : undefined,
              offered: rule ? offeredVariables(rule) : null,
            };
          }),
        );
      },
      () => live && setUsers([]),
    );
    return () => {
      live = false;
    };
  }, [editor.bridge, editor.id]);
  return users;
}

function TextScreen({ editor }: { editor: EditorApi }): ReactElement {
  const { store } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const selected = useEditorState(store, primaryId);
  const playhead = useEditorState(store, (s) => s.playhead);
  const readOnly = useEditorState(store, (s) => s.readOnly);
  const texts = layerRows(doc).filter((r): r is { layer: TextLayer; parent: GroupLayer | null } => r.layer.type === "text");
  const main = mainTextLayer(doc);
  const place = texts.find((r) => r.layer.id === selected) ?? texts.find((r) => r.layer.id === main?.id) ?? texts[0] ?? null;

  // The text shown here is the editor's selection, so the timeline shows the same one afterwards.
  useEffect(() => {
    if (place && place.layer.id !== selected) store.select([place.layer.id]);
  }, [place, selected, store]);

  if (!place) {
    return (
      <div className="as-body">
        <div className="centre tx-empty">
          <div className="empty">
            <Icon name="type" size="xl" />
            <b>This animation has no words yet</b>
            <p>Add a text layer to show a viewer's name, an amount or a message.</p>
            <button type="button" className="btn primary" disabled={readOnly} onClick={() => editor.run(addLayer(newTextLayer(doc), null))}>
              <Icon name="plus" size="sm" /> Add text
            </button>
          </div>
        </div>
      </div>
    );
  }
  return <TextEditor editor={editor} layer={place.layer} parent={place.parent} texts={texts.map((t) => t.layer)} playhead={playhead} readOnly={readOnly} />;
}

interface TextEditorProps {
  editor: EditorApi;
  layer: TextLayer;
  parent: GroupLayer | null;
  texts: readonly TextLayer[];
  playhead: number;
  readOnly: boolean;
}

function TextEditor({ editor, layer, parent, texts, playhead, readOnly }: TextEditorProps): ReactElement {
  const { store } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const users = useTextUsers(editor);
  const fonts = useFontLists(editor.bridge);
  const textbox = useRef<VariableTextboxHandle>(null);
  const ids = {
    text: useId(),
    font: useId(),
    size: useId(),
    weight: useId(),
    spacing: useId(),
    lineHeight: useId(),
    slant: useId(),
    fit: useId(),
    lines: useId(),
    which: useId(),
    outline: useId(),
    shadow: useId(),
    card: useId(),
    samples: useId(),
  };

  const chips = useMemo(
    () =>
      variableChoices(
        textVariables(layer.text),
        Object.keys(doc.samples),
        users.map((u) => u.offered ?? []),
      ),
    [layer.text, doc.samples, users],
  );
  const samples = useMemo(() => previewSamples(doc.samples, chips), [doc.samples, chips]);
  const warning = blankWarning(users, chips);
  const counts = countUses(layer.text);
  const font = choiceFor(layer.font.face, [fonts.builtIn, fonts.system.kind === "ready" ? fonts.system.families.map(systemChoice) : [], fonts.mine ?? []]);
  const run: EditorApi["run"] = (command) => editor.run(command);
  const settle = store.settle;
  const filled = fillText(layer.text, samples);
  const shownWords = layer.case === "upper" ? filled.toUpperCase() : filled;
  const slant = layer.font.slant ?? 0;
  const longWhat = layer.text.includes("{user}") ? "name" : "text";
  const card = parent?.fit ?? null;

  return (
    <div className="as-body tx-body">
      <div className="centre">
        <TextStage doc={doc} layer={layer} parent={parent} playhead={playhead} variables={samples} backdrop={editor.backdrop} />
        <section className="tx-samples" aria-labelledby={ids.samples}>
          <div className="row wrap tx-samples-h">
            <h3 aria-level={2} id={ids.samples}>
              Sample values
            </h3>
            <span className="small dim">Only used for previews. Real events fill these in on stream.</span>
            <span className="spacer" />
            <button
              type="button"
              className="btn sm ghost"
              disabled={readOnly}
              onClick={() => {
                if (run(setSamples("Reset sample values", resetSamples(chips), true)))
                  editor.toaster.show({
                    kind: "done",
                    title: "Sample values reset",
                  });
              }}
            >
              Reset
            </button>
          </div>
          <div className="row wrap tx-tries" role="group" aria-label="Try it with">
            <span className="small dim" aria-hidden="true">
              Try it with:
            </span>
            {TEXT_TRIES.map((t) => (
              <button
                key={t.label}
                type="button"
                className="btn sm ghost"
                title={t.hint}
                disabled={readOnly}
                onClick={() => run(setSamples(`Try ${t.label.toLowerCase()}`, t.values))}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="tx-sample-grid">
            {chips.map((name) => (
              <div key={name} className="tx-sample-row">
                <span className="vchip">{`{${name}}`}</span>
                <input
                  className="input tx-sample"
                  dir="auto"
                  aria-label={`Sample value for {${name}}`}
                  value={samples[name] ?? ""}
                  maxLength={500}
                  disabled={readOnly}
                  onChange={(e) => run(setSample(name, e.currentTarget.value))}
                  onBlur={settle}
                />
                <span className="small muted tx-what">{variableWords(name)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <aside className="pane r tx-pane" aria-label="Text, font and variables">
        <div className="pane-h tx-pane-h">
          <Icon name="type" size="sm" />
          {texts.length > 1 ? (
            <select
              id={ids.which}
              className="select tx-which"
              aria-label="Which text to change"
              title={layer.name}
              value={layer.id}
              onChange={(e) => store.select([e.currentTarget.value])}
            >
              {texts.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          ) : (
            <h3 aria-level={2} className="truncate tx-name" title={layer.name}>
              {layer.name}
            </h3>
          )}
          <span className="chip ed-chip">{LAYER_KIND.text} layer</span>
        </div>
        <div className="pane-b grow tx-pane-b">
          {readOnly && (
            <div className="banner info ed-note">
              <Icon name="copy" size="sm" />
              <div className="grow">
                <span>This is a built-in animation, so it cannot be changed here. Use "Duplicate and edit" in the library to make your own copy.</span>
              </div>
            </div>
          )}
          {editor.problem && (
            <div className="banner bad ed-banner" role="alert">
              <Icon name="alert" size="sm" />
              <div className="grow">
                <b>This change cannot be saved yet</b>
                <span>{editor.problem}</span>
              </div>
            </div>
          )}

          <div className="field">
            <label id={ids.text}>Text</label>
            <VariableTextbox
              ref={textbox}
              value={layer.text}
              labelledBy={ids.text}
              disabled={readOnly}
              onChange={(text) => run(setText(layer.id, text))}
              onSettle={settle}
            />
            <div className="row wrap ed-add-vars">
              <span className="small dim">Click to add:</span>
              {chips.map((v) => (
                <button
                  key={v}
                  type="button"
                  className="vchip"
                  disabled={readOnly}
                  title={variableWords(v)}
                  aria-label={`Add {${v}}`}
                  onClick={() => textbox.current?.insert(v)}
                >
                  {`{${v}}`}
                </button>
              ))}
            </div>
            {layer.text.length >= 400 && <span className="help">{layer.text.length} of 500 letters</span>}
          </div>

          {counts.length > 0 && <CountForms layer={layer} uses={counts} samples={samples} readOnly={readOnly} run={run} settle={settle} />}

          {warning && (
            <div className="banner warn tx-warn">
              <Icon name="info" size="sm" />
              <div className="grow">
                <span>{warning}</span>
              </div>
            </div>
          )}

          <div className="grid g2 tx-pair">
            <div className="field">
              <span className="ed-field-label" id={ids.font}>
                Font
              </span>
              <FontPicker labelId={ids.font} lists={fonts} value={font} disabled={readOnly} onChange={(c) => run(setFont(layer.id, c))} />
            </div>
            <div className="field">
              <label htmlFor={ids.size}>Size</label>
              <div className="row">
                <input
                  id={ids.size}
                  type="range"
                  className="slider"
                  min={8}
                  max={300}
                  value={Math.min(300, layer.font.size)}
                  style={sliderFill(layer.font.size, 8, 300)}
                  disabled={readOnly}
                  onChange={(e) => run(setFontSize(layer.id, Number(e.currentTarget.value)))}
                  onPointerUp={settle}
                  onBlur={settle}
                />
                <NumberBox
                  label="Size in pixels"
                  value={layer.font.size}
                  min={4}
                  max={600}
                  disabled={readOnly}
                  onValue={(v) => run(setFontSize(layer.id, v))}
                  onSettle={settle}
                />
              </div>
            </div>
          </div>

          <div className="row tx-look">
            <span className="label">{spell("Colour")}</span>
            <ColourPicker
              label={spell("Text colour")}
              value={layer.colour}
              disabled={readOnly}
              onChange={(c) => run(setTextColour(layer.id, c))}
              onSettle={settle}
            />
            <span className="spacer" />
            <Segmented
              label="Alignment"
              options={[
                {
                  label: <Icon name="left" size="sm" label="Left" />,
                  tooltip: "Left",
                  disabled: readOnly,
                },
                { label: "Centre", disabled: readOnly },
                {
                  label: <Icon name="right" size="sm" label="Right" />,
                  tooltip: "Right",
                  disabled: readOnly,
                },
              ]}
              value={layer.align === "left" ? 0 : layer.align === "centre" ? 1 : 2}
              onChange={(i) => run(setAlign(layer.id, i === 0 ? "left" : i === 1 ? "centre" : "right"))}
            />
            <Segmented
              label="Letters"
              options={[
                {
                  label: <SrWords shown="Aa" spoken="As typed" />,
                  tooltip: "As typed",
                  disabled: readOnly,
                },
                {
                  label: <SrWords shown="AA" spoken="Capitals" />,
                  tooltip: "Capitals",
                  disabled: readOnly,
                },
              ]}
              value={layer.case === "upper" ? 1 : 0}
              onChange={(i) => run(setCase(layer.id, i === 1 ? "upper" : "as-typed"))}
            />
          </div>

          <div className="card tx-effects">
            <div className="setting">
              <div className="grow">
                <b id={ids.outline}>Outline</b>
                <span>Keeps text readable over bright games.</span>
              </div>
              <ColourPicker
                label={spell("Outline colour")}
                value={layer.outline?.colour ?? DEFAULT_OUTLINE.colour}
                disabled={readOnly}
                onChange={(colour) =>
                  run(
                    setOutline(layer.id, {
                      colour,
                      width: layer.outline?.width ?? DEFAULT_OUTLINE.width,
                    }),
                  )
                }
                onSettle={settle}
              />
              <input
                type="range"
                className="slider tx-mini"
                aria-label="Outline thickness"
                min={0}
                max={20}
                step={0.5}
                value={layer.outline?.width ?? 0}
                style={sliderFill(layer.outline?.width ?? 0, 0, 20)}
                disabled={readOnly}
                onChange={(e) =>
                  run(
                    setOutline(layer.id, {
                      colour: layer.outline?.colour ?? DEFAULT_OUTLINE.colour,
                      width: Number(e.currentTarget.value),
                    }),
                  )
                }
                onPointerUp={settle}
                onBlur={settle}
              />
              <input
                type="checkbox"
                role="switch"
                className="switch"
                aria-labelledby={ids.outline}
                checked={layer.outline !== null}
                disabled={readOnly}
                onChange={(e) => run(setOutline(layer.id, e.currentTarget.checked ? DEFAULT_OUTLINE : null))}
              />
            </div>
            <div className="setting">
              <div className="grow">
                <b id={ids.shadow}>Shadow</b>
                <span>A soft drop shadow underneath.</span>
              </div>
              <input
                type="range"
                className="slider tx-mini"
                aria-label="Shadow softness"
                min={0}
                max={60}
                value={layer.shadow?.blur ?? 0}
                style={sliderFill(layer.shadow?.blur ?? 0, 0, 60)}
                disabled={readOnly}
                onChange={(e) => run(setShadow(layer.id, shadowOf(Number(e.currentTarget.value), layer.shadow?.colour ?? DEFAULT_SHADOW.colour)))}
                onPointerUp={settle}
                onBlur={settle}
              />
              <input
                type="checkbox"
                role="switch"
                className="switch"
                aria-labelledby={ids.shadow}
                checked={layer.shadow !== null}
                disabled={readOnly}
                onChange={(e) => run(setShadow(layer.id, e.currentTarget.checked ? DEFAULT_SHADOW : null))}
              />
            </div>
          </div>

          <div className="field">
            <span className="ed-field-label" id={ids.fit}>
              If the {longWhat} is too long for the box
            </span>
            <div className="col tx-fits" role="radiogroup" aria-labelledby={ids.fit}>
              <label className="check">
                <input
                  type="radio"
                  className="radio"
                  name={ids.fit}
                  checked={layer.overflow === "shrink"}
                  disabled={readOnly}
                  onChange={() => run(setOverflow(layer.id, "shrink"))}
                />
                <span className="grow">
                  Shrink to fit <span className="dim small">(recommended)</span>
                </span>
                <span className="mono dim tx-shrunk" aria-hidden="true">
                  {shownWords}
                </span>
              </label>
              <label className="check">
                <input
                  type="radio"
                  className="radio"
                  name={ids.fit}
                  checked={layer.overflow === "wrap"}
                  disabled={readOnly}
                  onChange={() => run(setOverflow(layer.id, "wrap"))}
                />
                <span className="grow">Wrap onto a second line</span>
                {layer.overflow === "wrap" && (
                  <select
                    className="select tx-lines"
                    aria-label="Most lines"
                    value={layer.maxLines}
                    disabled={readOnly}
                    onChange={(e) => run(setMaxLines(layer.id, Number(e.currentTarget.value)))}
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                      <option key={n} value={n}>
                        {n === 1 ? "1 line" : `Up to ${n} lines`}
                      </option>
                    ))}
                  </select>
                )}
              </label>
              <label className="check">
                <input
                  type="radio"
                  className="radio"
                  name={ids.fit}
                  checked={layer.overflow === "ellipsis"}
                  disabled={readOnly}
                  onChange={() => run(setOverflow(layer.id, "ellipsis"))}
                />
                <span className="grow">Cut it off with "…"</span>
                <span className="mono dim small tx-cut" aria-hidden="true">
                  {cutSample(shownWords)}
                </span>
              </label>
            </div>
            <span className="help">
              Twitch names can be 25 letters long, and display names can use wide characters. Try the "very long name" sample to be sure.
            </span>
          </div>

          {card && parent && (
            <div className="card tx-effects">
              <div className="setting">
                <div className="grow">
                  <b id={ids.card}>Grow the card with the words</b>
                  <span>
                    The card is as wide as its words, up to{" "}
                    <NumberBox
                      label="Widest the card grows, in pixels"
                      value={card.maxWidth}
                      min={1}
                      max={20000}
                      disabled={readOnly || !layer.flow}
                      onValue={(v) => run(setCardMaxWidth(parent.id, v))}
                      onSettle={settle}
                    />{" "}
                    px. Past that, the choice above applies.
                  </span>
                </div>
                <input
                  type="checkbox"
                  role="switch"
                  className="switch"
                  aria-labelledby={ids.card}
                  checked={layer.flow}
                  disabled={readOnly}
                  onChange={(e) => run(setFlow(layer.id, e.currentTarget.checked))}
                />
              </div>
            </div>
          )}

          <div className="grid g2 tx-pair">
            <div className="field">
              <label htmlFor={ids.weight}>Weight</label>
              <select
                id={ids.weight}
                className="select"
                value={layer.font.weight}
                disabled={readOnly}
                onChange={(e) => run(setWeight(layer.id, Number(e.currentTarget.value)))}
              >
                {font.weights.map((w) => (
                  <option key={w} value={w}>
                    {weightWords(w)}
                  </option>
                ))}
                {!font.weights.includes(layer.font.weight) && <option value={layer.font.weight}>{weightWords(layer.font.weight)}</option>}
              </select>
              {!font.weights.includes(layer.font.weight) && (
                <span className="help">{`${font.label} has no ${weightWords(layer.font.weight).toLowerCase()} of its own, so the computer thickens or thins it.`}</span>
              )}
            </div>
            <div className="field">
              <span className="ed-field-label">Style</span>
              <Segmented
                label="Style"
                options={[
                  { label: "Upright", disabled: readOnly },
                  // A font with no italic of its own is never slanted for it (the player shows it upright
                  // too); Slant, below, leans any font.
                  font.italic === false
                    ? { label: "Italic", disabled: readOnly, unavailable: true, tooltip: `${font.label} has no italic. Use Slant instead.`, asWritten: true }
                    : { label: "Italic", disabled: readOnly },
                ]}
                value={layer.font.italic && font.italic !== false ? 1 : 0}
                onChange={(i) => run(setItalic(layer.id, i === 1))}
              />
            </div>
          </div>

          <div className="grid g2 tx-pair">
            <div className="field">
              <label htmlFor={ids.slant}>Slant</label>
              <div className="row">
                <input
                  id={ids.slant}
                  type="range"
                  className="slider"
                  min={-ANIMATION_LIMITS.maxTextSlant}
                  max={ANIMATION_LIMITS.maxTextSlant}
                  step={1}
                  value={slant}
                  aria-valuetext={slantWords(slant)}
                  style={sliderFill(slant, -ANIMATION_LIMITS.maxTextSlant, ANIMATION_LIMITS.maxTextSlant)}
                  disabled={readOnly}
                  onChange={(e) => run(setSlant(layer.id, Number(e.currentTarget.value)))}
                  onPointerUp={settle}
                  onBlur={settle}
                />
                <span className="num small muted tx-val">{slant}°</span>
              </div>
            </div>
          </div>

          <div className="grid g2 tx-pair">
            <div className="field">
              <label htmlFor={ids.spacing}>Letter spacing</label>
              <div className="row">
                <input
                  id={ids.spacing}
                  type="range"
                  className="slider"
                  min={-0.1}
                  max={0.5}
                  step={0.01}
                  value={layer.font.letterSpacing}
                  style={sliderFill(layer.font.letterSpacing, -0.1, 0.5)}
                  disabled={readOnly}
                  onChange={(e) => run(setLetterSpacing(layer.id, Number(e.currentTarget.value)))}
                  onPointerUp={settle}
                  onBlur={settle}
                />
                <span className="num small muted tx-val">{layer.font.letterSpacing.toFixed(2)}</span>
              </div>
            </div>
            <div className="field">
              <label htmlFor={ids.lineHeight}>Line height</label>
              <div className="row">
                <input
                  id={ids.lineHeight}
                  type="range"
                  className="slider"
                  min={0.8}
                  max={2}
                  step={0.05}
                  value={layer.font.lineHeight}
                  style={sliderFill(layer.font.lineHeight, 0.8, 2)}
                  disabled={readOnly}
                  onChange={(e) => run(setLineHeight(layer.id, Number(e.currentTarget.value)))}
                  onPointerUp={settle}
                  onBlur={settle}
                />
                <span className="num small muted tx-val">{layer.font.lineHeight.toFixed(2)}</span>
              </div>
            </div>
          </div>
          <p className="small dim">
            Names and messages are always shown as plain text, exactly as typed. Nothing a viewer writes can change how the animation behaves.
          </p>
        </div>
      </aside>
    </div>
  );
}

/** Two letters on screen, words for a screen reader ("Aa": "As typed"). */
function SrWords({ shown, spoken }: { shown: string; spoken: string }): ReactElement {
  return (
    <>
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{spoken}</span>
    </>
  );
}

/** A small number box: the value as typed while it has focus, kept inside min and max. */
function NumberBox({
  label,
  value,
  min,
  max,
  disabled,
  onValue,
  onSettle,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onValue: (v: number) => void;
  onSettle: () => void;
}): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (text: string): void => {
    const v = Number(text.trim());
    if (text.trim() !== "" && Number.isFinite(v)) onValue(Math.min(max, Math.max(min, v)));
  };
  return (
    <input
      className="input tx-num"
      inputMode="decimal"
      aria-label={label}
      value={draft ?? String(Math.round(value * 10) / 10)}
      disabled={disabled}
      onFocus={(e) => setDraft(e.currentTarget.value)}
      onChange={(e) => {
        setDraft(e.currentTarget.value);
        commit(e.currentTarget.value);
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        const next = Math.min(max, Math.max(min, Math.round(value) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)));
        setDraft(String(next));
        onValue(next);
      }}
      onBlur={() => {
        setDraft(null);
        onSettle();
      }}
    />
  );
}

/** "Say 1 month and 14 months": how each number in the words reads. */
function CountForms({
  layer,
  uses,
  samples,
  readOnly,
  run,
  settle,
}: {
  layer: TextLayer;
  uses: readonly CountUse[];
  samples: Readonly<Record<string, string>>;
  readOnly: boolean;
  run: EditorApi["run"];
  settle: () => void;
}): ReactElement {
  return (
    <div className="field tx-counts">
      <span className="ed-field-label">Numbers in the words</span>
      {uses.map((use) => {
        const forms = use.forms ?? suggestedForms(use.name);
        const sample = samples[use.name]?.trim() || "14";
        const many = sample === "1" ? "14" : sample;
        return (
          <div key={use.name} className="tx-count">
            <label className="check">
              <input
                type="checkbox"
                role="switch"
                className="switch"
                checked={use.forms !== null}
                disabled={readOnly}
                onChange={(e) => run(setCountForms(layer.id, use.name, e.currentTarget.checked ? suggestedForms(use.name) : null))}
              />
              <span className="grow">
                <span className="vchip">{`{${use.name}}`}</span> reads "{countExample(forms, "1")}" and "{countExample(forms, many)}"
              </span>
            </label>
            {use.forms !== null && (
              <div className="grid g2 tx-pair">
                <input
                  className="input"
                  aria-label={`{${use.name}} when it is 1`}
                  placeholder="When it is 1"
                  value={use.forms.one}
                  disabled={readOnly}
                  onChange={(e) =>
                    run(
                      setCountForms(layer.id, use.name, {
                        one: e.currentTarget.value,
                        other: forms.other,
                      }),
                    )
                  }
                  onBlur={settle}
                />
                <input
                  className="input"
                  aria-label={`{${use.name}} for any other number`}
                  placeholder="Any other number"
                  value={use.forms.other}
                  disabled={readOnly}
                  onChange={(e) =>
                    run(
                      setCountForms(layer.id, use.name, {
                        one: forms.one,
                        other: e.currentTarget.value,
                      }),
                    )
                  }
                  onBlur={settle}
                />
              </div>
            )}
          </div>
        );
      })}
      <span className="help">
        {uses.some((u) => u.forms !== null)
          ? "# is replaced by the number."
          : `Off, ${andList(uses.map((u) => `{${u.name}}`))} ${uses.length === 1 ? "shows" : "show"} just the number.`}
      </span>
    </div>
  );
}

registerEditorScreen({
  id: "text",
  crumb: "Text and variables",
  Component: TextScreen,
});
