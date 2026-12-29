import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createConversions, WHOLE_FILE_WAIT_MS } from "./conversions.js";
import { createMusic, musicArea, musicSessionArea, MUSIC_DEFAULTS, type PlaybackConnection } from "../music/index.js";
import { createFakePlaybackClient } from "../music/testing.js";
import { silentLogger } from "../ports/index.js";
import { until } from "../ports/testing.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { silentMp3 } from "./fake-plex.js";
import { createHarness, type Harness } from "./harness.js";
import { leavePlayer } from "./leave-player.js";
import { RENEW_AFTER_MS } from "./plex.js";

let h: Harness;
let signedOut = 0;
beforeEach(async () => {
  signedOut = 0;
  h = await createHarness({ onSignedOut: () => void signedOut++ });
});
afterEach(async () => {
  const state = JSON.stringify(h.states);
  const settings = [...h.fs.files.entries()].map(([name, text]) => name + String(text)).join("\n");
  const logs = h.logged();
  await h.close();
  // Whatever a test did: a token is only ever in a header and the secret store, and a server's address and id stay here too.
  for (const token of h.fake.tokens) {
    for (const text of [state, settings, logs]) expect(text.includes(token)).toBe(false);
  }
  for (const server of h.fake.servers) {
    expect(server.tokensInAddresses).toEqual([]);
    for (const text of [state, settings, logs]) expect(text.includes(server.machineId)).toBe(false);
  }
  expect(state + settings + logs).not.toContain("http://127.0.0.1");
});

const call = () => h.plex.handlers;
const state = () => h.plex.state();
const bytes = async (response: Response): Promise<Buffer> => Buffer.from(await response.arrayBuffer());

describe("signing in", () => {
  it("shows Plex's own page and code, waits for approval, then lists the servers with their music libraries", async () => {
    const attic = await h.fake.addServer({ name: "Attic" });
    attic.addTracks("1", 3);
    attic.sections.push({ key: "2", type: "movie", title: "Films", tracks: [] });
    const shelf = await h.fake.addServer({ name: "Rookwood's shelf", owned: false, way: "outside" });
    shelf.addTracks("1", 1);

    const waiting = await call()["plex.signIn"]({});
    expect(waiting.account).toMatchObject({ status: "awaiting-approval", expiresAt: h.time.clock.now().getTime() + 1_800_000 });
    if (waiting.account.status !== "awaiting-approval") return;
    expect(waiting.account.code).toHaveLength(25);
    expect(waiting.account.url).toMatch(/^https:\/\/app\.plex\.tv\/auth#\?clientID=[0-9a-f-]{36}&code=\w{25}&context/);
    // Pressing it again gives the same code, not a second one.
    expect((await call()["plex.signIn"]({})).account).toEqual(waiting.account);

    h.fake.approve();
    await h.until("the sign-in", () => state().account.status === "signed-in", 2_000);
    expect(state().account).toEqual({ status: "signed-in", name: "comedymonkey" });
    await h.until("both servers", () => state().servers?.every((s) => s.musicLibraries !== null) === true);
    expect(h.fake.tokens.length).toBeGreaterThan(2);
    expect([...h.fake.tokens].every((token) => h.registered.has(token))).toBe(true);
    expect(state().servers).toMatchObject([
      { name: "Attic", owned: true, local: true, online: true, musicLibraries: 1 },
      { name: "Rookwood's shelf", owned: false, local: false, online: true, musicLibraries: 1 },
    ]);
  });

  it("keeps waiting when Plex stumbles, and says so when the code runs out; then a new code works", async () => {
    await call()["plex.signIn"]({});
    h.fake.nextFailures.push(500, 0, 429);
    await h.until("the stumbles", () => h.fake.nextFailures.length === 0, 2_000);
    expect(state().account.status).toBe("awaiting-approval");
    // A minute at a time: each look signs a device JWT that lasts five minutes, by the clock plex.tv keeps too.
    await h.until("the code to run out", () => state().account.status === "signed-out", 60_000);
    expect(state().problem).toBe("The code ran out before it was approved. Start again to get a new one.");
    await h.signIn();
    expect(state().problem).toBeNull();
  });

  it("a cancelled sign-in stays cancelled, even when it is approved afterwards", async () => {
    await call()["plex.signIn"]({});
    await call()["plex.cancelSignIn"]({});
    h.fake.approve();
    const asked = h.fake.requests.length;
    await h.time.advance(60_000);
    expect(state().account).toEqual({ status: "signed-out" });
    expect(h.fake.requests).toHaveLength(asked);
    expect(await h.secrets.get("plex.session")).toBeNull();
  });

  it("says why when Plex can't be reached", async () => {
    h.fake.nextFailures.push(0);
    await expect(call()["plex.signIn"]({})).rejects.toThrow("ShowSteward can't reach Plex's website. Check your internet connection and try again.");
    expect(state().account).toEqual({ status: "signed-out" });
  });

  it("a sign-in Plex ends asks for a new one; the same account carries on where it was, without choosing again", async () => {
    const attic = await h.fake.addServer();
    const [song] = attic.addTracks("1", 3, { title: "Tidewater" });
    await h.connect(attic);
    h.fake.endSignIns();
    await h.restart();
    await h.until("the end", () => state().account.status === "needs-sign-in");
    expect(state().account).toEqual({
      status: "needs-sign-in",
      name: "comedymonkey",
      reason: "Plex ended this sign-in. That happens after a password change, or when ShowSteward is removed from your Plex account's devices.",
    });
    expect(h.plex.health().state).toBe("degraded");
    // The tracks stay, and say why they can't play.
    const track = h.track("Tidewater");
    expect(track.id).toContain(song?.ratingKey);
    expect(h.library.why(track.id)).toBe("Sign in to Plex again to play this.");
    expect(h.plex.provider.available?.(track)).toBe(false);
    expect(await h.secrets.get("plex.session")).toBeNull();

    await h.signIn();
    await h.until("the server", () => state().server?.connection === "connected");
    expect(h.library.why(track.id)).toBeNull();
    expect(h.plex.provider.available?.(track)).toBe(true);
    expect(state().libraries[0]?.included).toBe(true);
    expect(h.fake.clientIds.size).toBe(1);
  });

  it("another account starts afresh: the first one's server and music go", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 3);
    await h.connect(attic);
    h.fake.endSignIns();
    await h.restart();
    await h.until("the end", () => state().account.status === "needs-sign-in");
    h.fake.account = { id: 7, username: "someoneelse" };
    await h.signIn();
    expect(state()).toMatchObject({ account: { status: "signed-in", name: "someoneelse" }, server: null, libraries: [] });
    expect(h.library.all("plex")).toEqual([]);
  });

  it("signing out takes the music out and the sign-in off this computer; signing in again gives tracks the same ids", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 3);
    await h.connect(attic);
    const before = h.library.all("plex").map((t) => t.id);
    const { path } = await h.play(h.library.all("plex")[0]!);
    await call()["plex.signOut"]({});
    expect(state()).toMatchObject({ account: { status: "signed-out" }, servers: null, server: null, libraries: [] });
    expect(h.library.all("plex")).toEqual([]);
    expect(signedOut).toBe(1);
    expect(await h.secrets.get("plex.session")).toBeNull();
    expect((await h.load(path)).status).toBe(404);
    await h.connect(attic);
    expect(h.library.all("plex").map((t) => t.id)).toEqual(before);
    expect(h.fake.clientIds.size).toBe(1);
    // plex.tv's documentation has no call that takes a device off the account: nothing was asked of it.
    expect(h.fake.requests.filter((r) => r.startsWith("DELETE"))).toEqual([]);
  });
});

