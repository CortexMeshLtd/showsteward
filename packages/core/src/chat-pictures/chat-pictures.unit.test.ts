/**
 * Twitch's chat pictures: addresses built from Twitch's own templates and lists, only Twitch's two picture
 * servers fetched, size-capped, kept within bounds, failures asked again after a while, and every list read
 * again after the streamer switches channel. Helix and the network are stubs; the picture fetcher is the real
 * one (shared-chat/picture.ts) over a stub fetch where its checks are under test.
 */
import { overlayChatPicturePath, overlayChatPictureRequest, overlayEmoteOf, overlayEmotePath, type ChatPictureRequest } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { HelixRequest } from "../helix/index.js";
import { TwitchApiError } from "../helix/index.js";
import type { StreamAnswer } from "../overlay-server/index.js";
import { silentLogger } from "../ports/index.js";
import { createPictureFetcher, MAX_PICTURE_BYTES } from "../shared-chat/index.js";
import { CHAT_PICTURE_URL, createChatPictures, MAX_PICTURES, overlayChatPictureSource, PICTURE_RETRY_MS, pictureBytes, TABLE_RETRY_MS } from "./index.js";

const CDN = "https://static-cdn.jtvnw.net";
const CHEER = "https://d3aqoihi2n8ty8.cloudfront.net/actions/cheer";
const pic = (url: string): string => `data:image/png;base64,${Buffer.from(url).toString("base64")}`;

const badgeSet = (setId: string, versions: { id: string; at: string; title: string }[]) => ({
  set_id: setId,
  versions: versions.map((v) => ({
    id: v.id,
    image_url_1x: `${CDN}/badges/v1/${v.at}/1`,
    image_url_2x: `${CDN}/badges/v1/${v.at}/2`,
    image_url_4x: `${CDN}/badges/v1/${v.at}/3`,
    title: v.title,
    description: v.title,
    click_action: null,
    click_url: null,
  })),
});
const GLOBAL = {
  data: [
    badgeSet("moderator", [{ id: "1", at: "mod-uuid", title: "Moderator" }]),
    badgeSet("subscriber", [{ id: "12", at: "plain-sub", title: "Subscriber" }]),
  ],
};
const channelBadges = (who: string) => ({ data: [badgeSet("subscriber", [{ id: "12", at: `${who}-sub-12`, title: "1-Year Subscriber" }])] });
const cheerImages = (prefix: string, bits: number) =>
  Object.fromEntries(
    (["dark", "light"] as const).map((theme) => [
      theme,
      Object.fromEntries(
        (["animated", "static"] as const).map((kind) => [
          kind,
          Object.fromEntries(
            ["1", "1.5", "2", "3", "4"].map((s) => [s, `${CHEER}/${prefix}/${theme}/${kind}/${bits}/${s}.${kind === "animated" ? "gif" : "png"}`]),
          ),
        ]),
      ),
    ]),
  );
const CHEERMOTES = {
  data: [
    {
      prefix: "Cheer",
      tiers: [1, 100, 1000].map((min) => ({
        min_bits: min,
        id: String(min),
        color: min === 100 ? "#9c3ee8" : "#979797",
        images: cheerImages("cheer", min),
        can_cheer: true,
        show_in_bits_card: true,
      })),
      type: "global_first_party",
      order: 1,
      last_updated: "2018-05-22T00:06:04Z",
      is_charitable: false,
    },
  ],
};

function setup(options: { failFetch?: (url: string) => boolean; badges?: (path: string, query: HelixRequest["query"]) => unknown } = {}) {
  let time = Date.UTC(2026, 11, 22, 20, 0);
  let channel: string | null = "1001";
  const watchers = new Set<() => void>();
  const asked: { path: string; query: HelixRequest["query"]; background?: boolean }[] = [];
  const fetched: string[] = [];
  let helixDown = false;
  const helix = {
    request<T>(_slot: string, req: HelixRequest): Promise<{ status: number; body: T }> {
      asked.push({ path: req.path, query: req.query, ...(req.background ? { background: true } : {}) });
      if (helixDown) return Promise.reject(new TwitchApiError("twitch-unavailable", "Twitch could not be reached.", { slot: "broadcaster" }));
      const body =
        options.badges?.(req.path, req.query) ??
        (req.path === "chat/badges/global"
          ? GLOBAL
          : req.path === "chat/badges"
            ? channelBadges(String(req.query?.broadcaster_id))
            : req.path === "bits/cheermotes"
              ? CHEERMOTES
              : null);
      return Promise.resolve({ status: 200, body: body as T });
    },
  };
  const pictures = createChatPictures({
    helix,
    channel: () => channel,
    watchChannel: (l) => {
      watchers.add(l);
      return () => watchers.delete(l);
    },
    fetchPicture: (url) => {
      fetched.push(url);
      return Promise.resolve(options.failFetch?.(url) ? null : pic(url));
    },
    clock: { now: () => new Date(time) },
    logger: silentLogger,
  });
  return {
    pictures,
    get: (r: ChatPictureRequest) => pictures.get(r),
    asked,
    fetched,
    pass: (ms: number) => void (time += ms),
    setHelixDown: (down: boolean) => void (helixDown = down),
    switchTo: (id: string | null) => {
      channel = id;
      for (const w of [...watchers]) w();
    },
  };
}

