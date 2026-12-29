/**
 * The .showsteward-anim container: a file written by writePackage opens again; hostile and
 * malformed files are refused with the right words (roadmap 7.5: "A malicious package (path
 * traversal, huge files, wrong types) is rejected").
 */
import { createHash } from "node:crypto";
import { crc32, deflateRawSync, type inflateRawSync } from "node:zlib";
import {
  builtInFont,
  PACKAGE_FORMAT,
  PACKAGE_VERSION,
  type AnimationDocumentInput,
  type PackageFont,
  type PackageManifest,
  type PackageMedia,
} from "@showsteward/protocol";
import { afterAll, describe, expect, it, vi } from "vitest";
import { bufferSource } from "../assets/index.js";
import { animationEntry, fontEntry, manifestText, mediaEntry, openPackage, PACKAGE_REFUSALS, writePackage, type WriteEntry } from "./format.js";

/** The real one, watched: what each call gave back, or that it stopped. */
const inflate = vi.hoisted(() => vi.fn<typeof inflateRawSync>());
// Unit test files share their workers: another may have loaded these modules with the real part.
vi.hoisted(() => vi.resetModules());
afterAll(() => vi.resetModules());
vi.mock("node:zlib", async (original) => {
  const zlib = await original<{ inflateRawSync: typeof inflateRawSync }>();
  inflate.mockImplementation(zlib.inflateRawSync);
  return { ...zlib, inflateRawSync: inflate };
});

// ---- Tiny media files made in code ----