describe("Plex's short-lived sign-in (JWT)", () => {
  const saved = async (): Promise<{ token: string; key: { jwk: Record<string, string>; d: string } | null; renewedAt: number | null }> =>
    JSON.parse((await h.secrets.get("plex.session")) ?? "null") as never;

  it("signs in with a device key, renews every three days and when Plex says the sign-in has run out", async () => {
    // Signed in with no server chosen, so the only timers are the sign-in's own and days can pass quickly.
    await h.fake.addServer();
    await h.signIn();
    const [kid, theirs]: [string, { clientId: string; x: string } | undefined] = [...h.fake.keys][0] ?? ["", undefined];
    const first = await saved();
    expect(first.key?.jwk).toEqual({ kty: "OKP", crv: "Ed25519", x: theirs?.x, kid, alg: "EdDSA" });
    expect(h.registered.has(first.key?.d ?? "")).toBe(true);
    expect(first.token).toBe(h.fake.jwts[0]);
    // The code is collected with a device JWT, as the documentation says; the account's token never goes in an address.
    expect(h.fake.requests.some((r) => /^GET \/api\/v2\/pins\/\d+\?deviceJWT=/.test(r))).toBe(true);
    for (const token of h.fake.jwts) expect(h.fake.requests.some((r) => r.includes(token))).toBe(false);

    await h.time.advance(RENEW_AFTER_MS);
    expect((await saved()).token).toBe(h.fake.jwts[1]);
    expect((await saved()).renewedAt).toBeGreaterThanOrEqual((first.renewedAt ?? 0) + RENEW_AFTER_MS);
    expect((await saved()).renewedAt).toBeLessThanOrEqual(h.time.clock.now().getTime());
    expect(h.registered.has(h.fake.jwts[1] ?? "")).toBe(true);

    // The next one runs out before it is due: the next call to plex.tv renews it and is made again.
    h.fake.tokenLastsMs = 60_000;
    await h.time.advance(RENEW_AFTER_MS);
    expect((await saved()).token).toBe(h.fake.jwts[2]);
    await h.time.advance(120_000);
    const servers = await call()["plex.findServers"]({});
    expect(servers.servers?.map((s) => s.name)).toEqual(["Attic"]);
    expect(h.fake.jwts).toHaveLength(4);
    expect(state().account.status).toBe("signed-in");
    expect(h.fake.clientIds.size).toBe(1);
  });

  it("moves a sign-in of the older kind over by itself, and the older token stops working", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 2);
    await h.connect(attic);
    // As an older copy of ShowSteward kept it: a token of the older kind, and no key.
    const legacy = h.fake.legacyToken();
    const before = JSON.parse((await h.secrets.get("plex.session")) ?? "{}") as Record<string, unknown>;
    await h.secrets.set("plex.session", JSON.stringify({ v: 1, token: legacy, server: before.server }));
    const jwts = h.fake.jwts.length;
    await h.restart();
    await h.time.advance(0);
    expect((await saved()).token).toBe(h.fake.jwts[jwts]);
    expect(h.fake.requests.filter((r) => r.startsWith("POST /api/v2/auth/jwk"))).toHaveLength(1);
    expect(h.fake.keys.size).toBe(2);
    expect((await saved()).key?.jwk.kid).toBe([...h.fake.keys.keys()][1]);
    const old = await fetch(`${h.fake.url}/api/v2/user`, { headers: { "X-Plex-Token": legacy, "X-Plex-Client-Identifier": "a-test" } });
    expect(old.status).toBe(401);
    await h.until("the server", () => state().server?.connection === "connected");
    expect(state().account).toEqual({ status: "signed-in", name: "comedymonkey" });
  });

  it("a renewal Plex refuses ends the sign-in; one that gets no answer leaves it standing and tries again", async () => {
    // Signed in with no server chosen, so the only timers are the sign-in's own and days can pass quickly.
    await h.fake.addServer();
    await h.signIn();
    h.fake.nextFailures.push(0, 503);
    await h.time.advance(RENEW_AFTER_MS);
    await h.until("the first try", () => h.fake.nextFailures.length === 1);
    // No answer, then a fault at plex.tv: each is tried again ten minutes on, and the sign-in stands meanwhile.
    await h.time.advance(9 * 60_000);
    expect(h.fake.nextFailures).toHaveLength(1);
    await h.until("the second try", () => h.fake.nextFailures.length === 0, 60_000);
    expect(state().account.status).toBe("signed-in");
    await h.until("the renewal", () => h.fake.jwts.length === 2, 60_000);
    expect(state().account.status).toBe("signed-in");

    h.fake.endSignIns();
    await h.time.advance(RENEW_AFTER_MS);
    await h.until("the end", () => state().account.status === "needs-sign-in");
    expect(state().account).toMatchObject({
      reason: "Plex ended this sign-in. That happens after a password change, or when ShowSteward is removed from your Plex account's devices.",
    });
    expect(await h.secrets.get("plex.session")).toBeNull();
  });
});

