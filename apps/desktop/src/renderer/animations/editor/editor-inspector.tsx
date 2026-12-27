/**
 * The Timeline view's inspector (mock-up S-A05, right): the selected layer's name and kind, then
 * its sections, each registered in editor-registry.ts so later panels add their own:
 *
 *   Position X, Y · Size W, H · Opacity · Rotation   values at the playhead; changing one follows
 *                                                     the editor's rule (a keyframe there if it has
 *                                                     keyframes, else its one value)
 *   Easing into this point · Keyframe at 0.60 s       the keyframes at the playhead
 *   Entrance · Exit                                   the presets on the layer (changed in S-A08)
 *   Text, font and variables                          S-A10, for text layers
 */
import { useId, useState, type ReactElement } from "react";
import { EASINGS, type AnimationLayer, type Easing, type GroupLayer, type VisualLayer } from "@showsteward/protocol";
import { Banner, Chip, Icon, sliderFill } from "@showsteward/ui";
import { addKeyframe, setEasing, setProp } from "./editor-commands.js";
import { clock, LAYER_ICON, LAYER_KIND } from "./editor-format.js";
import { easingAt, findPlace, isVisual, placedByGroup, valueAt } from "./editor-model.js";
import { inspectorSections, registerInspectorSection } from "./editor-registry.js";
import { presetLabel, presetOf } from "./editor-simple.js";
import { effectsScreen } from "./effects/effects-format.js";
import { primaryId } from "./editor-store.js";
import { ScreenLink, useRegistry } from "./editor-ui.js";
import { useEditorState, type EditorApi } from "./use-editor.js";

export function Inspector({ editor }: { editor: EditorApi }): ReactElement {
  useRegistry();
  const { store } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const id = useEditorState(store, primaryId);
  const place = id ? findPlace(doc, id) : null;
  const sections = place ? inspectorSections().filter((s) => s.appliesTo(place.layer, place.parent)) : [];
  return (
    <aside className="pane r ed-inspector" aria-label="Inspector">
      {place ? (
        <div className="pane-h">
          <Icon name={LAYER_ICON[place.layer.type]} size="sm" />
          <h3 aria-level={2} className="truncate">
            {place.layer.name}
          </h3>
          <Chip className="ed-chip">{LAYER_KIND[place.layer.type]}</Chip>
        </div>
      ) : (
        <div className="pane-h">
          <h3 aria-level={2}>Nothing selected</h3>
        </div>
      )}
      <div className="pane-b grow ed-inspector-body">
        {editor.problem && <Banner tone="bad" icon="alert" title="This change cannot be saved yet" text={editor.problem} asWritten className="ed-banner" />}
        {place ? (
          sections.map((s) => <s.Component key={s.id} editor={editor} layer={place.layer} parent={place.parent} />)
        ) : (
          <p className="small muted">Choose a layer in the list, on the stage or in the timeline to change it here.</p>
        )}
      </div>
    </aside>
  );
}

/** A number box with a letter before it (S-A05 `.numf`): the value as typed while it has focus. */
function NumField({
  letter,
  label,
  value,
  onValue,
  disabled,
  title,
  onSettle,
}: {
  letter: string;
  label: string;
  value: number;
  onValue: (v: number) => void;
  disabled?: boolean;
  title?: string;
  onSettle: () => void;
}): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  const commit = (text: string): void => {
    const v = Number(text.trim());
    if (text.trim() !== "" && Number.isFinite(v)) onValue(v);
  };
  return (
    <div className="numf">
      <label htmlFor={id} aria-label={label}>
        {letter}
      </label>
      <input
        id={id}
        className="input"
        inputMode="decimal"
        value={draft ?? String(Math.round(value))}
        disabled={disabled}
        title={title}
        onFocus={(e) => setDraft(e.currentTarget.value)}
        onChange={(e) => {
          setDraft(e.currentTarget.value);
          commit(e.currentTarget.value);
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          const next = Math.round(value) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1);
          setDraft(String(next));
          onValue(next);
        }}
        onBlur={() => {
          setDraft(null);
          onSettle();
        }}
      />
    </div>
  );
}

