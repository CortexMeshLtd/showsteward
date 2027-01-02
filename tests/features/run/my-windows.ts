/** My own windows, beside the dashboard: made as its Windows menu makes them, and opened and closed with it by the app's own code (apps/desktop/src/window). */
import { createExtraWindows, type ExtraWindows, type ExtraWindowsDeps } from "../../../apps/desktop/src/window/extra-windows.js";
import { createWindowPlaces, type WindowPlaces } from "../../../apps/desktop/src/window/places.js";
import { newWindow, withWindow } from "../../../apps/desktop/src/renderer/dashboard/extra-windows-model.js";
import { addPanel, panelsOn } from "../../../apps/desktop/src/renderer/dashboard/layout-model.js";
import { parseDashboardLayouts, type DashboardLayouts, type ExtraWindow } from "../../../packages/protocol/src/index.js";
import { PANELS, panelCalled } from "./panels.js";
import type { Client, World } from "./world.js";

const AREA = "dashboard-layout";
type WindowsSettings = Awaited<ReturnType<Parameters<typeof createWindowPlaces>[0]["read"]>>;

const layoutsNow = async (world: World): Promise<DashboardLayouts> =>
  parseDashboardLayouts((await (await world.client()).request("settings.get", { area: AREA })).value);
const placesNow = async (client: Client): Promise<WindowsSettings> => (await client.request("settings.get", { area: "windows" })).value as WindowsSettings;
export const myWindows = async (world: World): Promise<ExtraWindow[]> => (await layoutsNow(world)).windows;
export async function windowCalled(world: World, name: string): Promise<ExtraWindow> {
  const all = await myWindows(world);
  const found = all.find((one) => one.name === name);
  if (!found) throw new Error(`I have no window "${name}". I have: ${all.map((one) => one.name).join(" · ") || "none"}`);
  return found;
}
/** The panels in it by name, in the order they are read. */
export const panelsIn = ({ layout }: ExtraWindow): string[] =>
  panelsOn(layout).map((id) => Object.keys(PANELS).find((name) => PANELS[name] === id) ?? `${id}, which has no name in run/panels.ts`);
/** As many as this, those there are among them. None of the others has ever been open. */
export async function haveWindows(world: World, count: number): Promise<void> {
  let layouts = await layoutsNow(world);
  while (layouts.windows.length < count) layouts = withWindow(layouts, newWindow(layouts.windows));
  await world.puts((client) => client.request("settings.set", { area: AREA, value: layouts }));
}
/** "Chat, Counters and Activity": in a column, as "Add panel" puts them in a window of the usual size. */
export async function makeWindow(world: World, name: string, panels: string): Promise<void> {
  const layouts = await layoutsNow(world);
  let { layout } = newWindow(layouts.windows);
  for (const panel of panels.split(/, | and /).filter(Boolean)) layout = addPanel(layout, panelCalled(panel));
  const made = { ...newWindow(layouts.windows), name, layout };
  await world.puts((client) => client.request("settings.set", { area: AREA, value: withWindow(layouts, made) }));
  await wasOpen(world, name, true);
}
/** Whether it was there when the dashboard last was: it opens with it. */
export async function wasOpen(world: World, name: string, open: boolean): Promise<void> {
  const { id } = await windowCalled(world, name);
  await world.puts(async (client) => {
    const { openExtras, ...others } = await placesNow(client);
    const rest = openExtras.filter((one) => one !== id);
    return client.request("settings.set", { area: "windows", value: { ...others, openExtras: open ? [...rest, id] : rest } });
  });
}

/** What the window program has for them (apps/desktop/src/main.ts), over the windows a scenario has in their place. */
export async function keepsMyWindows(
  world: World,
  client: Client,
  windows: Pick<ExtraWindowsDeps, "open" | "close" | "openNow" | "dashboardOpen" | "leaving" | "changed">,
): Promise<{ extras: ExtraWindows; places: WindowPlaces }> {
  const failed = (what: string, err: unknown): never => {
    throw new Error(what, { cause: err });
  };
  const places = createWindowPlaces({
    // As it was before the story: ShowSteward may answer the windows nothing by now.
    saved: await placesNow(await world.client()),
    read: () => placesNow(client),
    save: (value) => client.request("settings.set", { area: "windows", value }),
    notSaved: (err) => void (windows.leaving() || failed("Where my windows are wasn't kept", err)),
  });
  const extras = createExtraWindows({
    ...windows,
    read: async () => (await client.request("settings.get", { area: AREA })).value,
    openBefore: () => places.openExtras(),
    rememberOpen: (ids) => places.setOpenExtras(ids),
    // Without an answer the app notes it, and loads them once ShowSteward is back.
    log: (what, err) => void (world.service.answers && failed(what, err)),
  });
  client.subscribe("settings.changed", ({ area, value }) => {
    if (area === AREA) extras.heard(value);
  });
  client.onStateChange((state) => {
    if (state === "connected" && !windows.leaving()) void extras.load();
  });
  // The app waits for none of it before it shows a page. Here they are there too, where ShowSteward answers.
  const loaded = extras.load();
  if (world.service.answers) await loaded;
  return { extras, places };
}
