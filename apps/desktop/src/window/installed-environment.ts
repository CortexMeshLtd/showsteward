/**
 * The development and test switches a packaged ShowSteward still listens to. Everything else named SHOWSTEWARD_ is
 * taken out of its environment before anything reads it, here and so for the Core it starts and every window that Core
 * opens: they choose an address, a program, a page folder or code, and a variable set once for this Windows user would
 * outlive a reinstall and make a signed ShowSteward run somebody else's. Run from source, nothing is taken out.
 *
 * A new variable is ignored when packaged until it is put on this list, and nothing goes on it that chooses what is run,
 * loaded or connected to.
 */
const KEPT: Readonly<Record<string, RegExp>> = {
  // Which data: a copy checked on the build machine has a folder of its own.
  SHOWSTEWARD_DATA_DIR: /./,
  // These only hide and hold back (main.ts, testHooks).
  SHOWSTEWARD_HIDDEN_WINDOW: /^1$/,
  SHOWSTEWARD_HOTKEYS: /^record$/,
  SHOWSTEWARD_HOTKEYS_TAKEN: /./,
  // Any free ports, and no connection file for the decks; secrets forgotten on closing instead of the system's store.
  SHOWSTEWARD_OVERLAY_PORT: /^0$/,
  SHOWSTEWARD_SECRET_STORE: /^memory$/,
  // The currency donations start in.
  SHOWSTEWARD_COUNTRY: /^[a-z]{2}$/i,
};

/** Any switch can be "off" (SHOWSTEWARD_OBS, SHOWSTEWARD_PROGRAMS): that part is left out, and nothing takes its place. */
const OFF = "off";

/** Takes them out of `env` when packaged. Windows' names are the same in any case, so they are matched so. */
export function dropDevelopmentVariables(env: NodeJS.ProcessEnv, packaged: boolean): void {
  if (!packaged) return;
  for (const [name, value] of Object.entries(env)) {
    const upper = name.toUpperCase();
    if (!upper.startsWith("SHOWSTEWARD_") || value === OFF) continue;
    if (!(Object.hasOwn(KEPT, upper) && KEPT[upper]!.test(value ?? ""))) delete env[name];
  }
}
