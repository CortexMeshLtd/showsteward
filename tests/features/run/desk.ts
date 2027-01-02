/**
 * My monitors, and ShowSteward's windows on them: where each opens, and where it goes when a monitor does. The memory of their
 * places is the app's own (apps/desktop/src/window). Made up are the monitors and what the system does with a window, as Electron's
 * and Chromium's own source has it: a minimised window says it is somewhere else and isn't maximised, and a maximised one goes with
 * its monitor.
 */
import { EventEmitter } from "node:events";
import type { BrowserWindow } from "electron";
import { monitorAt, sized, type Monitor, type Placer, type Rect } from "../../../apps/desktop/src/window/bounds.js";
import { COMPACT_ID, stripPlace } from "../../../apps/desktop/src/window/compact.js";
import { applyCompactLook } from "../../../apps/desktop/src/window/compact-window.js";
import { DEFAULT_SIZES } from "../../../apps/desktop/src/window/main-window.js";
import { createWindowMemory, type KeptWindow, type WindowMemory } from "../../../apps/desktop/src/window/memory.js";
import { createWindowPlaces, type WindowPlaces } from "../../../apps/desktop/src/window/places.js";
import type { World } from "./world.js";

type WindowsSettings = Awaited<ReturnType<Parameters<typeof createWindowPlaces>[0]["read"]>>;
export type DeskWindow = "dashboard" | "studio";
export type MonitorName = "main" | "second";

const TASKBAR = 40;
function monitor(id: number, label: string, x: number, width: number, height: number, scale = 1): Monitor {
  return { id, label, bounds: { x, y: 0, width, height }, workArea: { x, y: 0, width, height: height - TASKBAR }, scale };
}
const MAIN = monitor(1, "DELL", 0, 1920, 1080);
/** How wide and high it is, by how it stands. */
const SECOND = { width: 2560, height: 1440 };

class SystemWindow extends EventEmitter {
  private maximized = false;
  private fullScreen = false;
  private minimized = false;
  private gone = false;
  inFront = false;

  constructor(
    private normal: Rect,
    private readonly screens: () => Monitor[],
  ) {
    super();
  }
  private screen(): Monitor {
    return monitorAt(this.normal, this.screens()) ?? this.screens()[0]!;
  }
  getNormalBounds = (): Rect => (this.minimized ? { ...this.normal, x: this.normal.x + 13 } : this.normal);
  getBounds = (): Rect => {
    if (this.minimized) return { x: -32_000, y: -32_000, width: 160, height: 28 };
    if (this.fullScreen) return this.screen().bounds;
    return this.maximized ? this.screen().workArea : this.normal;
  };
  setBounds = (to: Rect): void => {
    this.normal = { ...to };
    this.emit("move");
    this.emit("resize");
  };
  isDestroyed = (): boolean => this.gone;
  isMinimized = (): boolean => this.minimized;
  isMaximized = (): boolean => this.maximized && !this.minimized && !this.fullScreen;
  isFullScreen = (): boolean => this.fullScreen;
  maximize = (): void => {
    this.maximized = true;
    this.emit("maximize");
  };
  unmaximize = (): void => {
    this.maximized = false;
    this.emit("unmaximize");
  };
  setFullScreen = (on: boolean): void => {
    this.fullScreen = on;
    this.emit(on ? "enter-full-screen" : "leave-full-screen");
  };
  show = (): void => undefined;
  setAlwaysOnTop = (on: boolean): void => void (this.inFront = on);
  setMaximizable = (): void => undefined;
  setFullScreenable = (): void => undefined;
  setMinimumSize = (): void => undefined;
  setTitleBarOverlay = (): void => undefined;
  setWindowButtonPosition = (): void => undefined;

  /** By its title bar, and an edge. */
  drag(to: Rect): void {
    this.emit("will-move");
    this.normal = { ...to };
    this.emit("move");
    this.emit("moved");
  }
  minimize(): void {
    this.minimized = true;
    this.emit("move");
    this.emit("minimize");
  }
  restore(): void {
    this.minimized = false;
    this.emit("restore");
    this.emit("move");
  }
  close(): void {
    if (this.gone) return;
    this.emit("close");
    this.gone = true;
    this.emit("closed");
  }
}

interface Behind {
  memory: WindowMemory;
  places: WindowPlaces;
}