describe("servers", () => {
  it("is not changed to when it can't be reached, and says so", async () => {
    const attic = await h.fake.addServer({ name: "Attic" });
    attic.addTracks("1", 2);
    const shed = await h.fake.addServer({ name: "Shed NAS" });
    await shed.goAway();
    await h.connect(attic).catch(() => undefined);
    const id = state().servers?.find((s) => s.name === "Shed NAS")?.id ?? "";
    expect(state().servers?.find((s) => s.id === id)).toMatchObject({ online: false, musicLibraries: null });
    await h.until("Attic to be listed", () => state().servers?.find((s) => s.name === "Attic")?.online === true);
    const atticId = state().servers?.find((s) => s.name === "Attic")?.id ?? "";
    expect(await call()["plex.useServer"]({ id: atticId })).toEqual({ ok: true, message: null });
    expect(await call()["plex.useServer"]({ id })).toEqual({ ok: false, message: `Your Plex server "Shed NAS" can't be reached.` });
    expect(state().server).toMatchObject({ name: "Attic", connection: "connected" });
  });

  it("changing server takes the first one's music out", async () => {
    const attic = await h.fake.addServer({ name: "Attic" });
    attic.addTracks("1", 2);
    const cellar = await h.fake.addServer({ name: "Cellar" });
    cellar.addTracks("1", 5);
    await h.connect(attic);
    const id = state().servers?.find((s) => s.name === "Cellar")?.id ?? "";
    expect(await call()["plex.useServer"]({ id })).toEqual({ ok: true, message: null });
    expect(h.library.all("plex")).toEqual([]);
    expect(state().server?.name).toBe("Cellar");
    expect(state().libraries).toMatchObject([{ key: "1", included: false, tracks: 5, artists: 5, albums: 5, sync: { state: "idle" } }]);
  });

  it("removing an offline server (X-04) takes its music out and keeps the sign-in, so another can be chosen", async () => {
    const attic = await h.fake.addServer({ name: "Attic" });
    attic.addTracks("1", 3);
    await h.fake.addServer({ name: "Cellar" });
    await h.connect(attic);
    await attic.goAway();
    expect(await call()["plex.removeServer"]({})).toBeNull();
    expect(state()).toMatchObject({ account: { status: "signed-in" }, server: null, libraries: [] });
    expect(h.library.all("plex")).toEqual([]);
    expect(signedOut).toBe(0);
    expect(JSON.parse((await h.secrets.get("plex.session")) ?? "null")).toMatchObject({ server: null });
    await call()["plex.findServers"]({});
    const id = state().servers?.find((s) => s.name === "Cellar")?.id ?? "";
    expect(await call()["plex.useServer"]({ id })).toEqual({ ok: true, message: null });
    expect(state().server?.name).toBe("Cellar");
  });

  it("going away makes its tracks unavailable with the reason and the next try; coming back puts everything right by itself", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 3);
    await h.connect(attic);
    const track = h.library.all("plex")[0]!;
    await attic.goAway();
    await h.until("the loss", () => state().server?.connection === "offline", 60_000);
    const { server, libraries } = state();
    expect(server).toMatchObject({ online: false, nextAttemptAt: expect.any(Number) as number, lastSeenAt: expect.any(Number) as number });
    expect((server?.nextAttemptAt ?? 0) - h.time.clock.now().getTime()).toBeLessThanOrEqual(30_000);
    expect(libraries[0]?.sync.state).toBe("synced");
    expect(h.library.why(track.id)).toBe(`Your Plex server "Attic" can't be reached.`);
    expect(h.plex.provider.available?.(track)).toBe(false);
    await expect(h.plex.provider.resolve(track)).rejects.toThrow(`Your Plex server "Attic" can't be reached.`);
    expect(h.plex.health()).toEqual({ state: "degraded", reason: `Your Plex server "Attic" can't be reached. Its tracks are skipped until it's back.` });

    await attic.comeBack();
    await h.until("the return", () => state().server?.connection === "connected", 5_000);
    expect(state()).toMatchObject({ problem: null, server: { nextAttemptAt: null } });
    expect(h.library.why(track.id)).toBeNull();
    expect(h.plex.provider.available?.(track)).toBe(true);
  });

  it("opens without plex.tv when the server is there, and says a starting server is starting", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 3);
    await h.connect(attic);
    h.fake.nextFailures.push(...Array<number>(20).fill(0));
    await h.restart();
    await h.until("the server", () => state().server?.connection === "connected");
    expect(state().account.status).toBe("signed-in");
    attic.starting = true;
    await h.until("the loss", () => state().server?.connection === "offline", 60_000);
    expect(state().problem).toBe(`Your Plex server "Attic" is still starting up.`);
  });

  it("never sends the account's own token to a server, least of all someone else's", async () => {
    const seen: { url: string; token: string | null }[] = [];
    const watched = await createHarness({
      time: h.time,
      fetch: (url, init) => {
        seen.push({ url, token: new Headers(init.headers).get("x-plex-token") });
        return fetch(url, init);
      },
    });
    try {
      const shelf = await watched.fake.addServer({ owned: false, way: "outside" });
      shelf.addTracks("1", 2);
      await watched.connect(shelf);
      await watched.play(watched.library.all("plex")[0]!);
      const toServer = seen.filter((r) => !r.url.startsWith(watched.fake.url));
      expect(toServer.length).toBeGreaterThan(5);
      expect(new Set(toServer.map((r) => r.token))).toEqual(new Set([shelf.token]));
    } finally {
      await watched.close();
    }
  });
});

