/**
 * S-A08 Effects and presets, at #animations/<id>/effects (or .../effects/exit to open on Exit):
 * ready-made movement for the selected layers, and ready-made particles.
 *
 *   Left    the animation, drawn by the real player; clicking a preset plays it there straight
 *           away. "Reduce flashing" and the player's flashing check, run again after every change.
 *   Right   "Movement for <layer>": Entrance, Emphasis or Exit; Pop, Slide, Fade, Bounce, Shake,
 *           Glow; How long, Feel, Comes from (and the glow's colour and size for Glow). Then
 *           Particles: the particle layer's preset, How many, Size, Speed, Spread, Starts from,
 *           Colours, and "Add another".
 *
 * Every change is a command (effects-format.ts), so Ctrl Z undoes it, and the timeline shows the
 * keyframes a preset made.
 *
 * UX-082 (mock-up docs/v2/audit/mockups/animation-effects-sound.html): the stage fills its column
 * (in a narrow window it sits on top), the tabs say what each kind is set to ("Entrance: Pop", or
 * "none"), each preset tile shows its movement on a grey block when pointed at or chosen, the three
 * settings share one line, and the particle layer chooser shows the whole name.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import {
  PRESETS_BY_KIND,
  resolveColour,
  type AnimationDocument,
  type ParticleLayer,
  type ParticlePreset,
  type PresetKind,
  type PresetName,
  type ThemeColourRole,
  type VisualLayer,
} from "@showsteward/protocol";
import { checkFlashing, type FlashCheck } from "@showsteward/player";
import { Banner, Chip, Icon, nextIndex, Segmented, sliderFill, spell, spelt } from "@showsteward/ui";
import { findLayer, isVisual, layerRows, roomFor } from "../editor-model.js";
import { registerEditorScreen } from "../editor-registry.js";
import { EditorStage } from "../editor-stage.js";
import { togglePlay } from "../editor-timeline.js";
import { useEditorState, type EditorApi } from "../use-editor.js";
import {
  addedParticleId,
  addParticleColour,
  addParticles,
  defaultSettings,
  effectsScreen,
  FEEL_WORDS,
  flashNote,
  FROM_WORDS,
  GLOW_SIZE_RANGE,
  GLOW_THEME_CHOICES,
  KIND_WORDS,
  kindOfRoute,
  LENGTH_RANGE,
  LEVELS,
  longestPreset,
  PARTICLE_FROM,
  PARTICLE_FROM_WORDS,
  PARTICLE_ORDER,
  PARTICLE_WORDS,
  particleLayers,
  particleTarget,
  PARTY_COLOURS,
  PRESET_ICONS,
  PRESET_WORDS,
  presetOf,
  presetRefusal,
  removeParticleColour,
  removePreset,
  seconds,
  setGlowStyle,
  setParticleColour,
  setParticlePreset,
  setParticleSettings,
  setPreset,
  setPresetSettings,
  setReduceFlashing,
  usesDirection,
  type PresetSettings,
} from "./effects-format.js";
import { ParticleThumb } from "./particle-thumb.js";

const KINDS: readonly PresetKind[] = ["entrance", "emphasis", "exit"];

/** Plays part of the animation on the stage, from just before `from` to a little after `to`, then stops. */
type Preview = (from: number, to: number) => void;

function usePreview(editor: EditorApi): Preview {
  const { store } = editor;
  const stopAt = useRef<number | null>(null);
  useEffect(
    () =>
      store.subscribe(() => {
        const s = store.getState();
        if (stopAt.current === null) return;
        if (!s.playing) stopAt.current = null;
        else if (s.playhead >= stopAt.current) {
          stopAt.current = null;
          store.setPlaying(false);
        }
      }),
    [store],
  );
  useEffect(() => () => store.setPlaying(false), [store]);
  return (from, to) => {
    stopAt.current = null;
    store.setPlaying(false);
    store.seek(Math.max(0, from - 250));
    store.setPlaying(true);
    stopAt.current = Math.min(store.getState().doc.durationMs, to + 450);
  };
}

