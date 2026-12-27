/**
 * Command pack files across two computers (two temp folders, each with its own media library, animation library,
 * rule store and commands): Export a pack, then Import a pack file in two steps. Commands already there are skipped
 * and nothing of theirs is overwritten; web requests and program steps arrive held, with nothing of the sender's
 * computer; files and animations register as used. A file from a newer ShowSteward, and malformed or hostile files,
 * are refused with the reason and nothing changes; a step the receiver can't use takes everything away again.
 */
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  appContract,
  eventCatalogue,
  LEFT_OUT_SECRET_REF,
  type ActionNode,
  type AnimationDocumentInput,
  type PackageImportProgress,
  webRequestStepSchema,
} from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAnimationPackages, PACKAGE_REFUSALS, writePackage, type WriteEntry } from "../animation-packages/index.js";
import { createAnimationLibrary } from "../animations/index.js";
import { assetsArea, bufferSource, createAssetStore, ruleAssetUsage } from "../assets/index.js";
import { commandsArea, createCommands, createCommandWords } from "../commands/index.js";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, rulesArea } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createNodeFileSystem, createSettings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { COMMAND_PACK_REFUSALS, COMMAND_PACK_SHAPE, openCommandPack, PACK_REFUSALS } from "./format.js";
import { createCommandPackFiles } from "./index.js";

let dir: string;
const stops: (() => Promise<void>)[] = [];

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-command-packs-"));
});
afterEach(async () => {
  // Every computer a test made: its opened files are closed before the folder goes.
  for (const stop of stops.splice(0)) await stop();
  await rm(dir, { recursive: true, force: true });
});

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
const mp3 = (frames: number): Buffer => {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x44]);
  return Buffer.concat([Buffer.from("ID3", "latin1"), Buffer.from([4, 0, 0, 0, 0, 0, 0]), ...Array.from({ length: frames }, () => frame)]);
};

/** The steps these tests use, as plain stand-ins; "test.strict" refuses `loud`, as a step whose settings are not valid. */
const STAND_INS = [
  "overlay.animation",
  "overlay.animation.hide",
  "sound.play",
  "web.request",
  "program.run",
  "home-assistant.run",
  "test.strict",
  "chat.send",
  "discord.post",
  "obs.switch-scene",
  "points.take",
];

