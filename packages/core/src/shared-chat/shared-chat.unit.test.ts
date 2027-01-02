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
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { createPictureFetcher, createSharedChat, sharedNoticeWords } from "./index.js";
import { SHARED_CHAT_SUBSCRIPTIONS } from "./shared-chat.js";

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
const session = (type: "begin" | "update", participants: Record<string, string>[], host: Record<string, string> = ME) =>
  note(`channel.shared_chat.${type}`, {
    session_id: "sess-1",
    host_broadcaster_user_id: host.broadcaster_user_id,
    host_broadcaster_user_login: host.broadcaster_user_login,
    host_broadcaster_user_name: host.broadcaster_user_name,
    participants,
  });

async function setup() {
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
  const eventSub = {
    declare: () => () => undefined,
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
  const displays: string[] = [];
  const fetched: string[] = [];
  const shared = createSharedChat({
    helix,
    auth: h.auth,
    eventSub,
    lines: log,
    rememberDisplay: (id) => void displays.push(id),
    overlay: { show: (line) => void shown.push(line), remove: () => undefined },
    fetchPicture: (url) => (fetched.push(url), Promise.resolve("data:image/png;base64,AAAA")),
    clock: h.time.clock,
    logger: silentLogger,
  });
  shared.start();
  const notices = (): string[] => log.state().entries.flatMap((e) => (e.notice ? [e.notice] : []));
  return { ...h, shared, shown, displays, fetched, notices, running, reconnect, notify: (n: TwitchNotification) => notify(n) };
}

describe("shared chat", () => {
  it("names the host from the list when Twitch gives no name with it, and nobody when it is not there either", async () => {
    const { notices, notify } = await setup();
    const joined = (participants: Record<string, string>[], host: Record<string, string>): string | undefined => {
      notify(session("begin", participants, host));
      const said = notices().at(-1);
      notify(note("channel.shared_chat.end", { session_id: "sess-1" }));
      return said;
    };
    const nameless = (id: string) => ({ broadcaster_user_id: id, broadcaster_user_login: "", broadcaster_user_name: "" });
    expect(joined([KAT, ME, ROOK], nameless("2101"))).toBe("Shared chat started. You joined Kettle_Kat's shared chat with Rookwood_live.");
    expect(joined([ME, ROOK], nameless("2103"))).toBe("Shared chat started. You joined a shared chat with Rookwood_live.");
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

  it("forgets the session when another channel signs in", async () => {
    const { shared, signIn, notify } = await setup();
    notify(session("begin", [ME, KAT]));
    await signIn({ id: "1002", login: "other", displayName: "Other" }, [], undefined, true);
    expect(shared.state()).toMatchObject({ active: false, channels: [] });
  });

  it("shows another channel's message with that channel's picture, and as Twitch draws it in the chat panel", async () => {
    const { shown, displays, notify, time } = await setup();
    notify(session("begin", [ME, KAT]));
    await time.settle();
    notify(
      note("channel.chat.message", {
        chatter_user_id: "3003",
        chatter_user_login: "lanternfish",
        chatter_user_name: "lanternfish",
        message_id: "m-1",
        message: { text: "hi", fragments: [{ type: "text", text: "hi" }] },
        badges: [],
        color: "#7FD1FF",
        reply: null,
        source_broadcaster_user_id: KAT.broadcaster_user_id,
        source_broadcaster_user_login: KAT.broadcaster_user_login,
        source_broadcaster_user_name: KAT.broadcaster_user_name,
        source_message_id: "src-m-1",
        source_badges: [],
      }),
    );
    expect(shown).toMatchObject([{ id: "m-1", source: { name: "Kettle_Kat", picture: KAT_PICTURE } }]);
    expect(displays).toEqual(["m-1"]);
  });

  it("fetches a channel's picture once, and has none for a channel Twitch doesn't know", async () => {
    const { shared, fetched, notify } = await setup();
    notify(session("begin", [ME, KAT, ROOK]));
    await expect(shared.picture("2101")).resolves.toBe("data:image/png;base64,AAAA");
    await expect(shared.picture("2101")).resolves.toBe("data:image/png;base64,AAAA");
    await expect(shared.picture("2102")).resolves.toBeNull();
    expect(fetched).toEqual([KAT_PICTURE]);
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
