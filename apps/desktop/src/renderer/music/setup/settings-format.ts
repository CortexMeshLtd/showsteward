/** The words on S-M12 Music settings and S-M13 Audio routing, and S-18's line about lowering. Pure, so they are tested alone. */
import type { MusicRouting, MusicSettingsView } from "@showsteward/protocol";
import { REMOVED_TEXT, silentSceneNames } from "../../states/music-source-format.js";

export const crossfadeWords = (seconds: number): string => (seconds === 0 ? "Off" : `${seconds} s`);
export const percentWords = (fraction: number): string => `${Math.round(fraction * 100)}%`;
export const fadeWords = (seconds: number): string => (seconds === 0 ? "At once" : `${Number(seconds.toFixed(1))} s`);

/** The !song reply as chat will see it, with the mock-up's track. */
export const replyPreview = (reply: string): string => reply.replaceAll("{title}", "Paperweight Waltz").replaceAll("{artist}", "Hold Music Heroes");

/** The setting's one name: on Music settings, where it is set, and on Taking turns, which says how it is. */
export const DUCK_TITLE = "Lower music during alerts";

/** S-18: how lowering is set now, in a line. */
export function duckLine(settings: Pick<MusicSettingsView, "duck" | "duckBy"> | null): string {
  if (!settings) return "Set on Music settings.";
  return settings.duck ? `On: it goes down by ${percentWords(settings.duckBy)}, then comes back up by itself.` : "Off: the music stays as loud as it was.";
}

/** "In the scene "Gameplay" and 3 others." */
export function scenesWords(scenes: readonly string[]): string {
  const [first, second] = scenes;
  if (!first) return "It isn't in any of your scenes yet, so nobody hears it.";
  if (!second) return `In the scene "${first}".`;
  if (scenes.length === 2) return `In the scenes "${first}" and "${second}".`;
  return `In the scene "${first}" and ${scenes.length - 1} others.`;
}

export interface SourceLook {
  tone: "good" | "warn" | "bad" | null;
  title: string;
  text: string;
  /** What its button does; null when there is nothing to press. */
  action: "Repair" | "Put it back" | null;
}

/** S-M13's card about "ShowSteward Music" in OBS. */
export function sourceLook(routing: MusicRouting): SourceLook {
  switch (routing.source) {
    case "connected":
      return {
        tone: routing.scenes.length > 0 ? "good" : "warn",
        title: '"ShowSteward Music" is in OBS and connected',
        text: `${scenesWords(routing.scenes)} If it goes missing, ShowSteward can put it back.`,
        action: "Repair",
      };
    case "in-obs":
      return {
        tone: "warn",
        title: '"ShowSteward Music" is in OBS but not connected',
        text: `${scenesWords(routing.scenes)} OBS hasn't opened it yet, so viewers hear no music. Repair points it at ShowSteward again.`,
        action: "Repair",
      };
    case "missing":
      if (routing.removed) return { tone: null, title: '"ShowSteward Music" isn\'t in OBS', text: REMOVED_TEXT, action: "Put it back" };
      return { tone: "bad", title: '"ShowSteward Music" is missing from OBS', text: "Music can't reach your stream until it's back.", action: "Put it back" };
    case "unknown":
      return { tone: null, title: "OBS isn't connected", text: 'Open OBS and ShowSteward will look for "ShowSteward Music" in it.', action: null };
  }
}

/**
 * Music Home's banner (S-M01) while "ShowSteward Music" is in none of the scenes (decision 62, UX-027): what is true,
 * with the scenes named. Null while it is in OBS, or OBS isn't connected, and once the streamer removed it on purpose.
 */
export function missingSourceText(routing: MusicRouting): string | null {
  if (routing.source !== "missing" || routing.removed) return null;
  const names = routing.missingScenes.map((s) => `"${s}"`);
  const shown = names.length <= 3 ? names.join(", ") : `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
  const where = names.length > 0 ? `any of your scenes (${shown})` : "any of your scenes";
  return `The "ShowSteward Music" source isn't in ${where}, so viewers hear nothing. You still hear it.`;
}

/** The scenes the source isn't in, where the music can't be heard (silentSceneNames); null when it is in all of them or in none. */
export function silentScenes(routing: MusicRouting): string | null {
  if (routing.source !== "connected" && routing.source !== "in-obs") return null;
  const missing = silentSceneNames(routing);
  const [first, second] = missing;
  if (!first || routing.scenes.length === 0) return null;
  const more = missing.length - 1;
  const names = !second ? `"${first}"` : more === 1 ? `"${first}" and "${second}"` : `"${first}" and ${more} others`;
  return `It isn't in ${names}, so the music can't be heard there.`;
}
