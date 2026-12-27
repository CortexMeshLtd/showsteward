/**
 * "Exclude music from VODs" (S-M13, decision 80). Twitch makes the VOD from a second audio track when OBS sends one, so the
 * switch does two things in OBS: it switches on Twitch VOD Track, and takes "ShowSteward Music" off that track.
 *
 * OBS keeps the setting in its profile (Settings, Output, Streaming). In Advanced output mode: `AdvOut` `VodTrackEnabled` and
 * `VodTrackIndex` (1 to 6), and nothing is sent when that is the stream's own track (`TrackIndex`). In Simple mode:
 * `SimpleOutput` `VodTrackEnabled`, always Track 2, and only with Custom Encoder Settings (`UseAdvanced`) on. OBS sends it to
 * Twitch only. It reads the setting as a stream starts, so a change while live is for the next one (OBS 33's
 * SimpleOutput.cpp and AdvancedOutput.cpp).
 *
 * - The switch is the streamer's standing answer: an OBS profile, or a music source in another scene collection, not met
 *   since they gave it is set the same way, once. What they change in OBS after that is theirs: it is shown, not fought.
 * - What a setting was is kept before it is changed. Switched off, each goes back, unless it was changed in OBS meanwhile.
 * - Other sources are only read. One that viewers hear and the VOD wouldn't is named, and put on the track when asked.
 */
import type { MusicRouting, MusicVodSettings } from "@showsteward/protocol";
import type { Obs } from "../obs/index.js";
import { AUDIO_TRACKS, MAX_REMEMBERED_SOURCES, type MusicVodMemory } from "../obs-sources/index.js";
import type { Logger } from "../ports/index.js";

/** Which of OBS's tracks Twitch keeps as the VOD's sound: a track (1 to 6), "off", or null when OBS's settings could not be read. */
export type VodTrack = number | "off" | null;
type VodSetting = MusicVodSettings["profiles"][number]["put"][number]["at"];
type VodState = NonNullable<MusicRouting["vod"]>;
export interface VodOutcome {
  ok: boolean;
  message: string | null;
}

export interface MusicVodDeps {
  obs: Pick<Obs, "call" | "state">;
  memory: MusicVodMemory;
  /** The music source in OBS now, and the tracks it feeds; null while it isn't there. */
  music: () => { uuid: string; tracks: readonly boolean[] | null } | null;
  setMusicTracks: (tracks: readonly boolean[]) => Promise<VodOutcome>;
  /** By UUID: muted while the mixer has its sound (decision 81), so it isn't one that only live viewers hear. */
  replaced?: (uuid: string) => boolean;
  logger: Logger;
}

export interface MusicVod {
  /** Reads OBS's settings, and sets a profile or music source not met before. Never throws. */
  read(): Promise<void>;
  track(): VodTrack;
  state(): VodState | null;
  set(on: boolean): Promise<VodOutcome>;
  /** Puts a source that is only heard live on the VOD's track too. */
  putIn(uuid: string): Promise<VodOutcome>;
  /** Another source's tracks changed in OBS, or it went (null). */
  sourceChanged(uuid: string, name: string, tracks: readonly boolean[] | null): void;
}

interface Profile {
  name: string;
  advanced: boolean;
  /** The track it sends as the VOD's; null: none. */
  vod: number | null;
  /** The track it would be, and the stream's own. */
  vodIndex: number;
  streamIndex: number;
  /** False: OBS says it streams somewhere other than Twitch. Only asked while there is a VOD track. */
  twitch: boolean;
}

const MAX_PROFILES = 50;
const MAX_OTHERS = 50;
const REFUSED = "OBS refused the change. The details are in ShowSteward's log.";
const SAME_TRACK = "In OBS, your stream and your VOD use the same audio track. Choose another VOD track in OBS (Settings, Output, Streaming), then try again.";
const isTrue = (value: string | null): boolean => value !== null && (value.toLowerCase() === "true" || value === "1");

