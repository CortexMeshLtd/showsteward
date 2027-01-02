/**
 * Updates to ShowSteward: the flow is the app's own (apps/desktop/src/updates/controller.ts). Made up are the place they come from
 * and the installer.
 */
import { createUpdateController, type UpdateController } from "../../../apps/desktop/src/updates/controller.js";
import { InstallerRefused } from "../../../apps/desktop/src/updates/installer-version.js";
import type { World } from "./world.js";

/** What an update can go wrong at. */
export type Goes = "no server" | "breaks off" | "not signed" | "can't start";
const HOUR = 60 * 60_000;

export class Updates {
  /** How often ShowSteward has looked. */
  looks = 0;
  /** The newest there is, or null when I have it. */
  newest: string | null = null;
  goes: Goes | null = null;
  /** What was installed, and whether ShowSteward was to start again after it. */
  installed: { version: string; startsAgain: boolean } | null = null;
  /** The download goes on until the story says so. */
  slow = false;
  /** What I have changed in the Studio and not saved, by its name. Its page asks about it before ShowSteward closes. */
  unsaved: string | null = null;
  /** A copy that isn't signed: it says what is out, and installs nothing. */
  isTestCopy = false;
  /** All of a slow one is there. */
  arrives: () => void = () => undefined;
  private made: Promise<UpdateController> | null = null;

  constructor(private readonly world: World) {}

  get isSpokenOf(): boolean {
    return this.made !== null;
  }
  controller(): Promise<UpdateController> {
    return (this.made ??= this.begins());
  }
  private async begins(): Promise<UpdateController> {
    const { world } = this;
    const client = await world.client();
    const controller = createUpdateController({
      feed: { enabled: true, url: null, installs: !this.isTestCopy },
      updater: {
        configure: () => undefined,
        check: () => {
          this.looks++;
          return this.goes === "no server"
            ? Promise.reject(new Error("No answer"))
            : Promise.resolve({ available: this.newest !== null, version: this.newest ?? world.computer.version });
        },
        download: (_, signal) => {
          if (this.goes === "breaks off") return Promise.reject(new Error("The connection was closed"));
          if (this.goes === "not signed") return Promise.reject(new InstallerRefused("It isn't signed"));
          if (!this.slow) return Promise.resolve();
          return new Promise((resolve, reject) => {
            this.arrives = resolve;
            signal?.addEventListener("abort", () => reject(new Error("Paused")));
          });
        },
        install: (options) => {
          if (this.goes === "can't start") return Promise.reject(new Error("The installer can't start"));
          this.installed = { version: this.newest!, startsAgain: options?.restart !== false };
          return Promise.resolve();
        },
      },
      core: { stop: () => Promise.resolve(), start: () => Promise.resolve() },
      settle: () => this.settles(),
      currentVersion: world.computer.version,
      prefs: (await client.request("settings.get", { area: "updates" })).value as Parameters<UpdateController["setPrefs"]>[0],
      now: () => world.time.now(),
      log: () => undefined,
    });
    client.subscribe("settings.changed", ({ area, value }) => {
      if (area === "updates") controller.setPrefs(value as Parameters<UpdateController["setPrefs"]>[0]);
    });
    client.subscribe("stream.live", ({ live }) => controller.setLive(live === true));
    return controller;
  }
  private settles(): Promise<boolean> {
    if (this.unsaved === null) return Promise.resolve(true);
    return new Promise((resolve) => {
      const goesOn = (saved: boolean) => (): Promise<void> => {
        if (saved) this.unsaved = null;
        return Promise.resolve(resolve(saved));
      };
      this.world.question = {
        asks: `Save your changes to ${this.unsaved}?`,
        answers: { Save: goesOn(true), "Don't save": goesOn(true), "Keep editing": goesOn(false) },
      };
    });
  }
  /** As the window program does while it runs. */
  async keepsLooking(): Promise<void> {
    const controller = await this.controller();
    const again = (): void => {
      controller.look("running");
      this.world.time.schedule(again, HOUR);
    };
    this.world.time.schedule(again, HOUR);
  }
  /** ShowSteward closes: what waited for that is installed. */
  async closes(): Promise<void> {
    if (!this.made) return;
    const { made } = this;
    this.made = null;
    await (await made).installOnQuit();
  }
}
