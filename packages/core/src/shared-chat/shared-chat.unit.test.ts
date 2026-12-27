/**
 * Shared chat (D-35) with the real Helix client, sign-in and chat log against the fake Twitch. The
 * event connection is a stub that hands over notifications; the overlay and the picture fetcher
 * are stubs too. Nothing reaches the network.
 */
import type { ChatLinePayload } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createChatLog } from "../chat/index.js";
import type { EventSub, TwitchNotification } from "../eventsub/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger, type HttpResponse } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type Settings } from "../settings/index.js";
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { mapTwitchEvent } from "../twitch-events/index.js";
import { createPictureFetcher, createSharedChat, sharedChatArea, sharedNoticeWords } from "./index.js";
import { LATE_LINES_MS, SHARED_CHAT_SUBSCRIPTIONS } from "./shared-chat.js";

const streamer: FakeUser = { id: "1001", login: "comedymonkey", displayName: "comedymonkey" };
const answer = (status: number, body?: unknown): HttpResponse => ({
  status,
  headers: { "ratelimit-remaining": "799" },
  body: body === undefined ? "" : JSON.stringify(body),
});
const KAT = { broadcaster_user_id: "2101", broadcaster_user_login: "kettle_kat", broadcaster_user_name: "Kettle_Kat" };
const ROOK = { broadcaster_user_id: "2102", broadcaster_user_login: "rookwood_live", broadcaster_user_name: "Rookwood_live" };
const ME = { broadcaster_user_id: "1001", broadcaster_user_login: "comedymonkey", broadcaster_user_name: "comedymonkey" };
const KAT_PICTURE = "https://static-cdn.jtvnw.net/jtv_user_pictures/kat-profile_image-300x300.png";

let serial = 0;
const note = (type: string, event: Record<string, unknown>): TwitchNotification => ({
  messageId: `n-${++serial}`,
  subscriptionId: "s-1",
  type,
  version: "1",
  timestamp: Date.UTC(2026, 11, 18, 21, 10),
  event: { broadcaster_user_id: "1001", broadcaster_user_login: "comedymonkey", broadcaster_user_name: "comedymonkey", ...event },
});
const session = (type: "begin" | "update", participants: Record<string, string>[]) =>
  note(`channel.shared_chat.${type}`, {
    session_id: "sess-1",
    host_broadcaster_user_id: "1001",
    host_broadcaster_user_login: "comedymonkey",
    host_broadcaster_user_name: "comedymonkey",
    participants,
  });
const fromKat = (id: string, text: string, more: Record<string, unknown> = {}) => ({
  chatter_user_id: "3003",
  chatter_user_login: "lanternfish",
  chatter_user_name: "lanternfish",
  message_id: id,
  message: { text, fragments: [{ type: "text", text }] },
  badges: [],
  color: "#7FD1FF",
  reply: null,
  source_broadcaster_user_id: KAT.broadcaster_user_id,
  source_broadcaster_user_login: KAT.broadcaster_user_login,
  source_broadcaster_user_name: KAT.broadcaster_user_name,
  source_message_id: `src-${id}`,
  source_badges: [{ set_id: "subscriber", id: "6", info: "6" }],
  ...more,
});

async function setup(settings?: Settings) {
  const h = await createTwitchHarness();
  await h.signIn(streamer, []);
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  h.twitch.route("GET /helix/users", (_req, url) =>
    answer(200, {
      data: url.searchParams.getAll("id").includes(KAT.broadcaster_user_id)
        ? [{ id: KAT.broadcaster_user_id, login: KAT.broadcaster_user_login, display_name: KAT.broadcaster_user_name, profile_image_url: KAT_PICTURE }]
        : [],
    }),
  );
  /** The participants of the session Twitch says is running now. */
  const running: { ids: string[] | null } = { ids: null };
  h.twitch.route("GET /helix/shared_chat/session", () =>
    answer(200, { data: running.ids ? [{ session_id: "sess-1", participants: running.ids.map((id) => ({ broadcaster_id: id })) }] : [] }),
  );
  const log = createChatLog({ limit: 50 });
  let notify: (n: TwitchNotification) => void = () => undefined;
  const declared: [string, string | null][] = [];
  const eventSub = {
    declare: (d: { type: string; feature: string | null }) => (declared.push([d.type, d.feature]), () => undefined),
    onNotification: (listener: (n: TwitchNotification) => void) => ((notify = listener), () => undefined),
    state: () => connection(false),
    subscribe: (listener: (s: ReturnType<EventSub["state"]>) => void) => ((connect = listener), () => undefined),
  };
  let connect: (s: ReturnType<EventSub["state"]>) => void = () => undefined;
  const connection = (on: boolean): ReturnType<EventSub["state"]> =>
    ({ state: on ? "connected" : "reconnecting", active: on ? SHARED_CHAT_SUBSCRIPTIONS : [] }) as unknown as ReturnType<EventSub["state"]>;
  const reconnect = async (): Promise<void> => {
    connect(connection(false));
    connect(connection(true));
    await h.time.settle();
  };
  const shown: ChatLinePayload[] = [];
  const removed: string[][] = [];
  const displays: string[] = [];
  const fetched: string[] = [];
  const shared = createSharedChat({
    helix,
    auth: h.auth,
    eventSub,
    lines: log,
    rememberDisplay: (id) => void displays.push(id),
    overlay: { show: (line) => void shown.push(line), remove: (ids) => void removed.push([...ids]) },
    fetchPicture: (url) => (fetched.push(url), Promise.resolve("data:image/png;base64,AAAA")),
    ...(settings ? { settings } : {}),
    clock: h.time.clock,
    logger: silentLogger,
  });
  shared.start();
  const notices = (): string[] => log.state().entries.flatMap((e) => (e.notice ? [e.notice] : []));
  return { ...h, shared, log, declared, shown, removed, displays, fetched, notices, running, reconnect, notify: (n: TwitchNotification) => notify(n) };
}