describe("chat pictures: emotes", () => {
  it("builds Twitch's address, keeps the picture, and asks again for a failed one only after a while", async () => {
    let failing = true;
    const h = setup({ failFetch: (url) => failing && url.includes("/animated/") });
    expect(await h.get({ kind: "emote", id: "25", animated: false, theme: "dark" })).toEqual({ picture: pic(`${CDN}/emoticons/v2/25/static/dark/2.0`) });
    await h.get({ kind: "emote", id: "25", animated: false, theme: "dark" });
    expect(h.fetched).toEqual([`${CDN}/emoticons/v2/25/static/dark/2.0`]);

    // A moving one tries 56 px, then 28 px, so a big GIF still fits; both failing gives no picture.
    expect(await h.get({ kind: "emote", id: "emotesv2_ab12", animated: true, theme: "light" })).toEqual({ picture: null });
    expect(h.fetched.slice(1)).toEqual([`${CDN}/emoticons/v2/emotesv2_ab12/animated/light/2.0`, `${CDN}/emoticons/v2/emotesv2_ab12/animated/light/1.0`]);
    failing = false;
    await h.get({ kind: "emote", id: "emotesv2_ab12", animated: true, theme: "light" });
    expect(h.fetched).toHaveLength(3);
    h.pass(PICTURE_RETRY_MS);
    expect((await h.get({ kind: "emote", id: "emotesv2_ab12", animated: true, theme: "light" })).picture).toBe(
      pic(`${CDN}/emoticons/v2/emotesv2_ab12/animated/light/2.0`),
    );

    // An id that could leave the address is never asked about.
    expect(await h.get({ kind: "emote", id: "../../evil", animated: false, theme: "dark" })).toEqual({ picture: null });
    expect(h.fetched).toHaveLength(4);
  });

  it("forgets the oldest picture past its bound, and fetches it again when asked", async () => {
    const h = setup();
    for (let i = 0; i <= MAX_PICTURES; i++) await h.get({ kind: "emote", id: String(i), animated: false, theme: "dark" });
    expect(h.fetched).toHaveLength(MAX_PICTURES + 1);
    await h.get({ kind: "emote", id: String(MAX_PICTURES), animated: false, theme: "dark" });
    expect(h.fetched).toHaveLength(MAX_PICTURES + 1);
    await h.get({ kind: "emote", id: "0", animated: false, theme: "dark" });
    expect(h.fetched).toHaveLength(MAX_PICTURES + 2);
  });
});

