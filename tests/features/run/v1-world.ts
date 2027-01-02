/**
 * A made-up Intermission V1, the app before this one: its settings file, its program with tiny videos of its own, and its pages in OBS.
 * All of it is on the story's own disk and in its own OBS: the V1 of whoever runs this is never looked at.
 */
import { madeUpV1Videos, makeAsar } from "../../../packages/core/src/settings-import/fixtures.js";
import { V1_COMMAND_VIDEOS } from "../../../packages/core/src/settings-import/v1-program.js";
import type { V1Page } from "../../../packages/protocol/src/index.js";
import type { World } from "./world.js";

export const V1_SETTINGS = "C:\\Users\\streamer\\AppData\\Roaming\\Intermission\\config.json";
export const V1_PROGRAM = "C:\\Users\\streamer\\AppData\\Local\\Programs\\Intermission";
const AN_EMPTY_FOLDER = "D:\\Not V1";

/** What V1's 20 commands are called, and what each one's video is called here. */
export const V1_VIDEOS: ReadonlyMap<string, string> = new Map(V1_COMMAND_VIDEOS.map(({ name, label }) => [`!${name}`, `${label} (V1)`]));

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** Where a page of V1's sat in a scene, as a story says it. Its events and its commands were pages as big as the screen, with nothing on them but what plays. */
const WHERE: Record<string, { page: V1Page; box: Box }> = {
  "events at the top": { page: "events", box: { x: 0, y: 0, width: 1920, height: 540 } },
  "commands along the bottom": { page: "commands", box: { x: 0, y: 0, width: 1920, height: 1080 } },
  "chat on the left": { page: "chat", box: { x: 20, y: 300, width: 400, height: 700 } },
  "chat on the right": { page: "chat", box: { x: 1500, y: 300, width: 400, height: 700 } },
  "music along the bottom": { page: "music", box: { x: 560, y: 940, width: 800, height: 120 } },
  "music at the top": { page: "music", box: { x: 560, y: 20, width: 800, height: 120 } },
};
export interface V1Scene {
  scene: string;
  places: string;
  note?: string;
}
/** Four scenes with eleven of its pages between them: what a story has that only says how many. */
const FOUR: V1Scene[] = [
  { scene: "Gameplay", places: "events at the top, commands along the bottom, chat on the left" },
  { scene: "Gameplay 2", places: "events at the top, commands along the bottom, chat on the left" },
  { scene: "Be right back", places: "chat on the right, music along the bottom" },
  { scene: "Ending", places: "commands along the bottom, chat on the right, music at the top" },
];
const NAMES: Record<V1Page, string> = { events: "V1 Events", commands: "V1 Commands", chat: "V1 Chat", music: "V1 Music" };
const WEBCAM = "My webcam";

export class V1World {
  /** Its settings file, as V1 wrote it. */
  readonly settings = {
    channel: "mychannel",
    clientId: "v1-app-id",
    clientSecret: "v1-app-secret",
    token: { access_token: "v1-sign-in", refresh_token: "v1-sign-in-again" } as unknown,
    playSound: true,
    commands: {
      ...{ enabled: true, who: "everyone", cooldown: 15, userCooldown: 60, off: [] as string[] },
      ...{ reminder: true, reminderText: "type !commands for a list of commands", reminderMinutes: 15 },
    },
    kofiAnnounce: { enabled: true, minutes: 25, text: "Support me on Ko-fi", liveOnly: true, minChats: 5 },
    kofi: { token: "v1-kofi" },
    epidemic: { mcpKey: "v1-epidemic" },
  };
  /** Whether each of the two is on this PC. */
  has = { settings: true, program: true };
  /** Where its pages sat, by the scene. */
  readonly places = new Map<string, Partial<Record<V1Page, Box>>>();
  constructor(private readonly world: World) {}