describe("shared chat", () => {
  it("says when it starts, changes and ends, and shows other channels' messages with their channel, never as events", async () => {
    const { shared, log, declared, shown, displays, notices, notify, time } = await setup();
    expect(declared).toEqual([
      ["channel.shared_chat.begin", null],
      ["channel.shared_chat.update", null],
      ["channel.shared_chat.end", null],
    ]);
    notify(session("begin", [ME, KAT, ROOK]));
    await time.settle();
    expect(shared.state()).toEqual({
      active: true,
      showOthers: true,
      channels: [
        { id: "2101", login: "kettle_kat", name: "Kettle_Kat" },
        { id: "2102", login: "rookwood_live", name: "Rookwood_live" },
      ],
    });

    const message = note("channel.chat.message", fromKat("m-1", "!hype"));
    notify(message);
    // The Twitch mapper never makes it an event, so no command, rule, alert or points see it.
    expect(mapTwitchEvent(message.type, message.version, message.event)).toMatchObject({ status: "ignored" });
    const line = log.state().entries.find((e) => e.key === "m:m-1")!;
    expect(line).toMatchObject({
      text: "!hype",
      user: { id: "3003", login: "lanternfish", roles: ["subscriber"] },
      source: { id: "2101", name: "Kettle_Kat" },
      fromShowSteward: false,
    });
    expect(displays).toEqual(["m-1"]);
    expect(shown).toEqual([
      expect.objectContaining({ id: "m-1", name: "lanternfish", badges: ["subscriber"], source: { name: "Kettle_Kat", picture: KAT_PICTURE } }),
    ]);

    // The streamer's own chat during a shared session is not this module's.
    notify(note("channel.chat.message", fromKat("m-own", "hello", { source_broadcaster_user_id: "1001" })));
    notify(note("channel.chat.message", fromKat("m-none", "hello", { source_broadcaster_user_id: null })));
    expect(log.state().entries.some((e) => e.key === "m:m-own" || e.key === "m:m-none")).toBe(false);

    // A sub in another channel's chat: one grey line, no alert.
    notify(
      note("channel.chat.notification", {
        ...fromKat("m-sub", ""),
        chatter_user_name: "brickbybrick",
        notice_type: "shared_chat_sub",
      }),
    );
    notify(session("update", [ME, KAT]));
    notify(note("channel.shared_chat.end", { session_id: "sess-1" }));
    expect(notices()).toEqual([
      "Shared chat started. Kettle_Kat and Rookwood_live joined you.",
      "In Kettle_Kat's chat: brickbybrick subscribed. No alert plays for it here.",
      "Shared chat changed. Now with Kettle_Kat.",
      "Shared chat ended. Chat is just yours again.",
    ]);
    expect(shared.state()).toMatchObject({ active: false, channels: [] });
  });

  it("asks Twitch what is running after each reconnect, as it does not send again what was missed", async () => {
    const { shared, notices, running, reconnect, notify } = await setup();
    running.ids = ["1001", "2101"];
    await reconnect();
    expect(shared.state()).toMatchObject({ active: true, channels: [{ id: "2101", login: "kettle_kat", name: "Kettle_Kat" }] });
    notify(session("update", [ME, KAT, ROOK]));

    running.ids = null; // it ended while the connection was away
    await reconnect();
    expect(shared.state()).toMatchObject({ active: false, channels: [] });
    expect(notices().at(-1)).toBe("Shared chat ended. Chat is just yours again.");
  });

  it("a message on its way when shared chat ended does not start it again", async () => {
    const { shared, log, notify, time } = await setup();
    notify(session("begin", [ME, KAT]));
    notify(note("channel.shared_chat.end", { session_id: "sess-1" }));
    notify(note("channel.chat.message", fromKat("m-late", "bye")));
    expect(shared.state().active).toBe(false);
    expect(log.state().entries.some((e) => e.key === "m:m-late")).toBe(false);
    await time.advance(LATE_LINES_MS);
    notify(note("channel.chat.message", fromKat("m-new", "back again")));
    expect(shared.state().active).toBe(true);
  });

  it("forgets the session when another channel signs in", async () => {
    const { shared, signIn, notify } = await setup();
    notify(session("begin", [ME, KAT]));
    await signIn({ id: "1002", login: "other", displayName: "Other" }, [], undefined, true);
    expect(shared.state()).toMatchObject({ active: false, channels: [] });
  });

  it("Show other channels off takes their lines off the overlay and sends no more; pictures are fetched once", async () => {
    const { shared, log, shown, removed, fetched, notify } = await setup();
    // No begin event seen (shared chat started before ShowSteward did): the first message starts it.
    notify(note("channel.chat.message", fromKat("m-1", "hi comedymonkey chat!!")));
    expect(shared.state()).toMatchObject({ active: true, channels: [{ id: "2101" }] });
    expect(await shared.setShowOthers(false)).toMatchObject({ showOthers: false });
    expect(removed).toEqual([["m-1"]]);
    notify(note("channel.chat.message", fromKat("m-2", "whose base is the lighthouse")));
    expect(shown.map((l) => l.id)).toEqual(["m-1"]);
    // The chat panel keeps them, to show again when the switch is turned on.
    expect(
      log
        .state()
        .entries.filter((e) => e.source)
        .map((e) => e.key),
    ).toEqual(["m:m-1", "m:m-2"]);

    await expect(shared.picture("2101")).resolves.toBe("data:image/png;base64,AAAA");
    await expect(shared.picture("2101")).resolves.toBe("data:image/png;base64,AAAA");
    expect(fetched).toEqual([KAT_PICTURE]);
    await expect(shared.picture("2102")).resolves.toBeNull();
  });

  it("keeps Show other channels across a restart", async () => {
    const fs = createMemoryFileSystem();
    const clock = { now: () => new Date(Date.UTC(2026, 11, 18, 20)) };
    const open = async (): Promise<Settings> => {
      const settings = createSettings({ root: "/s", clock, logger: silentLogger, areas: [sharedChatArea], fs });
      await settings.open();
      return settings;
    };
    const first = await open();
    const before = await setup(first);
    expect(before.shared.state().showOthers).toBe(true);
    expect(await before.shared.setShowOthers(false)).toMatchObject({ showOthers: false });
    before.shared.stop();
    await first.flush();

    const after = await setup(await open());
    expect(after.shared.state().showOthers).toBe(false);
    // Off before shared chat starts: none of the other channels' lines reach the overlay.
    after.notify(note("channel.chat.message", fromKat("m-1", "hi comedymonkey chat!!")));
    expect(after.shared.state()).toMatchObject({ active: true, showOthers: false });
    expect(after.shown).toEqual([]);
  });

  it("words other channels' subs, gifts and raids, and fetches only Twitch's own pictures", async () => {
    const base = { source_broadcaster_user_name: "Rookwood_live", chatter_user_name: "pebble_pip" };
    expect(sharedNoticeWords({ ...base, notice_type: "shared_chat_community_sub_gift", shared_chat_community_sub_gift: { total: 5 } })).toBe(
      "In Rookwood_live's chat: pebble_pip gifted 5 subs. No alert plays for it here.",
    );
    expect(sharedNoticeWords({ ...base, notice_type: "shared_chat_sub_gift", chatter_is_anonymous: true })).toBe(
      "In Rookwood_live's chat: Someone gifted a sub. No alert plays for it here.",
    );
    expect(sharedNoticeWords({ ...base, notice_type: "shared_chat_announcement" })).toBeNull();
    expect(sharedNoticeWords({ ...base, notice_type: "sub" })).toBeNull();

    const asked: string[] = [];
    const fetchPicture = createPictureFetcher((url) => {
      asked.push(url);
      const type = url.endsWith(".txt") ? "text/plain" : "image/png";
      return Promise.resolve({
        ok: true,
        headers: { get: (n: string) => (n === "content-type" ? type : null) },
        arrayBuffer: () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer),
      });
    });
    await expect(fetchPicture(KAT_PICTURE)).resolves.toBe("data:image/png;base64,AQID");
    await expect(fetchPicture("https://example.com/kat.png")).resolves.toBeNull();
    await expect(fetchPicture("https://static-cdn.jtvnw.net/kat.txt")).resolves.toBeNull();
    expect(asked).toEqual([KAT_PICTURE, "https://static-cdn.jtvnw.net/kat.txt"]);
  });
});