export function EffectsScreen({ editor }: { editor: EditorApi }): ReactElement {
  const [kind, setKind] = useState<PresetKind>(() => kindOfRoute(location.hash));
  const preview = usePreview(editor);
  useEffect(() => {
    const follow = (): void => setKind(kindOfRoute(location.hash));
    addEventListener("hashchange", follow);
    return () => removeEventListener("hashchange", follow);
  }, []);
  const chooseKind = (next: PresetKind): void => {
    setKind(next);
    // The address says which kind is open, so going back and forth comes back to it (no new history step).
    history.replaceState(history.state, "", `#animations/${encodeURIComponent(editor.id)}/${effectsScreen(next)}`);
  };
  return (
    <div className="as-body fx-body">
      <div className="centre fx-centre">
        {/* The stage fills its column, 16:9, at the top (UX-078's rule, UX-082). */}
        <EditorStage editor={editor} variant="simple" />
        <Transport editor={editor} />
        <Safety editor={editor} />
      </div>
      <div className="content fx-content">
        <Movement editor={editor} kind={kind} onKind={chooseKind} preview={preview} />
        <div className="divider fx-divider" />
        <Particles editor={editor} preview={preview} />
      </div>
    </div>
  );
}

function Transport({ editor }: { editor: EditorApi }): ReactElement {
  const playing = useEditorState(editor.store, (s) => s.playing);
  return (
    <div className="transport">
      <button
        type="button"
        className="btn primary icon"
        aria-label={playing ? "Pause" : "Play"}
        title={playing ? "Pause" : "Play"}
        onClick={() => togglePlay(editor)}
      >
        <Icon name={playing ? "pause" : "play"} />
      </button>
      <span className="small muted">Click a preset to see it play here straight away.</span>
    </div>
  );
}

// ---------- Reduce flashing and the flashing check ----------

function Safety({ editor }: { editor: EditorApi }): ReactElement {
  const { store } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const readOnly = useEditorState(store, (s) => s.readOnly);
  const [checked, setChecked] = useState<{ doc: AnimationDocument; check: FlashCheck }>(() => ({ doc, check: checkFlashing(doc) }));
  // Checked again after every change, a moment after the changes stop (a slider drag is many changes).
  useEffect(() => {
    if (checked.doc === doc) return;
    const timer = setTimeout(() => setChecked({ doc, check: checkFlashing(doc) }), 250);
    return () => clearTimeout(timer);
  }, [doc, checked.doc]);
  const note = flashNote(checked.check, checked.doc);
  const ids = { title: useId(), text: useId() };
  const at = note.at;
  return (
    <div className="fx-safety">
      <div className="setting fx-setting">
        <Icon name="shield" />
        <div className="grow">
          <b id={ids.title}>Reduce flashing</b>
          <span id={ids.text}>
            {spell("Softens quick flashes and fast colour changes in this animation. Kinder to viewers who are sensitive to flashing light. On by default.")}
          </span>
        </div>
        <input
          className="switch"
          type="checkbox"
          role="switch"
          aria-labelledby={ids.title}
          aria-describedby={ids.text}
          checked={doc.reduceFlashing}
          disabled={readOnly}
          onChange={(e) => editor.run(setReduceFlashing(e.currentTarget.checked))}
        />
      </div>
      <div role="status" aria-live="polite">
        <Banner
          tone={note.tone}
          title={note.title}
          text={note.text}
          asWritten
          className="fx-flash"
          actions={
            at !== null && note.tone === "warn" ? (
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  store.setPlaying(false);
                  store.seek(at);
                }}
              >
                Show me
              </button>
            ) : undefined
          }
        />
      </div>
    </div>
  );
}

// ---------- movement ----------

/** A radio group of cards (S-A08's `.card.pick.preset`): arrow keys move along and choose, as a `.seg` does. */
function useCardKeys(count: number, enabled: readonly boolean[], onPick: (index: number) => void) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const at = refs.current.findIndex((el) => el !== null && el === document.activeElement);
    if (at < 0) return;
    const next = nextIndex(at, event.key, enabled.length === count ? enabled : Array.from({ length: count }, () => true));
    if (next === null) return;
    event.preventDefault();
    refs.current[next]?.focus();
    if (next !== at) onPick(next);
  };
  return { refs, onKeyDown };
}