const visual = (layer: AnimationLayer): layer is VisualLayer => isVisual(layer);

function PositionSection({ editor, layer, parent }: { editor: EditorApi; layer: AnimationLayer; parent: GroupLayer | null }): ReactElement | null {
  const { store } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const t = useEditorState(store, (s) => s.playhead);
  if (!visual(layer)) return null;
  const [x, y] = valueAt(layer, "position", t, doc);
  const fixed = placedByGroup(layer, parent);
  const why = fixed ? `Placed by its group, "${parent?.name ?? ""}": move the group instead.` : undefined;
  return (
    <div className="sec">
      <h4 aria-level={3}>Position</h4>
      <div className="grid g2 ed-pair">
        <NumField
          letter="X"
          label="Position X"
          value={x}
          disabled={fixed}
          title={why}
          onValue={(v) => editor.run(setProp(layer.id, "position", [v, y], t))}
          onSettle={store.settle}
        />
        <NumField
          letter="Y"
          label="Position Y"
          value={y}
          disabled={fixed}
          title={why}
          onValue={(v) => editor.run(setProp(layer.id, "position", [x, v], t))}
          onSettle={store.settle}
        />
      </div>
    </div>
  );
}

function SizeSection({ editor, layer }: { editor: EditorApi; layer: AnimationLayer }): ReactElement | null {
  const { store } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const t = useEditorState(store, (s) => s.playhead);
  if (!visual(layer)) return null;
  const [sx, sy] = valueAt(layer, "scale", t, doc);
  const w = layer.width * Math.abs(sx);
  const h = layer.height * Math.abs(sy);
  const sign = (v: number): number => (v < 0 ? -1 : 1);
  return (
    <div className="sec">
      <h4 aria-level={3}>Size</h4>
      <div className="grid g2 ed-pair">
        <NumField
          letter="W"
          label="Width"
          value={w}
          disabled={layer.width === 0}
          onValue={(v) => layer.width > 0 && editor.run(setProp(layer.id, "scale", [(sign(sx) * Math.max(1, v)) / layer.width, sy], t))}
          onSettle={store.settle}
        />
        <NumField
          letter="H"
          label="Height"
          value={h}
          disabled={layer.height === 0}
          onValue={(v) => layer.height > 0 && editor.run(setProp(layer.id, "scale", [sx, (sign(sy) * Math.max(1, v)) / layer.height], t))}
          onSettle={store.settle}
        />
      </div>
    </div>
  );
}

function LookSection({ editor, layer }: { editor: EditorApi; layer: AnimationLayer }): ReactElement | null {
  const { store } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const t = useEditorState(store, (s) => s.playhead);
  if (!visual(layer)) return null;
  const opacity = Math.round(valueAt(layer, "opacity", t, doc) * 100);
  const rotation = Math.round(valueAt(layer, "rotation", t, doc));
  const shown = Math.max(-180, Math.min(180, rotation));
  return (
    <>
      <div className="row">
        <label className="label ed-label" htmlFor={`op-${layer.id}`}>
          Opacity
        </label>
        <input
          id={`op-${layer.id}`}
          type="range"
          className="slider"
          min={0}
          max={100}
          value={opacity}
          style={sliderFill(opacity, 0, 100)}
          onChange={(e) => editor.run(setProp(layer.id, "opacity", Number(e.currentTarget.value) / 100, t))}
          onPointerUp={store.settle}
          onBlur={store.settle}
        />
        <span className="num small muted">{opacity}%</span>
      </div>
      <div className="row">
        <label className="label ed-label" htmlFor={`rot-${layer.id}`}>
          Rotation
        </label>
        <input
          id={`rot-${layer.id}`}
          type="range"
          className="slider"
          min={-180}
          max={180}
          value={shown}
          style={sliderFill(shown, -180, 180)}
          onChange={(e) => editor.run(setProp(layer.id, "rotation", Number(e.currentTarget.value), t))}
          onPointerUp={store.settle}
          onBlur={store.settle}
        />
        <span className="num small muted">{rotation}°</span>
      </div>
    </>
  );
}