describe("libraries", () => {
  it("reads only the included ones, in pages, with their labels, and takes out one that is left out", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 1200);
    attic.addTracks("5", 4, { originalTitle: "Guest" });
    attic.addTracks("6", 9);
    await h.connect(attic, { "1": "stream", "5": "listen-only" });
    expect(h.library.writes.filter((n) => n > 4)).toEqual([500, 500, 200]);
    const [music, picks, books] = state().libraries;
    expect(music).toMatchObject({ key: "1", included: true, tracks: 1200, artists: 7, label: "stream", sync: { state: "synced" } });
    expect(picks).toMatchObject({ key: "5", included: true, tracks: 4, label: "listen-only" });
    expect(books).toMatchObject({ key: "6", included: false, tracks: 9, sync: { state: "idle" } });
    expect(h.library.all("plex")).toHaveLength(1204);
    const progress = h.states.flatMap((s) => s.libraries).flatMap((l) => (l.key === "1" && l.sync.state === "syncing" ? [l.sync.done] : []));
    expect([...new Set(progress)]).toEqual([0, 500, 1000]);
    const guest = h.library.all("plex").find((t) => t.metadata.artist === "Guest");
    expect(h.library.label({ provider: "plex", id: guest?.id ?? "" })).toBe("listen-only");

    await call()["plex.setLibraries"]({ libraries: [{ key: "5", label: "stream" }] });
    expect(h.library.all("plex")).toHaveLength(4);
    expect(h.library.label({ provider: "plex", id: guest?.id ?? "" })).toBe("stream");
    expect(state().libraries[0]).toMatchObject({ included: false, sync: { state: "idle" } });
  });

  it("carries on where it stopped when the server goes in the middle of a read", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 1700);
    attic.holdsPagesFrom = 1000;
    await h.include(attic);
    await h.until("the second page", () => state().libraries[0]?.sync.state === "syncing" && h.library.all("plex").length === 1000);
    await attic.goAway();
    await h.until("the break", () => state().server?.connection === "offline", 30_000);
    expect(state().libraries[0]?.sync).toEqual({ state: "stopped", done: 1000, total: 1700, why: `Your Plex server "Attic" can't be reached.` });
    attic.requests.length = 0;
    attic.holdsPagesFrom = null;
    await attic.comeBack();
    await h.until("the return", () => state().server?.connection === "connected", 5_000);
    await h.until("the rest", () => state().libraries[0]?.sync.state === "synced");
    expect(h.library.all("plex")).toHaveLength(1700);
    const starts = attic.requests.filter((r) => r.includes("Size=500")).map((r) => /Start=(\d+)/.exec(r)?.[1]);
    expect(starts).toEqual(["1000", "1500"]);
  });

  it.each([true, false])("later asks only for what changed, and finds what has gone (the server sorts as asked: %s)", async (sorts) => {
    const attic = await h.fake.addServer();
    attic.sorts = sorts;
    const tracks = attic.addTracks("1", 600);
    await h.connect(attic);
    const sync = async (): Promise<void> => {
      const before = state().libraries[0]?.sync;
      await h.time.advance(1_000);
      await call()["plex.sync"]({});
      await h.until("the sync", () => state().libraries[0]?.sync.state === "synced" && JSON.stringify(state().libraries[0]?.sync) !== JSON.stringify(before));
    };
    attic.requests.length = 0;
    tracks[3]!.title = "Renamed";
    tracks[3]!.updatedAt += 10_000;
    attic.addTracks("1", 1, { title: "New one", updatedAt: 1_700_020_000 });
    await sync();
    const titles = h.library.all("plex").map((t) => t.metadata.title);
    expect(titles).toContain("Renamed");
    expect(titles).toContain("New one");
    const full = () => attic.requests.filter((r) => r.includes("Size=500") && !r.includes("sort=")).length;
    expect(full()).toBe(sorts ? 0 : 2);

    attic.sections[0]!.tracks.splice(10, 5);
    await sync();
    expect(h.library.all("plex")).toHaveLength(596);
    expect(state().libraries[0]?.tracks).toBe(596);
  });

  it("reads everything again when the library on this computer was lost", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 700);
    await h.connect(attic);
    const [source] = h.library.all("plex").map((t) => t.source);
    h.library.removeSource(source ?? "");
    await h.restart();

    await h.until("the tracks", () => h.library.all("plex").length === 700 && state().libraries[0]?.sync.state === "synced");
  });

  it("a library the server does not list stays and says why, and is put right by itself when it is listed again (MUS2-12)", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 3);
    attic.addTracks("5", 2);
    await h.connect(attic, { "1": "stream", "5": "listen-only" });
    const picks = h.library.all("plex").slice(3);
    const playable = (): (boolean | undefined)[] => h.library.all("plex").map((t) => h.plex.provider.available?.(t));
    await attic.goAway();
    await h.until("the loss", () => state().server?.connection === "offline", 60_000);
    expect(h.library.all("plex")).toHaveLength(5);

    const all = attic.sections;
    attic.sections = all.filter((s) => s.key !== "5");
    await attic.comeBack();
    await h.until("the return", () => state().server?.connection === "connected", 5_000);
    const gone = "Your Plex server no longer lists this library.";
    expect(h.library.all("plex")).toHaveLength(5);
    expect(picks.map((t) => h.library.why(t.id))).toEqual([gone, gone]);
    expect(playable()).toEqual([true, true, true, false, false]);
    await expect(h.play(picks[0]!)).rejects.toThrow(gone);
    expect(state().libraries.find((l) => l.key === "5")).toMatchObject({ included: true, label: "listen-only", sync: { state: "stopped", why: gone } });

    attic.sections = all;
    attic.addTracks("5", 1);
    const at = h.time.clock.now().getTime();
    await h.until("what is new in it", () => h.library.all("plex").length === 6, 1_000);
    expect(h.time.clock.now().getTime() - at).toBeLessThan(20 * 60_000); // not at the next half-hourly read
    await h.until("the library", () => state().libraries.find((l) => l.key === "5")?.sync.state === "synced", 5_000);
    expect(playable()).toEqual([true, true, true, true, true, true]);
    expect(picks.map((t) => h.library.why(t.id))).toEqual([null, null]);
    expect(h.library.label({ provider: "plex", id: picks[0]?.id ?? "" })).toBe("listen-only");
  });

  it("artwork is fetched from the server by its key, and only by a key made here", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 1);
    await h.connect(attic);
    const key = h.library.all("plex")[0]?.metadata.artwork?.replace("/music-art/", "") ?? "";
    expect(key).toMatch(/^plex-/);
    expect((await h.library.picture(key))?.length).toBeGreaterThan(50);
    expect(await h.library.picture(key.replace(/^plex-\d+/, "plex-1"))).toBeNull();
  });
});

