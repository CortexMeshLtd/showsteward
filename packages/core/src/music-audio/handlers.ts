/** The methods S-M12 and S-M13 call about where the music goes. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import type { MusicOutputs } from "./outputs.js";

export function createMusicAudioHandlers(
  outputs: MusicOutputs,
): Pick<
  AppMethodHandlers,
  | "music.getRouting"
  | "music.checkSource"
  | "music.repairSource"
  | "music.testTone"
  | "music.removeSource"
  | "music.leaveOutScene"
  | "music.setTracks"
  | "music.excludeFromVods"
  | "music.putInVods"
> {
  return {
    "music.getRouting": () => outputs.routing(),
    "music.checkSource": () => outputs.check(),
    "music.repairSource": ({ scenes }) => outputs.repair(scenes),
    "music.testTone": ({ output, seconds }) => outputs.testTone(output, seconds),
    "music.removeSource": () => outputs.remove(),
    "music.leaveOutScene": ({ scene }) => outputs.leaveOut(scene),
    "music.setTracks": ({ tracks }) => outputs.setTracks(tracks),
    "music.excludeFromVods": ({ on }) => outputs.excludeFromVods(on),
    "music.putInVods": ({ source }) => outputs.putInVods(source),
  };
}