/** S-A05's easing words, in its order. */
export const EASING_WORDS: readonly { easing: Easing; label: string }[] = [
  { easing: "ease-out", label: "Ease out (settles gently)" },
  { easing: "linear", label: "Linear" },
  { easing: "ease-in-out", label: "Ease in and out" },
  { easing: "bounce", label: "Bounce" },
  { easing: "elastic", label: "Elastic" },
  { easing: "hold", label: "Hold" },
];

function KeyframeSection({ editor, layer }: { editor: EditorApi; layer: AnimationLayer }): ReactElement | null {
  const { store } = editor;
  const t = useEditorState(store, (s) => s.playhead);
  const id = useId();
  if (!visual(layer)) return null;
  const easing = easingAt(layer, t);
  return (
    <>
      <div className="field">
        <label htmlFor={id}>Easing into this point</label>
        <select
          id={id}
          className="select"
          value={easing ?? ""}
          disabled={easing === null}
          title={easing === null ? "Move the playhead onto one of this layer's keyframes (the diamonds) to choose how it arrives there." : undefined}
          onChange={(e) => editor.run(setEasing(layer.id, t, e.currentTarget.value as Easing))}
        >
          {easing === null && <option value="">No keyframe here</option>}
          {EASING_WORDS.filter((w) => (EASINGS as readonly string[]).includes(w.easing)).map((w) => (
            <option key={w.easing} value={w.easing}>
              {w.label}
            </option>
          ))}
        </select>
      </div>
      <div className="row">
        <button
          type="button"
          className="btn sm on grow"
          title="A keyframe remembers these values at this moment"
          onClick={() => editor.run(addKeyframe(layer.id, t))}
        >
          <Icon name="plus" size="sm" /> Keyframe at {clock(t)} s
        </button>
      </div>
    </>
  );
}

function PresetsSection({ editor, layer }: { editor: EditorApi; layer: AnimationLayer }): ReactElement {
  const entrance = presetOf(layer, "entrance");
  const exit = presetOf(layer, "exit");
  return (
    <>
      <div className="divider" />
      <div className="grid g2 ed-pair">
        <div className="field">
          <span className="ed-field-label">Entrance</span>
          <button
            type="button"
            className="btn sm"
            aria-label={`Entrance: ${entrance ? presetLabel(entrance) : "none"}. Change it`}
            onClick={() => editor.openScreen(effectsScreen("entrance"))}
          >
            {entrance ? presetLabel(entrance) : "None"}
          </button>
        </div>
        <div className="field">
          <span className="ed-field-label">Exit</span>
          <button
            type="button"
            className="btn sm"
            aria-label={`Exit: ${exit ? presetLabel(exit) : "none"}. Change it`}
            onClick={() => editor.openScreen(effectsScreen("exit"))}
          >
            {exit ? presetLabel(exit) : "None"}
          </button>
        </div>
      </div>
    </>
  );
}

function TextLinkSection({ editor }: { editor: EditorApi }): ReactElement {
  return (
    <ScreenLink editor={editor} screen="text">
      <button type="button" className="ed-link small">
        Text, font and variables
      </button>
    </ScreenLink>
  );
}

const always = (layer: AnimationLayer): boolean => isVisual(layer);
registerInspectorSection({ id: "position", order: 10, appliesTo: always, Component: PositionSection });
registerInspectorSection({ id: "size", order: 20, appliesTo: always, Component: SizeSection });
registerInspectorSection({ id: "look", order: 30, appliesTo: always, Component: LookSection });
registerInspectorSection({ id: "keyframe", order: 40, appliesTo: always, Component: KeyframeSection });
registerInspectorSection({ id: "presets", order: 60, appliesTo: (layer) => isVisual(layer) && layer.type !== "group", Component: PresetsSection });
registerInspectorSection({ id: "text-link", order: 70, appliesTo: (layer) => layer.type === "text", Component: TextLinkSection });
registerInspectorSection({
  id: "sound-link",
  order: 70,
  appliesTo: (layer) => layer.type === "sound",
  Component: ({ editor }) => (
    <ScreenLink editor={editor} screen="sound">
      <button type="button" className="ed-link small">
        Sound settings
      </button>
    </ScreenLink>
  ),
});
