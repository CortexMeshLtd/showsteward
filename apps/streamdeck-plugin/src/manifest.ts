/**
 * The plugin's manifest.json, made from the one action list (packages/protocol/src/remote-actions.ts):
 * one Stream Deck action per deck action, so the Stream Deck app's list reads like S-22's
 * ("Pause or resume alerts", "Switch scene", "Run an ad") and a new action in the list becomes a new
 * Stream Deck action at the next build. scripts/build.mjs writes it, with the images it names.
 *
 * Action UUIDs are the plugin's UUID plus the action's id (`com.showsteward.streamdeck.alerts.pause`)
 * and must never change once released: the Stream Deck app finds a placed key by them.
 */
import type { Manifest } from "@elgato/streamdeck";
import { remoteActionsFor, type RemoteActionInfo } from "@showsteward/protocol";
import { hasLight } from "./faces.js";

export const PLUGIN_UUID = "com.showsteward.streamdeck";
/** {major}.{minor}.{patch}.{build}. The Stream Deck app installs a file only over an older version: raise it for each release. */
export const PLUGIN_VERSION = "0.5.1.0";
export const PLUGIN_FOLDER = `${PLUGIN_UUID}.sdPlugin`;
export const PROPERTY_INSPECTOR = "ui/inspector.html";

/** The actions the plugin offers: every deck action (window actions are hotkeys only). */
export function pluginActions(): readonly RemoteActionInfo[] {
  return remoteActionsFor("deck");
}

export const actionUuid = (id: string): string => `${PLUGIN_UUID}.${id}`;

/** The action list entry for a Stream Deck action UUID, or undefined for one that isn't ours. */
export function actionForUuid(uuid: string | undefined): RemoteActionInfo | undefined {
  if (!uuid?.startsWith(`${PLUGIN_UUID}.`)) return undefined;
  const id = uuid.slice(PLUGIN_UUID.length + 1);
  return pluginActions().find((a) => a.id === id);
}

/** Image paths, without the extension (the manifest's rule). */
export const images = {
  pluginIcon: "imgs/plugin/icon",
  category: "imgs/plugin/category",
  listIcon: (glyph: string) => `imgs/actions/${glyph}`,
  key: (glyph: string, look: "off" | "on") => `imgs/keys/${glyph}-${look}`,
} as const;

/** The sliders (the music's two, and a volume for each of the mixer's sounds, on the stream and in the headphones) can sit on a Stream Deck + dial; turning it sets the level. */
export const isDialAction = (info: RemoteActionInfo): boolean => info.kind === "slider";

function tooltip(info: RemoteActionInfo): string {
  const how = info.holdFirst
    ? "Hold it for a second. Lit while it is on; Undo is an action of its own."
    : info.askFirst
      ? "Press twice: the first press asks, the second runs it."
      : info.kind === "toggle"
        ? "Lit while it is on."
        : info.kind === "hold"
          ? "Works while you hold the key down."
          : info.kind === "slider"
            ? "On a Stream Deck + dial, turn to change the level. On a key, sets the level you choose."
            : null;
  return how ? `${info.label}. ${how}` : `${info.label}.`;
}

type ManifestAction = Manifest["Actions"][number];

function manifestAction(info: RemoteActionInfo): ManifestAction {
  const title = { Title: info.short, TitleAlignment: "bottom" as const, FontSize: 10, ShowTitle: true };
  const states: ManifestAction["States"] = hasLight(info)
    ? [
        { ...title, Image: images.key(info.icon, "off"), Name: "Off" },
        { ...title, Image: images.key(info.icon, "on"), Name: "On" },
      ]
    : [{ ...title, Image: images.key(info.icon, "off") }];
  const action: ManifestAction = {
    UUID: actionUuid(info.id),
    Name: info.label,
    Icon: images.listIcon(info.icon),
    Tooltip: tooltip(info),
    Controllers: isDialAction(info) ? ["Encoder", "Keypad"] : ["Keypad"],
    States: states,
    PropertyInspectorPath: PROPERTY_INSPECTOR,
    // A hold needs the key's release and an ad needs a second press: neither works inside a multi-action.
    SupportedInMultiActions: !(info.askFirst || info.kind === "hold"),
    SupportedInKeyLogicActions: !(info.askFirst || info.kind === "hold"),
  };
  // The plugin sets a toggle's state from ShowSteward, never by guessing on a press.
  if (hasLight(info)) action.DisableAutomaticStates = true;
  if (isDialAction(info)) {
    action.Encoder = {
      layout: "$B1",
      TriggerDescription:
        info.id === "music.stream-volume"
          ? { Rotate: "Change the stream volume", Push: "Mute or unmute music", Touch: "Mute or unmute music" }
          : info.group === "mixer"
            ? { Rotate: "Change the sound's volume", Push: "Mute or unmute it", Touch: "Mute or unmute it" }
            : { Rotate: "Change the listen volume" },
    };
  }
  return action;
}

export function buildManifest(): Manifest & { $schema: string } {
  return {
    $schema: "https://schemas.elgato.com/streamdeck/plugins/manifest.json",
    UUID: PLUGIN_UUID,
    Name: "ShowSteward",
    Version: PLUGIN_VERSION,
    Author: "ShowSteward",
    Description: "Run ShowSteward from your Stream Deck: alerts, music, OBS scenes, chat modes, counters and more, with keys that show what is on.",
    Icon: images.pluginIcon,
    Category: "ShowSteward",
    CategoryIcon: images.category,
    CodePath: "bin/plugin.js",
    PropertyInspectorPath: PROPERTY_INSPECTOR,
    URL: "https://showsteward.com",
    SupportURL: "https://showsteward.com/guides",
    SDKVersion: 3,
    Software: { MinimumVersion: "7.1" },
    OS: [
      { Platform: "windows", MinimumVersion: "10" },
      { Platform: "mac", MinimumVersion: "13" },
    ],
    Nodejs: { Version: "24" },
    Actions: pluginActions().map(manifestAction),
  };
}

/** Every image file the manifest names, as [path without extension, what to draw]. */
export function manifestImages(): { listIcons: string[]; keyGlyphs: { glyph: string; lit: boolean }[] } {
  const actions = pluginActions();
  const listIcons = [...new Set(actions.map((a) => a.icon))];
  const keyGlyphs = new Map<string, boolean>();
  for (const a of actions) keyGlyphs.set(a.icon, (keyGlyphs.get(a.icon) ?? false) || hasLight(a));
  return { listIcons, keyGlyphs: [...keyGlyphs].map(([glyph, lit]) => ({ glyph, lit })) };
}
