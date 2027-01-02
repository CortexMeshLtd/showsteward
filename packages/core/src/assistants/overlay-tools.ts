/**
 * The assistants' overlay tools (decision record 19, "Set up"; decision 61): the overlay's layouts,
 * the widgets in each, and the theme, through the same `overlayLayouts.*`, `overlayLayout.*`,
 * `overlayWidgets.*` and `overlayTheme.*` methods S-O01 to S-O03 and S-O19 use. Each change has an
 * undo that only puts things back while they are as the change left them.
 *
 * tools.ts looks these runners up by name (OVERLAY_RUNNERS) and their undo steps (runOverlayUndo);
 * nothing here uses tools.ts while it loads, as the two import each other.
 */
import {
  ADDABLE_WIDGET_TYPES,
  layoutOfScene,
  OVERLAY_THEME_FONTS,
  OVERLAY_THEME_IDS,
  sameRuleData,
  type AssistantToolInput,
  type OverlayLayoutRemoved,
  type OverlayThemeSettings,
  type PlayerWidget,
  type WidgetType,
  WIDGET_TYPES,
} from "@showsteward/protocol";
import { groupsView, layoutGroupIn } from "./game-layout-tools.js";
import { findLayout } from "./obs-build-tools.js";
import { themeNameOf, ToolFailure, type CallCore, type ToolDeps, type ToolOutput } from "./tools.js";

export type OverlayUndo =
  | { kind: "overlay-layout-remove"; layout: string; name: string; made: { name: string; widgets: PlayerWidget[] } }
  | { kind: "overlay-layout-restore"; removed: OverlayLayoutRemoved }
  | { kind: "overlay-layout-change"; layout: string; name: { to: string; made: string } | null; byDefault: { to: string; made: string } | null }
  /** A widget as it was (`to`; null: not there) and as the change left it (`made`; null: taken out). */
  | { kind: "overlay-widget-put"; layout: string; id: string; to: PlayerWidget | null; made: PlayerWidget | null }
  | { kind: "overlay-theme"; to: OverlayThemeSettings; made: OverlayThemeSettings };

export const OVERLAY_UNDO_KINDS: ReadonlySet<string> = new Set([
  "overlay-layout-remove",
  "overlay-layout-restore",
  "overlay-layout-change",
  "overlay-widget-put",
  "overlay-theme",
]);

const quote = (name: string): string => `"${name}"`;
/** Those that aren't the type's own name with spaces in it. */
const TYPE_WORDS: Readonly<Partial<Record<WidgetType, string>>> = {
  "animation-stage": "alerts and effects stage",
  "text-label": "text",
  "latest-follower": "latest follower",
  "latest-donation": "latest donation",
  "event-list": "event list",
  "stream-tops": "stream tops",
  "emote-wall": "emote wall",
  "chat-highlight": "chat highlight",
  "now-playing": "now playing",
  "hype-train": "hype train",
  "heist-card": "heist card",
  "giveaway-card": "giveaway card",
};
const typeWords = (type: string): string => TYPE_WORDS[type as WidgetType] ?? type.replace(/-/g, " ");

type Runner<N extends keyof typeof OVERLAY_RUNNERS> = (args: AssistantToolInput<N>, deps: ToolDeps) => Promise<ToolOutput>;

async function widgetsOf(call: CallCore, layout: string): Promise<PlayerWidget[]> {
  return (await call("overlayWidgets.list", { layout })).widgets;
}
async function widgetIn(call: CallCore, layout: string, id: string): Promise<PlayerWidget | null> {
  return (await widgetsOf(call, layout)).find((w) => w.id === id) ?? null;
}
const widgetView = (w: PlayerWidget) => ({
  id: w.id,
  type: w.type,
  x: w.x,
  y: w.y,
  width: w.width,
  height: w.height,
  layer: w.layer,
  visible: w.visible,
  ...(w.anchor ? { anchor: w.anchor } : {}),
  settings: w.props,
});