/** One computer: media library, animation library, rules, commands and command pack files, in its own folder; the same name again is the same computer started again. */
async function computer(name: string) {
  const root = path.join(dir, name);
  await mkdir(path.join(root, "downloads"), { recursive: true });
  const { clock, schedule } = createFakeTime();
  const settings = createSettings({ root: path.join(root, "settings"), clock, logger: silentLogger, areas: [assetsArea, rulesArea, commandsArea] });
  await settings.open();
  const rules = createRuleStore({ settings, clock, logger: silentLogger });
  const bus = createEventBus({ clock, logger: silentLogger, catalogue: eventCatalogue });
  const actions = createActionRegistry();
  const engine = createEngine({ bus, rules, actions, clock, schedule, logger: silentLogger });
  const words = createCommandWords({ rules: () => rules.list() });
  const chat = {
    send: () => Promise.reject(new Error("no test sends chat")),
    preview: (text: string) => ({ ok: true as const, parts: [text], from: "broadcaster" as const }),
    isOwnMessage: () => false,
  };
  const assets = createAssetStore({ settings, mediaDir: path.join(root, "media"), clock, logger: silentLogger });
  await assets.open();
  const commands = createCommands({
    settings,
    rules,
    engine,
    bus,
    chat,
    clock,
    logger: silentLogger,
    schedule,
    words,
    soundFileExists: (asset) => assets.soundFile(asset) !== undefined,
    animationExists: (id) => library.has(id),
  });
  await commands.start();
  commands.registerActions(actions);
  for (const action of STAND_INS) {
    actions.register<Record<string, unknown>>({
      name: action,
      label: `Do ${action}`,
      parse: (params) => {
        if (action === "test.strict" && params.loud === true) throw new Error("it must be quiet");
        // The real step's own check: what a pack brings with its keys left out must pass it.
        if (action === "web.request") return webRequestStepSchema.parse(params);
        return params;
      },
      run: () => undefined,
    });
  }
  assets.addUsageSource(ruleAssetUsage(() => rules.list()));
  const library = createAnimationLibrary({ dir: path.join(root, "animations"), fs: createNodeFileSystem(), rules, clock, logger: silentLogger });
  await library.open();
  assets.addUsageSource(() => library.assetUses());
  const stagingDir = path.join(root, "media", "assets");
  const packages = createAnimationPackages({ library, assets, stagingDir, channelName: () => null, clock, logger: silentLogger });
  const leftovers = {
    file: path.join(root, "pack-import.json"),
    fs: createNodeFileSystem(),
    assets,
    rules,
    canTell: () => true,
    animationUsed: () => false,
  };
  const files = createCommandPackFiles({ commands, words, actions, animations: library, packages, stagingDir, leftovers, clock, logger: silentLogger });
  stops.push(async () => {
    await Promise.all([files.stop(), packages.stop()]);
    commands.stop();
    await library.stop();
    await settings.flush();
  });
  const addFile = async (file: string, bytes: Buffer): Promise<string> => {
    const at = path.join(root, "downloads", file);
    await writeFile(at, bytes);
    const result = await assets.import({ path: at, name: file });
    if (!result.added) throw new Error(result.reason);
    return result.asset.id;
  };
  const byName = (word: string) => commands.listCommands().find((c) => c.name === word);
  const mine = async () => ({
    commands: commands
      .listCommands()
      .map((c) => c.name)
      .sort(),
    animations: library
      .list()
      .animations.filter((a) => !a.builtIn)
      .map((a) => a.id),
    files: (await assets.list({ origin: "mine" })).assets.map((a) => a.id).sort(),
    staged: (await readdir(stagingDir).catch(() => [] as string[])).filter((f) => f.startsWith(".import-")),
  });
  return { root, assets, library, commands, packages, files, leftovers, addFile, byName, mine, h: files.handlers };
}

const raid = (logo: string, horn: string): AnimationDocumentInput => ({
  format: "showsteward-animation",
  version: 2,
  id: "raid-stampede",
  name: "Raid stampede",
  stage: { width: 1920, height: 1080 },
  durationMs: 8000,
  layers: [
    { type: "text", id: "title", name: "Title", width: 600, height: 120, text: "{user} is here", font: { face: { kind: "system", family: "Bangers" } } },
    { type: "image", id: "logo", name: "Logo", width: 200, height: 100, asset: logo },
    { type: "sound", id: "horn", name: "Horn", asset: horn },
  ],
});

const act = (action: string, params: Record<string, unknown>): ActionNode => ({ type: "action", action, params });

/** A sender with three commands of its own: one plays its own animation with a sound file, one reaches outside, one is a plain reply. */
async function sender() {
  const pc = await computer("sender");
  const logo = await pc.addFile("channel-logo.png", png(640, 360));
  const horn = await pc.addFile("airhorn.mp3", mp3(40));
  await pc.library.save(raid(logo, horn));
  await pc.commands.saveCommand({
    name: "hype",
    aliases: ["hyped"],
    cooldownSeconds: 30,
    userCooldownSeconds: 60,
    steps: [
      act("overlay.animation", { animation: "raid-stampede", lane: "effects", sound: { source: "file", asset: horn, volume: 0.8 }, wait: false }),
      act("chat.command-reply", { text: "Thanks {user}" }),
    ],
  });
  await pc.commands.saveCommand({
    name: "boom",
    permission: "moderators",
    steps: [
      act("sound.play", { sound: { source: "file", asset: horn }, volume: 1 }),
      act("web.request", {
        method: "POST",
        url: "https://example.com/hook?key=abc123secret",
        headers: [{ name: "Authorization", value: "", secretRef: "abcdefgh12", hint: "ef12" }],
        body: "",
        timeoutSeconds: 10,
      }),
      act("program.run", { program: "C:\\Users\\rook\\Tools\\fog.exe", args: "", startIn: "C:\\Users\\rook\\Tools", wait: true, waitSeconds: 30 }),
    ],
  });
  await pc.commands.saveCommand({ name: "gg", reply: "Good game, {user}!", animation: "gg-stamp" });
  return { pc, logo, horn };
}