describe("chat pictures: badges", () => {
  it("draws the channel's own version over Twitch's global one, with Twitch's title, reading each list once", async () => {
    const h = setup();
    const [sub, mod] = await Promise.all([
      h.get({ kind: "badge", setId: "subscriber", version: "12" }),
      h.get({ kind: "badge", setId: "moderator", version: "1" }),
      h.get({ kind: "badge", setId: "subscriber", version: "12" }),
    ]);
    expect(sub).toEqual({ picture: pic(`${CDN}/badges/v1/1001-sub-12/2`), title: "1-Year Subscriber" });
    expect(mod).toEqual({ picture: pic(`${CDN}/badges/v1/mod-uuid/2`), title: "Moderator" });
    expect(h.asked).toEqual([
      { path: "chat/badges", query: { broadcaster_id: "1001" }, background: true },
      { path: "chat/badges/global", query: undefined, background: true },
    ]);
    // Another channel in shared chat: its own list.
    expect((await h.get({ kind: "badge", setId: "subscriber", version: "12", channel: "2101" })).picture).toBe(pic(`${CDN}/badges/v1/2101-sub-12/2`));
    expect(await h.get({ kind: "badge", setId: "bits", version: "100" })).toEqual({ picture: null });
    expect(h.asked).toHaveLength(3);
  });

  it("reads the lists again after a switch to another channel (lesson 41)", async () => {
    const h = setup();
    expect((await h.get({ kind: "badge", setId: "subscriber", version: "12" })).picture).toBe(pic(`${CDN}/badges/v1/1001-sub-12/2`));
    h.switchTo("1001");
    await h.get({ kind: "badge", setId: "subscriber", version: "12" });
    expect(h.asked).toHaveLength(1);
    h.switchTo("4004");
    expect((await h.get({ kind: "badge", setId: "subscriber", version: "12" })).picture).toBe(pic(`${CDN}/badges/v1/4004-sub-12/2`));
    // Going back reads that channel again, and the global list too.
    h.switchTo("1001");
    await h.get({ kind: "badge", setId: "moderator", version: "1" });
    expect(h.asked.map((a) => `${a.path}?${String(a.query?.broadcaster_id ?? "")}`)).toEqual([
      "chat/badges?1001",
      "chat/badges?4004",
      "chat/badges?1001",
      "chat/badges/global?",
    ]);
  });

  it("after a failed read gives no picture, not Twitch's plain one, and reads again only after a minute", async () => {
    const h = setup();
    h.setHelixDown(true);
    expect(await h.get({ kind: "badge", setId: "subscriber", version: "12" })).toEqual({ picture: null });
    h.setHelixDown(false);
    expect(await h.get({ kind: "badge", setId: "subscriber", version: "12" })).toEqual({ picture: null });
    expect(h.asked).toHaveLength(1);
    expect(h.fetched).toEqual([]);
    h.pass(TABLE_RETRY_MS);
    expect((await h.get({ kind: "badge", setId: "subscriber", version: "12" })).picture).toBe(pic(`${CDN}/badges/v1/1001-sub-12/2`));
  });

  it("refuses a badge picture on any server but Twitch's", async () => {
    const h = setup({
      badges: (path) =>
        path === "chat/badges"
          ? {
              data: [
                {
                  set_id: "vip",
                  versions: [{ id: "1", image_url_1x: "https://evil.example/1", image_url_2x: "http://static-cdn.jtvnw.net/vip/2", title: "VIP" }],
                },
              ],
            }
          : undefined,
    });
    expect(await h.get({ kind: "badge", setId: "vip", version: "1" })).toEqual({ picture: null });
    expect(h.fetched).toEqual([]);
  });
});

describe("chat pictures: cheermotes", () => {
  it("picks the tier, theme and motion, and gives the tier's colour even without a picture", async () => {
    const h = setup({ failFetch: (url) => url.includes("/light/") });
    expect(await h.get({ kind: "cheermote", prefix: "cheer", tier: 100, animated: false, theme: "dark" })).toEqual({
      picture: pic(`${CHEER}/cheer/dark/static/100/2.png`),
      colour: "#9c3ee8",
    });
    expect(await h.get({ kind: "cheermote", prefix: "cheer", tier: 1000, animated: true, theme: "light" })).toEqual({ picture: null, colour: "#979797" });
    expect(h.fetched.slice(1)).toEqual([`${CHEER}/cheer/light/animated/1000/2.gif`, `${CHEER}/cheer/light/animated/1000/1.gif`]);
    expect(await h.get({ kind: "cheermote", prefix: "nosuch", tier: 100, animated: false, theme: "dark" })).toEqual({ picture: null });
    expect(h.asked).toEqual([{ path: "bits/cheermotes", query: { broadcaster_id: "1001" }, background: true }]);
  });
});