  /** What ShowSteward starts with: where V1 would be on this story's disk. */
  async instead(): Promise<{ v1ConfigFile?: string; v1ProgramDir?: string }> {
    if (!this.world.story.some((said) => said.includes("V1"))) return {};
    const disk = await this.world.disk();
    return { v1ConfigFile: disk.real(V1_SETTINGS), v1ProgramDir: disk.real(V1_PROGRAM) };
  }
  /** It is on this PC as it is now. */
  async isHere(): Promise<void> {
    const disk = await this.world.disk();
    if (this.has.settings) await disk.write(V1_SETTINGS, JSON.stringify(this.settings));
    if (this.has.program) await disk.write(`${V1_PROGRAM}\\resources\\app.asar`, makeAsar(madeUpV1Videos()));
  }
  /** Somebody who ran V1 from a folder of its own: the videos are loose in it. */
  async runsFrom(folder: string): Promise<void> {
    const disk = await this.world.disk();
    await disk.write(`${folder}\\start.bat`, "node server.js");
    for (const [file, video] of Object.entries(madeUpV1Videos())) await disk.write(`${folder}\\${file.replaceAll("/", "\\")}`, video);
  }
  /** A folder with nothing of V1's in it. */
  async elsewhere(): Promise<string> {
    return (await this.world.disk()).folder(AN_EMPTY_FOLDER);
  }

  /** Its pages are in these scenes of my OBS, which has no others. */
  async isIn(scenes: readonly V1Scene[] = FOUR): Promise<void> {
    const { obs } = this.world;
    if (obs.it.running) await obs.closes();
    const uuid = (name: string): string => `v1-${name.toLowerCase().replace(/\W+/g, "-")}`;
    const input = (name: string, kind: string, settings: Record<string, unknown>): void => {
      if (obs.it.inputs.some((one) => one.name === name)) return;
      obs.it.inputs.push({ name, uuid: uuid(name), kind, muted: false, active: true, settings });
    };
    await obs.scenes(scenes.map(({ scene }) => ({ scene, sources: [] })));
    await obs.closes();
    for (const { scene, places, note = "" } of scenes) {
      const { items } = obs.scene(scene);
      const put = (name: string, { x, y, width, height }: Box): void => {
        const page = { boundsType: "OBS_BOUNDS_STRETCH", boundsWidth: width, boundsHeight: height, positionX: x, positionY: y, alignment: 5, rotation: 0 };
        items.push({ sceneItemId: items.length + 1, sourceName: name, sourceUuid: uuid(name), enabled: true, transform: page });
      };
      const boxes: Partial<Record<V1Page, Box>> = {};
      for (const place of places.split(", ")) {
        const { page, box } = WHERE[place] ?? {};
        if (!page || !box) throw new Error(`A page of V1's is ${Object.keys(WHERE).join(" · ")}, and never "${place}"`);
        input(NAMES[page], "browser_source", { url: `http://127.0.0.1:4777/${page}`, width: 1920, height: 1080 });
        put(NAMES[page], box);
        boxes[page] = box;
      }
      this.places.set(scene, boxes);
      if (note === "chat sits under my webcam") {
        input(WEBCAM, "dshow_input", {});
        put(WEBCAM, boxes.chat!);
      } else if (note === "the commands page isn't there") {
        if (boxes.commands) throw new Error(`"${scene}" has the commands page`);
      } else if (note !== "") throw new Error(`Say what it is that "${note}"`);
    }
    await obs.opens();
  }
  /** Each of its pages in OBS now, and whether it shows. */
  sources(): { scene: string; source: string; shows: boolean }[] {
    const names = Object.values(NAMES);
    return this.world.obs.it.scenes.flatMap(({ name, items }) =>
      items.filter(({ sourceName }) => names.includes(sourceName)).map(({ sourceName, enabled }) => ({ scene: name, source: sourceName, shows: enabled })),
    );
  }
}

const all = new WeakMap<World, V1World>();
/** Of this story. */
export function v1Of(world: World): V1World {
  const has = all.get(world) ?? new V1World(world);
  all.set(world, has);
  return has;
}