export const OVERLAY_RUNNERS = {
  async list_overlay_layouts(_args: AssistantToolInput<"list_overlay_layouts">, { call }: ToolDeps): Promise<ToolOutput> {
    const [state, theme, own, games] = await Promise.all([
      call("overlayLayouts.get", {}),
      call("overlayTheme.get", {}),
      call("overlayThemes.list", {}),
      call("gameLayouts.get", {}),
    ]);
    return {
      data: {
        layouts: state.layouts.map((l) => ({
          id: l.id,
          name: l.name,
          default: l.id === state.defaultLayout,
          widgets: l.widgets,
          alerts: l.alerts,
          scenes: state.scenes.filter((s) => s.inObs && layoutOfScene(state, s) === l.id).map((s) => s.name),
          obsSource: l.obs?.source ?? null,
        })),
        showingNow: state.showing,
        eachLayoutHasItsOwnSource: state.perLayout,
        groups: groupsView(games),
        theme: {
          now: theme.theme,
          changes: theme.tweaks,
          builtIn: OVERLAY_THEME_IDS,
          own: own.themes.map((t) => ({ id: t.id, name: t.name })),
          fonts: OVERLAY_THEME_FONTS,
        },
      },
      untrusted: true,
      title: "Read the overlay's layouts and theme",
    };
  },

  async get_overlay_layout({ layout }: AssistantToolInput<"get_overlay_layout">, { call }: ToolDeps): Promise<ToolOutput> {
    const { layout: l } = await findLayout(call, layout);
    const read = await call("overlayWidgets.list", { layout: l.id });
    return {
      data: {
        id: l.id,
        name: l.name,
        canvas: read.canvas,
        widgets: read.widgets.map(widgetView),
        canAdd: ADDABLE_WIDGET_TYPES,
        onePerLayout: ADDABLE_WIDGET_TYPES.filter((type) => WIDGET_TYPES[type].onePerLayout),
      },
      untrusted: true,
      title: `Read the overlay layout ${quote(l.name)}`,
    };
  },

  async create_overlay_layout({ name, start, copyOf, group }: AssistantToolInput<"create_overlay_layout">, { call }: ToolDeps): Promise<ToolOutput> {
    const kind = start ?? (copyOf ? "copy" : "alerts");
    if (kind === "copy" && !copyOf) throw new ToolFailure("Say which layout to copy (copyOf).");
    const into = group === undefined ? null : layoutGroupIn(await call("gameLayouts.get", {}), group);
    const inGroup = into ? { group: into.id } : {};
    const toCopy = async (): Promise<string> => {
      const { layouts } = await call("overlayLayouts.get", inGroup);
      const wanted = copyOf!.trim().toLowerCase();
      const from = layouts.find((l) => l.id === copyOf) ?? layouts.find((l) => l.name.trim().toLowerCase() === wanted);
      if (from) return from.id;
      const where = into ? `The layout group ${quote(into.name)}` : "The layout group in use";
      throw new ToolFailure(`${where} has no overlay layout ${quote(copyOf!)}. A copy is made in the same group; create_layout_group copies a whole one.`);
    };
    const startWith = kind === "copy" ? { kind, layout: await toCopy() } : { kind };
    const made = await call("overlayLayouts.create", { ...inGroup, name, start: startWith, scenes: [] });
    const layout = made.state.layouts.find((l) => l.id === made.id)!;
    return {
      data: { id: made.id, name: layout.name, widgets: layout.widgets },
      untrusted: true,
      title: `Created the overlay layout ${quote(layout.name)}`,
      detail: kind === "copy" ? "a copy" : kind === "empty" ? "empty" : "with Alerts",
      change: true,
      undo: { kind: "overlay-layout-remove", layout: made.id, name: layout.name, made: { name: layout.name, widgets: await widgetsOf(call, made.id) } },
    };
  },

  async change_overlay_layout({ layout, name, makeDefault }: AssistantToolInput<"change_overlay_layout">, { call }: ToolDeps): Promise<ToolOutput> {
    if (name === undefined && makeDefault === undefined) throw new ToolFailure("Give a new name, or makeDefault.");
    const { layout: l, state } = await findLayout(call, layout);
    let renamed: { to: string; made: string } | null = null;
    let byDefault: { to: string; made: string } | null = null;
    let problem: string | null = null;
    if (name !== undefined && name.trim() !== l.name) {
      const done = await call("overlayLayouts.rename", { layout: l.id, name });
      renamed = { to: l.name, made: done.state.layouts.find((x) => x.id === l.id)?.name ?? name };
      problem = done.problem;
    }
    if (makeDefault && state.defaultLayout !== l.id) {
      await call("overlayLayouts.setDefault", { layout: l.id });
      byDefault = { to: state.defaultLayout, made: l.id };
    }
    const changed = renamed !== null || byDefault !== null;
    return {
      data: { id: l.id, name: renamed?.made ?? l.name, default: makeDefault === true || state.defaultLayout === l.id, problem },
      untrusted: true,
      title: renamed
        ? `Renamed the overlay layout ${quote(l.name)} to ${quote(renamed.made)}`
        : byDefault
          ? `Made ${quote(l.name)} the default overlay layout`
          : `The overlay layout ${quote(l.name)} was already like that`,
      detail: [renamed && byDefault ? "and made it the default" : null, problem].filter(Boolean).join("; ") || null,
      change: changed,
      undo: changed ? { kind: "overlay-layout-change", layout: l.id, name: renamed, byDefault } : null,
    };
  },

  async delete_overlay_layout({ layout }: AssistantToolInput<"delete_overlay_layout">, { call }: ToolDeps): Promise<ToolOutput> {
    const { layout: l } = await findLayout(call, layout);
    const done = await call("overlayLayouts.remove", { layout: l.id });
    return {
      data: { deleted: l.name, scenes: done.removed.scenes.map((s) => s.name), problem: done.problem },
      untrusted: true,
      title: `Deleted the overlay layout ${quote(l.name)}`,
      detail: done.removed.scenes.length > 0 ? "its scenes have the default layout now" : null,
      change: true,
      undo: { kind: "overlay-layout-restore", removed: done.removed },
    };
  },

  async add_overlay_widget({ layout, type, place, settings }: AssistantToolInput<"add_overlay_widget">, { call }: ToolDeps): Promise<ToolOutput> {
    const { layout: l } = await findLayout(call, layout);
    const done = await call("overlayLayout.add", { layout: l.id, widget: { type, ...(place ?? {}), ...(settings ? { props: settings } : {}) } });
    const made = (await widgetIn(call, l.id, done.widget.id)) ?? done.widget;
    return {
      data: { layout: l.id, widget: widgetView(made) },
      untrusted: true,
      title: `Added ${typeWords(type)} to the overlay layout ${quote(l.name)}`,
      change: true,
      undo: { kind: "overlay-widget-put", layout: l.id, id: made.id, to: null, made },
    };
  },

  async change_overlay_widget({ layout, widget, place, settings }: AssistantToolInput<"change_overlay_widget">, { call }: ToolDeps): Promise<ToolOutput> {
    if (place === undefined && settings === undefined) throw new ToolFailure("Say what to change: place or settings.");
    const { layout: l } = await findLayout(call, layout);
    const before = await widgetIn(call, l.id, widget);
    if (!before) throw new ToolFailure(`The layout ${quote(l.name)} has no widget ${quote(widget)}. get_overlay_layout lists them.`);
    if (place) await call("overlayLayout.place", { layout: l.id, widgets: [{ id: widget, ...place }] });
    if (settings) await call("overlayWidgets.setProps", { layout: l.id, id: widget, props: settings, merge: true });
    const after = (await widgetIn(call, l.id, widget)) ?? before;
    return {
      data: { layout: l.id, widget: widgetView(after) },
      untrusted: true,
      title: `Changed the ${typeWords(before.type)} in the overlay layout ${quote(l.name)}`,
      detail: [place ? "moved" : null, settings ? `settings: ${Object.keys(settings).join(", ")}` : null].filter(Boolean).join("; "),
      change: true,
      undo: { kind: "overlay-widget-put", layout: l.id, id: widget, to: before, made: after },
    };
  },

  async remove_overlay_widget({ layout, widget }: AssistantToolInput<"remove_overlay_widget">, { call }: ToolDeps): Promise<ToolOutput> {
    const { layout: l } = await findLayout(call, layout);
    const before = await widgetIn(call, l.id, widget);
    if (!before) throw new ToolFailure(`The layout ${quote(l.name)} has no widget ${quote(widget)}. get_overlay_layout lists them.`);
    await call("overlayLayout.remove", { layout: l.id, id: widget });
    return {
      data: { layout: l.id, removed: widget },
      untrusted: true,
      title: `Took the ${typeWords(before.type)} out of the overlay layout ${quote(l.name)}`,
      change: true,
      undo: { kind: "overlay-widget-put", layout: l.id, id: widget, to: before, made: null },
    };
  },

  async set_overlay_theme({ theme, accent, font }: AssistantToolInput<"set_overlay_theme">, { call }: ToolDeps): Promise<ToolOutput> {
    if (theme === undefined && accent === undefined && font === undefined) throw new ToolFailure("Say what to change: theme, accent or font.");
    const before = await call("overlayTheme.get", {});
    const target = theme ?? before.theme;
    const tweaks = accent !== undefined || font !== undefined;
    // Said before anything is switched, or asked: a call that fails changes nothing.
    if (tweaks && !(OVERLAY_THEME_IDS as readonly string[]).includes(target))
      throw new ToolFailure(
        "The accent and font can be changed on the built-in themes only. A theme of the streamer's own is changed with change_overlay_theme.",
      );
    // Decision 76: a switch to or from a theme with HTML of its own asks the streamer first (rule-guard.ts).
    if (theme !== undefined && theme !== before.theme) await call("overlayTheme.use", { theme });
    if (tweaks) {
      await call("overlayTheme.tweak", {
        theme: target as (typeof OVERLAY_THEME_IDS)[number],
        ...(accent !== undefined ? { accent } : {}),
        ...(font !== undefined ? { font } : {}),
      });
    }
    const after = await call("overlayTheme.get", {});
    const changed = !sameRuleData(before, after);
    const called = quote(await themeNameOf(target, call));
    return {
      data: { theme: after.theme, changes: after.tweaks[after.theme] ?? null },
      title: theme !== undefined && theme !== before.theme ? `Switched the overlay theme to ${called}` : `Changed the overlay theme ${called}`,
      detail: [accent !== undefined ? (accent === null ? "its own accent" : `accent ${accent}`) : null, font !== undefined ? `font ${font}` : null]
        .filter(Boolean)
        .join("; "),
      change: changed,
      undo: changed ? { kind: "overlay-theme", to: before, made: after } : null,
      open: `#overlay-themes/${target}`,
    };
  },
} satisfies Record<string, (args: never, deps: ToolDeps) => Promise<ToolOutput>>;