describe("chat pictures: the fetcher", () => {
  const answer = (type: string, bytes: number, length?: number) => ({
    ok: true,
    headers: { get: (name: string) => (name === "content-type" ? type : name === "content-length" ? String(length ?? bytes) : null) },
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(bytes)),
  });

  it("fetches only Twitch's two picture servers, without redirects, only pictures, within the size cap", async () => {
    const calls: { url: string; redirect: string }[] = [];
    let next = answer("image/gif", 10);
    const fetcher = createPictureFetcher((url, init) => {
      calls.push({ url, redirect: init.redirect });
      return Promise.resolve(next);
    }, CHAT_PICTURE_URL);
    expect(await fetcher(`${CHEER}/cheer/dark/animated/1/1.gif`)).toMatch(/^data:image\/gif;base64,/);
    expect(await fetcher(`${CDN}/emoticons/v2/25/static/dark/2.0`)).toMatch(/^data:image\/gif;base64,/);
    expect(calls).toEqual([
      { url: `${CHEER}/cheer/dark/animated/1/1.gif`, redirect: "error" },
      { url: `${CDN}/emoticons/v2/25/static/dark/2.0`, redirect: "error" },
    ]);
    for (const url of [
      "https://evil.example/a.png",
      "http://static-cdn.jtvnw.net/a.png",
      "https://static-cdn.jtvnw.net.evil.example/a.png",
      `${CDN}/a.png?x=1`,
    ])
      expect(await fetcher(url)).toBeNull();
    expect(calls).toHaveLength(2);
    next = answer("text/html", 10);
    expect(await fetcher(`${CDN}/a.png`)).toBeNull();
    next = answer("image/png", MAX_PICTURE_BYTES + 1, 0);
    expect(await fetcher(`${CDN}/a.png`)).toBeNull();
    next = answer("image/png", 10, MAX_PICTURE_BYTES + 1);
    expect(await fetcher(`${CDN}/a.png`)).toBeNull();

    // Shared chat's and raids' fetcher is not widened: the cheermote server stays out.
    const plain = createPictureFetcher(() => Promise.resolve(answer("image/png", 10)));
    expect(await plain(`${CHEER}/cheer/dark/animated/1/1.gif`)).toBeNull();
  });

  it("with no fetcher (a Core built with a fake Twitch) asks Twitch for nothing", async () => {
    const asked: string[] = [];
    const pictures = createChatPictures({
      helix: { request: (_slot, req) => (asked.push(req.path), Promise.resolve({ status: 200, body: GLOBAL as never })) },
      channel: () => "1001",
      watchChannel: () => () => {},
      clock: { now: () => new Date(0) },
      logger: silentLogger,
    });
    expect(await pictures.get({ kind: "badge", setId: "moderator", version: "1" })).toEqual({ picture: null });
    expect(await pictures.get({ kind: "cheermote", prefix: "cheer", tier: 100, animated: false, theme: "dark" })).toEqual({ picture: null });
    expect(asked).toEqual([]);
  });

  it("fetches a few at once and the rest in turn", async () => {
    const waiting: (() => void)[] = [];
    let started = 0;
    const pictures = createChatPictures({
      helix: { request: () => Promise.resolve({ status: 200, body: null as never }) },
      channel: () => "1001",
      watchChannel: () => () => {},
      fetchPicture: (url) => {
        started++;
        return new Promise((done) => waiting.push(() => done(pic(url))));
      },
      clock: { now: () => new Date(0) },
      logger: silentLogger,
    });
    const asks = Array.from({ length: 10 }, (_, i) => pictures.get({ kind: "emote", id: String(i), animated: false, theme: "dark" }));
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toBe(6);
    while (waiting.length > 0) {
      waiting.shift()!();
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(started).toBe(10);
    expect((await Promise.all(asks)).every((a) => a.picture !== null)).toBe(true);
  });
});

