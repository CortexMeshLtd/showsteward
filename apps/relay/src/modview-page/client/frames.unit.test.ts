import { liveKeys, newKeyPair, newNonce, openFrame, sealFor, sealFrame, type LiveKeys } from "@showsteward/protocol/modview-crypto";
import { MODVIEW_SEAL, modPageFrameSchema, type ModAppFrame, type ModCopy, type ModPageFrame } from "@showsteward/protocol/modview";
import { describe, expect, it } from "vitest";
import { openAppFrame, openCopy, readAnswer, readRelayMessage, sealPageFrame } from "./frames.js";

const CHANNEL = "streamer";
const MOD = "123456";

/** Both ends of one live connection: the streamer's ShowSteward ("app") and the page ("mod"). */
async function pair(): Promise<{ app: LiveKeys; page: LiveKeys }> {
  const appPair = await newKeyPair(false);
  const devicePair = await newKeyPair(false);
  const nonces = { page: newNonce(), app: newNonce() };
  const app = await liveKeys(appPair.privateKey, devicePair.publicKey, nonces, CHANNEL, MOD, "app");
  const page = await liveKeys(devicePair.privateKey, appPair.publicKey, nonces, CHANNEL, MOD, "mod");
  if (!app || !page) throw new Error("no keys");
  return { app, page };
}

const welcome: ModAppFrame = {
  t: "welcome",
  me: { userId: MOD, login: "amod", name: "AMod", level: "trusted", ticks: ["chat.watch", "chat.moderate"] },
  channel: { userId: "42", login: CHANNEL, name: "Streamer", live: { since: 1_700_000_000_000, category: "Just Chatting", viewers: 12 } },
  here: [],
};

describe("live frames", () => {
  it("opens what the streamer's ShowSteward sealed, once", async () => {
    const { app, page } = await pair();
    const sealed = await sealFrame(app, welcome);
    expect(await openAppFrame(page, sealed)).toEqual(welcome);
    // The relay sending it again: a replay opens to nothing.
    expect(await openAppFrame(page, sealed)).toBeNull();
  });

  it("drops a frame from another connection, a changed one, and one that isn't a frame", async () => {
    const { app } = await pair();
    const other = await pair();
    const sealed = await sealFrame(app, welcome);
    expect(await openAppFrame(other.page, sealed)).toBeNull();
    const { app: app2, page: page2 } = await pair();
    const good = await sealFrame(app2, welcome);
    const changed = `${good.slice(0, 20)}${good[20] === "A" ? "B" : "A"}${good.slice(21)}`;
    expect(await openAppFrame(page2, changed)).toBeNull();
    expect(await openAppFrame(page2, "not base64url!")).toBeNull();
  });

  it("drops a well-sealed frame that its schema refuses", async () => {
    const { app, page } = await pair();
    expect(await openAppFrame(page, await sealFrame(app, { t: "welcome", me: "nobody" }))).toBeNull();
    expect(await openAppFrame(page, await sealFrame(app, { t: "note", words: "Fine", extra: true }))).toBeNull();
    // The count still moved on for those, so the next good one opens.
    expect(await openAppFrame(page, await sealFrame(app, { t: "note", words: "Fine" }))).toEqual({ t: "note", words: "Fine" });
  });

  it("seals the page's frames for the streamer's ShowSteward, and refuses one the Core would refuse", async () => {
    const { app, page } = await pair();
    const frame: ModPageFrame = { t: "watch", views: ["home", "chat"] };
    const message = JSON.parse(await sealPageFrame(page, frame)) as { type: string; frame: string };
    expect(message.type).toBe("frame");
    expect(modPageFrameSchema.parse(await openFrame(app, message.frame))).toEqual(frame);
    await expect(sealPageFrame(page, { t: "watch", views: ["nowhere"] } as unknown as ModPageFrame)).rejects.toThrow();
  });
});

describe("frames given together (REL-26)", () => {
  it("are opened in order, a large one before the small one after it", async () => {
    const { app, page } = await pair();
    const words = "x".repeat(60_000);
    for (let round = 0; round < 40; round++) {
      const large = await sealFrame(app, { round, words });
      const small = await sealFrame(app, { round });
      expect(await Promise.all([openFrame(page, large), openFrame(page, small)])).toEqual([{ round, words }, { round }]);
    }
  });

  it("are sealed in order, so the first is sent first", async () => {
    const { app, page } = await pair();
    const ready: string[] = [];
    await Promise.all(["x".repeat(60_000), "small"].map((words) => sealFrame(page, { words }).then((frame) => ready.push(frame))));
    for (const length of [60_000, 5]) expect(((await openFrame(app, ready.shift()!)) as { words: string }).words).toHaveLength(length);
  });

  it("one that can't be opened doesn't hold up the next", async () => {
    const { app, page } = await pair();
    const good = await sealFrame(app, { ok: true });
    expect(await Promise.all([openFrame(page, "A".repeat(80)), openFrame(page, good)])).toEqual([null, { ok: true }]);
  });
});

describe("the relay's messages", () => {
  it("reads pong, hello, ready and app, and nothing else", async () => {
    expect(readRelayMessage("pong")).toEqual({ type: "pong" });
    const { publicKey } = await newKeyPair(false);
    const hello = { type: "hello", channel: { userId: "42", login: CHANNEL, name: "Streamer" }, publicKey, appOn: false, at: 1 };
    expect(readRelayMessage(JSON.stringify(hello))).toEqual(hello);
    const ready = { type: "ready", nonce: newNonce(), to: newNonce() };
    expect(readRelayMessage(JSON.stringify(ready))).toEqual(ready);
    expect(readRelayMessage(JSON.stringify({ type: "app", on: true }))).toEqual({ type: "app", on: true });
    expect(readRelayMessage(JSON.stringify({ type: "app", on: true, more: 1 }))).toBeNull();
    expect(readRelayMessage("{not json")).toBeNull();
    expect(readRelayMessage(42)).toBeNull();
    expect(readRelayMessage(JSON.stringify({ ...hello, publicKey: "short" }))).toBeNull();
    expect(readRelayMessage(JSON.stringify({ ...hello, channel: CHANNEL }))).toBeNull();
  });

  it("reads an answer with its question's schema", () => {
    expect(readAnswer("stream.categories", { categories: [{ id: "509658", name: "Just Chatting" }] })).toEqual({
      categories: [{ id: "509658", name: "Just Chatting" }],
    });
    expect(readAnswer("stream.categories", { categories: "all" })).toBeNull();
  });
});

describe("the copy (MV-09)", () => {
  it("opens the copy sealed for this device and this mod only", async () => {
    const device = await newKeyPair(false);
    const copy: ModCopy = {
      at: 1_700_000_000_000,
      level: "helper",
      ticks: ["wheels.change"],
      wheels: [],
      games: null,
      rewards: null,
      points: null,
      outcomes: [],
    };
    const sealed = await sealFor(device.publicKey, `${MODVIEW_SEAL.copy}${CHANNEL} ${MOD}`, copy);
    expect(await openCopy(device, CHANNEL, MOD, sealed)).toEqual(copy);
    expect(await openCopy(device, CHANNEL, "999", sealed)).toBeNull();
    expect(await openCopy(await newKeyPair(false), CHANNEL, MOD, sealed)).toBeNull();
  });
});