describe("playing", () => {
  it("passes a file Chromium can play through as it is, with ranges, and gives away neither address nor token", async () => {
    const attic = await h.fake.addServer();
    const body = Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 251));
    attic.addTracks("1", 1, { container: "flac", codec: "flac", bytes: body });
    await h.connect(attic);
    const { path, response } = await h.play(h.library.all("plex")[0]!);
    expect(path).toMatch(/^\/music-plex\/[0-9a-f]{32}$/);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/flac");
    expect(await bytes(response)).toEqual(body);
    const part = await h.load(path, "bytes=1000-1999");
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 1000-1999/5000");
    expect(await bytes(part)).toEqual(body.subarray(1000, 2000));
    expect([...response.headers].join()).not.toContain(attic.token);
    expect((await h.load("/music-plex/5001")).status).toBe(404);
  });

  it("has the server convert what Chromium can't play, and can skip in it once it is here", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 1, { container: "mp4", codec: "alac", durationMs: 60_000 });
    await h.connect(attic);
    const sound = silentMp3(60_000);
    const { path, response } = await h.play(h.library.all("plex")[0]!);
    expect(response.headers.get("content-type")).toBe("audio/mpeg");
    expect(Number(response.headers.get("content-length"))).toBe(sound.length);
    expect(await bytes(response)).toEqual(sound);
    const part = await h.load(path, "bytes=500000-");
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 500000-${sound.length - 1}/${sound.length}`);
    expect(await bytes(part)).toEqual(sound.subarray(500_000));
    expect(attic.requests.filter((r) => r.includes("/transcode/"))).toHaveLength(1);
  });

  it("plays a slow conversion from the start as it arrives, and a skip waits for the rest", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 1, { container: "asf", codec: "wmav2", durationMs: 60_000 });
    let convertRest = (): void => undefined;
    attic.convertsRest = new Promise((resolve) => (convertRest = resolve));
    await h.connect(attic);
    const sound = silentMp3(60_000);
    const playing = h.play(h.library.all("plex")[0]!);
    // The wait for a whole file is over before it is one.
    await h.time.advance(WHOLE_FILE_WAIT_MS);
    const { path, response } = await playing;
    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBeNull();
    expect(response.headers.get("accept-ranges")).toBe("none");
    let skipped = false;
    const skipping = h.load(path, "bytes=900000-900099").finally(() => (skipped = true));
    await h.time.settle();
    expect(skipped).toBe(false);
    convertRest();
    const skip = await skipping;
    expect(skip.status).toBe(206);
    expect(await bytes(skip)).toEqual(sound.subarray(900_000, 900_100));
    expect(await bytes(response)).toEqual(sound);
  });

  it("gives up on a conversion that never ends, and leaves nothing on the disk (SEC2-10)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "showsteward-conversions-"));
    const conversions = createConversions({ dir, logger: silentLogger, maxBytes: 100_000 });
    try {
      let sent = 0;
      let stopped = false;
      const endless = new ReadableStream<Uint8Array>({
        pull(controller) {
          sent += 8_192;
          controller.enqueue(new Uint8Array(8_192));
        },
        cancel: () => void (stopped = true),
      });
      const track = conversions.get("one", () => Promise.resolve(new Response(endless, { headers: { "Content-Type": "audio/mpeg" } })));
      await track.settled(5_000);
      expect(track).toMatchObject({ done: false, error: { failure: "unreadable" } });
      expect(stopped).toBe(true);
      expect(sent).toBeLessThan(200_000);
      await until(async () => expect(await readdir(dir)).toEqual([]));

      const whole = conversions.get("two", () => Promise.resolve(new Response(new Uint8Array(100_000), { headers: { "Content-Type": "audio/mpeg" } })));
      await whole.settled(5_000);
      expect(whole).toMatchObject({ done: true, size: 100_000 });
    } finally {
      await conversions.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("says why a track failed at the player's next try, and only once", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 1, { container: "mp4", codec: "alac" });
    attic.cannotConvert = true;
    await h.connect(attic);
    const track = h.library.all("plex")[0]!;
    expect((await h.play(track)).response.status).toBe(502);
    await expect(h.plex.provider.resolve(track)).rejects.toThrow("no longer on your Plex server");
    attic.cannotConvert = false;
    expect((await h.play(track)).response.status).toBe(200);
    attic.sections[0]!.tracks = [];
    await expect(h.plex.provider.resolve(track)).rejects.toThrow("no longer on your Plex server");
  });

  it("hands Plex's own loudness to the page with the address, from the one answer it asks for anyway", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 1, { title: "Measured", analysis: { loudness: "-8.40", gain: "-12.38", albumGain: "-12.38" } });
    attic.addTracks("1", 1, { title: "Not analysed" });
    await h.connect(attic);
    attic.requests.length = 0;
    // The bug this catches: the album's gain (-12.38, in `gain` too) turning a single track down by the wrong amount.
    expect(await h.plex.provider.resolve(h.track("Measured"))).toMatchObject({ gainDb: -9.6 });
    expect(attic.requests).toHaveLength(1);
    expect(await h.plex.provider.resolve(h.track("Not analysed"))).toEqual({ url: expect.stringMatching(/^\/music-plex\//) as string });
    expect(attic.requests).toHaveLength(2);
  });

  it("a server that won't play away from home has all its tracks passed over with the reason, and is asked again later", async () => {
    const shelf = await h.fake.addServer({ name: "Rookwood's shelf", owned: false, way: "outside" });
    shelf.addTracks("1", 2);
    shelf.refusesPlaying = true;
    await h.connect(shelf);
    const [track, other] = h.library.all("plex");
    expect((await h.play(track!)).response.status).toBe(502);
    await h.until("the reason", () => state().problem !== null);
    const why = `"Rookwood's shelf" won't play music away from its home network. Its tracks are skipped, and your other music carries on.`;
    expect(state()).toMatchObject({ problem: why, server: { connection: "connected", route: "outside" } });
    expect(h.plex.provider.available?.(other!)).toBe(false);
    expect(h.library.why(other!.id)).toBe(why);
    shelf.refusesPlaying = false;
    await h.time.advance(600_000);
    expect(state().problem).toBeNull();
    expect((await h.play(other!)).response.status).toBe(200);
  });

  it("at home, a refused track is only that track", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 2);
    attic.refusesPlaying = true;
    await h.connect(attic);
    const [track, other] = h.library.all("plex");
    expect((await h.play(track!)).response.status).toBe(502);
    await expect(h.plex.provider.resolve(track!)).rejects.toThrow("Your Plex server wouldn't play this track.");
    expect(h.plex.provider.available?.(other!)).toBe(true);
    expect(state().problem).toBeNull();
  });

  it("a track in a library that is not included can't be played", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 1);
    const [hidden] = attic.addTracks("5", 1);
    await h.connect(attic);
    const known = h.library.all("plex")[0]!;
    const track = { ...known, id: known.id.replace(/\d+$/, hidden!.ratingKey) };
    expect(h.plex.provider.available?.(track)).toBe(false);
    await expect(h.plex.provider.resolve(track)).rejects.toThrow("It's in a Plex library that ShowSteward doesn't include.");
  });
});

