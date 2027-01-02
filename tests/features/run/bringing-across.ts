/** What I bring across from another app: read, looked through, brought in with a choice for each, and taken out again, as its pages do. */
import type { ImportClash, ImportSource, SettingsImportPlaces, SettingsImportPreview } from "../../../packages/protocol/src/index.js";
import { restoringOf } from "./restoring.js";
import { v1Of } from "./v1-world.js";
import type { Client, World } from "./world.js";

export interface Choice {
  name: string;
  choice: string;
}
type Choices = { key: string; choice: ImportClash["start"]; newName?: string }[];
const LEFT_OUT = /^Leave (it|them) out$/;
const CLASH = new Map<string, ImportClash["start"]>([
  ["Keep both", "keep-both"],
  ["Replace mine", "theirs"],
  ["Use Firebot's", "theirs"],
  ["Leave it out", "skip"],
]);
/** What a story calls each alert, and what the page does. */
const ALERTS: Record<string, string> = {
  "Gift alert": "Gifted sub",
  "Raid alert": "Incoming raid",
  "Sub alert": "Sub",
  "Cheer alert": "Cheer",
  "Follow alert": "Follow",
};

/** What of V1's is read, and from where, if not all of it from where V1 is. */
interface OfV1 {
  folder?: string;
  parts: { commands: boolean; alerts: boolean; messages: boolean; places: boolean };
}
const ALL_OF_V1: OfV1 = { parts: { commands: true, alerts: true, messages: true, places: true } };
const PLACES = "Where V1's pages were";

export class BringingAcross {
  /** What was read last. */
  read: SettingsImportPreview | null = null;
  /** Where V1's pages were in OBS, as it was read last. */
  private places: SettingsImportPlaces | null = null;
  /** What there was that had not been there before, by the app it came from. */
  private readonly came = new Map<ImportSource, string[]>();
  /** One that has been let half way, and hasn't ended. */
  private goingOn: Promise<void> | null = null;
  constructor(private readonly world: World) {}

  /** What was read last, or an error that says nothing was. */
  get check(): SettingsImportPreview {
    if (!this.read) throw new Error("Nothing has been read yet");
    return this.read;
  }
  row(name: string): Pick<SettingsImportPreview["rows"][number], "status" | "why"> {
    const found = this.read?.rows.find((row) => row.name === name);
    if (found) return found;
    // Or a scene that V1 had a page in.
    const set = this.places?.groups.find(({ scenes }) => scenes.some((scene) => scene.name === name));
    if (set) return { status: set.notes.length > 0 ? "changed" : "same", why: set.notes.join(" ") };
    throw new Error(`"${name}" isn't on the list. There are: ${this.check.rows.map((row) => row.name).join(" · ") || "none"}`);
  }

  /** "Read them", with all that Firebot has ticked but the roles, if I leave those out. What needs it open is only read with it open. */
  async reads(
    source: ImportSource,
    { roles = true, file }: { roles?: boolean; file?: { setupFile: string | null; quotesFile: string | null } } = {},
  ): Promise<void> {
    const { world } = this;
    await restoringOf(world).begins();
    if (source === "v1") return this.readsV1();
    const { firebot } = world;
    const setupFile = file ? file.setupFile : await firebot.makesASetupFile();
    this.read = await world.puts((client) =>
      client.request("settingsImport.read", {
        source,
        setupFile,
        quotes: file?.quotesFile ? "csv" : !file && firebot.isOpen && firebot.quotes.length > 0 ? "firebot" : "none",
        quotesFile: file?.quotesFile ?? null,
        points: !file && firebot.isOpen && firebot.points.size > 0,
        roles,
      }),
    );
  }

