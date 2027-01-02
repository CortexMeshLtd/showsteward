/** ShowSteward's icon by the clock (run/tray.ts). */
import { expect } from "vitest";
import { place } from "../../run/by-name.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { TrayIcon } from "../../run/tray.js";
import type { World } from "../../run/world.js";

const SAYS: Record<string, (tray: TrayIcon, world: World) => string> = {
  // "ok Running · overlays on port 4747": here every run has a port of its own.
  "How it is": (tray, { overlayPort }) => (tray.says("status") ?? "").replace(/^\w+ /, "").replace(`on port ${overlayPort}`, "on their port"),
  "A problem": (tray) => ({ ok: "none", degraded: "a warning", failed: "a problem" })[(tray.says("status") ?? "").split(" ")[0]!] ?? "nothing yet",
  "My stream": (tray) => (tray.says("live") ?? "").replace(/^o\w+ ?/, "") || "not live",
  Alerts: (tray) => tray.says("alerts") ?? "nothing yet",
  Panic: (tray) => tray.says("panic") ?? "nothing yet",
  Music: (tray) => {
    const [state = "", ...title] = (tray.says("music") ?? "").split(" ");
    return state === "none" ? "none" : `${state}: ${title.join(" ")}`;
  },
};

const MENU: Record<string, string> = {
  "Open dashboard": "open",
  "Open Studio": "studio",
  "Compact mode": "compact",
  "Pause alerts": "pause-alerts",
  "Resume alerts": "resume-alerts",
  "Pause music": "pause-music",
  "Play music": "play-music",
  Panic: "panic",
  "Undo the panic button": "undo-panic",
  "Quit ShowSteward": "quit",
};
place("the tray icon", async (world, name) => {
  const line = MENU[name];
  if (!line) throw new Error(`Its menu has no "${name}". It has: ${Object.keys(MENU).join(" · ")}`);
  await world.tray.say(line);
});

Given("ShowSteward's tray icon is running", (world: World) => world.core());
Given("ShowSteward's tray icon isn't running", (world: World) => world.tray.goesAway());
When("ShowSteward's tray icon starts again", (world: World) => world.tray.startsAgain());
Then("the tray icon has:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  expect(rows.map(({ what = "" }) => ({ what, is: SAYS[what]?.(world.tray, world) ?? `no code says what "${what}" is yet` }))).toEqual(rows);
});