describe("playlists on the server", () => {
  const withPlaylist = async () => {
    const attic = await h.fake.addServer();
    const tracks = attic.addTracks("1", 5);
    const item = (i: number) => ({ playlistItemID: 100 + i, ratingKey: tracks[i]!.ratingKey });
    attic.playlists.push(
      { ratingKey: "800", title: "Cosy building", smart: false, items: [item(0), item(1), item(2)] },
      { ratingKey: "801", title: "Recently added", smart: true, items: [item(4)] },
    );
    await h.connect(attic);
    await h.until("the playlists", () => h.plex.playlists.list().length === 2);
    const id = h.plex.playlists.list()[0]!.id;
    const ref = (i: number) => ({ provider: "plex", id: h.library.all("plex").find((t) => t.id.endsWith(`/${tracks[i]!.ratingKey}`))!.id });
    const order = () => attic.playlists[0]!.items.map((i) => tracks.findIndex((t) => t.ratingKey === i.ratingKey));
    return { attic, id, ref, order };
  };

  it("lists and reads them, and makes each change on the server", async () => {
    const { attic, id, ref, order } = await withPlaylist();
    const { playlists } = h.plex;
    expect(playlists.list()).toMatchObject([
      { name: "Cosy building", count: 3, durationMs: 9_000, fixed: false },
      { name: "Recently added", count: 1, fixed: true },
    ]);
    const page = await playlists.page(id, 1, 1);
    expect(page).toMatchObject({
      playlist: { count: 3 },
      tracks: [{ index: 1, track: { provider: "plex", id: ref(1).id, source: "plex/" + ref(1).id.split("/")[0] + "/1" } }],
    });

    expect(await playlists.add(id, [ref(0), ref(3), { provider: "local", id: "x" }])).toBe(1);
    expect(order()).toEqual([0, 1, 2, 3]);
    await playlists.move(id, 3, 0, ref(3));
    expect(order()).toEqual([3, 0, 1, 2]);
    await playlists.move(id, 0, 2, ref(3));
    expect(order()).toEqual([0, 1, 3, 2]);
    await playlists.remove(id, [{ index: 1, track: ref(1) }]);
    expect(order()).toEqual([0, 3, 2]);
    await playlists.rename(id, "Building");
    expect(attic.playlists[0]?.title).toBe("Building");
    await h.until("the new name", () => playlists.list()[0]?.name === "Building");
    await playlists.delete(id);
    expect(attic.playlists).toHaveLength(1);
  });

  it("never says a change was made when it was not", async () => {
    const { attic, id, ref, order } = await withPlaylist();
    const { playlists } = h.plex;
    attic.playlistChanges = "ignored";
    await expect(playlists.rename(id, "Other")).rejects.toThrow("didn't make that change");
    await expect(playlists.add(id, [ref(3)])).rejects.toThrow("didn't make that change");
    attic.playlistChanges = "refused";
    await expect(playlists.move(id, 0, 2, ref(0))).rejects.toThrow("didn't make that change");
    attic.playlistChanges = "made";
    // Drawn from an older list: the track there is another one now.
    await expect(playlists.remove(id, [{ index: 0, track: ref(1) }])).rejects.toThrow("has changed on your Plex server");
    expect(order()).toEqual([0, 1, 2]);
    await expect(playlists.add(playlists.list()[1]!.id, [ref(0)])).rejects.toThrow("smart playlist");
    await call()["plex.setOptions"]({ showPlaylists: false });
    expect(playlists.list()).toEqual([]);
    await expect(playlists.page(id, 0, 10)).rejects.toThrow("Plex playlists are switched off.");
  });
});