function Movement({
  editor,
  kind,
  onKind,
  preview,
}: {
  editor: EditorApi;
  kind: PresetKind;
  onKind: (kind: PresetKind) => void;
  preview: Preview;
}): ReactElement {
  const { store } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const selection = useEditorState(store, (s) => s.selection);
  const readOnly = useEditorState(store, (s) => s.readOnly);
  const [drafts, setDrafts] = useState<Record<PresetKind, PresetSettings>>(() => ({
    entrance: defaultSettings("entrance"),
    emphasis: defaultSettings("emphasis"),
    exit: defaultSettings("exit"),
  }));
  const ids = { heading: useId(), length: useId(), feel: useId(), from: useId(), glowColour: useId(), glowSize: useId(), layer: useId() };

  const targets = selection.map((id) => findLayer(doc, id)).filter((l): l is VisualLayer => l !== null && isVisual(l));
  const targetIds = targets.map((l) => l.id);
  const primary = targets.at(-1) ?? null;
  const use = presetOf(primary, kind);
  const settings: PresetSettings = use ?? drafts[kind];
  const presets: readonly PresetName[] = PRESETS_BY_KIND[kind];
  const longest = primary ? longestPreset(doc, primary, kind) : LENGTH_RANGE.max;
  const sliderMax = Math.max(LENGTH_RANGE.min + LENGTH_RANGE.step, longest);
  const refusals = presets.map((p) => {
    if (targets.length === 0) return "Choose a layer first.";
    const why = targets.map((l) => presetRefusal(doc, l.id, kind, p));
    return why.every((w) => w !== null) ? why[0]! : null;
  });
  const cards = useCardKeys(
    presets.length,
    refusals.map((r) => r === null),
    (i) => choose(presets[i]!),
  );
  const focusable = Math.max(0, use ? presets.indexOf(use.preset) : 0);

  const heading = targets.length === 0 ? "Movement" : targets.length === 1 ? `Movement for "${primary!.name}"` : `Movement for ${targets.length} layers`;

  /** Plays the preset of this kind on the primary layer as it is now. */
  const playIt = (): void => {
    const now = store.getState().doc;
    const layer = primary ? findLayer(now, primary.id) : null;
    const made = presetOf(layer, kind);
    if (made) preview(made.at, made.at + made.durationMs);
  };

  function choose(preset: PresetName): void {
    if (!primary) return;
    if (readOnly) {
      editor.run(setPreset(targetIds, kind, preset));
      return;
    }
    const before = presetOf(primary, kind);
    const changed = editor.run(setPreset(targetIds, kind, preset, drafts[kind], `preset-pick:${kind}:${targetIds.join(",")}`));
    if (!changed && before?.preset !== preset) {
      editor.toaster.show({
        kind: "problem",
        title: `No room for the ${kind}`,
        text: `"${primary.name}" is not on screen long enough between its other movements. Make it stay longer in the timeline, or shorten its other movements.`,
      });
      return;
    }
    playIt();
  }

  const change = (patch: Partial<PresetSettings>, play: boolean): void => {
    if (use) editor.run(setPresetSettings(targetIds, kind, patch));
    else setDrafts((d) => ({ ...d, [kind]: { ...d[kind], ...patch } }));
    if (play && use) playIt();
  };

  const direction = use ? usesDirection(kind, use.preset) : true;
  const glow = use?.preset === "glow" && primary ? primary.glowStyle : null;
  const glowColour = glow ? glow.colour : null;
  const ownGlow = typeof glowColour === "string";

  return (
    <section aria-labelledby={ids.heading}>
      <div className="row fx-head">
        <h2 id={ids.heading} className="truncate">
          {heading}
        </h2>
        <span className="spacer" />
        {use && !readOnly && (
          <button
            type="button"
            className="btn ghost sm"
            onClick={() => {
              if (editor.run(removePreset(targetIds, kind))) editor.toaster.show({ kind: "done", title: `${KIND_WORDS[kind]} removed. Undo with Ctrl Z` });
            }}
          >
            <Icon name="x" size="sm" /> Remove
          </button>
        )}
        <Segmented
          label="When it plays"
          options={KINDS.map((k) => {
            // Each tab names what is set for it on this layer (UX-082).
            const set = primary ? presetOf(primary, k) : null;
            return { label: primary ? `${KIND_WORDS[k]}: ${set ? PRESET_WORDS[set.preset] : "none"}` : KIND_WORDS[k] };
          })}
          value={KINDS.indexOf(kind)}
          onChange={(i) => onKind(KINDS[i]!)}
        />
      </div>

      {targets.length === 0 ? (
        <div className="field fx-pick-layer">
          <label htmlFor={ids.layer}>Choose the layer to move</label>
          <select id={ids.layer} className="select" value="" onChange={(e) => e.currentTarget.value && store.select([e.currentTarget.value])}>
            <option value="">Choose a layer</option>
            {layerRows(doc)
              .filter((r) => isVisual(r.layer))
              .map((r) => (
                <option key={r.layer.id} value={r.layer.id}>
                  {r.parent ? `${r.parent.name} / ${r.layer.name}` : r.layer.name}
                </option>
              ))}
          </select>
        </div>
      ) : null}

      <div className="grid fx-presets" role="radiogroup" aria-labelledby={ids.heading} aria-describedby={`${ids.heading}-kind`} onKeyDown={cards.onKeyDown}>
        <span id={`${ids.heading}-kind`} className="sr-only">
          {KIND_WORDS[kind]}
        </span>
        {presets.map((p, i) => {
          const why = refusals[i] ?? null;
          const on = use?.preset === p;
          return (
            <button
              key={p}
              ref={(el) => {
                cards.refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={on ? "true" : "false"}
              aria-disabled={why ? "true" : undefined}
              title={why ?? (on ? `${PRESET_WORDS[p]}: click to see it again` : undefined)}
              tabIndex={i === focusable ? 0 : -1}
              className={["card pick preset fx-preset", on && "on", why && "fx-off"].filter(Boolean).join(" ")}
              onClick={() => !why && choose(p)}
            >
              {/* A grey block that moves as the preset does, while pointed at or chosen (UX-082). */}
              <span className="glyph fx-glyph" aria-hidden="true">
                <span className="fx-blk" data-preset={p} />
                <Icon name={PRESET_ICONS[p]} size="sm" />
              </span>
              <b>{PRESET_WORDS[p]}</b>
            </button>
          );
        })}
      </div>

      <div className="grid fx-settings">
        <div className="field">
          <label htmlFor={ids.length}>How long</label>
          <div className="row">
            <input
              id={ids.length}
              type="range"
              className="slider"
              min={LENGTH_RANGE.min}
              max={sliderMax}
              step={LENGTH_RANGE.step}
              value={Math.min(settings.durationMs, sliderMax)}
              style={sliderFill(Math.min(settings.durationMs, sliderMax), LENGTH_RANGE.min, sliderMax)}
              aria-valuetext={seconds(settings.durationMs)}
              disabled={readOnly || targets.length === 0}
              onChange={(e) => change({ durationMs: Number(e.currentTarget.value) }, false)}
              onPointerUp={() => {
                store.settle();
                playIt();
              }}
              onKeyUp={(e) => e.key.startsWith("Arrow") && playIt()}
              onBlur={store.settle}
            />
            <span className="num small muted fx-num">{seconds(settings.durationMs)}</span>
          </div>
        </div>
        <div className="field">
          <label htmlFor={ids.feel}>Feel</label>
          <select
            id={ids.feel}
            className="select"
            value={settings.feel}
            disabled={readOnly || targets.length === 0}
            onChange={(e) => change({ feel: e.currentTarget.value as PresetSettings["feel"] }, true)}
          >
            {FEEL_WORDS.map((f) => (
              <option key={f.feel} value={f.feel}>
                {f.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <span className="ed-field-label" id={ids.from}>
            Comes from
          </span>
          <Segmented
            label={kind === "exit" ? "Goes to" : "Comes from"}
            options={FROM_WORDS.map((f) => ({
              label: f.label,
              unavailable: readOnly || targets.length === 0 || !direction,
              tooltip: direction ? undefined : `${use ? PRESET_WORDS[use.preset] : "This movement"} does not come from a side. Slide and Bounce do.`,
            }))}
            value={FROM_WORDS.findIndex((f) => f.from === settings.from)}
            onChange={(i) => change({ from: FROM_WORDS[i]!.from }, true)}
          />
        </div>
      </div>

      {glow && glowColour !== null && (
        <div className="grid fx-settings fx-glow">
          <div className="field">
            <label htmlFor={ids.glowColour}>{spell("Glow colour")}</label>
            <div className="row">
              <select
                id={ids.glowColour}
                className="select"
                value={ownGlow ? "own" : glowColour.theme}
                disabled={readOnly}
                onChange={(e) => {
                  const v = e.currentTarget.value;
                  editor.run(setGlowStyle(targetIds, { colour: v === "own" ? resolveColour(glowColour).slice(0, 7) : { theme: v as ThemeColourRole } }));
                  playIt();
                }}
              >
                {GLOW_THEME_CHOICES.map((c) => (
                  <option key={c.role} value={c.role}>
                    {c.label}
                  </option>
                ))}
                <option value="own">{spell("A colour of my own")}</option>
              </select>
              {ownGlow && (
                <label className="sw" style={{ background: resolveColour(glowColour) }} title={spell("Choose the glow's colour")}>
                  <input
                    type="color"
                    className="sr-only"
                    aria-label={spell("Glow colour of my own")}
                    value={resolveColour(glowColour).slice(0, 7)}
                    disabled={readOnly}
                    onChange={(e) => editor.run(setGlowStyle(targetIds, { colour: e.currentTarget.value }))}
                    onBlur={() => {
                      store.settle();
                      playIt();
                    }}
                  />
                </label>
              )}
            </div>
          </div>
          <div className="field">
            <label htmlFor={ids.glowSize}>Glow size</label>
            <div className="row">
              <input
                id={ids.glowSize}
                type="range"
                className="slider"
                min={GLOW_SIZE_RANGE.min}
                max={120}
                value={Math.min(120, glow.size)}
                style={sliderFill(Math.min(120, glow.size), GLOW_SIZE_RANGE.min, 120)}
                aria-valuetext={`${glow.size} pixels`}
                disabled={readOnly}
                onChange={(e) => editor.run(setGlowStyle(targetIds, { size: Number(e.currentTarget.value) }))}
                onPointerUp={() => {
                  store.settle();
                  playIt();
                }}
                onBlur={store.settle}
              />
              <span className="num small muted fx-num">{glow.size} px</span>
            </div>
          </div>
          <p className="small dim fx-glow-note">{spell("The colour and size belong to the layer, so every glow on it uses them.")}</p>
        </div>
      )}

      <div className="row fx-note">
        <p className="small dim grow">
          Entrance plays when the layer appears, Exit as it leaves, and Emphasis in between, such as a shake when the name lands.
        </p>
      </div>
    </section>
  );
}

// ---------- particles ----------

const THUMB_TONES: Readonly<Record<ParticlePreset, string>> = {
  confetti: "fx-th1",
  sparks: "fx-th3",
  hearts: "fx-th6",
  snow: "fx-th2",
  fireworks: "fx-th5",
  streamers: "fx-th4",
  finale: "fx-th5",
};

function LevelSlider({
  label,
  levels,
  value,
  disabled,
  onValue,
  onSettle,
}: {
  label: string;
  levels: readonly { value: string; label: string }[];
  value: string;
  disabled: boolean;
  onValue: (v: string) => void;
  onSettle: () => void;
}): ReactElement {
  const id = useId();
  const at = Math.max(
    0,
    levels.findIndex((l) => l.value === value),
  );
  return (
    <div className="row fx-row">
      <label className="label fx-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        type="range"
        className="slider"
        min={0}
        max={levels.length - 1}
        step={1}
        value={at}
        style={sliderFill(at, 0, levels.length - 1)}
        aria-valuetext={levels[at]?.label}
        disabled={disabled}
        onChange={(e) => onValue(levels[Number(e.currentTarget.value)]!.value)}
        onPointerUp={onSettle}
        onKeyUp={(e) => e.key.startsWith("Arrow") && onSettle()}
      />
      <span className="num small muted fx-word">{levels[at]?.label}</span>
    </div>
  );
}

function Particles({ editor, preview }: { editor: EditorApi; preview: Preview }): ReactElement {
  const { store } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const selection = useEditorState(store, (s) => s.selection);
  const readOnly = useEditorState(store, (s) => s.readOnly);
  const [wanted, setWanted] = useState<string | null>(null);
  const [live, setLive] = useState<ParticlePreset | null>(null);
  const ids = { heading: useId(), count: useId(), from: useId(), colours: useId(), layer: useId() };
  const all = particleLayers(doc);
  const target = particleTarget(doc, selection, wanted);
  const colours = target?.colours ?? PARTY_COLOURS;
  const off = readOnly || !target;

  const playLayer = (id: string): void => {
    const layer = findLayer(store.getState().doc, id);
    if (!layer) return;
    const end = layer.end ?? store.getState().doc.durationMs;
    preview(layer.start, Math.min(end, layer.start + 3500));
  };

  const add = (preset: ParticlePreset): void => {
    const before = store.getState().doc;
    if (!editor.run(addParticles(preset, target?.id ?? null))) {
      if (!readOnly && !roomFor(before))
        editor.toaster.show({
          kind: "problem",
          title: "No room for another layer",
          text: "An animation can have up to 40 layers. Remove one to add particles.",
        });
      return;
    }
    const id = addedParticleId(before, store.getState().doc);
    if (id) {
      setWanted(id);
      playLayer(id);
    }
    editor.toaster.show({ kind: "done", title: "Particles layer added" });
  };

  const pick = (preset: ParticlePreset): void => {
    if (!target) {
      add(preset);
      return;
    }
    editor.run(setParticlePreset(target.id, preset));
    playLayer(target.id);
  };

  const cards = useCardKeys(
    PARTICLE_ORDER.length,
    PARTICLE_ORDER.map(() => true),
    (i) => pick(PARTICLE_ORDER[i]!),
  );
  const focusable = Math.max(0, target ? PARTICLE_ORDER.indexOf(target.preset) : 0);
  const settings = (change: Parameters<typeof setParticleSettings>[1]): void => {
    if (target) editor.run(setParticleSettings(target.id, change));
  };
  const settle = (): void => {
    store.settle();
    if (target) playLayer(target.id);
  };
  const fromChoices = target ? PARTICLE_FROM[target.preset] : [];

  return (
    <section aria-labelledby={ids.heading}>
      <div className="row fx-head">
        <h2 id={ids.heading}>Particles</h2>
        {target ? (
          // The layer whose particles change, wide enough for its whole name (UX-082).
          <>
            <label className="label" htmlFor={ids.layer}>
              Layer
            </label>
            <select id={ids.layer} className="select fx-layer-pick" value={target.id} title={target.name} onChange={(e) => setWanted(e.currentTarget.value)}>
              {all.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </>
        ) : (
          <Chip>No particles yet</Chip>
        )}
        <span className="spacer" />
        <button type="button" className="btn sm" disabled={readOnly} onClick={() => add(target?.preset ?? "confetti")}>
          <Icon name="plus" size="sm" /> {target ? "Add another" : "Add particles"}
        </button>
      </div>

      <div className="grid g4 fx-particles" role="radiogroup" aria-labelledby={ids.heading} onKeyDown={cards.onKeyDown}>
        {PARTICLE_ORDER.map((p, i) => {
          const on = target?.preset === p;
          return (
            <button
              key={p}
              ref={(el) => {
                cards.refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={on ? "true" : "false"}
              tabIndex={i === focusable ? 0 : -1}
              className={on ? "card pick preset fx-particle on" : "card pick preset fx-particle"}
              title={target ? undefined : `Adds a ${PARTICLE_WORDS[p].toLowerCase()} layer`}
              onClick={() => pick(p)}
              onPointerEnter={() => setLive(p)}
              onPointerLeave={() => setLive((v) => (v === p ? null : v))}
              onFocus={() => setLive(p)}
              onBlur={() => setLive((v) => (v === p ? null : v))}
            >
              <ParticleThumb preset={p} colours={colours} live={live === p} tone={THUMB_TONES[p]} />
              <b>{PARTICLE_WORDS[p]}</b>
            </button>
          );
        })}
      </div>

      <div className="grid g2 fx-particle-settings">
        <div className="row fx-row">
          <label className="label fx-label" htmlFor={ids.count}>
            How many
          </label>
          <input
            id={ids.count}
            type="range"
            className="slider"
            min={1}
            max={400}
            value={target?.count ?? 150}
            style={sliderFill(target?.count ?? 150, 1, 400)}
            disabled={off}
            onChange={(e) => settings({ count: Number(e.currentTarget.value) })}
            onPointerUp={settle}
            onKeyUp={(e) => e.key.startsWith("Arrow") && settle()}
          />
          <span className="num small muted fx-word">{target?.count ?? 150}</span>
        </div>
        <LevelSlider
          label="Size"
          levels={LEVELS.size}
          value={target?.size ?? "medium"}
          disabled={off}
          onValue={(v) => settings({ size: v as ParticleLayer["size"] })}
          onSettle={settle}
        />
        <LevelSlider
          label="Speed"
          levels={LEVELS.speed}
          value={target?.speed ?? "medium"}
          disabled={off}
          onValue={(v) => settings({ speed: v as ParticleLayer["speed"] })}
          onSettle={settle}
        />
        <LevelSlider
          label="Spread"
          levels={LEVELS.spread}
          value={target?.spread ?? "wide"}
          disabled={off}
          onValue={(v) => settings({ spread: v as ParticleLayer["spread"] })}
          onSettle={settle}
        />
        <div className="row fx-row fx-span">
          <span className="label fx-label" id={ids.from}>
            Starts from
          </span>
          <Segmented
            label="Starts from"
            className="fx-from"
            options={PARTICLE_FROM_WORDS.map((f) => ({
              label: f.label,
              unavailable: off || !fromChoices.includes(f.from),
              tooltip:
                target && !fromChoices.includes(f.from)
                  ? fromChoices.length === 0
                    ? `${PARTICLE_WORDS[target.preset]} always start where they were made to.`
                    : `${PARTICLE_WORDS[target.preset]} start from the top or the bottom.`
                  : undefined,
            }))}
            value={PARTICLE_FROM_WORDS.findIndex((f) => f.from === (target?.from ?? "top"))}
            onChange={(i) => {
              settings({ from: PARTICLE_FROM_WORDS[i]!.from });
              if (target) playLayer(target.id);
            }}
          />
        </div>
        <div className="row fx-row fx-span">
          <span className="label fx-label" id={ids.colours}>
            {spell("Colours")}
          </span>
          <div className="row fx-swatches" role="group" aria-labelledby={ids.colours}>
            {colours.map((c, i) => (
              <label
                key={i}
                className="sw"
                style={{ background: resolveColour(c) }}
                title={target && target.colours.length > 1 ? spelt`Colour ${i + 1}. Press Delete to remove it.` : spelt`Colour ${i + 1}`}
              >
                <input
                  type="color"
                  className="sr-only"
                  aria-label={spelt`Colour ${i + 1}`}
                  value={resolveColour(c).slice(0, 7)}
                  disabled={off}
                  onChange={(e) => target && editor.run(setParticleColour(target.id, i, e.currentTarget.value))}
                  onBlur={settle}
                  onKeyDown={(e) => {
                    if ((e.key === "Delete" || e.key === "Backspace") && target && target.colours.length > 1) {
                      e.preventDefault();
                      if (!e.repeat) editor.run(removeParticleColour(target.id, i));
                    }
                  }}
                />
              </label>
            ))}
            <button
              type="button"
              className="btn ghost icon sm"
              aria-label={spell("Add a colour")}
              title={spell("Add a colour")}
              disabled={off || colours.length >= 8}
              onClick={() => target && editor.run(addParticleColour(target.id))}
            >
              <Icon name="plus" size="sm" />
            </button>
          </div>
        </div>
      </div>
      <p className="small dim fx-foot">
        Particles stop at 400 pieces so OBS stays smooth while you play. They are only drawn while the animation is on screen.
      </p>
    </section>
  );
}

registerEditorScreen({ id: "effects", crumb: "Effects and presets", Component: EffectsScreen });