export type OverlayToolName = keyof typeof OVERLAY_RUNNERS;
export const isOverlayTool = (name: string): name is OverlayToolName => Object.hasOwn(OVERLAY_RUNNERS, name);
export const runOverlayTool = <N extends OverlayToolName>(name: N, args: AssistantToolInput<N>, deps: ToolDeps): Promise<ToolOutput> =>
  (OVERLAY_RUNNERS[name] as Runner<N>)(args, deps);

/** The question on the PC for the overlay tools that ask first. */
export async function describeOverlayRequest(name: string, args: Record<string, unknown>, call: CallCore): Promise<string | null> {
  if (name !== "delete_overlay_layout") return null;
  const ref = typeof args.layout === "string" ? args.layout : "";
  try {
    return `Delete the overlay layout ${quote((await findLayout(call, ref)).layout.name)}`;
  } catch {
    return `Delete the overlay layout ${quote(ref)}`;
  }
}

const CHANGED = "has been changed since then, so undoing this would lose that change.";

/** The layout with this id, of any group, and its group's state; null when it has gone. */
async function layoutThere(call: CallCore, id: string) {
  const state = await call("overlayLayouts.get", {});
  const here = state.layouts.find((l) => l.id === id);
  if (here) return { layout: here, state };
  const group = (await call("gameLayouts.get", {})).groups.find((g) => g.layouts.some((l) => l.id === id));
  if (!group) return null;
  const its = await call("overlayLayouts.get", { group: group.id });
  const layout = its.layouts.find((l) => l.id === id);
  return layout ? { layout, state: its } : null;
}

