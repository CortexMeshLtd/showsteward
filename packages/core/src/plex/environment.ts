/**
 * SHOWSTEWARD_PLEX, for tests: "off", or the address of a fake Plex (fake-plex.ts).
 *
 * A fake is only taken from a copy with a data folder of its own and its secrets in memory, as the
 * tests' copies have, and only on this computer. Otherwise a variable left behind, or set by another
 * program, could have the streamer's real sign-in sent somewhere else.
 */
export function plexFrom(env: NodeJS.ProcessEnv): "on" | "off" | { fake: string } {
  const value = env.SHOWSTEWARD_PLEX;
  if (value === "off") return "off";
  if (!value || !env.SHOWSTEWARD_DATA_DIR || env.SHOWSTEWARD_SECRET_STORE !== "memory") return "on";
  return /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(value) ? { fake: value } : "off";
}