export class Desk {
  /** The monitors that are there, the main one first. Null: no story about them. */
  private there: Monitor[] | null = null;
  private second = { turned: false, scale: 1, size: SECOND };
  private readonly open = new Map<DeskWindow, { win: SystemWindow; kept: KeptWindow }>();
  private behind: Promise<Behind> | null = null;

  constructor(private readonly world: World) {}

  get isSpokenOf(): boolean {
    return this.there !== null;
  }
  hasTwo(): void {
    this.there = [MAIN, this.secondNow()];
  }
  private readonly screens = (): Monitor[] => {
    if (!this.there) throw new Error('Say which monitors I have first: "I have a main monitor and a second one"');
    return this.there;
  };
  private secondNow(): Monitor {
    const { turned, scale, size } = this.second;
    const [width, height] = turned ? [size.height, size.width] : [size.width, size.height];
    return monitor(2, "AOC", MAIN.bounds.width, Math.round(width / scale), Math.round(height / scale), scale);
  }
  monitorCalled(name: MonitorName): Monitor {
    const found = this.screens().find(({ id }) => id === (name === "main" ? 1 : 2));
    if (!found) throw new Error(`The ${name} monitor isn't there`);
    return found;
  }
  /** Windows tells of it in more than one event. */
  private async change(to: Monitor[]): Promise<void> {
    this.there = to;
    if (!this.behind) return;
    const { memory } = await this.behind;
    memory.screensChanged();
    memory.screensChanged();
  }
  unplug(): Promise<void> {
    return this.change([MAIN]);
  }
  plugIn(): Promise<void> {
    return this.change([MAIN, this.secondNow()]);
  }
  secondIs(now: Partial<Desk["second"]>): Promise<void> {
    this.second = { ...this.second, ...now };
    return this.plugIn();
  }

  // ------------------------------------------------------------ the windows

  /** As the window program has them (apps/desktop/src/main.ts). */
  private begins(): Promise<Behind> {
    return (this.behind ??= (async () => {
      const client = await this.world.client();
      const read = async (): Promise<WindowsSettings> => (await client.request("settings.get", { area: "windows" })).value as WindowsSettings;
      const places = createWindowPlaces({
        saved: await read(),
        read,
        save: (value) => client.request("settings.set", { area: "windows", value }),
        notSaved: (err) => {
          throw err;
        },
      });
      const memory = createWindowMemory({ places, monitors: this.screens, hidden: false, platform: "win32" });
      return { memory, places };
    })());
  }
  async opens(name: DeskWindow): Promise<void> {
    if (this.open.has(name)) return;
    const { memory, places } = await this.begins();
    const full = sized(DEFAULT_SIZES[name]);
    const strip = name === "dashboard" && places.compact();
    const placer: Placer = strip ? stripPlace(memory.opening(name, full).bounds) : full;
    const id = strip ? COMPACT_ID : name;
    const win = new SystemWindow(memory.opening(id, placer).bounds, this.screens);
    if (strip) applyCompactLook(win as unknown as BrowserWindow, true);
    const kept = memory.keep(id, win as unknown as BrowserWindow, placer);
    this.open.set(name, { win, kept });
    win.on("closed", () => this.open.delete(name));
    kept.show();
    await this.world.time.settle();
  }
  async strip(on: boolean): Promise<void> {
    await this.opens("dashboard");
    const { places } = await this.begins();
    const { win, kept } = this.open.get("dashboard")!;
    if (on === places.compact()) return;
    kept.become(on ? COMPACT_ID : "dashboard", on ? stripPlace(win.getNormalBounds()) : sized(DEFAULT_SIZES.dashboard), () => {
      places.setCompact(on);
      applyCompactLook(win as unknown as BrowserWindow, on);
    });
    await this.world.time.settle();
  }
  async isStrip(): Promise<boolean> {
    return (await this.begins()).places.compact();
  }
  at(name: DeskWindow): SystemWindow {
    const found = this.open.get(name);
    if (!found) throw new Error(`The ${name} isn't open`);
    return found.win;
  }
  async shut(name: DeskWindow): Promise<void> {
    this.at(name).close();
    await this.world.time.during((await this.begins()).places.settled());
  }
  /** ShowSteward closes, and its windows with it. */
  async closes(): Promise<void> {
    if (!this.behind) return;
    const { memory, places } = await this.behind;
    for (const { win } of [...this.open.values()]) win.close();
    await this.world.time.during(places.settled());
    memory.stop();
    this.behind = null;
  }
}
