/**
 * My lights in a scenario: a made-up Hue Bridge and a made-up Home Assistant, each on 127.0.0.1 in this process
 * (packages/core/src/hue/fake-bridge.ts, home-assistant/fake-home-assistant.ts). Neither is there until a story needs it.
 * In the stories about the lights themselves they are where a person has them, on a network at home (at-home.ts).
 */
import { expect } from "vitest";
import type { CoreDeps } from "../../../packages/core/src/app/core-deps.js";
import { createFakeHomeAssistant, type FakeHomeAssistant, type HaCert } from "../../../packages/core/src/home-assistant/testing.js";
import { createFakeHueBridge, type FakeHueBridge, type FakeHueCommand } from "../../../packages/core/src/hue/testing.js";
import { hexToXy } from "../../../packages/core/src/lights/index.js";
import { LIGHT_SWATCHES, type HueState, type HueTarget } from "../../../packages/protocol/src/index.js";
import { AtHome, browses } from "./at-home.js";
import { SITES_CERT } from "./sites-cert.js";
import type { World } from "./world.js";

/** Nothing listens there: a bridge is found by the address it has here, and nobody else is asked for one. */
const NOBODY = "http://127.0.0.1:1";
type Xy = { x: number; y: number };
/** Where mine are at home, when a story doesn't say. */
const MY_BRIDGE = "192.168.1.20";
const MY_HOME = "http://ha.local:8123";

export class LightsWorld {
  bridge: FakeHueBridge | null = null;
  home: FakeHomeAssistant | null = null;
  /** Every bridge of the story, by its name, and every Home Assistant by the address it is at. */
  readonly bridges = new Map<string, FakeHueBridge>();
  readonly homes = new Map<string, FakeHomeAssistant>();
  /** What Home Assistant's own certificate is, from the first time a story says so. */
  ownCertificate: HaCert | null = null;
  private read = 0;
  private net: AtHome | null = null;

  constructor(private readonly world: World) {}

  /** The network at home and the sites outside it: in the lights' own stories only. */
  get around(): AtHome {
    if (this.world.part !== "lights") throw new Error("Only a story about the lights has a network at home (run/at-home.ts)");
    return (this.net ??= new AtHome(this.world));
  }
  /** What ShowSteward has in place of the home network and Signify's finder. */
  async instead(): Promise<Partial<CoreDeps>> {
    if (this.world.part !== "lights") return { hue: { fake: NOBODY }, homeAssistant: { fake: NOBODY } };
    await this.around.begins();
    return this.around.instead;
  }
  /** ShowSteward is gone from one moment to the next: what it does as it closes reaches none of them. */
  async unheard(work: () => Promise<void>): Promise<void> {
    const away = [...new Set([this.bridge, this.home, ...this.bridges.values(), ...this.homes.values()])].flatMap((one) => (one && !one.down ? [one] : []));
    for (const one of away) one.down = true;
    await work();
    for (const one of away) one.down = false;
  }

  /** A new bridge, there from now on. `rooms`: with only those. */
  async aBridge(o: { name?: string; rooms?: readonly string[]; cert?: { id: string; cert: string; key: string } } = {}): Promise<FakeHueBridge> {
    const { time } = this.world;
    const bridge = createFakeHueBridge({ now: () => time.now(), ...(o.name ? { name: o.name } : {}), ...(o.rooms ? { rooms: o.rooms } : {}) });
    if (o.cert) bridge.useCertificate(o.cert);
    await bridge.serve();
    this.world.after(() => bridge.close());
    this.bridges.set(bridge.name, bridge);
    return bridge;
  }
  /** Paired, its lists read, and the note about light effects read. `rooms`: a new bridge, with only those. */
  async pairs(rooms?: readonly string[]): Promise<void> {
    const { time } = this.world;
    const client = await this.world.client();
    const atHome = this.world.part === "lights";
    const bridge = atHome && this.bridge && !rooms ? this.bridge : await this.aBridge({ ...(rooms ? { rooms } : {}) });
    let address = bridge.address;
    if (atHome) {
      address = (await client.request("hue.get", {})).bridge?.address ?? MY_BRIDGE;
      this.around.puts(address, portOf(bridge.address));
    }
    this.bridge = bridge;
    await time.during(client.request("hue.adult", {}));
    const { finding } = await time.during(client.request("hue.find", { address }));
    if (finding.problem) throw new Error(`My bridge isn't found: ${finding.problem}`);
    bridge.pressButton();
    await time.during(client.request("hue.pair", { bridges: [bridge.id] }));
    await time.sees(async () => {
      const { health, lists } = await client.request("hue.get", {});
      expect({ health, lists: lists !== null }).toEqual({ health: "connected", lists: true });
    });
    if (!this.world.story.includes('I haven\'t read "About light effects"')) await time.during(client.request("hue.noteSeen", {}));
    this.looksAt();
  }
  hue(): Promise<HueState> {
    return this.world.client().then((client) => client.request("hue.get", {}));
  }
  /** Whatever the bridge was sent before this is no news. */
  looksAt(): void {
    this.read = this.bridge?.commands().length ?? 0;
  }

