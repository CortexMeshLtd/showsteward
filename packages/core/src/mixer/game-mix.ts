/**
 * A mix for each game (decision 82): the stream volumes, mutes, "Lower it while I talk" and the scenes each sound is heard in.
 *
 * `channels` always is the mix of the game in use, so everything else in the mixer goes on as if there were one. When the game
 * changes, what is there is kept under the game it was for, and that of the next is put in its place. A game that has none yet
 * starts with Default's, and so does a sound added since.
 *
 * - **A microphone is never unmuted by it,** nor muted: whether somebody can be heard is not a game's to say.
 * - What was muted by the panic button, or by a button that mutes OBS's own source (`held`), stays muted, and isn't kept as the game's.
 * - Alerts and Music: their volume and mute belong to the alert sounds and to the player, so they are handed back to be set there. The
 *   Effect sounds volume goes with Alerts (decision 100).
 */
import type { MixerChannel, MixerMix, MixerSettings } from "@showsteward/protocol";

/** The mix when no game is picked. No game has this id. */
const DEFAULT = "default";
const keyOf = (game: string | null): string => game ?? DEFAULT;

const isElsewhere = ({ kind }: MixerChannel): boolean => kind === "alerts" || kind === "music";
const isInput = ({ kind }: MixerChannel): boolean => kind === "mic" || kind === "device";

export interface Loudness {
  volume: number;
  muted: boolean;
}
export interface GameMixFrom {
  /** The channels as they are heard: Alerts and Music with the volumes they have where those belong. */
  actual: readonly MixerChannel[];
  /** Those volumes are this game's. False when the game changed while the mixer was off, or the settings were replaced: the ones kept stay. */
  follows: boolean;
  /** Muted by something other than the streamer's mixer, by channel id. */
  held: ReadonlySet<string>;
  /** The Effect sounds volume. */
  effects: number;
}
export type Elsewhere = Map<"alerts" | "music", Loudness & { effects?: number }>;

/** The settings with the mix there is now kept under its game. */
export function keepMix(settings: MixerSettings, from: GameMixFrom): MixerSettings {
  const key = keyOf(settings.game);
  const was = settings.mixes[key];
  const mix: MixerMix = { ...was };
  for (const channel of settings.channels) {
    const { id, duck, silentIn } = channel;
    const now = from.actual.find((c) => c.id === id) ?? channel;
    const before = was?.[id];
    const { volume, muted } = isElsewhere(channel) && !from.follows && before ? before : now;
    mix[id] = { volume, muted: muted && !from.held.has(id), duck, silentIn };
    if (channel.kind === "alerts") mix[id].effects = from.follows || !before ? from.effects : before.effects;
  }
  return { ...settings, mixes: { ...settings.mixes, [key]: mix } };
}

/** The settings with another game's mix in use, and what Alerts and Music are to be set to for it. */
export function changeGame(settings: MixerSettings, to: string | null, from: GameMixFrom): { settings: MixerSettings; elsewhere: Elsewhere } {
  const kept = keepMix(settings, from);
  const [own, usual] = [kept.mixes[keyOf(to)], kept.mixes[DEFAULT]];
  const elsewhere: Elsewhere = new Map();
  const channels = kept.channels.map((channel) => {
    const mix = own?.[channel.id] ?? usual?.[channel.id];
    if (!mix) return channel;
    const { volume, muted, duck, silentIn, effects } = mix;
    const next = { ...channel, duck, silentIn };
    if (channel.kind === "alerts" || channel.kind === "music") {
      elsewhere.set(channel.kind, { volume, muted, ...(effects === undefined ? {} : { effects }) });
      return next;
    }
    return { ...next, volume, muted: isInput(channel) || from.held.has(channel.id) ? channel.muted : muted };
  });
  return { settings: { ...kept, game: to, channels }, elsewhere };
}

/** Without the mixes of games that have been deleted, and of sounds taken out. Read at the start, when nothing is left to undo. */
export function tidyMixes(settings: MixerSettings, games: readonly string[]): MixerSettings {
  const known = new Set([DEFAULT, ...games]);
  const sounds = new Set(settings.channels.map((c) => c.id));
  const mixes = Object.fromEntries(
    Object.entries(settings.mixes)
      .filter(([game]) => known.has(game))
      .map(([game, mix]) => [game, Object.fromEntries(Object.entries(mix).filter(([id]) => sounds.has(id)))]),
  );
  return JSON.stringify(mixes) === JSON.stringify(settings.mixes) ? settings : { ...settings, mixes };
}
