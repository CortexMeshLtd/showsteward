/** What this computer can play sound through, in a scenario: made up. The pages' own list and the music I hear both come from here. */
import type { World } from "./world.js";

/** Where sound goes when nothing else is chosen, or the chosen one has gone. */
export const DEFAULT = "my computer's default device";

export class SoundDevices {
  /** Those plugged in now, by name. */
  readonly names = new Set<string>();
  constructor(private readonly world: World) {}

  has(...names: string[]): Promise<void> {
    for (const name of names) this.names.add(name);
    return this.changed();
  }
  unplug(name: string): Promise<void> {
    if (!this.names.delete(name)) throw new Error(`"${name}" isn't plugged in`);
    return this.changed();
  }
  private async changed(): Promise<void> {
    this.world.music.me.page()?.devicesChanged();
    this.world.mixer.outputsChanged();
    await this.world.windows.tellDevices();
    await this.world.time.settle();
  }
}
/** Run in every page: its list of sound devices is this one, with the two entries Windows adds that repeat one, and it hears that it changed. */
export function pageHas(names: string[]): void {
  interface Devices {
    enumerateDevices: () => Promise<{ kind: string; deviceId: string; label: string }[]>;
    dispatchEvent: (event: unknown) => void;
  }
  const page = globalThis as unknown as { navigator: { mediaDevices: Devices }; Event: new (what: string) => unknown };
  const { mediaDevices } = page.navigator;
  const [first] = names;
  const again = first === undefined ? [] : [["default", `Default - ${first}`] as const, ["communications", `Communications - ${first}`] as const];
  const all = [...again, ...names.map((name) => [name, name] as const)];
  mediaDevices.enumerateDevices = () => Promise.resolve(all.map(([deviceId, label]) => ({ kind: "audiooutput", deviceId, label })));
  mediaDevices.dispatchEvent(new page.Event("devicechange"));
}
