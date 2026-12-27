import type { Music } from "../music/index.js";

/** After signing out: Plex's tracks leave the queue, and one that is playing gives way to whatever is next, or stops. */
export async function leavePlayer(music: Pick<Music, "state" | "removeFromQueue" | "next" | "pause">): Promise<void> {
  const { queue, nowPlaying } = music.state();
  for (const item of queue) if (item.track.provider === "plex") music.removeFromQueue(item.key);
  if (nowPlaying.track?.provider !== "plex" || (nowPlaying.status !== "playing" && nowPlaying.status !== "loading")) return;
  try {
    await music.next();
  } finally {
    const after = music.state().nowPlaying;
    if (after.track?.provider === "plex" && after.status === "playing") music.pause();
  }
}