const u32be = (n: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const chunk = (type: string, data = Buffer.alloc(0)): Buffer => Buffer.concat([u32be(data.length), Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
const png = (width: number, height: number): Buffer =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", Buffer.concat([u32be(width), u32be(height), Buffer.from([8, 6, 0, 0, 0])])),
    chunk("IDAT", Buffer.from([1])),
    chunk("IEND"),
  ]);
function wav(ms: number): Buffer {
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0);
  fmt.writeUInt16LE(1, 2);
  fmt.writeUInt32LE(8000, 4);
  fmt.writeUInt32LE(16000, 8);
  fmt.writeUInt16LE(2, 12);
  fmt.writeUInt16LE(16, 14);
  const data = Buffer.alloc(16 * ms);
  const body = Buffer.concat([
    Buffer.from("WAVEfmt ", "latin1"),
    Buffer.from([16, 0, 0, 0]),
    fmt,
    Buffer.from("data", "latin1"),
    Buffer.from([data.length & 0xff, (data.length >> 8) & 0xff, data.length >> 16, 0]),
    data,
  ]);
  const head = Buffer.alloc(8);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

/** A TrueType ("ttf") or OpenType CFF ("otf") font as the media library recognises one: the required tables and head's magic number. */
function fontFile(kind: "ttf" | "otf"): Buffer {
  const names = [...(kind === "otf" ? ["CFF "] : ["glyf", "loca"]), "cmap", "head", "hhea", "hmtx", "maxp", "name", "post"];
  const start = 12 + names.length * 16;
  const header = Buffer.concat([kind === "otf" ? Buffer.from("OTTO", "latin1") : Buffer.from([0, 1, 0, 0]), Buffer.from([0, names.length]), Buffer.alloc(6)]);
  const records = names.map((t, i) => Buffer.concat([Buffer.from(t, "latin1"), Buffer.alloc(4), u32be(start + i * 54), u32be(54)]));
  const tables = names.map((t) => {
    const data = Buffer.alloc(54);
    if (t === "head") data.writeUInt32BE(0x5f0f3cf5, 12);
    return data;
  });
  return Buffer.concat([header, ...records, ...tables]);
}

const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

// ---- A good package ----

const LOGO = png(200, 100);
const HORN = wav(300);
const logoRef = `${sha(LOGO).slice(0, 32)}.png`;
const hornRef = `${sha(HORN).slice(0, 32)}.wav`;

type HtmlInput = Extract<AnimationDocumentInput, { kind: "html" }>;
function documentFor(overrides: Partial<HtmlInput> = {}): HtmlInput {
  return {
    format: "showsteward-animation",
    version: 3,
    id: "raid-stampede",
    name: "Raid stampede",
    stage: { width: 1920, height: 1080 },
    durationMs: 8000,
    kind: "html",
    html: `<p>{user} is raiding with {viewers}</p><img src="${logoRef}" alt=""><ss-sound asset="${hornRef}"></ss-sound>`,
    css: "",
    ...overrides,
  };
}

/** Only the logo, or whatever `src` is. */
const pictureOf = (src: string): HtmlInput => documentFor({ html: `<img src="${src}" alt="">` });
/** The same animation as the first ShowSteward wrote it, in layers. */
const OLD_LAYERS = [
  { type: "text", id: "title", name: "Title", width: 600, height: 120, text: "{user} is raiding with {viewers}" },
  { type: "image", id: "logo", name: "Logo", width: 200, height: 100, asset: logoRef, hidden: true },
  { type: "sound", id: "horn", name: "Horn", asset: hornRef },
];
function oldDocument(layers: object[] = OLD_LAYERS): AnimationDocumentInput {
  const { kind: _kind, html: _html, css: _css, ...rest } = documentFor();
  return { ...rest, version: 2, layers } as unknown as AnimationDocumentInput;
}

const logoItem: PackageMedia = {
  sha256: sha(LOGO),
  ref: logoRef,
  name: "channel-logo.png",
  kind: "image",
  format: "png",
  bytes: LOGO.length,
  builtIn: false,
  licence: null,
};
const hornItem: PackageMedia = {
  sha256: sha(HORN),
  ref: hornRef,
  name: "airhorn.wav",
  kind: "sound",
  format: "wav",
  bytes: HORN.length,
  builtIn: false,
  licence: null,
};

function manifestFor(doc: AnimationDocumentInput, media: PackageMedia[], extra: Partial<PackageManifest> = {}): PackageManifest {
  return {
    format: PACKAGE_FORMAT,
    version: PACKAGE_VERSION,
    name: doc.name,
    madeBy: "Rookwood",
    licence: "credit",
    note: "",
    animations: [{ name: doc.name, bytes: Buffer.byteLength(JSON.stringify(doc)) }],
    media,
    fonts: [],
    ...extra,
  };
}

const stored = (name: string, data: Buffer): WriteEntry => ({
  name,
  size: data.length,
  crc: crc32(data),
  sha256: sha(data),
  chunks: async function* () {
    yield await Promise.resolve(data);
  },
});

async function write(entries: WriteEntry[]): Promise<Buffer> {
  const parts: Buffer[] = [];
  await writePackage({ write: (c) => Promise.resolve(void parts.push(Buffer.from(c))) }, entries);
  return Buffer.concat(parts);
}

async function goodPackage(): Promise<Buffer> {
  const doc = documentFor();
  return write([
    { name: "manifest.json", text: manifestText(manifestFor(doc, [logoItem, hornItem])) },
    { name: animationEntry(1), text: JSON.stringify(doc) },
    stored(mediaEntry(logoItem.sha256), LOGO),
    stored(mediaEntry(hornItem.sha256), HORN),
  ]);
}

// ---- A zip written by hand, for what writePackage would never write ----

interface Raw {
  name: string;
  data: Buffer;
  deflate?: boolean;
  method?: number;
  flags?: number;
  /** The size the headers claim, when it is not the real one. */
  size?: number;
}

function zip(entries: Raw[], options: { gap?: number; comment?: string; count?: number } = {}): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const body = e.deflate ? deflateRawSync(e.data) : e.data;
    const name = Buffer.from(e.name, "latin1");
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(e.flags ?? 0, 6);
    h.writeUInt16LE(e.method ?? (e.deflate ? 8 : 0), 8);
    h.writeUInt16LE(0x21, 12);
    h.writeUInt32LE(crc32(e.data), 14);
    h.writeUInt32LE(e.deflate ? body.length : (e.size ?? body.length), 18);
    h.writeUInt32LE(e.size ?? e.data.length, 22);
    h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    h.copy(c, 6, 4, 30);
    c.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([c, name]));
    parts.push(h, name, body);
    offset += 30 + name.length + body.length;
    if (options.gap) {
      parts.push(Buffer.alloc(options.gap));
      offset += options.gap;
    }
  }
  const cd = Buffer.concat(central);
  const comment = Buffer.from(options.comment ?? "", "latin1");
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(options.count ?? entries.length, 8);
  end.writeUInt16LE(options.count ?? entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(comment.length, 20);
  return Buffer.concat([...parts, cd, end, comment]);
}