  /** All of it, unless said otherwise. */
  async readsV1({ folder, parts }: OfV1 = ALL_OF_V1): Promise<void> {
    await v1Of(this.world).isHere();
    this.read = await this.world.puts((client) => client.request("settingsImport.read", { source: "v1", file: null, ...(folder ? { folder } : {}), parts }));
  }
  /** Where V1's pages are in OBS now. */
  async readsPlaces(): Promise<SettingsImportPlaces> {
    this.places = await this.world.time.during((await this.world.client()).request("settingsImport.places", {}));
    return this.places;
  }
  /** V1 as its last page has it: the theme as it is named and copied from the start, and every scene but those I leave out, or none until later. */
  private async bringsV1(rows: readonly Choice[], of: OfV1): Promise<void> {
    const { world } = this;
    await restoringOf(world).begins();
    await this.readsV1(of);
    const { v1, session, problems } = this.check;
    if (problems.length > 0) throw new Error(`It isn't read: ${problems.map(({ part, code }) => `${part} ${code}`).join(" · ")}`);
    const { read, connected, groups } = await this.readsPlaces();
    const scenes = groups.flatMap((group) => group.scenes);
    const later = !of.parts.places || !connected || rows.some(({ name, choice }) => name === PLACES && choice === "Do it later");
    const leftOut = rows
      .filter(({ name }) => name !== PLACES)
      .map(({ name, choice }) => {
        const scene = scenes.find((one) => one.name === name);
        if (!scene || !LEFT_OUT.test(choice)) throw new Error(`"${name}" is no scene that V1 was in, or "${choice}" is nothing to do with one`);
        return scene;
      });
    const places = later ? null : { read, scenes: scenes.filter((scene) => !leftOut.includes(scene)).map(({ uuid }) => uuid) };
    const theme = { themeName: v1?.theme?.name ?? "Intermission", themeFrom: v1?.theme?.from ?? ("marquee" as const), places };
    await world.does((client) =>
      client.request("settingsImport.apply", { session, choices: [], alerts: [], from: world.isNew ? "wizard" : "studio", v1: theme }),
    );
    if (world.answered.length > 0) throw new Error(`It didn't come across: ${world.answered.join(" ")}`);
  }

  /** Everything here that could have come from another app, in words. */
  private async mine(): Promise<string[]> {
    const { world } = this;
    const client = await world.client();
    const [{ roles }, { quotes }, { themes }, { layouts }, { animations }] = await Promise.all([
      client.request("regulars.get", {}),
      client.request("quotes.list", { find: "", order: "number", limit: 20_000 }),
      client.request("overlayThemes.list", {}),
      client.request("overlayLayouts.get", {}),
      client.request("animations.list", {}),
    ]);
    const named = (what: string, all: readonly { name: string }[]): string[] => all.map(({ name }) => `${what} ${name}`);
    return [
      ...named("command", await world.commands.all()),
      ...named("counter", await world.counters.all()),
      ...named("timed message", await world.timers.all()),
      ...quotes.map(({ text }) => `quote ${text}`),
      ...[...named("role", roles), ...named("theme", themes), ...named("layout", layouts), ...named("animation", animations)],
    ];
  }
  /** What came from it, and what of that is here now. */
  async cameFrom(source: ImportSource): Promise<{ came: string[]; left: string[] }> {
    if (this.goingOn) await this.goesOn();
    await this.world.time.settle();
    const came = this.came.get(source) ?? [];
    const now = await this.mine();
    return { came, left: came.filter((one) => now.includes(one)) };
  }