describe("telling Plex what was played", () => {
  /** The real player, with a player page that reports back. */
  const player = async () => {
    const settings = createSettings({
      root: "/music",
      clock: h.time.clock,
      logger: silentLogger,
      areas: [musicArea, musicSessionArea],
      fs: createMemoryFileSystem(),
    });
    await settings.open();
    await settings.set(musicArea, { ...MUSIC_DEFAULTS, shuffle: false, afterQueue: "stop" });
    const music = createMusic({
      settings,
      clock: h.time.clock,
      schedule: h.time.schedule,
      logger: silentLogger,
      providers: [h.plex.provider],
      library: () => h.library.all("plex"),
      standing: () => h.library.standing(),
    });
    music.start();
    const page = createFakePlaybackClient("page", "stream");
    const connection: PlaybackConnection = music.attachClient(page);
    const stop = h.plex.watchPlayer(music);
    const seq = (): number => page.last("load")?.seq ?? 0;
    return { music, connection, seq, stop };
  };

  it.each([true, false])("shows it on the server's dashboard and counts a finished track once (the server counts by itself: %s)", async (counts) => {
    const attic = await h.fake.addServer();
    attic.countsFromTimeline = counts;
    const [first] = attic.addTracks("1", 2, { durationMs: 60_000 });
    await h.connect(attic);
    const { music, connection, seq, stop } = await player();
    const track = h.library.all("plex").find((t) => t.id.endsWith(`/${first!.ratingKey}`))!;
    await music.playNow(track);
    connection.report({ type: "started", seq: seq(), positionSec: 0 });
    for (let sec = 1; sec <= 25; sec++) {
      await h.time.advance(1_000);
      connection.report({ type: "position", seq: seq(), positionSec: sec, durationSec: 60 });
    }
    await h.until("three reports", () => attic.timeline.length >= 3);
    expect(attic.timeline.map((t) => t.state)).toEqual(["playing", "playing", "playing"]);
    music.pause();
    await h.until("the pause", () => attic.timeline.at(-1)?.state === "paused");
    expect(attic.timeline.at(-1)).toMatchObject({ ratingKey: first!.ratingKey, time: 25_000, duration: 60_000 });
    await music.play();
    connection.report({ type: "ended", seq: seq() });
    await h.until("the end", () => attic.timeline.at(-1)?.state === "stopped");
    await h.time.advance(3_000);
    await h.until("the count", () => first!.viewCount === 1);
    await h.time.advance(60_000);
    expect(first!.viewCount).toBe(1);
    expect(attic.scrobbled).toEqual(counts ? [] : [first!.ratingKey]);
    stop();
    await music.close();
  });

  it("signing out stops a Plex track that is playing and empties the queue of them", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 3);
    await h.connect(attic);
    const { music, connection, seq, stop } = await player();
    const [first, second, third] = h.library.all("plex");
    await music.playNow(first!);
    connection.report({ type: "started", seq: seq(), positionSec: 0 });
    music.addToQueue([second!, third!]);
    expect(music.state()).toMatchObject({ nowPlaying: { status: "playing" }, queue: [{}, {}] });
    await call()["plex.signOut"]({});
    await leavePlayer(music);
    expect(music.state().queue).toEqual([]);
    expect(music.state().nowPlaying.status).not.toBe("playing");
    stop();
    await music.close();
  });

  it("sends nothing when it is switched off", async () => {
    const attic = await h.fake.addServer();
    attic.addTracks("1", 1);
    await h.connect(attic);
    await call()["plex.setOptions"]({ tellPlex: false });
    const { music, connection, seq, stop } = await player();
    await music.playNow(h.library.all("plex")[0]!);
    connection.report({ type: "started", seq: seq(), positionSec: 0 });
    await h.time.advance(15_000);
    connection.report({ type: "ended", seq: seq() });
    await h.time.advance(60_000);
    expect(attic.timeline).toEqual([]);
    expect(attic.scrobbled).toEqual([]);
    stop();
    await music.close();
  });
});
