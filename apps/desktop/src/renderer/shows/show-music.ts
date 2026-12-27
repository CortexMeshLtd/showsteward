/** S-38's "Music" row: one list for what the rule editor has as two actions (music-words.ts). */
import type { ActionNode } from "@showsteward/protocol";
import { MUSIC_DOES, musicDoParams, type MusicDo } from "../rules/music-words.js";

type ActionStep = Extract<ActionNode, { type: "action" }>;

/** A playlist now, one of the things a "Lower, raise, pause or skip" step does, or `more`: one track, or a playlist later. */
export type MusicChoice = `playlist:${string}` | MusicDo | "more";

const DO_LABELS: Readonly<Record<MusicDo, string>> = {
  pause: "Pause it",
  play: "Carry on playing",
  volume: "Change the volume",
  lower: "Lower it on stream",
  raise: "Raise it back",
  next: "Skip to the next track",
  exclude: "Exclude the track and skip",
  toggle: "Play or pause it",
};
/** The order they are listed in; the others only when they were chosen already. */
const LISTED: readonly MusicDo[] = ["pause", "play", "volume", "lower", "raise", "next"];
const PLAYLIST = "playlist:";

/** What the row shows for a music action; null for any other action. */
export function musicChoice(action: ActionStep): MusicChoice | null {
  const p = action.params;
  if (action.action === "music.control") return MUSIC_DOES.find((d) => d.value === p.do)?.value ?? "lower";
  if (action.action !== "music.play") return null;
  return typeof p.playlist === "string" && (p.when === "now" || p.when === undefined) ? `playlist:${p.playlist}` : "more";
}

export function musicChoices(playlists: readonly { id: string; name: string }[], now: MusicChoice): { value: MusicChoice; label: string }[] {
  const chosen = now.startsWith(PLAYLIST) ? now.slice(PLAYLIST.length) : null;
  return [
    ...(chosen === "" ? [{ value: now, label: "Choose…" }] : []),
    ...(chosen && !playlists.some((p) => p.id === chosen) ? [{ value: now, label: "A playlist that has gone" }] : []),
    ...playlists.map((p) => ({ value: `playlist:${p.id}` as const, label: `Play "${p.name}"` })),
    ...LISTED.map((value) => ({ value, label: DO_LABELS[value] })),
    ...(now === "toggle" || now === "exclude" ? [{ value: now, label: DO_LABELS[now] }] : []),
    { value: "more", label: "One track, or a playlist later…" },
  ];
}

/** The action for a choice. The same choice again keeps what was set for it. */
export function musicFor(choice: MusicChoice, now: ActionStep): ActionNode {
  if (choice === musicChoice(now)) return now;
  if (choice.startsWith(PLAYLIST)) return { type: "action", action: "music.play", params: { playlist: choice.slice(PLAYLIST.length), when: "now" } };
  if (choice === "more") {
    // The playlist chosen before stays chosen, for after the track playing now.
    const { playlist } = now.params;
    return { type: "action", action: "music.play", params: typeof playlist === "string" && playlist ? { playlist, when: "next" } : { when: "now" } };
  }
  const params = Object.fromEntries(Object.entries(musicDoParams(choice as MusicDo)).filter(([, v]) => v !== undefined));
  return { type: "action", action: "music.control", params };
}