  /** Reads it, chooses for each name, and presses "Bring it all across" so many times at once. */
  async brings(source: ImportSource, rows: readonly Choice[] = [], times = 1, ofV1 = ALL_OF_V1): Promise<void> {
    const before = new Set(await this.mine());
    await (source === "v1" ? this.bringsV1(rows, ofV1) : this.bringsFirebot(rows, times));
    if (!this.goingOn)
      this.came.set(
        source,
        (await this.mine()).filter((one) => !before.has(one)),
      );
  }
  private async bringsFirebot(rows: readonly Choice[], times: number): Promise<void> {
    const { world } = this;
    const source = "firebot";
    const [leftOut, choices] = [rows.filter((row) => row.name === "Roles"), rows.filter((row) => row.name !== "Roles")];
    for (const { choice } of leftOut) if (!LEFT_OUT.test(choice)) throw new Error(`Roles are only left out, and never "${choice}"`);
    await this.reads(source, { roles: leftOut.length === 0 });
    if (this.check.problems.length > 0) throw new Error(`It isn't read: ${this.check.problems.map(({ part, code }) => `${part} ${code}`).join(" · ")}`);
    const params = {
      session: this.check.session,
      choices: this.choicesOf(choices),
      alerts: this.alertsOf(choices),
      from: world.isNew ? "wizard" : "studio",
    } as const;
    const apply = (client: Client) => Promise.all(Array.from({ length: times }, () => client.request("settingsImport.apply", params)));
    // What comes in between is there from the next sentence on: the copy taken first is being made, or nothing but the note of it is saved.
    const holds = /before it is done$/.test(world.next) ? /pre-import/ : /before all of it is saved$/.test(world.next) ? /settings-import\.json$/ : null;
    return holds ? this.holds(holds, apply) : world.does(apply);
  }
  /** This is done, and what comes next in the story comes in between: while a file of this name is being saved. */
  async holds(file: RegExp, action: (client: Client) => Promise<unknown>): Promise<void> {
    const { world } = this;
    const { is } = (await world.disk()).waitsAt(file);
    this.goingOn = world.does(action);
    const over = this.goingOn.then(() => {
      throw new Error("It was over before anything could come in between: what it is held at was never saved");
    });
    await world.time.during(Promise.race([is, over]));
    over.catch(() => undefined);
    // Nobody does the next thing in the same moment.
    await world.time.advance(1_000);
  }
  /** What was let half way goes on to its end. */
  async goesOn(): Promise<void> {
    const { goingOn } = this;
    if (!goingOn) throw new Error("Nothing waits half way");
    this.goingOn = null;
    (await this.world.disk()).goesOn();
    await goingOn;
  }

  private choicesOf(rows: readonly Choice[]): Choices {
    const { clashes } = this.check;
    const chosen: Choices = [];
    for (const { name, choice } of rows) {
      if (Object.hasOwn(ALERTS, name)) continue;
      const [, words = choice, newName] = /^(Keep both), as (.+)$/.exec(choice) ?? [];
      const is = CLASH.get(words);
      if (!is) throw new Error(`For a name there is ${[...CLASH.keys()].join(" · ")}, and never "${choice}"`);
      // One press for all of them leaves ShowSteward's own as they are.
      const of =
        name === "For all of them"
          ? clashes.filter((clash) => !clash.builtIn)
          : clashes.filter((clash) => clash.name === (name === "Quotes" ? "Quote book" : name));
      if (of.length === 0) throw new Error(`"${name}" isn't asked about. There are: ${clashes.map((clash) => clash.name).join(" · ") || "none"}`);
      for (const { key } of of) chosen.push({ key, choice: is, ...(newName ? { newName } : {}) });
    }
    return chosen;
  }
  private alertsOf(rows: readonly Choice[]): { key: string; enabled: boolean }[] {
    return rows.flatMap(({ name, choice }) => {
      if (!Object.hasOwn(ALERTS, name)) return [];
      const found = this.check.alerts.find((alert) => alert.theirs === ALERTS[name]);
      if (!found || !["on", "off"].includes(choice)) throw new Error(`"${name}" isn't switched "${choice}": it is there and on or off`);
      return [{ key: found.key, enabled: choice === "on" }];
    });
  }

  async takesOut(): Promise<void> {
    const { time } = this.world;
    const undo = (client: Client) => client.request("settingsImport.undo", {});
    // While something is held half way, an answer that waits for it would never come.
    const disk = await this.world.disk();
    const inTime = () =>
      new Promise<never>((_, no) => {
        time.schedule(() => {
          disk.goesOn();
          no(new Error("ShowSteward hasn't answered in ten seconds"));
        }, 10_000);
      });
    await this.world.does((client) => (this.goingOn ? Promise.race([undo(client), inTime()]) : undo(client)));
  }
}

const all = new WeakMap<World, BringingAcross>();
/** Of this story. */
export function bringingOf(world: World): BringingAcross {
  const has = all.get(world) ?? new BringingAcross(world);
  all.set(world, has);
  return has;
}
