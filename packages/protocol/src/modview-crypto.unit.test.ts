// The mod view's seals, and the keys in the way in to a live page (the relay security review, 2026-12-26). Each test
// is something the relay, which knows every public key and carries every message, must not be able to do.
import { describe, expect, it } from "vitest";
import {
  fromBase64Url,
  liveKeys,
  newKeyPair,
  newNonce,
  openFrame,
  openSealed,
  openSealedFrom,
  sealFor,
  sealFrame,
  sealFrom,
  toBase64Url,
  type LiveKeys,
} from "./modview-crypto.js";
import { MODVIEW_SEAL, MODVIEW_SOCKET, modLiveProtocols, mvLinkAnswerSchema, mvLinkPutSchema, mvPageToRelaySchema, readModLiveProtocols } from "./modview.js";

const INFO = `${MODVIEW_SEAL.held}comedymonkey`;

describe("live keys, made from both ends' own nonces", () => {
  it("are new for ShowSteward whenever its own nonce is, so frames played back with the page's old nonce don't open", async () => {
    const channel = await newKeyPair(true);
    const device = await newKeyPair(true);
    const page = newNonce();
    const app = newNonce();
    const at = async (side: "app" | "mod", nonces: { page: string; app: string }): Promise<LiveKeys> =>
      (side === "app"
        ? await liveKeys(channel.privateKey, device.publicKey, nonces, "comedymonkey", "2001", "app")
        : await liveKeys(device.privateKey, channel.publicKey, nonces, "comedymonkey", "2001", "mod"))!;

    const mods = await at("mod", { page, app });
    const frame = await sealFrame(mods, { t: "act" });
    expect(await openFrame(await at("app", { page, app }), frame)).toEqual({ t: "act" });

    // The relay plays the whole connection back: the page's nonce is the same, ShowSteward's isn't.
    expect(await openFrame(await at("app", { page, app: newNonce() }), frame)).toBeNull();
    // And the other way: what ShowSteward sent before doesn't open in a page that joined again.
    const back = await sealFrame(await at("app", { page, app }), { t: "welcome" });
    expect(await openFrame(await at("mod", { page: newNonce(), app }), back)).toBeNull();
  });

  it("aren't made from a nonce of the wrong length", async () => {
    const pair = await newKeyPair(true);
    const short = toBase64Url(new Uint8Array(31));
    expect(await liveKeys(pair.privateKey, pair.publicKey, { page: short, app: newNonce() }, "c", "1", "app")).toBeNull();
    expect(await liveKeys(pair.privateKey, pair.publicKey, { page: newNonce(), app: "" }, "c", "1", "app")).toBeNull();
  });
});

describe("a held change, sealed by one device", () => {
  it("opens for the channel with that device's key, and for nobody else", async () => {
    const channel = await newKeyPair(true);
    const phone = await newKeyPair(true);
    const computer = await newKeyPair(true);
    const sealed = await sealFrom(phone, channel.publicKey, INFO, { id: "x" });
    expect(await openSealedFrom(channel, [computer.publicKey, phone.publicKey], INFO, sealed)).toEqual({ id: "x" });
    expect(await openSealedFrom(channel, [computer.publicKey], INFO, sealed)).toBeNull();
    expect(await openSealedFrom(channel, [], INFO, sealed)).toBeNull();
    expect(await openSealedFrom(computer, [phone.publicKey], INFO, sealed)).toBeNull();
    expect(await openSealedFrom(channel, [phone.publicKey], `${MODVIEW_SEAL.held}other`, sealed)).toBeNull();
  });

  it("can't be made from public keys alone, as the relay could with the seal before it", async () => {
    const channel = await newKeyPair(true);
    const phone = await newKeyPair(true);
    const forged = await sealFor(channel.publicKey, INFO, { id: "forged" });
    // What the old seal let anybody do with the channel's public key.
    expect(await openSealed(channel, INFO, forged)).toEqual({ id: "forged" });
    expect(await openSealedFrom(channel, [phone.publicKey], INFO, forged)).toBeNull();
    // Nor by a device of the relay's own, named as the mod's.
    const relays = await newKeyPair(true);
    const asPhone = await sealFrom({ privateKey: relays.privateKey, publicKey: phone.publicKey }, channel.publicKey, INFO, { id: "forged" });
    expect(await openSealedFrom(channel, [phone.publicKey], INFO, asPhone)).toBeNull();
  });

  it("doesn't open when anything in it was changed, or when it is cut short", async () => {
    const channel = await newKeyPair(true);
    const phone = await newKeyPair(true);
    const sealed = await sealFrom(phone, channel.publicKey, INFO, { id: "x" });
    const bytes = fromBase64Url(sealed)!;
    bytes[bytes.length - 1]! ^= 1;
    expect(await openSealedFrom(channel, [phone.publicKey], INFO, toBase64Url(bytes))).toBeNull();
    expect(await openSealedFrom(channel, [phone.publicKey], INFO, sealed.slice(0, 40))).toBeNull();
  });
});

describe("the way into GET /v1/mods/live", () => {
  it("carries the session and the device's key in the subprotocols, in letters a browser takes there", async () => {
    const { publicKey } = await newKeyPair(true);
    const session = `2001.${"k".repeat(43)}`;
    const protocols = modLiveProtocols(session, publicKey);
    // RFC 9110's token: what `new WebSocket(address, protocols)` takes.
    for (const each of protocols) expect(each).toMatch(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/);
    expect(protocols[0]).toBe(MODVIEW_SOCKET);
    expect(readModLiveProtocols(protocols.join(", "))).toEqual({ session, publicKey });
  });

  it("is refused without all three", async () => {
    const { publicKey } = await newKeyPair(true);
    const [name, session, device] = modLiveProtocols(`2001.${"k".repeat(43)}`, publicKey) as [string, string, string];
    for (const header of [null, "", name, `${name}, ${session}`, `${name}, ${device}`, `${session}, ${device}`, `${name}, session.2001.short, ${device}`])
      expect(readModLiveProtocols(header), String(header)).toBeNull();
  });
});

describe("new messages between the parts", () => {
  it("parse once each", () => {
    expect(mvPageToRelaySchema.safeParse({ type: "join", nonce: newNonce() }).success).toBe(true);
    expect(mvPageToRelaySchema.safeParse({ type: "hello", session: `2001.${"k".repeat(43)}` }).success).toBe(false);
    expect(mvLinkAnswerSchema.parse({ notYet: ["2001"] })).toEqual({ notYet: ["2001"] });
    expect(mvLinkAnswerSchema.parse({})).toEqual({ notYet: [] });
    const put = { channel: "comedymonkey", name: "ComedyMonkey", publicKey: "B".repeat(87), chosen: [] };
    expect(mvLinkPutSchema.parse({ ...put, dropped: [{ userId: "2001", why: "taken-away" }] }).dropped).toEqual([{ userId: "2001", why: "taken-away" }]);
    expect(mvLinkPutSchema.safeParse({ ...put, dropped: [{ userId: "2001", why: "because" }] }).success).toBe(false);
  });
});