/** Puts an overlay change back (S-26 "Undo"). Returns the toast's words. */
export async function runOverlayUndo(step: OverlayUndo, call: CallCore): Promise<string> {
  switch (step.kind) {
    case "overlay-layout-remove": {
      const l = (await layoutThere(call, step.layout))?.layout;
      if (!l) return "That layout has already been deleted.";
      if (l.name !== step.made.name || !sameRuleData(await widgetsOf(call, l.id), step.made.widgets))
        throw new ToolFailure(`The layout ${quote(l.name)} ${CHANGED}`);
      await call("overlayLayouts.remove", { layout: step.layout });
      return `The layout "${step.name}" was deleted.`;
    }
    case "overlay-layout-restore":
      await call("overlayLayouts.restore", { removed: step.removed });
      return `The layout "${step.removed.name}" is back.`;
    case "overlay-layout-change": {
      const found = await layoutThere(call, step.layout);
      if (!found) throw new ToolFailure("That layout has been deleted since.");
      const { layout: l, state } = found;
      if ((step.name && l.name !== step.name.made) || (step.byDefault && state.defaultLayout !== step.byDefault.made))
        throw new ToolFailure(`The layout ${quote(l.name)} ${CHANGED}`);
      if (step.name) await call("overlayLayouts.rename", { layout: l.id, name: step.name.to });
      if (step.byDefault && state.layouts.some((x) => x.id === step.byDefault!.to)) await call("overlayLayouts.setDefault", { layout: step.byDefault.to });
      break;
    }
    case "overlay-widget-put": {
      const now = await widgetIn(call, step.layout, step.id);
      if (!sameRuleData(now, step.made)) throw new ToolFailure(`That widget ${CHANGED}`);
      await call("overlayLayouts.putWidget", { layout: step.layout, id: step.id, widget: step.to });
      return step.to === null ? "Taken away again." : "Put back as it was.";
    }
    case "overlay-theme": {
      const now = await call("overlayTheme.get", {});
      if (!sameRuleData(now, step.made)) throw new ToolFailure(`The overlay theme ${CHANGED}`);
      if (now.theme !== step.to.theme) await call("overlayTheme.use", { theme: step.to.theme });
      for (const id of OVERLAY_THEME_IDS) {
        const was = step.to.tweaks[id] ?? { accent: null, font: "theme" as const };
        const is = step.made.tweaks[id] ?? { accent: null, font: "theme" as const };
        if (!sameRuleData(was, is)) await call("overlayTheme.tweak", { theme: id, accent: was.accent, font: was.font });
      }
      break;
    }
  }
  return "Put back as it was.";
}