/** GetInputAudioTracks's answer as six booleans, Track 1 first; null when it is not that. */
export function readTracks(data: unknown): boolean[] | null {
  if (typeof data !== "object" || data === null) return null;
  const tracks: boolean[] = [];
  for (let i = 1; i <= AUDIO_TRACKS; i++) {
    const on = (data as Record<string, unknown>)[String(i)];
    if (typeof on !== "boolean") return null;
    tracks.push(on);
  }
  return tracks;
}

export function createMusicVod(deps: MusicVodDeps): MusicVod {
  const { obs, memory } = deps;
  const log = deps.logger.child("music-vod");
  let profile: Profile | null = null;
  /** Every other source with sound, by its UUID. */
  let others = new Map<string, { name: string; tracks: readonly boolean[] }>();
  /** Changed during this stream, so it is for the next one. */
  let whileLive = false;
  /** One at a time: a press while OBS is being read waits for it. */
  let work: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const next = work.then(job);
    work = next.catch(() => undefined);
    return next;
  };

  const live = (): boolean => obs.state().readings?.streaming === true;

  async function parameter(at: string): Promise<string | null> {
    const [parameterCategory, parameterName] = at.split("/");
    const data = await obs.call("GetProfileParameter", { parameterCategory, parameterName });
    const value = data.parameterValue ?? data.defaultParameterValue;
    return typeof value === "string" ? value : null;
  }
  async function setParameter(at: string, parameterValue: string | null): Promise<void> {
    const [parameterCategory, parameterName] = at.split("/");
    await obs.call("SetProfileParameter", { parameterCategory, parameterName, parameterValue });
  }

  async function readProfile(): Promise<Profile> {
    const name = (await obs.call("GetProfileList")).currentProfileName;
    const advanced = (await parameter("Output/Mode"))?.toLowerCase() === "advanced";
    const index = async (at: string, usual: number): Promise<number> => {
      const n = Number.parseInt((await parameter(at)) ?? "", 10);
      return Number.isInteger(n) && n >= 1 && n <= AUDIO_TRACKS ? n : usual;
    };
    const streamIndex = advanced ? await index("AdvOut/TrackIndex", 1) : 1;
    const vodIndex = advanced ? await index("AdvOut/VodTrackIndex", 2) : 2;
    let on = streamIndex !== vodIndex;
    for (const at of settingsOf(advanced)) on &&= isTrue(await parameter(at));
    return { name: typeof name === "string" ? name : "", advanced, vod: on ? vodIndex : null, vodIndex, streamIndex, twitch: !on || (await toTwitch()) };
  }

  /** OBS answers with the stream key as well: only the service's name is looked at, and nothing of it is kept. */
  async function toTwitch(): Promise<boolean> {
    try {
      const { streamServiceType: type, streamServiceSettings: settings } = await obs.call("GetStreamServiceSettings");
      if (type === "rtmp_custom") return false;
      const service = typeof settings === "object" && settings !== null ? (settings as Record<string, unknown>).service : null;
      return typeof service !== "string" || service === "" || service.toLowerCase() === "twitch";
    } catch {
      return true; // Not known: nothing to warn about.
    }
  }

  async function readOthers(): Promise<void> {
    const list = (await obs.call("GetInputList")).inputs;
    const found = new Map<string, { name: string; tracks: readonly boolean[] }>();
    for (const input of Array.isArray(list) ? (list as Record<string, unknown>[]) : []) {
      const { inputUuid, inputName } = input;
      if (typeof inputUuid !== "string" || typeof inputName !== "string") continue;
      try {
        const tracks = readTracks((await obs.call("GetInputAudioTracks", { inputUuid })).inputAudioTracks);
        if (tracks) found.set(inputUuid, { name: inputName, tracks });
      } catch {
        // A picture or words: no sound.
      }
    }
    others = found;
  }

  /** Takes the music off the VOD's track, never leaving it on none: viewers hear the stream's. Says what it had. */
  async function musicOff(p: Profile): Promise<{ was: boolean; outcome: VodOutcome }> {
    const tracks = deps.music()?.tracks;
    if (!tracks?.[p.vodIndex - 1]) return { was: false, outcome: { ok: true, message: null } };
    const next = tracks.map((on, i) => (i === p.vodIndex - 1 ? false : on || i === p.streamIndex - 1));
    return { was: true, outcome: await deps.setMusicTracks(next) };
  }

  async function switchOn(p: Profile): Promise<VodOutcome> {
    if (p.vodIndex === p.streamIndex) return { ok: false, message: SAME_TRACK };
    const kept = memory.get();
    const known = kept?.profiles.find((k) => k.name === p.name);
    const change: { at: VodSetting; was: string | null }[] = [];
    for (const at of settingsOf(p.advanced)) {
      const was = await parameter(at);
      if (!isTrue(was)) change.push({ at, was });
    }
    const music = await musicOff(p);
    if (!music.outcome.ok) return music.outcome;
    const uuid = deps.music()?.uuid;
    // Kept before OBS is changed, so it can always go back. What was there the first time stays what was there.
    const put = [...(known?.put ?? []), ...change.filter((c) => !known?.put.some((k) => k.at === c.at))];
    const next: MusicVodSettings = {
      on: true,
      wasOnTrack: kept?.on ? kept.wasOnTrack || music.was : music.was,
      profiles: [{ name: p.name, put }, ...(kept?.profiles ?? []).filter((k) => k.name !== p.name)].slice(0, MAX_PROFILES),
      sources: [...(uuid ? [uuid] : []), ...(kept?.sources ?? []).filter((s) => s !== uuid)].slice(0, MAX_REMEMBERED_SOURCES),
    };
    await memory.set(next);
    for (const { at } of change) await setParameter(at, "true");
    if (change.length > 0) {
      whileLive = live();
      log.info("Twitch VOD Track switched on in OBS", { mode: p.advanced ? "advanced" : "simple", track: p.vodIndex, live: whileLive });
    }
    profile = await readProfile();
    return profile.vod === null
      ? { ok: false, message: "OBS did not keep Twitch VOD Track switched on. Check it in OBS: Settings, Output, Streaming." }
      : { ok: true, message: null };
  }

  /** Puts this profile's settings back, where they are still as ShowSteward left them. */
  async function putBack(p: Profile): Promise<void> {
    const kept = memory.get();
    const known = kept?.profiles.find((k) => k.name === p.name);
    if (!kept || !known) return;
    let changed = false;
    for (const { at, was } of known.put.toReversed()) {
      if (!isTrue(await parameter(at))) continue;
      await setParameter(at, was);
      changed = true;
    }
    await memory.set({ ...kept, profiles: kept.profiles.filter((k) => k.name !== p.name) });
    if (!changed) return;
    whileLive = live();
    log.info("Twitch VOD Track put back as it was in OBS", { live: whileLive });
    profile = await readProfile();
  }

  async function switchOff(p: Profile): Promise<VodOutcome> {
    const kept = memory.get();
    await memory.set({ on: false, wasOnTrack: false, profiles: kept?.profiles ?? [], sources: [] });
    await putBack(p);
    // With a VOD track of the streamer's own, "not excluded" means on it. Without one, as it was.
    const tracks = deps.music()?.tracks;
    if (tracks && tracks[p.vodIndex - 1] !== true && (profile?.vod != null || kept?.wasOnTrack))
      return deps.setMusicTracks(tracks.map((on, i) => on || i === p.vodIndex - 1));
    return { ok: true, message: null };
  }

  const excluded = (): boolean => {
    const on = memory.get()?.on;
    if (on !== undefined) return on;
    // Never asked: so if the streamer set OBS up that way by hand.
    return profile?.vod != null && deps.music()?.tracks?.[profile.vod - 1] === false;
  };

  function state(): VodState | null {
    if (!profile) return null;
    if (!live()) whileLive = false;
    const { vod, streamIndex, vodIndex } = profile;
    const on = excluded();
    const say = (): VodState["state"] => {
      if (!on) return "off";
      if (vodIndex === streamIndex) return "same-track";
      if (vod === null) return "switched-off";
      if (!profile!.twitch) return "not-twitch";
      if (deps.music()?.tracks?.[vod - 1]) return "music-on-track";
      return whileLive ? "next-stream" : "working";
    };
    const mine = deps.music()?.uuid;
    const only =
      on && vod !== null
        ? [...others].filter(([uuid, { tracks }]) => uuid !== mine && !deps.replaced?.(uuid) && tracks[streamIndex - 1] && !tracks[vod - 1])
        : [];
    return { on, state: say(), others: only.slice(0, MAX_OTHERS).map(([uuid, { name }]) => ({ uuid, name: name.slice(0, 256) })) };
  }

  const connected = (): boolean => obs.state().status === "connected";
  const NOT_CONNECTED: VodOutcome = { ok: false, message: "OBS is not connected. Open OBS, then try again." };
  const asked = (job: () => Promise<VodOutcome>): Promise<VodOutcome> =>
    inTurn(async () => {
      if (!connected()) return NOT_CONNECTED;
      try {
        return await job();
      } catch (err) {
        log.warn("Keeping music out of VODs could not be changed", { error: err });
        return { ok: false, message: REFUSED };
      }
    });

  return {
    read: () =>
      inTurn(async () => {
        try {
          profile = await readProfile();
          const kept = memory.get();
          const uuid = deps.music()?.uuid;
          const met = kept?.profiles.some((k) => k.name === profile!.name) && (uuid === undefined || kept.sources.includes(uuid));
          if (kept?.on && !met) await switchOn(profile);
          else if (kept?.on === false) await putBack(profile);
          if (excluded()) await readOthers();
        } catch (err) {
          log.info("OBS's Twitch VOD Track setting could not be read or set", { error: err });
          profile = null;
        }
      }),
    track: () => (profile === null ? null : (profile.vod ?? "off")),
    state,
    set: (on) =>
      asked(async () => {
        profile = await readProfile();
        const done = on ? await switchOn(profile) : await switchOff(profile);
        if (!done.ok) return done;
        if (on) await readOthers();
        const later = live() && whileLive ? " It starts with your next stream." : "";
        return { ok: true, message: `${on ? "Music is kept out of your VODs." : "Music is no longer kept out of your VODs."}${later}` };
      }),
    putIn: (uuid) =>
      asked(async () => {
        const source = others.get(uuid);
        const vod = profile?.vod ?? null;
        // Only one the page named, so nothing else in OBS can be reached this way.
        if (!source || vod === null || !state()?.others.some((o) => o.uuid === uuid))
          return { ok: false, message: "That source has changed in OBS. Check again." };
        await obs.call("SetInputAudioTracks", { inputUuid: uuid, inputAudioTracks: { [String(vod)]: true } });
        const tracks = readTracks((await obs.call("GetInputAudioTracks", { inputUuid: uuid })).inputAudioTracks);
        if (tracks) others.set(uuid, { ...source, tracks });
        return tracks?.[vod - 1] ? { ok: true, message: `"${source.name}" is in your VODs too.` } : { ok: false, message: REFUSED };
      }),
    sourceChanged(uuid, name, tracks) {
      if (tracks === null) others.delete(uuid);
      else others.set(uuid, { name, tracks });
    },
  };
}

/** What has to be on for OBS to send a VOD track, as "Category/Name". */
const settingsOf = (advanced: boolean): readonly VodSetting[] =>
  advanced ? ["AdvOut/VodTrackEnabled"] : ["SimpleOutput/UseAdvanced", "SimpleOutput/VodTrackEnabled"];
