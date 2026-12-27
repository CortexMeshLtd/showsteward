import { MODVIEW_TWITCH_SCOPES } from "@showsteward/protocol/modview";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authorizeUrl, helixRequest, idTokenName, moddedChannels, readHelix, readReturn } from "./twitch.js";

const ids = { broadcasterId: "42", moderatorId: "7" };
const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");

describe("signing in with Twitch (MV-01)", () => {
  it("asks for the implicit flow's two tokens and the mod view's scopes", () => {
    const url = new URL(
      authorizeUrl({
        authBase: "https://id.twitch.tv",
        clientId: "abc",
        redirectUri: "https://relay.example/mods/",
        state: "s".repeat(20),
        nonce: "n".repeat(20),
        forceVerify: true,
      }),
    );
    expect(url.origin + url.pathname).toBe("https://id.twitch.tv/oauth2/authorize");
    expect(url.searchParams.get("response_type")).toBe("token id_token");
    expect(url.searchParams.get("scope")).toBe(MODVIEW_TWITCH_SCOPES.join(" "));
    expect(url.searchParams.get("force_verify")).toBe("true");
    expect(url.searchParams.get("redirect_uri")).toBe("https://relay.example/mods/");
  });

  it("reads the way back: signed in, refused, or neither", () => {
    const idToken = `${b64({ alg: "RS256" })}.${b64({ preferred_username: "AMod" })}.sig`;
    expect(readReturn(`#access_token=abcdefghij12&id_token=${idToken}&state=xyz&scope=a+b`, "")).toEqual({
      kind: "signed-in",
      accessToken: "abcdefghij12",
      idToken,
      state: "xyz",
      scopes: ["a", "b"],
    });
    expect(readReturn("", "?error=access_denied&state=xyz")).toEqual({ kind: "refused", state: "xyz", error: "access_denied" });
    expect(readReturn("#access_token=<script>&id_token=a.b.c&state=x", "")).toEqual({ kind: "refused", state: "x", error: "bad" });
    expect(readReturn("", "")).toBeNull();
    expect(idTokenName(idToken)).toBe("AMod");
    expect(idTokenName("nonsense")).toBeNull();
  });
});

describe("the channels Twitch says the mod mods for", () => {
  afterEach(() => vi.unstubAllGlobals());
  const pages = (answers: Record<string, unknown>): string[] => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", (url: URL) => {
      asked.push(url.pathname + url.search);
      const answer = answers[url.searchParams.get("after") ?? ""];
      return Promise.resolve(answer === undefined ? new Response("no", { status: 500 }) : Response.json(answer));
    });
    return asked;
  };
  const row = (id: string, login: string) => ({ broadcaster_id: id, broadcaster_login: login, broadcaster_name: login });

  it("are read whole, each login with its id", async () => {
    const asked = pages({ "": { data: [row("1", "one")], pagination: { cursor: "next" } }, next: { data: [row("2", "two")], pagination: {} } });
    expect([...(await moddedChannels("https://api.twitch.tv", "client", "token", "7"))!]).toEqual([
      ["one", "1"],
      ["two", "2"],
    ]);
    expect(asked).toEqual(["/helix/moderation/channels?user_id=7&first=100", "/helix/moderation/channels?user_id=7&first=100&after=next"]);
  });

  it("are not known when any page can't be read: half a list would hide channels", async () => {
    pages({ "": { data: [row("1", "one")], pagination: { cursor: "next" } } });
    expect(await moddedChannels("https://api.twitch.tv", "client", "token", "7")).toBeNull();
  });
});

describe("moderating on Helix as the mod", () => {
  it("builds each call as Twitch's reference has it", () => {
    expect(helixRequest({ call: "chat.send", text: "hi" }, ids)).toEqual({
      method: "POST",
      path: "/helix/chat/messages",
      body: { broadcaster_id: "42", sender_id: "7", message: "hi" },
    });
    expect(helixRequest({ call: "user.timeout", userId: "9", seconds: 60 }, ids)).toEqual({
      method: "POST",
      path: "/helix/moderation/bans?broadcaster_id=42&moderator_id=7",
      body: { data: { user_id: "9", duration: 60 } },
    });
    expect(helixRequest({ call: "message.delete", messageId: "m1" }, ids).path).toBe("/helix/moderation/chat?broadcaster_id=42&moderator_id=7&message_id=m1");
    expect(helixRequest({ call: "shield", on: true }, ids)).toMatchObject({ method: "PUT", body: { is_active: true } });
    expect(() => helixRequest({ call: "user.warn", userId: "9" }, ids)).toThrow("needs a reason");
  });

  it("puts Twitch's answers in plain words", async () => {
    const json = (status: number, body: unknown): Response =>
      new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    expect(await readHelix(json(204, {}), { call: "user.ban", userId: "9" })).toEqual({ ok: true });
    expect(await readHelix(json(401, { message: "Invalid OAuth token" }), { call: "user.ban", userId: "9" })).toEqual({
      ok: false,
      signedOut: true,
      words: "Your Twitch sign-in has ended.",
    });
    expect(await readHelix(json(400, { message: "The user is already banned" }), { call: "user.ban", userId: "9" })).toMatchObject({
      words: "Twitch said no: The user is already banned",
    });
    expect(
      await readHelix(json(200, { data: [{ is_sent: false, drop_reason: { message: "Your message is being checked" } }] }), { call: "chat.send", text: "x" }),
    ).toMatchObject({ ok: false, words: "Twitch didn't send it: Your message is being checked" });
  });
});