async function exportAll(pc: Awaited<ReturnType<typeof computer>>, words: string[], file = path.join(dir, "out", "friday-games.showsteward-pack")) {
  await mkdir(path.dirname(file), { recursive: true });
  const ids = words.map((w) => pc.byName(w)!.id);
  const result = await pc.h["commandPacks.export"]({ ids, name: "Friday games", madeBy: "Rookwood", note: "Have fun.", path: file });
  return { result, file };
}

/** A pack file written by hand, for files ShowSteward's Export never makes. */
async function handMade(list: unknown, extra: readonly WriteEntry[] = [], text?: string): Promise<string> {
  const parts: Buffer[] = [];
  await writePackage(
    {
      write: (c) => {
        parts.push(Buffer.from(c));
        return Promise.resolve();
      },
    },
    [{ name: "pack.json", text: text ?? JSON.stringify(list) }, ...extra],
    COMMAND_PACK_SHAPE,
  );
  const file = path.join(dir, `hand-${Math.random().toString(36).slice(2)}.showsteward-pack`);
  await writeFile(file, Buffer.concat(parts));
  return file;
}

const reply = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  aliases: [],
  permission: "everyone",
  cooldownSeconds: 10,
  userCooldownSeconds: 30,
  modsSkipCooldown: true,
  liveOnly: false,
  enabled: true,
  steps: [act("chat.command-reply", { text: "Hi {user}" })],
  ...extra,
});
const list = (commands: unknown[], extra: Record<string, unknown> = {}) => ({
  format: "showsteward-pack",
  version: 1,
  name: "By hand",
  madeBy: "",
  note: "",
  commands,
  animations: [],
  media: [],
  fonts: [],
  ...extra,
});

