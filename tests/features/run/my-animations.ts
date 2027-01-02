/**
 * An animation of mine, by the words a story has for what it is like. Each is one in HTML, or a video, as its page makes it: what the
 * story doesn't say is as it is in one of ShowSteward's own examples.
 */
import { withBuiltInSound } from "../../../apps/desktop/src/renderer/animations/copy-animation.js";
import { EXAMPLES } from "../../../apps/desktop/src/renderer/animations/examples.js";
import { boxFor, placeOf, PLACE_SIZES, PLACES, shapeOf, type VideoPlace } from "../../../apps/desktop/src/renderer/animations/video-format.js";
import {
  animationFilesAndFonts,
  animationFonts,
  animationKindOf,
  animationSounds,
  animationWords,
  BASE_FOLDER,
  BUILT_IN_SOUNDS,
  OVERLAY_THEMES,
  parseAnimationDocument,
  writeEffect,
  writeSound,
  writeVideo,
  type AnimationDocument,
  type AnimationDocumentInput,
  type AnimationEntry,
  type Asset,
  type EffectKind,
} from "../../../packages/protocol/src/index.js";
import { isOn, listed, onOff } from "./fields.js";
import { fileCalled, sizeOf } from "./my-files.js";
import type { Under } from "./steps.js";
import type { World } from "./world.js";

const STAGE = { width: 1920, height: 1080 };
export const newId = (name: string): string => name.toLowerCase().replace(/\W+/g, "-").replace(/^-|-$/g, "") || "animation";

export function checked(document: AnimationDocumentInput): AnimationDocument {
  const read = parseAnimationDocument(document);
  if (!read.ok) throw new Error(`The animation of the story is wrong: ${read.error}`);
  return read.value;
}
/** One that shows these words, and whatever files. */
export function htmlAnimation(
  name: string,
  words: string,
  more: { files?: readonly Asset[]; html?: string; css?: string; id?: string } = {},
): AnimationDocument {
  const { files = [], html = "", css = "", id = newId(name) } = more;
  const shown = files.map(({ kind, id: asset }) =>
    kind === "sound" ? writeSound({ asset }) : kind === "video" ? writeVideo(asset) : kind === "font" ? "" : `<img src="${asset}" alt="">`,
  );
  const fonts = files.filter(({ kind }) => kind === "font");
  const family = (font: Asset): string => font.name.replace(/\.\w+$/, "");
  const faces = fonts.map((font) => `@font-face { font-family: "${family(font)}"; src: url("${font.id}"); }`);
  return checked({
    ...{ format: "showsteward-animation", version: 3, id, name, kind: "html", stage: STAGE },
    ...{ durationMs: 4_000, leavesAt: 3_500, samples: { user: "mossy_owl" } },
    html: [`<p class="words" data-line="main">${words}</p>`, ...shown, html].filter(Boolean).join("\n"),
    css: [...faces, `.words { font-size: 130px;${fonts[0] ? ` font-family: "${family(fonts[0])}";` : ""} }`, css].filter(Boolean).join("\n"),
  });
}
const videoAnimation = (name: string, video: Asset, stage = STAGE): AnimationDocument =>
  checked({
    ...{ format: "showsteward-animation", version: 3, id: newId(name), name, kind: "video", stage },
    ...{ durationMs: Math.min(60_000, Math.max(1_000, video.durationMs ?? 4_000)), video: { asset: video.id } },
  });
/** The example of that name, as "New animation" makes it. */
export const exampleCalled = (name: string): AnimationDocument | undefined =>
  EXAMPLES.find((one) => one.name === name && !one.picture)?.make(newId(name), name, "");