describe("chat pictures: the overlay's chat (O-03, Stage 2)", () => {
  const read = async (answer: StreamAnswer | null): Promise<{ type: string | undefined; bytes: string } | null> => {
    if (!answer?.body) return null;
    const chunks: Buffer[] = [];
    for await (const chunk of answer.body) chunks.push(Buffer.from(chunk as Buffer));
    return { type: answer.headers["Content-Type"], bytes: Buffer.concat(chunks).toString() };
  };
  const key = (path: string | null): string => (path ?? "").replace("/chat-pictures/", "");

  it("names each badge and cheermote by one key, which reads back to the same picture, and refuses every other spelling", () => {
    const badge = { kind: "badge", setId: "moderator", version: "1" } as const;
    const cheer = { kind: "cheermote", prefix: "cheer", tier: 100, animated: true, theme: "light", channel: "2101" } as const;
    expect(overlayChatPicturePath(badge)).toBe("/chat-pictures/b..moderator.1");
    expect(overlayChatPicturePath(cheer)).toBe("/chat-pictures/c.2101.cheer.100.a.light");
    expect(overlayChatPictureRequest("b..moderator.1")).toEqual(badge);
    expect(overlayChatPictureRequest("c.2101.cheer.100.a.light")).toEqual(cheer);
    // Nothing outside Twitch's tokens is read.
    expect(overlayChatPicturePath({ kind: "badge", setId: "../x", version: "1" })).toBeNull();
    for (const bad of [
      "e..25",
      "b.moderator.1",
      "b..moderator.1.2",
      "c..Cheer.100.a.dark",
      "c..cheer.0100.a.dark",
      "c..cheer.100.x.dark",
      "c..cheer.100.a.blue",
      "c..cheer.99999999.a.dark",
      "b..mod%2F.1",
      "",
    ])
      expect(overlayChatPictureRequest(bad), bad).toBeNull();
    expect([overlayEmotePath("emotesv2_ab12"), overlayEmoteOf("e.emotesv2_ab12")]).toEqual(["/chat-pictures/e.emotesv2_ab12", "emotesv2_ab12"]);
    for (const bad of ["../x", "", "a.b", "a".repeat(129), "a%2Fb"]) expect([overlayEmotePath(bad), overlayEmoteOf(`e.${bad}`)], bad).toEqual([null, null]);
  });

  it("serves an emote for a chat look, moving where Twitch has it moving, and a smaller one when that is too big", async () => {
    const serving = (failFetch?: (url: string) => boolean) => {
      const h = setup({ failFetch });
      const source = overlayChatPictureSource({ pictures: h.pictures, channel: () => null, sharedChannel: () => false, logger: silentLogger });
      return { h, ask: (path: string | null) => source(key(path), undefined, new AbortController().signal) };
    };
    const [big, small, still] = ["default/dark/2.0", "default/dark/1.0", "static/dark/2.0"].map((kind) => `${CDN}/emoticons/v2/25/${kind}`);
    const { h, ask } = serving();
    expect(await read(await ask(overlayEmotePath("25")))).toEqual({ type: "image/png", bytes: big });
    expect(await ask("e.no/../25")).toBeNull();
    expect(h.fetched).toEqual([big]);

    const tooBig = serving((url) => url === big);
    expect(await read(await tooBig.ask(overlayEmotePath("25")))).toEqual({ type: "image/png", bytes: small });
    expect(tooBig.h.fetched).toEqual([big, small]);
    // Neither size fits: the one that stands still.
    const bothTooBig = serving((url) => url !== still);
    expect(await read(await bothTooBig.ask(overlayEmotePath("25")))).toEqual({ type: "image/png", bytes: still });
    expect(bothTooBig.h.fetched).toEqual([big, small, still]);
  });

  it("serves the chat panel's picture by its key, for your channel and the shared chat's only, and nothing for what Twitch doesn't list", async () => {
    const h = setup();
    let shared: string[] = [];
    const source = overlayChatPictureSource({ pictures: h.pictures, channel: () => "1001", sharedChannel: (id) => shared.includes(id), logger: silentLogger });
    const signal = new AbortController().signal;
    const ask = (path: string | null) => source(key(path), undefined, signal);

    expect(await read(await ask(overlayChatPicturePath({ kind: "badge", setId: "subscriber", version: "12" })))).toEqual({
      type: "image/png",
      bytes: `${CDN}/badges/v1/1001-sub-12/2`,
    });
    expect(await read(await ask(overlayChatPicturePath({ kind: "badge", setId: "moderator", version: "1", channel: "1001" })))).toEqual({
      type: "image/png",
      bytes: `${CDN}/badges/v1/mod-uuid/2`,
    });
    expect(await read(await ask(overlayChatPicturePath({ kind: "cheermote", prefix: "cheer", tier: 100, animated: true, theme: "dark" })))).toEqual({
      type: "image/png",
      bytes: `${CHEER}/cheer/dark/animated/100/2.gif`,
    });
    // Not one of Twitch's: not found, so the page keeps the word.
    expect(await ask(overlayChatPicturePath({ kind: "badge", setId: "moderator", version: "7" }))).toBeNull();
    expect(await ask("e..25")).toBeNull();
    // A channel the overlay shows no lines from: Twitch is not asked for its list.
    const before = h.asked.length;
    expect(await ask(overlayChatPicturePath({ kind: "badge", setId: "subscriber", version: "12", channel: "6666" }))).toBeNull();
    expect(h.asked).toHaveLength(before);
    shared = ["6666"];
    expect(await read(await ask(overlayChatPicturePath({ kind: "badge", setId: "subscriber", version: "12", channel: "6666" })))).toEqual({
      type: "image/png",
      bytes: `${CDN}/badges/v1/6666-sub-12/2`,
    });
  });

  it("reads only a picture's data: URL as bytes", () => {
    expect(pictureBytes(pic("x"))).toEqual({ type: "image/png", bytes: Buffer.from("x") });
    expect(pictureBytes("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(pictureBytes("https://static-cdn.jtvnw.net/x.png")).toBeNull();
  });
});