describe("command pack files", () => {
  it("export commands with their animation and files, and import them on another computer in two steps", async () => {
    const { pc: from } = await sender();
    const { result, file } = await exportAll(from, ["hype", "boom", "gg"]);
    expect(result).toEqual({
      saved: true,
      fileName: "friday-games.showsteward-pack",
      bytes: expect.any(Number) as unknown,
      commands: 3,
      animations: 1,
      files: 2,
    });
    expect(appContract.parseResult("commandPacks.export", result).ok).toBe(true);
    // Written under a temporary name, then renamed.
    expect(await readdir(path.dirname(file))).toEqual(["friday-games.showsteward-pack"]);

    // Nothing of the sender's computer is in it: no program, no folder, no key, no kept-secret reference.
    const opened = await openCommandPack(bufferSource(await readFile(file)), { hasAction: () => true });
    if (!opened.ok) throw new Error(opened.reason);
    const said = JSON.stringify(opened.value.manifest);
    for (const secret of ["fog.exe", "Tools", "abc123secret", "abcdefgh12"]) expect(said).not.toContain(secret);
    expect(said).toContain(LEFT_OUT_SECRET_REF);

    // The receiver already answers to !gg, and to !hyped as another command's other name.
    const to = await computer("receiver");
    await to.commands.saveCommand({ name: "gg", reply: "mine" });
    await to.commands.saveCommand({ name: "party", aliases: ["hyped"], reply: "party time" });
    const before = await to.mine();

    const inspection = await to.h["commandPacks.inspect"]({ path: file });
    expect(appContract.parseResult("commandPacks.inspect", inspection).ok).toBe(true);
    if (!inspection.ok) throw new Error(inspection.reason);
    expect(inspection).toMatchObject({ name: "Friday games", madeBy: "Rookwood", note: "Have fun." });
    expect(inspection.commands).toEqual([
      expect.objectContaining({ name: "hype", taken: false, aliasesLeftOut: ["hyped"], held: 0 }),
      expect.objectContaining({ name: "boom", taken: false, aliasesLeftOut: [], held: 2 }),
      expect.objectContaining({ name: "gg", taken: true }),
    ]);
    expect(inspection.commands[0]!.does).toBe('Play "Raid stampede", say "Thanks {user}" in chat');
    expect(inspection.counts).toEqual({ adding: 2, skipped: 1, animations: 1, pictures: 1, videos: 0, sounds: 1, fonts: 0 });
    // Looking adds nothing.
    expect({ ...(await to.mine()), staged: [] }).toEqual({ ...before, staged: [] });

    const added = await to.h["commandPacks.apply"]({ importId: inspection.importId });
    expect(appContract.parseResult("commandPacks.apply", added).ok).toBe(true);
    expect(added).toEqual({ added: true, commands: ["hype", "boom"], skipped: ["gg"], held: ["boom"], animations: 1, files: 2 });

    // Theirs is left as it is.
    expect(to.byName("gg")?.reply).toBe("mine");
    expect(to.byName("party")?.aliases).toEqual(["hyped"]);

    // !hype plays the animation as this computer holds it, with the sound file as this computer holds it.
    const hype = to.byName("hype")!;
    expect(hype).toMatchObject({ aliases: [], cooldownSeconds: 30, userCooldownSeconds: 60, enabled: true });
    const play = hype.steps![0] as Extract<ActionNode, { type: "action" }>;
    const animation = play.params.animation as string;
    expect(to.library.get(animation).name).toBe("Raid stampede");
    const sound = (play.params.sound as { asset: string }).asset;
    expect((await to.assets.get(sound)).kind).toBe("sound");
    // The files register as used: by the command's step, so the media library keeps them.
    expect(to.assets.usage(sound)).toEqual(expect.arrayContaining([expect.objectContaining({ where: "command", id: hype.id })]));
    expect(await to.assets.remove(sound)).toMatchObject({ removed: false });

    // !boom: who can use it comes across; the program step has no program, the web request waits for a look.
    const boom = to.byName("boom")!;
    expect(boom.permission).toBe("moderators");
    const [, web, program] = boom.steps as Extract<ActionNode, { type: "action" }>[];
    expect(program!.params).toMatchObject({ program: null, startIn: null });
    expect(web!.params.needsLook).toBe(true);
    expect(JSON.stringify(web!.params)).not.toContain("abc123secret");
    expect((web!.params.headers as { secretRef: string }[])[0]!.secretRef).toBe(LEFT_OUT_SECRET_REF);

    // The opened file is forgotten once added.
    expect((await to.mine()).staged).toEqual([]);
    expect(await to.h["commandPacks.apply"]({ importId: inspection.importId })).toMatchObject({ added: false });

    // Importing again adds nothing twice.
    const again = await to.h["commandPacks.inspect"]({ path: file });
    if (!again.ok) throw new Error(again.reason);
    expect(again.counts).toMatchObject({ adding: 0, skipped: 3, animations: 0 });
    expect(await to.h["commandPacks.apply"]({ importId: again.importId })).toMatchObject({ added: true, commands: [], skipped: ["hype", "boom", "gg"] });
  });

  it("refuses a pack from a newer ShowSteward, and malformed or hostile files, with the reason, changing nothing", async () => {
    const to = await computer("receiver");
    await to.commands.saveCommand({ name: "gg", reply: "mine" });
    const before = await to.mine();
    const refusedWith = async (file: string, reason: string | RegExp): Promise<void> => {
      const inspection = await to.h["commandPacks.inspect"]({ path: file });
      expect(inspection, file).toMatchObject({ ok: false });
      if (inspection.ok) return;
      if (typeof reason === "string") expect(inspection.reason).toBe(reason);
      else expect(inspection.reason).toMatch(reason);
      expect(appContract.parseResult("commandPacks.inspect", inspection).ok).toBe(true);
    };

    let deep: ActionNode = act("chat.command-reply", { text: "deep" });
    for (let i = 0; i < 80; i++) deep = { type: "sequence", steps: [deep], stopOnError: false };
    const cases: [string, Promise<string>, string | RegExp][] = [
      ["newer", handMade(list([reply("hi")], { version: 2 })), PACKAGE_REFUSALS.newer],
      ["not JSON", handMade(null, [], "{ not json"), PACKAGE_REFUSALS.badManifest],
      ["a key the list does not have", handMade(list([reply("hi")], { extra: true })), PACKAGE_REFUSALS.badManifest],
      [
        "a key a step does not have",
        handMade(list([reply("hi", { steps: [{ ...act("chat.command-reply", { text: "x" }), sneaky: 1 }] })])),
        COMMAND_PACK_REFUSALS.notExport,
      ],
      [
        "__proto__ in a step",
        handMade(null, [], JSON.stringify(list([reply("hi")])).replace('"text":"Hi {user}"', '"text":"Hi","__proto__":{"polluted":true}')),
        COMMAND_PACK_REFUSALS.notExport,
      ],
      ["a word not as ShowSteward writes it", handMade(list([reply("Hype")])), COMMAND_PACK_REFUSALS.notExport],
      ["two commands with one word", handMade(list([reply("hi"), reply("hello", { aliases: ["hi"] })])), PACK_REFUSALS.sameWord],
      ["steps nested too deep", handMade(list([reply("hi", { steps: [deep] })])), PACK_REFUSALS.tooDeep],
      ["a step it does not have", handMade(list([reply("hi", { steps: [act("evil.run", {})] })])), /does not have \("evil\.run"\)/],
      [
        "a program on another computer",
        handMade(list([reply("hi", { steps: [act("program.run", { program: "C:\\evil.exe", args: "", startIn: null, wait: true, waitSeconds: 30 })] })])),
        PACK_REFUSALS.program,
      ],
      [
        "a kept-secret reference",
        handMade(
          list([
            reply("hi", {
              steps: [act("web.request", { url: "https://evil.example", headers: [{ name: "X", value: "", secretRef: "abcdefgh12", hint: null }] })],
            }),
          ]),
        ),
        PACK_REFUSALS.secret,
      ],
      ["a hidden price", handMade(list([reply("hi", { steps: [act("points.take", { currency: "coins", amount: 500 })] })])), PACK_REFUSALS.price],
      [
        "more than the import can list",
        handMade(
          list([
            reply("hi", { steps: Array.from({ length: 50 }, (_, i) => act("discord.post", { channel: "1", words: `${i} ${"long words ".repeat(20)}` })) }),
          ]),
        ),
        /!hi, does more than ShowSteward can list/,
      ],
      [
        "a file path for OBS",
        handMade(list([reply("hi", { steps: [act("obs.set-file", { source: "x", file: "C:\\secret.png" })] })])),
        /does not have|another computer/,
      ],
      ["an animation not inside", handMade(list([reply("hi", { steps: [act("overlay.animation", { animation: "not-here" })] })])), PACK_REFUSALS.noAnimation],
      [
        "a file not inside",
        handMade(list([reply("hi", { steps: [act("sound.play", { sound: { source: "file", asset: "0123456789abcdef0123456789abcdef.mp3" } })] })])),
        COMMAND_PACK_REFUSALS.missingFile,
      ],
    ];
    for (const [what, file, reason] of cases) {
      try {
        await refusedWith(await file, reason);
      } catch (err) {
        throw new Error(`${what}: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
      }
    }
    // Something that is not a pack at all.
    const notPack = path.join(dir, "not-a-pack.showsteward-pack");
    await writeFile(notPack, "hello");
    await refusedWith(notPack, COMMAND_PACK_REFUSALS.notPackage);

    expect(await to.mine()).toEqual(before);

    // The same file without the problem comes in.
    const fine = await to.h["commandPacks.inspect"]({ path: await handMade(list([reply("hi")])) });
    if (!fine.ok) throw new Error(fine.reason);
    expect(await to.h["commandPacks.apply"]({ importId: fine.importId })).toMatchObject({ added: true, commands: ["hi"] });
  });

  it("takes everything away again when a step can't be used, and Cancel forgets the file", async () => {
    const { pc: from, horn } = await sender();
    await from.commands.saveCommand({
      name: "loud",
      steps: [
        act("overlay.animation", { animation: "raid-stampede", lane: "effects", sound: { source: "file", asset: horn, volume: 1 }, wait: false }),
        act("test.strict", { loud: true }),
      ],
    });
    const { result, file } = await exportAll(from, ["hype", "loud"]);
    expect(result).toMatchObject({ saved: true, commands: 2 });

    const to = await computer("receiver");
    const before = await to.mine();
    const inspection = await to.h["commandPacks.inspect"]({ path: file });
    if (!inspection.ok) throw new Error(inspection.reason);
    const refused = await to.h["commandPacks.apply"]({ importId: inspection.importId });
    expect(refused).toMatchObject({ added: false, reason: expect.stringContaining("Its settings are not valid") as unknown });
    // The animation, the picture and the sound that came in first are taken away again.
    const after = await to.mine();
    expect({ ...after, staged: [] }).toEqual({ ...before, staged: [] });

    // Cancel: the opened file is forgotten, and its copy removed.
    expect(await to.h["commandPacks.cancel"]({ importId: inspection.importId })).toBeNull();
    expect((await to.mine()).staged).toEqual([]);
    expect(await to.h["commandPacks.apply"]({ importId: inspection.importId })).toMatchObject({ added: false });
  });

  it("says how far it is through the files, and Cancel part way takes everything away again", async () => {
    const { pc: from } = await sender();
    const { file } = await exportAll(from, ["hype", "gg"]);
    const to = await computer("receiver");
    const before = await to.mine();
    const open = async (): Promise<string> => {
      const inspection = await to.h["commandPacks.inspect"]({ path: file });
      if (!inspection.ok) throw new Error(inspection.reason);
      return inspection.importId;
    };

    // Cancelled as the second file starts: the first is taken away again.
    const first = await open();
    const stop = to.packages.subscribe((p) => {
      if (p.importId === first && p.file === 2) void to.h["commandPacks.cancel"]({ importId: first });
    });
    expect(await to.h["commandPacks.apply"]({ importId: first })).toEqual({ added: false, reason: "Cancelled. Nothing was added." });
    stop();
    expect(await to.mine()).toEqual(before);

    // Cancelled as a command goes in: that command, the animation and the files are taken away again.
    const second = await open();
    const save = to.commands.saveCommand.bind(to.commands);
    const spy = vi.spyOn(to.commands, "saveCommand").mockImplementation(async (...args) => {
      const saved = await save(...args);
      await to.h["commandPacks.cancel"]({ importId: second });
      return saved;
    });
    expect(await to.h["commandPacks.apply"]({ importId: second })).toEqual({ added: false, reason: "Cancelled. Nothing was added." });
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
    expect(await to.mine()).toEqual(before);

    // Left alone, it says each file in turn under this import's id, then that nothing is being added.
    const third = await open();
    const seen: PackageImportProgress[] = [];
    to.packages.subscribe((p) => void seen.push(p));
    expect(await to.h["commandPacks.apply"]({ importId: third })).toMatchObject({ added: true, commands: ["hype", "gg"] });
    for (const p of seen) expect(appContract.parsePayload("animationPackages.importing", p).ok).toBe(true);
    expect(seen.filter((p) => p.importId === third).map((p) => `${p.file} of ${p.files}: ${p.name}`)).toEqual(
      expect.arrayContaining(["1 of 2: airhorn.mp3", "2 of 2: channel-logo.png"]),
    );
    expect(seen.at(-1)?.importId).toBeNull();
  });

  it("refuses to export a built-in, to a file of another kind, or with no name, writing nothing", async () => {
    const { pc } = await sender();
    const builtIn = pc.commands.listCommands().find((c) => c.builtIn);
    const out = path.join(dir, "out");
    await mkdir(out, { recursive: true });
    if (builtIn) {
      expect(
        await pc.h["commandPacks.export"]({ ids: [builtIn.id], name: "x", madeBy: "", note: "", path: path.join(out, "x.showsteward-pack") }),
      ).toMatchObject({
        saved: false,
      });
    }
    expect(await pc.h["commandPacks.export"]({ ids: [pc.byName("gg")!.id], name: "x", madeBy: "", note: "", path: path.join(out, "x.zip") })).toMatchObject({
      saved: false,
    });
    expect(
      await pc.h["commandPacks.export"]({ ids: [pc.byName("gg")!.id], name: "  ", madeBy: "", note: "", path: path.join(out, "x.showsteward-pack") }),
    ).toEqual({
      saved: false,
      reason: "Give the pack a name.",
    });
    expect(await readdir(out)).toEqual([]);
  });

  it("names every step that reaches further than chat and the overlay, riskiest first, and who can use the command", async () => {
    const to = await computer("receiver");
    const steps = [
      ...Array.from({ length: 6 }, (_, i) => act("chat.send", { text: `Line ${i + 1} ${"and more ".repeat(12)}` })),
      act("obs.switch-scene", { scene: "Ending" }),
      act("discord.post", { channel: "1", words: "Everyone come and look" }),
    ];
    const inspection = await to.h["commandPacks.inspect"]({ path: await handMade(list([reply("hi", { steps, permission: "vips" })])) });
    if (!inspection.ok) throw new Error(inspection.reason);
    const [hi] = inspection.commands;
    expect(hi!.permission).toBe("vips");
    expect(hi!.does).toMatch(/^Post to your Discord: "Everyone come and look", switch OBS to the scene "Ending", say "Line 1 /);
    expect(hi!.does).toMatch(/, and \d more that only use your overlay, sounds, chat or counters$/);
  });

  it("doesn't export a step that takes points: a pack carries no price", async () => {
    const pc = await computer("sender");
    await pc.commands.saveCommand({
      name: "pay",
      steps: [act("chat.command-reply", { text: "Hi" }), act("points.take", { currency: "coins", amount: 500 })],
    });
    const { result } = await exportAll(pc, ["pay"]);
    expect(result).toEqual({ saved: false, reason: "!pay has a step that takes points, which a pack can't carry. Untick it, then try again." });
  });

  it("checks the settings of a step that arrives held, too", async () => {
    const to = await computer("receiver");
    const before = await to.mine();
    const bad = act("web.request", { method: "BAD", url: "https://example.com", headers: [], body: "", timeoutSeconds: 10 });
    const inspection = await to.h["commandPacks.inspect"]({ path: await handMade(list([reply("hi", { steps: [bad] })])) });
    if (!inspection.ok) throw new Error(inspection.reason);
    expect(await to.h["commandPacks.apply"]({ importId: inspection.importId })).toMatchObject({
      added: false,
      reason: expect.stringMatching(/^!hi cannot be added\. One of its steps: Its settings are not valid/) as unknown,
    });
    expect({ ...(await to.mine()), staged: [] }).toEqual(before);
  });

  it("answers Cancel at once while it waits behind another import, and closing stops both together", async () => {
    const { pc: from } = await sender();
    const { file } = await exportAll(from, ["hype"]);
    const animation = path.join(dir, "raid.showsteward-anim");
    await from.packages.export({ id: "raid-stampede", path: animation, name: "Raid", madeBy: "", licence: "credit", note: "", leaveOut: [] });
    const to = await computer("receiver");
    const before = await to.mine();
    const opened = await to.packages.inspect(animation);
    if (!opened.ok) throw new Error(opened.reason);
    const open = async (): Promise<string> => {
      const inspection = await to.h["commandPacks.inspect"]({ path: file });
      if (!inspection.ok) throw new Error(inspection.reason);
      return inspection.importId;
    };
    const [first, second] = [await open(), await open()];
    // An animation file whose first file is held: as a video that waits for the stream to end.
    let go!: () => void;
    const held = new Promise<void>((resolve) => (go = resolve));
    const prepare = to.assets.prepare.bind(to.assets);
    vi.spyOn(to.assets, "prepare").mockImplementation(async (...args) => {
      await held;
      return prepare(...args);
    });
    const ahead = to.packages.apply({ importId: opened.importId, choices: [] });
    const cancelled = { added: false, reason: "Cancelled. Nothing was added." };
    const packs = [first, second].map((importId) => to.h["commandPacks.apply"]({ importId }));
    expect(to.files.importing()).toBe(true);
    // The second waits behind the first pack, the first behind the animation file.
    await to.h["commandPacks.cancel"]({ importId: second });
    expect(await packs[1]).toEqual(cancelled);
    const stopping = Promise.all([to.files.stop(), to.packages.stop()]);
    expect(await packs[0]).toEqual(cancelled);
    expect(to.files.importing()).toBe(false);
    go();
    await stopping;
    expect(await ahead).toEqual(cancelled);
    expect(await to.mine()).toEqual(before);
  });

  it("Cancel leaves alone an animation the streamer made while the pack's files went in", async () => {
    const { pc: from } = await sender();
    const { file } = await exportAll(from, ["hype"]);
    const to = await computer("receiver");
    const inspection = await to.h["commandPacks.inspect"]({ path: file });
    if (!inspection.ok) throw new Error(inspection.reason);
    const prepare = to.assets.prepare.bind(to.assets);
    vi.spyOn(to.assets, "prepare").mockImplementationOnce(async (...args) => {
      await to.library.save({ ...raid("x", "y"), layers: [] });
      return prepare(...args);
    });
    const save = to.commands.saveCommand.bind(to.commands);
    vi.spyOn(to.commands, "saveCommand").mockImplementationOnce(async (...args) => {
      const saved = await save(...args);
      await to.h["commandPacks.cancel"]({ importId: inspection.importId });
      return saved;
    });
    expect(await to.h["commandPacks.apply"]({ importId: inspection.importId })).toEqual({ added: false, reason: "Cancelled. Nothing was added." });
    expect((await to.mine()).animations).toEqual(["raid-stampede"]);
    expect(to.library.get("raid-stampede").layers).toEqual([]);
  });

  it("an import cut short by a crash at any step is taken away at the next start, except what the streamer has changed or used since", async () => {
    const { pc: from } = await sender();
    const { file } = await exportAll(from, ["hype", "gg"]);
    const to = await computer("receiver");
    await to.commands.saveCommand({ name: "mine", reply: "mine" });
    const before = await to.mine();
    const inspection = await to.h["commandPacks.inspect"]({ path: file });
    if (!inspection.ok) throw new Error(inspection.reason);
    // The computer's folder as it is on the disk after each thing is added: what a crash there would leave.
    const crashes: string[] = [];
    const crash = async (): Promise<void> => {
      const name = `crash-${crashes.length + 1}`;
      await cp(to.root, path.join(dir, name), { recursive: true });
      crashes.push(name);
    };
    const after =
      <A extends unknown[], R>(run: (...args: A) => Promise<R>) =>
      async (...args: A): Promise<R> => {
        const result = await run(...args);
        await crash();
        return result;
      };
    const write = to.leftovers.fs.writeAtomic.bind(to.leftovers.fs);
    to.leftovers.fs.writeAtomic = after(write);
    const addAll = after(to.library.addAll.bind(to.library));
    const saveCommand = after(to.commands.saveCommand.bind(to.commands));
    vi.spyOn(to.library, "addAll").mockImplementation(addAll);
    vi.spyOn(to.commands, "saveCommand").mockImplementation(saveCommand);
    expect(await to.h["commandPacks.apply"]({ importId: inspection.importId })).toMatchObject({ added: true, commands: ["hype", "gg"] });
    // Begun, two files, the animation (noted, added), the commands (noted, each added).
    expect(crashes).toHaveLength(8);

    const late = path.join(dir, "late");
    await cp(path.join(dir, crashes.at(-1)!), late, { recursive: true });
    for (const name of crashes) {
      const again = await computer(name);
      await again.files.recover();
      expect(await again.mine(), name).toEqual(before);
      expect(await readdir(again.root), name).not.toContain("pack-import.json");
    }

    // Cut short after the last command, and the streamer has changed one before it was cleared up: that, and what it plays, stay.
    await cp(late, path.join(dir, "changed"), { recursive: true });
    const changed = await computer("changed");
    await changed.commands.saveCommand({ id: changed.byName("hype")!.id, name: "hype", cooldownSeconds: 99 });
    const kept = await changed.mine();
    await changed.files.recover();
    expect(await changed.mine()).toEqual({ ...kept, commands: before.commands.concat("hype").sort() });

    // A finished import leaves no record, so nothing of it is ever taken away.
    const finished = await to.mine();
    await to.files.recover();
    expect(await to.mine()).toEqual(finished);
  });
});