/** What an animation of mine is, with where it is kept. */
export interface Mine {
  document: AnimationDocument;
  folder: string;
}
/** "Base animations", "Cosy": as the pages have it. */
export async function folderCalled(world: World, name: string): Promise<string> {
  if (name === "Base animations" || name === "Base") return BASE_FOLDER;
  const { themes } = await (await world.client()).request("overlayThemes.list", {});
  const found = [...OVERLAY_THEMES, ...themes].find((one) => one.name === name);
  if (!found) throw new Error(`There is no folder "${name}"`);
  return found.id;
}
export async function folderName(world: World, id: string): Promise<string> {
  if (id === BASE_FOLDER) return "Base animations";
  const { themes } = await (await world.client()).request("overlayThemes.list", {});
  return [...OVERLAY_THEMES, ...themes].find((one) => one.id === id)?.name ?? id;
}

const ms = (is: string): number => Math.round(Number.parseFloat(is) * 1_000);
const seconds = (of: number): string => `${of / 1_000} s`;
/** "40%", "50% ". */
const share = (is: string): number => Number.parseFloat(is) / 100;
/** "Pink card.png (1 MB)": the file, and how big it is. */
export const filesIn = (is: string): { name: string; size?: number }[] =>
  listed(is).map((one) => {
    const [, name = one, size] = /^(.*?)(?: \(([\d.]+ [KM]B)\))?$/.exec(one) ?? [];
    return size ? { name, size: sizeOf(size) } : { name };
  });
export const filesCalled = async (world: World, is: string): Promise<Asset[]> => {
  const files: Asset[] = [];
  for (const { name, ...like } of filesIn(is)) files.push(await fileCalled(world, name, like));
  return files;
};
const video = (document: AnimationDocument) => {
  if (document.kind !== "video") throw new Error(`"${document.name}" is no video`);
  return document;
};
const assets = async (world: World): Promise<Asset[]> => (await (await world.client()).request("assets.list", {})).assets;
/** Where its video is, by its own shape. */
async function placedAt(world: World, document: AnimationDocument): Promise<{ place: VideoPlace; size: number; shape: number }> {
  const { video: it, stage } = video(document);
  const shape = shapeOf((await assets(world)).find(({ id }) => id === it.asset));
  return { ...(placeOf(it.box, stage, shape) ?? { place: "whole", size: 1 }), shape };
}
const putAt = (document: AnimationDocument, place: VideoPlace, size: number, shape: number): AnimationDocument => {
  const it = video(document);
  return { ...it, video: { ...it.video, box: boxFor(place, size, it.stage, shape) } };
};

/** Each thing that can be said of one: what it says now, and the same animation with it. `is`: how the story has it. */
interface Part {
  get(world: World, entry: AnimationEntry, document: AnimationDocument, is: string): string | Promise<string>;
  set?(world: World, mine: Mine, is: string): Mine | Promise<Mine>;
}
const changes = (change: (document: AnimationDocument, is: string, world: World) => AnimationDocument | Promise<AnimationDocument>): Part["set"] => {
  return async (world, mine, is) => ({ ...mine, document: await change(mine.document, is, world) });
};
const parts = new Map<string, Part>();
/** Another part's, or a page's: what an animation's table can have. */
export function inAnAnimation(what: string, part: Part): void {
  if (parts.has(what)) throw new Error(`"${what}" of an animation has code twice`);
  parts.set(what, part);
}
const partCalled = (what: string): Part => {
  const found = parts.get(what);
  if (!found) throw new Error(`Say what "${what}" of an animation is, in run/my-animations.ts. There are: ${[...parts.keys()].join(" · ")}`);
  return found;
};

/** Its words are all it says: what shows and plays beside them stays. */
export const withWords = (document: AnimationDocument, words: string): AnimationDocument =>
  document.kind === "html"
    ? {
        ...document,
        html: document.html.replace(/(<(\w+)[^>]* data-line="main"[^>]*>)[^]*?(<\/\2>)/, (_all, open: string, _tag, close: string) => open + words + close),
      }
    : document;
