/**
 * SHOWSTEWARD_TILTIFY, SHOWSTEWARD_DONORDRIVE and SHOWSTEWARD_STREAMELEMENTS, for tests: "off", or the
 * address of a fake one (fake-tiltify.ts, fake-donordrive.ts, fake-streamelements.ts).
 *
 * As with Plex (plex/environment.ts), a fake is only taken from a copy with a data folder of its own
 * and its secrets in memory, and only on this computer. Otherwise a variable left behind, or set by
 * another program, could have the streamer's real sign-in sent somewhere else.
 */
export type ServiceMode = "on" | "off" | { fake: string };

export function serviceFrom(
  env: NodeJS.ProcessEnv,
  name:
    | "SHOWSTEWARD_TILTIFY"
    | "SHOWSTEWARD_DONORDRIVE"
    | "SHOWSTEWARD_RELAY"
    | "SHOWSTEWARD_DISCORD"
    | "SHOWSTEWARD_STREAMELEMENTS"
    | "SHOWSTEWARD_STREAMLABS"
    | "SHOWSTEWARD_PATREON"
    | "SHOWSTEWARD_FOURTHWALL",
): ServiceMode {
  const value = env[name];
  if (value === "off") return "off";
  if (!value || !env.SHOWSTEWARD_DATA_DIR || env.SHOWSTEWARD_SECRET_STORE !== "memory") return "on";
  return /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(value) ? { fake: value } : "off";
}

/**
 * Whether ShowSteward's relay can be used: never when switched off, always when a test gave one of its own, and
 * otherwise only once it is online (RELAY_ONLINE, passed in so tests can say either).
 */
export const relayReady = (mode: ServiceMode, online: boolean): boolean => mode !== "off" && (typeof mode === "object" || online);

/**
 * SHOWSTEWARD_SERVICES_READY: the services named ("patreon,fourthwall") count as ready although SERVICE_READY says
 * "Coming soon" (decision 65), for tests and for trying one from source (`pnpm dev`, whose sign-ins last between runs).
 * Taken only from a copy with a data folder of its own and its secrets in memory or in the development store: a packaged
 * ShowSteward never hears of either (installed-environment.ts). Left out: SERVICE_READY decides.
 */
export function servicesReadyFrom(env: NodeJS.ProcessEnv): Record<string, boolean> | undefined {
  const value = env.SHOWSTEWARD_SERVICES_READY;
  const isOwnCopy = env.SHOWSTEWARD_SECRET_STORE === "memory" || env.SHOWSTEWARD_SECRET_STORE === "dev";
  if (!value || !env.SHOWSTEWARD_DATA_DIR || !isOwnCopy) return undefined;
  return Object.fromEntries(
    value
      .split(",")
      .map((name) => [name.trim(), true] as const)
      .filter(([name]) => /^[a-z-]{1,40}$/.test(name)),
  );
}

/** Where to send calls: the service's own address, a fake's, or nowhere. */
export const baseOf = (mode: ServiceMode, real: string): string | null => (mode === "off" ? null : mode === "on" ? real : mode.fake);