/** The good package's entries, by hand, with changes. */
function goodRaw(
  change: (entries: Raw[]) => Raw[] = (e) => e,
  doc: AnimationDocumentInput = documentFor(),
  media = [logoItem, hornItem],
  manifest?: PackageManifest,
): Raw[] {
  return change([
    { name: "manifest.json", data: Buffer.from(manifestText(manifest ?? manifestFor(doc, media))), deflate: true },
    { name: animationEntry(1), data: Buffer.from(JSON.stringify(doc)), deflate: true },
    ...media.map((m) => ({ name: mediaEntry(m.sha256), data: m === logoItem ? LOGO : m === hornItem ? HORN : Buffer.alloc(0) })),
  ]);
}

const open = (bytes: Buffer) => openPackage(bufferSource(bytes));

// ---- Fonts ----

const TTF = fontFile("ttf");
const OTF = fontFile("otf");
const fontRef = `${sha(TTF).slice(0, 32)}.ttf`;
const bangers: PackageFont = {
  sha256: sha(TTF),
  ref: fontRef,
  family: "Bangers",
  name: "Bangers-Regular.ttf",
  format: "ttf",
  bytes: TTF.length,
  builtIn: false,
  licence: "OFL-1.1",
  designer: null,
};
const bungee: PackageFont = {
  sha256: sha(OTF),
  ref: "bungee",
  family: "Bungee",
  name: "Bungee",
  format: "otf",
  bytes: OTF.length,
  builtIn: true,
  licence: "OFL-1.1",
  designer: "David Jonathan Ross",
};
type Face = { kind: "asset"; asset: string; family: string } | { kind: "built-in"; id: string } | { kind: "system"; family: string };
const familyOf = (face: Face): string => (face.kind === "built-in" ? builtInFont(face.id)!.family : face.family);
const fontDoc = (
  faces: Face[] = [
    { kind: "asset", asset: fontRef, family: "Bangers" },
    { kind: "built-in", id: "bungee" },
    { kind: "system", family: "Segoe UI" },
  ],
) =>
  documentFor({
    html: faces.map((_, i) => `<p class="t${i}">Hi</p>`).join(""),
    css: faces
      .map(
        (face, i) =>
          `${face.kind === "asset" ? `@font-face { font-family: "${face.family}"; src: url("${face.asset}"); } ` : ""}.t${i} { font-family: "${familyOf(face)}"; }`,
      )
      .join("\n"),
  });

/** A package of fontDoc() and its fonts; `data` swaps a font's bytes (the manifest following them unless told). */
function fontPackage(options: { doc?: AnimationDocumentInput; fonts?: PackageFont[]; data?: Map<PackageFont, Buffer>; extra?: Raw[] } = {}): Buffer {
  const doc = options.doc ?? fontDoc();
  const fonts = options.fonts ?? [bangers, bungee];
  const bytesOf = (f: PackageFont): Buffer => options.data?.get(f) ?? (f.format === "otf" ? OTF : TTF);
  const items = fonts.map((f) => (options.data?.has(f) ? { ...f, sha256: sha(bytesOf(f)), bytes: bytesOf(f).length } : f));
  return zip([
    { name: "manifest.json", data: Buffer.from(JSON.stringify(manifestFor(doc, [], { fonts: items }))), deflate: true },
    { name: animationEntry(1), data: Buffer.from(JSON.stringify(doc)), deflate: true },
    ...fonts.map((f, i) => ({ name: fontEntry(items[i]!.sha256), data: bytesOf(f) })),
    ...(options.extra ?? []),
  ]);
}

