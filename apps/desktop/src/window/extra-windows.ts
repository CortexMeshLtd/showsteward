/**
 * The streamer's extra windows (D-60, D-61, decision 83), as the window process keeps them. The Core has the list of
 * them, with their names and panels, in the `dashboard-layout` settings; which were open belongs to this PC
 * (`openBefore`). They belong to the dashboard: they open with it and close with it, and one the streamer closed stays
 * closed. A window is only ever opened for an id on that list, whoever asks. Electron-free.
 */
import { isExtraWindowId, parseDashboardLayouts } from "@showsteward/protocol";

/** An extra window's key among the app's windows, which is also the id its place is kept by (window/memory.ts). */
export type ExtraWindowKey = `extra:${string}`;
export const extraWindowKey = (id: string): ExtraWindowKey => `extra:${id}`;
export const extraWindowOf = (key: string): string | null => (key.startsWith("extra:") ? key.slice("extra:".length) : null);

/** Where its page opens: the page has only its id, and finds its name and panels in the settings itself. */
export const extraWindowRoute = (id: string, editing: boolean): string => `#${id}${editing ? "/edit" : ""}`;

/** More than there can be windows, so one deleted and put back is still known; the ones opened longest ago go. */
const MAX_REMEMBERED = 100;

export interface ExtraWindowsDeps {
  /** The `dashboard-layout` settings, as the Core has them. */
  read: () => Promise<unknown>;
  /** The ones open when they were last all together: opened with the dashboard. */
  openBefore: () => readonly string[];
  rememberOpen: (ids: readonly string[]) => void;
  /** Opens this window. `asked`: the streamer asked for it now, so it comes to the front. */
  open: (id: string, how: { editing: boolean; asked: boolean }) => void;
  close: (id: string) => void;
  /** The ones there now, whether shown yet or not. */
  openNow: () => readonly string[];
  dashboardOpen: () => boolean;
  /** ShowSteward is on its way out: windows closing now are not the streamer closing them. */
  leaving: () => boolean;
  /** Which are open changed: the dashboard's menu says so. */
  changed: (open: readonly string[]) => void;
  log: (message: string, error: unknown) => void;
}

export interface ExtraWindows {
  /** Asks the Core for the list (again, once it is back). */
  load: () => Promise<void>;
  /** The Core says the `dashboard-layout` settings are now this. */
  heard: (value: unknown) => void;
  /** The dashboard asks for one. False when it isn't on the list. */
  ask: (id: string, editing: boolean) => Promise<boolean>;
  dashboardOpened: () => void;
  dashboardClosed: () => void;
  /** One has closed, whoever closed it. */
  closed: (id: string) => void;
}

export function createExtraWindows(deps: ExtraWindowsDeps): ExtraWindows {
  /** Null until the Core has said: until then none is opened, and none is closed. */
  let known: ReadonlySet<string> | null = null;

  const remember = (id: string, open: boolean): void => {
    const before = deps.openBefore();
    if (before.includes(id) === open) return;
    deps.rememberOpen(open ? [...before, id].slice(-MAX_REMEMBERED) : before.filter((other) => other !== id));
  };

  /** Those not on the list go; those that were open, and are on it, are opened. One put back by an Undo is among them. */
  const settle = (): void => {
    if (!known) return;
    const now = deps.openNow();
    for (const id of now) if (!known.has(id)) deps.close(id);
    if (!deps.dashboardOpen() || deps.leaving()) return;
    const back = deps.openBefore().filter((id) => known?.has(id) && !now.includes(id));
    for (const id of back) deps.open(id, { editing: false, asked: false });
    if (back.length > 0) deps.changed(deps.openNow());
  };

  const heard = (value: unknown): void => {
    try {
      known = new Set(parseDashboardLayouts(value).windows.map((w) => w.id));
    } catch (err) {
      deps.log("The extra windows could not be read", err);
      return;
    }
    settle();
  };

  const load = async (): Promise<void> => {
    try {
      heard(await deps.read());
    } catch (err) {
      deps.log("The extra windows were not loaded", err);
    }
  };

  return {
    load,
    heard,
    async ask(id, editing) {
      if (!isExtraWindowId(id)) return false;
      if (!known?.has(id)) await load();
      if (!known?.has(id)) return false;
      remember(id, true);
      deps.open(id, { editing, asked: true });
      deps.changed(deps.openNow());
      return true;
    },
    dashboardOpened: settle,
    dashboardClosed() {
      for (const id of deps.openNow()) deps.close(id);
    },
    closed(id) {
      // Deleted, it is still remembered as open, so Undo brings it back; closed with the dashboard, so does the dashboard.
      if (known?.has(id) && deps.dashboardOpen() && !deps.leaving()) remember(id, false);
      deps.changed(deps.openNow());
    },
  };
}
