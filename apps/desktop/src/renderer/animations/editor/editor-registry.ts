/**
 * Where the editor's later screens and panels plug in (mock-ups S-A06 to S-A13), so the agents that
 * build them add files of their own and register them, instead of changing the editor's.
 *
 *   Screens     S-A05's links lead to other screens of the editor: Bigger timeline (S-A06), Entrance
 *               and Exit (S-A08), More (sound, S-A09), More text options (S-A10), Used by (S-A11),
 *               Full preview and Preview (S-A12), Export (S-A13). Each has an id here. A screen
 *               nobody has registered is drawn where the mock-up has it, dimmed, and says it comes in a
 *               later version. `registerEditorScreen` makes the links work and the screen open at
 *               #animations/<id>/<screen>, with the editor's header ("Studio / Look / Animations /
 *               <name> / <crumb>", "Back to the editor") around it.
 *   Inspector   The timeline view's right-hand pane (S-A05) is a list of sections, in `order`.
 *               `registerInspectorSection` adds one (S-A10's text options, S-A09's sound...).
 *   Assets      Image, Video and Sound in S-A07's "Add a layer" need the asset browser (S-A03).
 *               `registerAssetPicker` lets them choose a file; until then they are dimmed.
 *
 * Everything a plug-in needs is in EditorContext (use-editor.ts): the store and its commands, the
 * bridge, the toaster, the library entry, and `openScreen`.
 */
import type { ComponentType } from "react";
import type { AnimationLayer, Asset, AssetKind, GroupLayer } from "@showsteward/protocol";
import type { EditorApi } from "./use-editor.js";

/** The editor screens S-A05's links lead to. */
export type EditorScreenId = "timeline-detail" | "effects" | "sound" | "text" | "use" | "preview" | "export";

export interface EditorScreen {
  readonly id: EditorScreenId | (string & {});
  /** The last part of the crumbs: "Timeline", "Effects and presets", "Sound". */
  readonly crumb: string;
  readonly Component: ComponentType<{ editor: EditorApi }>;
  /** Extra controls in the header, before "Back to the editor" (S-A12's "OBS connected" and "Send to OBS as a test"). */
  readonly HeaderActions?: ComponentType<{ editor: EditorApi }>;
  /**
   * The window title after "Studio · " while the screen is open ("Preview"); absent or null, the
   * animation's name. For a screen outside EditorScreenId; those in it take theirs from SCREEN_TITLES.
   */
  readonly title?: string | null;
}

/**
 * The window title after "Studio · " on each screen, from the mock-ups (S-A06 to S-A13): null shows
 * the animation's name, as S-A05 and S-A07 do. Kept here rather than on each registration, so the
 * title is right before the editor's code has loaded and for a screen nobody has registered yet.
 */
export const SCREEN_TITLES: Readonly<Record<EditorScreenId, string | null>> = {
  "timeline-detail": null,
  effects: null,
  sound: null,
  text: null,
  use: "Use an animation",
  preview: "Preview",
  export: "Export",
};

/** The window title's last part for #animations/<id>/<screen>, or null for the animation's name. */
export function editorScreenTitle(screen: string): string | null {
  if (Object.hasOwn(SCREEN_TITLES, screen)) return SCREEN_TITLES[screen as EditorScreenId];
  return screens.get(screen)?.title ?? null;
}

/** What a screen is called in "... comes in a later version" while nobody has built it. */
export const SCREEN_WORDS: Readonly<Record<EditorScreenId, string>> = {
  "timeline-detail": "Timeline detail",
  effects: "Effects and presets",
  sound: "Sound settings",
  text: "Text, font and variables",
  use: "Choosing what plays this animation",
  preview: "The full preview",
  export: "Exporting animations",
};

export interface InspectorSection {
  readonly id: string;
  /** Lower comes first. Built in: 10 position, 20 size, 30 opacity and rotation, 40 easing and keyframe, 60 entrance and exit, 70 text link. */
  readonly order: number;
  readonly appliesTo: (layer: AnimationLayer, parent: GroupLayer | null) => boolean;
  readonly Component: ComponentType<{ editor: EditorApi; layer: AnimationLayer; parent: GroupLayer | null }>;
}

/** Chooses a file for a new layer; null when the streamer cancels. */
export type AssetPicker = (kind: AssetKind, editor: EditorApi) => Promise<Pick<Asset, "id" | "name" | "kind" | "width" | "height"> | null>;

const screens = new Map<string, EditorScreen>();
const sections = new Map<string, InspectorSection>();
let picker: AssetPicker | null = null;
const listeners = new Set<() => void>();
let version = 0;
const changed = (): void => {
  version++;
  for (const l of [...listeners]) l();
};

export function registerEditorScreen(screen: EditorScreen): () => void {
  screens.set(screen.id, screen);
  changed();
  return () => {
    if (screens.get(screen.id) === screen) screens.delete(screen.id);
    changed();
  };
}

export function registerInspectorSection(section: InspectorSection): () => void {
  sections.set(section.id, section);
  changed();
  return () => {
    if (sections.get(section.id) === section) sections.delete(section.id);
    changed();
  };
}

export function registerAssetPicker(pick: AssetPicker): () => void {
  picker = pick;
  changed();
  return () => {
    if (picker === pick) picker = null;
    changed();
  };
}

export const editorScreen = (id: string): EditorScreen | undefined => screens.get(id);
export const inspectorSections = (): InspectorSection[] => [...sections.values()].sort((a, b) => a.order - b.order);
export const assetPicker = (): AssetPicker | null => picker;

/** For useSyncExternalStore: re-render when something registers. */
export const subscribeRegistry = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const registryVersion = (): number => version;
