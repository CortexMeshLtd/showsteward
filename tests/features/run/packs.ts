/** Files that hold commands to share: made by ShowSteward, or by hand as nobody's ShowSteward would. */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { mp3, mp4, png } from "../../../packages/core/src/assets/fixtures.js";
import { bufferSource } from "../../../packages/core/src/assets/index.js";
import { animationEntry, measure, mediaEntry, writePackage } from "../../../packages/core/src/animation-packages/index.js";
import { COMMAND_PACK_SHAPE, openCommandPack } from "../../../packages/core/src/command-pack-files/format.js";
import { newAnimationStep } from "../../../packages/core/src/rules-ipc/animation-use.js";
import {
  COMMAND_PACK_FORMAT,
  COMMAND_PACK_VERSION,
  parseAnimationDocument,
  type ActionNode,
  type AssetFormat,
  type AssetKind,
  type CommandPackManifest,
  type PackageMedia,
} from "../../../packages/protocol/src/index.js";
import { whole } from "./rules-world.js";

/** One command in a pack that does this, and is for everyone with no wait. */
export const packed = (name: string, steps: ActionNode[]): CommandPackManifest["commands"][number] => ({
  name: name.replace(/^!/, ""),
  aliases: [],
  permission: "everyone",
  cooldownSeconds: 0,
  userCooldownSeconds: 0,
  modsSkipCooldown: true,
  liveOnly: false,
  enabled: true,
  steps: steps.map(whole),
});
/** Files of their own that whoever made the pack has: each a real one of its kind, and no two the same. */
const FILES: Record<string, { kind: AssetKind; format: AssetFormat; make: (nth: number, minutes: number) => Buffer; layer: object }> = {
  mp4: {
    kind: "video",
    format: "mp4",
    make: (nth, minutes) => mp4({ width: 1_280, height: 720 + nth, ms: minutes * 60_000 }),
    layer: { type: "video", x: 0, y: 0, width: 640, height: 360 },
  },
  mp3: { kind: "sound", format: "mp3", make: (nth) => mp3(40 + nth), layer: { type: "sound" } },
  png: { kind: "image", format: "png", make: (nth) => png(64, 64, { seed: nth }), layer: { type: "image", x: 0, y: 0, width: 64, height: 64 } },
};
export interface InPack {
  animations: { id: string; name: string; text: string }[];
  media: { item: PackageMedia; content: Buffer; layer: object }[];
}
export const animationPlayed = (id: string): ActionNode => newAnimationStep(id, "command");
/** An animation that shows and plays all of these files: "party.mp4, 10 minutes", in the order they come in. */
export function animationWith(name: string, files: readonly string[]): InPack {
  const media = files.map((said, i) => {
    const [file = "", long] = said.split(", ");
    const it = FILES[file.split(".").pop()!];
    if (!it) throw new Error(`Say what a "${file}" is, in run/packs.ts`);
    const content = it.make(i, Number.parseInt(long ?? "1"));
    const sha256 = createHash("sha256").update(content).digest("hex");
    const ref = `${sha256.slice(0, 32)}.${it.format}`;
    const item = { sha256, ref, name: file, kind: it.kind, format: it.format, bytes: content.length, builtIn: false, licence: null };
    return { item, content, layer: { id: `layer-${i}`, name: file, asset: ref, ...it.layer } };
  });
  const id = name.toLowerCase().replace(/\W+/g, "-");
  const document = parseAnimationDocument({
    ...{ format: "showsteward-animation", version: 1, id, name },
    ...{ stage: { width: 1920, height: 1080 }, durationMs: 4_000 },
    layers: media.map(({ layer }) => layer),
  });
  if (!document.ok) throw new Error(`The animation of the pack is wrong: ${document.error}`);
  return { animations: [{ id, name, text: JSON.stringify(document.value) }], media };
}

/** The bytes of a pack with these in it. `change`: something no ShowSteward of today writes. */
export async function packOf(
  commands: CommandPackManifest["commands"],
  change: Record<string, unknown> = {},
  { animations, media }: InPack = { animations: [], media: [] },
): Promise<Buffer> {
  const list = {
    format: COMMAND_PACK_FORMAT,
    version: COMMAND_PACK_VERSION,
    name: "Friday games",
    madeBy: "",
    note: "",
    commands,
    animations: animations.map(({ id, name, text }) => ({ ref: id, name, bytes: Buffer.byteLength(text) })),
    media: media.map(({ item }) => item),
    fonts: [],
  };
  const parts: Buffer[] = [];
  const write = (chunk: Uint8Array): Promise<void> => Promise.resolve(void parts.push(Buffer.from(chunk)));
  const files = media.map(async ({ item, content }) => {
    const chunks = () => Readable.from([content]) as AsyncIterable<Buffer>;
    return { name: mediaEntry(item.sha256), ...(await measure(chunks())), chunks };
  });
  const entries = [
    { name: "pack.json", text: JSON.stringify({ ...list, ...change }) },
    ...animations.map(({ text }, i) => ({ name: animationEntry(i + 1), text })),
    ...(await Promise.all(files)),
  ];
  await writePackage({ write }, entries, COMMAND_PACK_SHAPE);
  return Buffer.concat(parts);
}
/** What a pack file says is in it. */
export async function inThePack(file: string): Promise<CommandPackManifest> {
  const opened = await openCommandPack(bufferSource(await readFile(file)), { hasAction: () => true });
  if (!opened.ok) throw new Error(`${file} can't be opened: ${opened.reason}`);
  return opened.value.manifest;
}