describe("animation package format", () => {
  it("opens what it writes: the manifest, the checked document and each file's facts", async () => {
    const bytes = await goodPackage();
    const opened = await open(bytes);
    if (!opened.ok) throw new Error(opened.reason);
    expect(opened.value.manifest).toMatchObject({ name: "Raid stampede", madeBy: "Rookwood", licence: "credit" });
    expect(opened.value.documents[0]).toMatchObject({ id: "raid-stampede", group: "mine", html: documentFor().html });
    expect(opened.value.media.map((m) => [m.item.name, m.facts.kind, m.facts.width])).toEqual([
      ["channel-logo.png", "image", 200],
      ["airhorn.wav", "sound", null],
    ]);
    // Every entry carries the fixed 1980-01-01 date, and the same input gives the same bytes.
    expect(bytes.readUInt16LE(12)).toBe(0x21);
    expect((await goodPackage()).equals(bytes)).toBe(true);
    // A hand-made zip in the same shape opens too.
    expect((await open(zip(goodRaw()))).ok).toBe(true);
    // One from before animations were HTML opens too, and arrives as HTML. The file of a hidden layer is nobody's now.
    const old = await open(zip(goodRaw(undefined, oldDocument())));
    if (!old.ok) throw new Error(old.reason);
    expect(old.value.documents[0]).toMatchObject({ version: 3, kind: "html", html: expect.stringContaining("{user} is raiding with {viewers}") as unknown });
  });

  it("opens fonts: the sender's font file and a built-in font, with the licence the file or this computer gives, not the manifest; version 1 still opens", async () => {
    const opened = await open(fontPackage());
    if (!opened.ok) throw new Error(opened.reason);
    expect(opened.value.manifest.version).toBe(2);
    // The fixture's name table says nothing, so the manifest's "OFL-1.1" is not believed for the sender's file.
    expect(opened.value.fonts.map((f) => [f.item.family, f.facts.format, f.info])).toEqual([
      ["Bangers", "ttf", { licence: null, designer: null }],
      ["Bungee", "otf", { licence: "OFL-1.1", designer: "David Jonathan Ross" }],
    ]);
    // A file with no fonts as the first ShowSteward wrote it.
    expect(
      (await open(zip(goodRaw(undefined, documentFor(), [logoItem, hornItem], manifestFor(documentFor(), [logoItem, hornItem], { version: 1 }))))).ok,
    ).toBe(true);
  });

  const manifestWith = (extra: object): Raw[] =>
    goodRaw((e) => [{ ...e[0]!, data: Buffer.from(JSON.stringify({ ...manifestFor(documentFor(), [logoItem, hornItem]), ...extra })) }, ...e.slice(1)]);
  const exe = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(200)]);
  const big = 300 * 1024 * 1024;

  // [what, the file, the words it is refused with]
  const hostile: [string, () => Buffer | Promise<Buffer>, string][] = [
    ["random bytes", () => Buffer.from("this is not an animation at all, just some words in a file".repeat(4)), PACKAGE_REFUSALS.notPackage],
    ["an empty file", () => Buffer.alloc(0), PACKAGE_REFUSALS.notPackage],
    ["cut short", async () => (await goodPackage()).subarray(0, 300), PACKAGE_REFUSALS.notPackage],
    ["a zip comment after the end", () => zip(goodRaw(), { comment: "hello" }), PACKAGE_REFUSALS.notPackage],
    ["a path that climbs out", () => zip(goodRaw((e) => [...e, { name: "../../Windows/evil.png", data: LOGO }])), PACKAGE_REFUSALS.outside],
    ["an absolute path", () => zip(goodRaw((e) => [{ name: "/etc/passwd", data: Buffer.from("x") }, ...e])), PACKAGE_REFUSALS.outside],
    ["a drive and backslashes", () => zip(goodRaw((e) => [...e, { name: "C:\\Users\\x\\a.png", data: LOGO }])), PACKAGE_REFUSALS.outside],
    [
      "a script",
      () => zip(goodRaw((e) => [...e, { name: "media/run.js", data: Buffer.from("alert(1)") }])),
      "It contains a file type that animations are not allowed to carry (a script).",
    ],
    [
      "a program",
      () => zip(goodRaw((e) => [...e, { name: "setup.exe", data: exe }])),
      "It contains a file type that animations are not allowed to carry (a program).",
    ],
    [
      "a web page",
      () => zip(goodRaw((e) => [...e, { name: "index.html", data: Buffer.from("<html>") }])),
      "It contains a file type that animations are not allowed to carry (a web page).",
    ],
    [
      "a file of another kind",
      () => zip(goodRaw((e) => [...e, { name: "notes.txt", data: Buffer.from("hi") }])),
      "It contains a file type that animations are not allowed to carry (a file ShowSteward does not use).",
    ],
    ["the same entry twice", () => zip(goodRaw((e) => [...e, e[2]!])), PACKAGE_REFUSALS.duplicate],
    ["an entry not on the list", () => zip(goodRaw((e) => [...e, { name: mediaEntry(sha(png(5, 5))), data: png(5, 5) }])), PACKAGE_REFUSALS.notListed],
    ["an entry on the list that is missing", () => zip(goodRaw((e) => e.slice(0, 3))), PACKAGE_REFUSALS.missing],
    ["no manifest", () => zip(goodRaw((e) => e.slice(1))), PACKAGE_REFUSALS.notPackage],
    ["a password", () => zip(goodRaw((e) => [e[0]!, e[1]!, { ...e[2]!, flags: 1 }, e[3]!])), PACKAGE_REFUSALS.locked],
    ["a data descriptor", () => zip(goodRaw((e) => [e[0]!, e[1]!, { ...e[2]!, flags: 8 }, e[3]!])), PACKAGE_REFUSALS.notExport],
    ["another compression method", () => zip(goodRaw((e) => [e[0]!, { ...e[1]!, deflate: false, method: 12 }, ...e.slice(2)])), PACKAGE_REFUSALS.notExport],
    ["a deflated media file", () => zip(goodRaw((e) => [e[0]!, e[1]!, { ...e[2]!, deflate: true }, e[3]!])), PACKAGE_REFUSALS.notExport],
    ["a media file claiming 300 MB", () => zip(goodRaw((e) => [e[0]!, e[1]!, { ...e[2]!, size: big }, e[3]!])), PACKAGE_REFUSALS.entryTooLarge],
    ["more entries than allowed", () => zip(goodRaw(), { count: 500 }), PACKAGE_REFUSALS.tooMany],
    ["bytes hidden between entries", () => zip(goodRaw(), { gap: 16 }), PACKAGE_REFUSALS.damaged],
    ["a manifest from a newer ShowSteward", () => zip(manifestWith({ version: PACKAGE_VERSION + 1 })), PACKAGE_REFUSALS.newer],
    ["a manifest with unknown fields", () => zip(manifestWith({ run: "calc.exe" })), PACKAGE_REFUSALS.badManifest],
    ["a manifest that is not JSON", () => zip(goodRaw((e) => [{ ...e[0]!, data: Buffer.from("{nope") }, ...e.slice(1)])), PACKAGE_REFUSALS.badManifest],
    [
      "an animation that is not one",
      () => zip(goodRaw(undefined, oldDocument([{ type: "script", id: "x", name: "x", src: "evil.js" }]), [])),
      'One of its animations cannot be used. layer 1 ("x"), type: must have a type of image, animated-image, video, text, shape, particles, sound or group',
    ],
    [
      "an animation with a script in its HTML",
      () => zip(goodRaw(undefined, documentFor({ html: "<p>Hi</p>\n<script>alert(1)</script>" }), [])),
      expect.stringMatching(/^One of its animations cannot be used\. HTML, line 2: .*script/i),
    ],
    ["an animation using a file that is not inside", () => zip(goodRaw(undefined, documentFor(), [logoItem])), PACKAGE_REFUSALS.missingFile],
    [
      "a picture used as a sound",
      () => zip(goodRaw(undefined, documentFor({ html: `<ss-sound asset="${logoRef}"></ss-sound>` }), [logoItem])),
      PACKAGE_REFUSALS.wrongKind,
    ],
    ["a file inside that nothing uses", () => zip(goodRaw(undefined, documentFor({ html: "" }), [logoItem])), PACKAGE_REFUSALS.unused],
    [
      "a sound that says it is a picture",
      () => zip(goodRaw((e) => [e[0]!, e[1]!, { ...e[2]!, data: HORN }], pictureOf(logoRef), [{ ...logoItem, sha256: sha(HORN), bytes: HORN.length }])),
      PACKAGE_REFUSALS.notWhatItSays,
    ],
    [
      "a program that says it is a picture",
      () => zip(goodRaw((e) => [e[0]!, e[1]!, { ...e[2]!, data: exe }], pictureOf(logoRef), [{ ...logoItem, sha256: sha(exe), bytes: exe.length }])),
      "It contains a file type that animations are not allowed to carry (a program).",
    ],
    ["a file changed after export", () => zip(goodRaw((e) => [e[0]!, e[1]!, { ...e[2]!, data: png(200, 101) }, e[3]!])), PACKAGE_REFUSALS.changed],
    [
      "a picture over the size limit",
      () => {
        const huge = png(9000, 9000);
        const item = { ...logoItem, sha256: sha(huge), bytes: huge.length };
        return zip(goodRaw((e) => [e[0]!, e[1]!, { ...e[2]!, data: huge }], pictureOf(logoRef), [item]));
      },
      "One of the files inside cannot be used. This is 9000 × 9000 pixels. Pictures and videos can be at most 8192 pixels on each side; scale it down, then add it.",
    ],
    // Fonts: recognised by content with the media library's checks and limits, each used, each once.
    [
      "a font that is a picture",
      () => fontPackage({ fonts: [bangers], doc: fontDoc([{ kind: "asset", asset: fontRef, family: "Bangers" }]), data: new Map([[bangers, LOGO]]) }),
      PACKAGE_REFUSALS.notFont,
    ],
    [
      "a script that says it is a font",
      () =>
        fontPackage({
          fonts: [bangers],
          doc: fontDoc([{ kind: "asset", asset: fontRef, family: "Bangers" }]),
          data: new Map([[bangers, Buffer.from("console.log('hi')")]]),
        }),
      "It contains a file type that animations are not allowed to carry (a script).",
    ],
    [
      "an OpenType font that says it is TrueType",
      () => fontPackage({ fonts: [bangers], doc: fontDoc([{ kind: "asset", asset: fontRef, family: "Bangers" }]), data: new Map([[bangers, OTF]]) }),
      PACKAGE_REFUSALS.notWhatItSays,
    ],
    [
      "a font claiming 30 MB",
      () => zip(goodRaw((e) => [e[0]!, e[1]!, { name: fontEntry(sha(TTF)), data: TTF, size: 30 * 1024 * 1024 }, ...e.slice(2)])),
      PACKAGE_REFUSALS.entryTooLarge,
    ],
    ["a font nothing uses", () => fontPackage({ doc: fontDoc([{ kind: "asset", asset: fontRef, family: "Bangers" }]) }), PACKAGE_REFUSALS.unused],
    [
      "the same font twice",
      () => fontPackage({ fonts: [bangers, { ...bungee, sha256: bangers.sha256, format: "ttf", bytes: TTF.length }] }),
      PACKAGE_REFUSALS.duplicate,
    ],
    ["two fonts under one name", () => fontPackage({ fonts: [bangers, { ...bungee, ref: fontRef, builtIn: false }] }), PACKAGE_REFUSALS.duplicate],
    [
      "text in a font file that is not inside",
      () =>
        fontPackage({
          fonts: [bungee],
          doc: fontDoc([
            { kind: "asset", asset: fontRef, family: "Bangers" },
            { kind: "built-in", id: "bungee" },
          ]),
        }),
      PACKAGE_REFUSALS.missingFile,
    ],
    ["a version 1 file with fonts", () => zip(manifestWith({ version: 1, fonts: [bangers] })), PACKAGE_REFUSALS.badManifest],
  ];

  it.each(hostile)("refuses %s", async (_what, make, reason) => {
    expect(await open(await make())).toEqual({ ok: false, reason });
  });

  it("refuses a decompression bomb, and unpacks no more of it than the size it gives", async () => {
    // 1 MB of zeros deflates to about 1 KB; the header says 100 bytes, so inflating stops there.
    const bomb = zip(goodRaw((e) => [{ ...e[0]!, data: Buffer.alloc(1024 * 1024), size: 100 }, ...e.slice(1)]));
    inflate.mockClear();
    expect(await open(bomb)).toEqual({ ok: false, reason: PACKAGE_REFUSALS.damaged });
    expect(inflate.mock.results.map((r) => r.type)).toEqual(["throw"]);
  });

  it("refuses a file larger than the limit before reading it", async () => {
    let reads = 0;
    const result = await openPackage({ size: 300 * 1024 * 1024, read: () => (reads++, Promise.resolve(Buffer.alloc(0))) });
    expect(result).toEqual({ ok: false, reason: PACKAGE_REFUSALS.tooLarge });
    expect(reads).toBe(0);
  });
});