  async aHome(o: { version?: string; name?: string; certificate?: HaCert } = {}): Promise<FakeHomeAssistant> {
    const { time } = this.world;
    const home = createFakeHomeAssistant({ now: () => time.now(), ...o });
    await home.serve();
    this.world.after(() => home.close());
    return home;
  }
  /** The one at this address at home: there from the first time a story speaks of it. */
  async homeAt(address: string, o: { version?: string; name?: string; certificate?: HaCert } = {}): Promise<FakeHomeAssistant> {
    const has = this.homes.get(address);
    if (has) return has;
    // Over https it has a certificate this computer trusts, but where a story gives it one of its own.
    const home = await this.aHome({ ...o, ...(address.startsWith("https:") ? { certificate: o.certificate ?? this.ownCertificate ?? SITES_CERT } : {}) });
    this.isAt(address, home, home.url);
    return home;
  }
  isAt(address: string, home: FakeHomeAssistant, url: string): void {
    this.homes.set(address, home);
    this.around.puts(address, portOf(url));
  }
  /** Where mine is: the one my rules use, or the one a story names. */
  async myHomeAt(): Promise<string> {
    const { address } = await (await this.world.client()).request("homeAssistant.get", {});
    const said = this.world.story.join("\n");
    // One with a certificate of its own is there over https.
    const usual = /own certificate|Its certificate has changed/.test(said) ? MY_HOME.replace("http:", "https:") : MY_HOME;
    return address ?? /my Home Assistant's address is "(.+?)"/.exec(said)?.[1] ?? [...this.homes.keys()][0] ?? usual;
  }
  /** I signed in on its own page in my browser, which brought me back. */
  async signsIn(name = "Sam"): Promise<void> {
    const { time } = this.world;
    const client = await this.world.client();
    const atHome = this.world.part === "lights";
    const address = atHome ? await this.myHomeAt() : null;
    const home = address === null ? await this.aHome() : await this.homeAt(address);
    home.user = name;
    this.home = home;
    if (address !== null && home.fingerprint !== null) {
      const { ok, reason } = await time.during(client.request("homeAssistant.trust", { address, fingerprint: home.fingerprint }));
      if (!ok) throw new Error(`Home Assistant's own certificate isn't trusted: ${reason}`);
    }
    const { url, reason } = await time.during(client.request("homeAssistant.signIn", { address: address ?? home.url }));
    if (!url) throw new Error(`Home Assistant isn't signed in to: ${reason}`);
    await this.browser(url);
    await time.sees(async () => expect((await client.request("homeAssistant.get", {})).health).toBe("connected"));
    this.called = home.calls().length;
  }
  /** What my browser said last. */
  browserSays = "";
  /** I sign in on the page at this address, and my browser goes where that sends it. */
  async browser(address: string): Promise<void> {
    const { time } = this.world;
    const { location, says } = await time.during(browses(address));
    // Where it is sent may have closed by then.
    const closed = (err: Error): { says: string } => {
      if ((err as NodeJS.ErrnoException).code !== "ECONNREFUSED") throw err;
      return { says: "This site can't be reached" };
    };
    this.browserSays = location === null ? says : (await time.during(browses(location).catch(closed))).says;
  }
  /** How many of its actions the story has seen. */
  private called = 0;
  /** What Home Assistant was asked to do since the last look. */
  async calls(): Promise<ReturnType<FakeHomeAssistant["calls"]>> {
    await this.world.time.settle();
    const all = this.home?.calls() ?? [];
    const since = all.slice(this.called);
    this.called = all.length;
    return since;
  }
  /** What the bridge was sent since the last look, just as it came. */
  async commands(): Promise<FakeHueCommand[]> {
    // A step's change waits its turn, a second at most.
    await this.world.time.advance(1_500);
    const all = this.bridge?.commands().slice(this.read) ?? [];
    this.read += all.length;
    return all;
  }

  /** What a step is set to when a room is chosen in it: one of my bridge's, or one that was on a bridge I had before. */
  async room(name: string): Promise<HueTarget> {
    const { lists } = await (await this.world.client()).request("hue.get", {});
    const found = lists?.rooms.find((room) => room.name === name);
    return { kind: "room", id: found?.id ?? `old-${name.toLowerCase().replaceAll(" ", "-")}`, name };
  }
  /** The name of what a command is for: a room, a zone, a light, or the room a scene is in. */
  async named(path: string): Promise<string> {
    const [type, id] = path.split("/");
    const { lists } = await this.hue();
    const rooms = [...(lists?.rooms ?? []), ...(lists?.zones ?? [])];
    if (type === "scene") return rooms.find(({ id: room }) => room === lists?.scenes.find((scene) => scene.id === id)?.group)?.name ?? path;
    return (type === "grouped_light" ? rooms.find((room) => room.groupedLight === id)?.name : lists?.lights.find((light) => light.id === id)?.name) ?? path;
  }

  /** What the bridge was sent since the last look, each as the words scenarios have for it. */
  async sent(): Promise<Record<string, string>[]> {
    return Promise.all((await this.commands()).map(async ({ path, body }) => ({ Lights: await this.named(path), ...whatItSays(body) })));
  }
}
export const portOf = (address: string): number => Number(address.split(":").at(-1));

/** How fast it goes there isn't told: it is no colour, brightness or on. */
function whatItSays({ on, dimming, color, dynamics: _fast, ...rest }: FakeHueCommand["body"]): Record<string, string> {
  return {
    ...(on === undefined ? {} : { On: (on as { on: boolean }).on ? "on" : "off" }),
    ...(dimming === undefined ? {} : { Brightness: `${Math.round((dimming as { brightness: number }).brightness)}%` }),
    ...(color === undefined ? {} : { Colour: colourOf((color as { xy: Xy }).xy) }),
    ...Object.fromEntries(Object.entries(rest).map(([what, is]) => [what, JSON.stringify(is)])),
  };
}
export const colourOf = ({ x, y }: Xy): string =>
  LIGHT_SWATCHES.find(({ colour }) => {
    const its = hexToXy(colour);
    return Math.abs(its.x - x) < 0.002 && Math.abs(its.y - y) < 0.002;
  })?.name.toLowerCase() ?? `x ${x}, y ${y}`;
