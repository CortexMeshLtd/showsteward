/**
 * Child process for the kill-mid-write integration test. Test support only.
 * Usage: node <this file, bundled> <root> <first n>
 * Opens settings, then saves valueFor(n), valueFor(n+1), ... until killed, printing a line as each save is asked for.
 * Two in three saves are not awaited, so coalesced and queued writes are killed too, and every other one goes a slice at a time.
 */
import { silentLogger, systemClock } from "../ports/index.js";
import { killArea, valueFor } from "./kill-fixture.js";
import { createSettings } from "./store.js";

const [root, first] = process.argv.slice(2);
if (!root || first === undefined) throw new Error("usage: kill-child.ts <root> <first n>");

const settings = createSettings({ root, clock: systemClock, logger: silentLogger, areas: [killArea] });
await settings.open();
for (let n = Number(first); ; n++) {
  const saved = settings[n % 2 === 0 ? "set" : "setLarge"](killArea, valueFor(n));
  saved.catch(() => undefined);
  process.stdout.write(".\n");
  if (n % 3 === 0) await saved;
}