export const wordsOf = (document: AnimationDocument): string => animationWords(document).lines.main ?? "";
inAnAnimation("Words", { get: (_world, _entry, document) => wordsOf(document), set: changes((document, is) => withWords(document, is)) });
inAnAnimation("Folder", {
  get: (world, { folder }) => folderName(world, folder),
  set: async (world, mine, is) => ({ ...mine, folder: await folderCalled(world, is) }),
});
/** One of ShowSteward's that I copied, or another of mine: all of it but its name. */
inAnAnimation("Copy of", {
  get: () => {
    throw new Error("An animation doesn't say what it was copied from");
  },
  set: changes(async ({ id, name }, is, world) => checked({ ...withBuiltInSound(await documentOf(world, is)), id, name })),
});
inAnAnimation("Made with", {
  get: (_world, _entry, document) => (animationKindOf(document) === "video" ? "Video" : "HTML"),
  set: changes(async (document, is, world) => (is === "Video" ? videoAnimation(document.name, await fileCalled(world, `${document.name}.mp4`)) : document)),
});
inAnAnimation("Made by", {
  get: (_world, { madeBy }) => madeBy ?? "",
  set: changes((document, madeBy) => ({ ...document, credit: { ...document.credit, madeBy } })),
});
inAnAnimation("Length", {
  get: (_world, _entry, { durationMs }) => seconds(durationMs),
  set: changes((document, is) => {
    const left = document.leavesAt === null ? null : document.durationMs - document.leavesAt;
    return { ...document, durationMs: ms(is), leavesAt: left === null ? null : ms(is) - left };
  }),
});
inAnAnimation("Comes in", { get: (_world, _entry, { comesInMs }) => seconds(comesInMs), set: changes((document, is) => ({ ...document, comesInMs: ms(is) })) });
inAnAnimation("Leaves", {
  get: (_world, _entry, { durationMs, leavesAt }) => (leavesAt === null ? "not set" : seconds(durationMs - leavesAt)),
  set: changes((document, is) => ({ ...document, leavesAt: is === "not set" ? null : document.durationMs - ms(is) })),
});
/** Its files by name, ShowSteward's own too. They have no order: what the story names comes as the story has it. */
export async function filesOf(world: World, document: AnimationDocument, is: string): Promise<string> {
  const all = await assets(world);
  const ours = new Set(animationFonts(document).flatMap((font) => (font.kind === "built-in" ? [font.id as string] : [])));
  const names = animationFilesAndFonts(document)
    .filter((id) => ![...ours].some((font) => id.startsWith(font)))
    .map((id) => all.find((one) => one.id === id)?.name ?? BUILT_IN_SOUNDS.find((sound) => sound.asset === id)?.name ?? id);
  const wanted = filesIn(is).map(({ name }) => name);
  return [...wanted.filter((name) => names.includes(name)), ...names.filter((name) => !wanted.includes(name))].join(", ");
}
inAnAnimation("Files", {
  get: (world, _entry, document, is) => filesOf(world, document, is),
  set: changes(async (document, is, world) => {
    const files = await filesCalled(world, is);
    if (document.kind === "video") return { ...document, video: { ...document.video, asset: files[0]!.id } };
    const made = htmlAnimation(document.name, wordsOf(document), { files });
    return { ...document, html: (made as typeof document).html, css: (made as typeof document).css };
  }),
});
inAnAnimation("Fonts of this computer", {
  get: (_world, _entry, document) =>
    animationFonts(document)
      .flatMap((font) => (font.kind === "system" ? [font.family] : []))
      .join(", "),
  set: changes((document, is) => (document.kind === "html" ? { ...document, css: `${document.css}\np { font-family: "${is}"; }` } : document)),
});
const withoutSound = (html: string): string => html.replace(/<ss-sound\b[^>]*><\/ss-sound>/g, "").trimEnd();
/** One of a story's is quieter than a new one would be, so that "as loud as before" can be told from "as loud as it goes". */
const QUIETER = 0.6;
const AS_LOUD = ", as loud as before";
/** "Party pop, 0.5 s in". */
inAnAnimation("Sound", {
  get: (_world, { sound }, document, is) => {
    const [first] = animationSounds(document);
    const at = first && "at" in first ? first.at : 0;
    return `${sound ?? "none"}${at > 0 ? `, ${seconds(at)} in` : ""}${is.endsWith(AS_LOUD) && first?.volume === QUIETER ? AS_LOUD : ""}`;
  },
  set: changes(async (document, is, world) => {
    const [, name = "", at] = /^(.*?)(?:, ([\d.]+ s) in)?$/.exec(is) ?? [];
    const { id: asset } = await fileCalled(world, name.replace(/, a file of my own$/, ""));
    const ours = BUILT_IN_SOUNDS.find((sound) => sound.asset === asset);
    const written = writeSound(ours ? { name: ours.id } : { asset }, at ? { at: ms(at), volume: QUIETER } : {});
    return document.kind === "html" ? { ...document, html: `${withoutSound(document.html)}\n${written}` } : document;
  }),
});
/** "Confetti, on line 8". */
inAnAnimation("Effects", {
  get: () => {
    throw new Error("Say what effects one has, in run/my-animations.ts");
  },
  set: changes((document, is) => {
    const [, kind = "", line = ""] = /^(\w+), on line (\d+)$/.exec(is) ?? [];
    if (document.kind !== "html" || !line) return document;
    const lines = document.html.trimEnd().split("\n");
    if (lines.length >= Number(line)) throw new Error(`Line ${line} of its HTML has something on it already`);
    while (lines.length < Number(line) - 1) lines.push("");
    return { ...document, html: [...lines, writeEffect(kind.toLowerCase() as EffectKind)].join("\n") };
  }),
});
/** All of the screen comes and goes, "4 times a second". */
inAnAnimation("Flashes", {
  get: () => {
    throw new Error("Its page says whether it flashes");
  },
  set: changes((document, is) => {
    const each = 1 / Number.parseInt(is, 10);
    const css = `@keyframes flash { 0%, 100% { opacity: 1 } 50% { opacity: 0 } }\n.flash { position: absolute; inset: 0; background: white; animation: flash ${each}s infinite; }`;
    return document.kind === "html" ? { ...document, html: `${document.html}\n<div class="flash"></div>`, css: `${document.css}\n${css}` } : document;
  }),
});
inAnAnimation("Where it shows", {
  get: async (world, _entry, document) => {
    const { place } = await placedAt(world, document);
    return PLACES.find((one) => one.place === place)!.label;
  },
  set: changes(async (document, is, world) => {
    const found = PLACES.find(({ label }) => label === is);
    if (!found) throw new Error(`A video can't show "${is}". It can: ${PLACES.map(({ label }) => label).join(" · ")}`);
    return putAt(document, found.place, PLACE_SIZES[found.place], (await placedAt(world, document)).shape);
  }),
});
inAnAnimation("Size", {
  get: async (world, _entry, document) => `${Math.round((await placedAt(world, document)).size * 100)}%`,
  set: changes(async (document, is, world) => {
    const { place, shape } = await placedAt(world, document);
    return putAt(document, place, share(is), shape);
  }),
});
inAnAnimation("Volume", {
  get: (_world, _entry, document) => `${Math.round(video(document).video.volume * 100)}%`,
  set: changes((document, is) => {
    const it = video(document);
    return { ...it, video: { ...it.video, volume: share(is) } };
  }),
});
inAnAnimation("Show who set it off", {
  get: (_world, _entry, document) => onOff(video(document).nameTag),
  set: changes((document, is) => ({ ...video(document), nameTag: isOn(is) })),
});
/** "Follow alert", "!party": as its own page names them. */
inAnAnimation("Used by", {
  get: (_world, { usedBy }) =>
    usedBy.map(({ kind, name }) => (kind === "alert" && !/ in /.test(name) ? `${name.replace(/ alert$/, "")} alert` : name)).join(", "),
});

