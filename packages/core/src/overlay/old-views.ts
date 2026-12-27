/**
 * Views made before layouts, turned into layouts (decision record 47, S-O22), pure. Each time OBS has
 * been read, `foldOldViews` finds the views' old sources in it:
 *
 * - Views a scene shows together, without the main overlay, become one layout holding the widgets of
 *   them all, and that scene shows it. Until the swap nothing changes on stream: the scene still has
 *   the old sources, whose page goes on showing what it did, and not the overlay.
 * - A view in no such scene (its own, or only with the main overlay, whose scenes show Main anyway)
 *   becomes a layout on no scene, and so does one the streamer made and never put in OBS. The two
 *   every overlay started with ("alerts" and "chat") do not, unless OBS has a source for them.
 *
 * Each layout is made once and each scene is given one once, so what the streamer changes or deletes
 * afterwards stays as they left it. The views are kept after a swap: another scene collection may
 * still have sources for them, which are offered when OBS opens it.
 */
import { layoutNameProblem, OVERLAY_LAYOUT_LIMITS, type PlayerWidget } from "@showsteward/protocol";
import type { ViewsObsReport } from "../obs-sources/index.js";
import type { OldViews, OverlaySettings } from "./area.js";
import { ANIMATION_STAGE_WIDGETS } from "./area.js";
import { sceneRows } from "./layouts.js";
import { viewLabelOf } from "./views-area.js";

type Swap = OldViews["swaps"][number];

/** "Alerts, Chat and Goals". */
const listed = (words: readonly string[]): string => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

function freeName(state: OverlaySettings, wanted: string): string {
  const base = wanted.trim().slice(0, OVERLAY_LAYOUT_LIMITS.name).trim() || "Old view";
  let name = base;
  for (let n = 2; layoutNameProblem(name, state.layouts) !== null; n++) name = `${base.slice(0, OVERLAY_LAYOUT_LIMITS.name - 3).trimEnd()} ${n}`;
  return name;
}

/** The widgets of several views as one layout. Effects play only where a view had them: its row in the Layers list is off otherwise. */
function widgetsOf(state: OverlaySettings, old: OldViews, names: readonly string[]): PlayerWidget[] {
  const widgets = new Map<string, PlayerWidget>();
  for (const view of old.views) if (names.includes(view.name)) for (const w of view.widgets) if (!widgets.has(w.id)) widgets.set(w.id, w);
  const out = [...widgets.values()];
  if (!out.some((w) => w.type === "animation-stage" && w.props.lane === "effects")) {
    const stage = ANIMATION_STAGE_WIDGETS.find((w) => w.props.lane === "effects")!;
    const ids = new Set(out.map((w) => w.id));
    let id = stage.id;
    for (let n = 2; ids.has(id); n++) id = `${stage.id}-${n}`;
    out.push({ ...stage, id, width: state.canvas.width, height: state.canvas.height, visible: false });
  }
  return out;
}

/** The overlay with the views `report` found in OBS as layouts. Returns `state` itself when nothing is new. */
export function foldOldViews(state: OverlaySettings, report: ViewsObsReport, labels: Readonly<Record<string, string>>, newId: () => string): OverlaySettings {
  const old = state.oldViews;
  if (!old || report.note !== null) return state;
  const known = old.views.map((v) => v.name);
  const inOrder = (names: Iterable<string>): string[] => known.filter((name) => new Set(names).has(name));
  let next = state;
  const made = { ...old.made };

  /** The layout for these views: the one made before, else a new one. Null when there is no room for one. */
  const layoutFor = (views: readonly string[]): string | null => {
    const key = views.join("+");
    const before = made[key];
    if (before !== undefined) return before;
    if (next.layouts.length >= OVERLAY_LAYOUT_LIMITS.layouts) return null;
    const id = newId();
    const name = freeName(next, listed(views.map((v) => viewLabelOf(v, labels))));
    next = { ...next, layouts: [...next.layouts, { id, name, widgets: widgetsOf(state, old, views) }] };
    made[key] = id;
    return id;
  };

  const rows = new Map<string, { views: string[]; scenes: Swap["scenes"]; addTo: Swap["addTo"] }>();
  for (const scene of report.scenes) {
    const views = inOrder(scene.views);
    if (scene.main || views.length === 0) continue;
    const key = views.join("+");
    const row = rows.get(key) ?? { views, scenes: [], addTo: [] };
    const named = { name: scene.name, uuid: scene.uuid };
    row.scenes.push(named);
    if (inOrder(scene.direct).length > 0) row.addTo.push(named);
    rows.set(key, row);
  }
  const placed = new Set([...rows.values()].flatMap((r) => r.views));
  for (const name of known) if ((report.sources[name] ?? 0) > 0 && !placed.has(name)) rows.set(name, { views: [name], scenes: [], addTo: [] });

  const given = new Map(
    sceneRows(
      state,
      report.scenes.map(({ name, uuid }) => ({ name, uuid })),
    ).map((row) => [row.uuid, row.given !== null]),
  );
  const done = new Set(old.placed);
  const counted = new Set<string>();
  const swaps: Swap[] = [];
  for (const row of [...rows.values()].slice(0, OVERLAY_LAYOUT_LIMITS.layouts)) {
    const layout = layoutFor(row.views);
    const there = layout !== null && next.layouts.some((l) => l.id === layout);
    for (const scene of row.scenes) {
      if (done.has(scene.uuid)) continue;
      done.add(scene.uuid);
      if (there && !given.get(scene.uuid)) next = { ...next, scenes: [...next.scenes, { uuid: scene.uuid, name: scene.name, layout }] };
    }
    const sources = row.views.filter((v) => !counted.has(v)).reduce((sum, v) => sum + (report.sources[v] ?? 0), 0);
    for (const v of row.views) counted.add(v);
    swaps.push({ layout: there ? layout : state.defaultLayout, views: row.views, scenes: row.scenes.slice(0, 200), addTo: row.addTo.slice(0, 200), sources });
  }
  for (const view of old.views) {
    const used = Object.keys(made).some((key) => key.split("+").includes(view.name));
    if (!view.starter && !used && view.widgets.length > 0) layoutFor([view.name]);
  }

  const oldViews: OldViews = { ...old, swaps, made, placed: [...done].slice(-1000) };
  const same = next === state && JSON.stringify(oldViews) === JSON.stringify(old);
  return same ? state : { ...next, oldViews };
}