/** One thing of an animation that nobody has in a library: what plays. */
export const saysOf = async (world: World, document: AnimationDocument, what: string, is: string): Promise<string> =>
  partCalled(what).get(world, null as never, document, is);

/** The names of all of them, and what each is. */
export const allAnimations = async (world: World): Promise<AnimationEntry[]> => (await (await world.client()).request("animations.list", {})).animations;
export async function theAnimation(world: World, name: string): Promise<AnimationEntry> {
  const all = await allAnimations(world);
  const found = all.find((one) => one.name === name && !one.builtIn) ?? all.find((one) => one.name === name);
  if (found) return found;
  const mine = all.filter(({ builtIn }) => !builtIn).map((one) => one.name);
  throw new Error(`There is no animation "${name}". Mine are: ${mine.join(" · ") || "none"}`);
}
/** As it is now, whole: one of mine from the library, one of ShowSteward's from what the player has. */
export async function documentOf(world: World, name: string): Promise<AnimationDocument> {
  const { id, builtIn } = await theAnimation(world, name);
  if (!builtIn) return (await world.client()).request("animations.get", { id });
  const { builtInAnimations } = await import("../../../packages/player/src/animation-packs/index.js");
  return builtInAnimations().find((one) => one.id === id)!;
}

const made = async (world: World, mine: Mine, rows: Under["rows"]): Promise<Mine> => {
  let now = mine;
  for (const { what = "", is = "" } of rows) {
    const part = partCalled(what);
    if (!part.set) throw new Error(`"${what}" of an animation comes of something else: it can't be set`);
    now = await part.set(world, now, is);
  }
  return now;
};
/** I have one like this: before the story, or as somebody else's page would save it. */
export async function haveAnimation(world: World, name: string, rows: Under["rows"] = []): Promise<AnimationEntry> {
  await world.core();
  const mine = await made(world, { document: exampleCalled(name) ?? htmlAnimation(name, name), folder: BASE_FOLDER }, rows);
  const saved = await world.puts((client) => client.request("animations.save", mine));
  await world.time.advance(1_000);
  return saved;
}
/** As many of mine as this, for a story about how many there can be: only their names count. */
export async function haveMany(world: World, count: number): Promise<void> {
  await world.core();
  await world.puts(async (client) => {
    for (let nth = 1; nth <= count; nth++) await client.request("animations.save", { document: htmlAnimation(`Number ${nth}`, `Number ${nth}`) });
  });
}
/** "Copy to edit", "Copy to…": of one of ShowSteward's with the sound that comes with it. */
export async function copyAnimation(world: World, name: string, folder?: string): Promise<void> {
  const { id, builtIn } = await theAnimation(world, name);
  const source = builtIn ? withBuiltInSound(await documentOf(world, name)) : null;
  const to = folder === undefined ? {} : { folder: await folderCalled(world, folder) };
  await world.does((client) => client.request("animations.duplicate", { id, ...(source ? { source } : {}), ...to }));
  // The next thing I do is a moment later.
  await world.time.advance(1_000);
}
/** Its own page, or its menu: what a row changes, saved as that saves it. */
export async function changeAnimation(world: World, name: string, rows: Under["rows"]): Promise<void> {
  const entry = await theAnimation(world, name);
  const document = await documentOf(world, name);
  const mine = await made(world, { document, folder: entry.folder }, rows);
  if (mine.folder !== entry.folder) await world.does((client) => client.request("animations.move", { id: entry.id, folder: mine.folder }));
  if (JSON.stringify(mine.document) !== JSON.stringify(document))
    await world.does((client) =>
      client.request("animations.save", { document: mine.document, ...(entry.updatedAt === null ? {} : { madeFrom: entry.updatedAt }) }),
    );
}
/** What it is, under the headings of the story's table. */
export async function readAnimation(world: World, name: string, rows: Under["rows"]): Promise<Under["rows"]> {
  const entry = await theAnimation(world, name);
  const document = await documentOf(world, name);
  const now: Under["rows"] = [];
  for (const { what = "", is = "" } of rows) now.push({ what, is: await partCalled(what).get(world, entry, document, is) });
  return now;
}
