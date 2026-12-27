/** Music folders in the whole Core: the windows' methods, the topics, and album pictures on the overlay server. */
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { appContract, type MusicSource } from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createIpcClient } from "../ipc/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
import { createCore } from "./core.js";

const songs = fileURLToPath(new URL("../music-folders/fixtures/", import.meta.url));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let dir: string;
const cleanup: (() => unknown)[] = [];
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "showsteward-core-music-"));
});
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

it("adds a folder, tells the windows as it is read, answers every list, and shows album pictures", async () => {
  const music = path.join(dir, "My music");
  await mkdir(path.join(music, "Shore"), { recursive: true });
  for (const name of ["tagged.mp3", "tagged.flac"]) await copyFile(path.join(songs, name), path.join(music, "Shore", name));
  await writeFile(path.join(music, "Shore", "cover.png"), PNG);
  const core = createCore({
    dataRoot: path.join(dir, "data"),
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: null,
    http: createFakeTwitch(createFakeTime().clock),
    connectWebSocket: () => {
      throw new Error("no live event connection in this test");
    },
    obs: false,
    overlayPort: 0,
  });
  cleanup.push(() => core.stop());
  expect(await core.start()).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile });
  cleanup.push(() => client.close());

  let sources: MusicSource[] = [];
  const states: string[] = [];
  client.subscribe("music.sources", (now) => {
    sources = now.sources.filter((source) => source.provider === "local"); // the web player's sites are there too
    for (const one of sources) states.push(one.status.state);
  });
  let version = 0;
  client.subscribe("music.libraryChanged", (now) => (version = now.version));

  expect(await client.request("musicLibrary.addFolder", { path: path.parse(dir).root })).toMatchObject({ ok: false });
  expect(await client.request("musicLibrary.addFolder", { path: music })).toEqual({ ok: true, message: null });
  const end = Date.now() + 20_000;
  while (!(sources[0]?.status.state === "ready" && sources[0].tracks === 2)) {
    if (Date.now() > end) throw new Error(`not read: ${JSON.stringify(sources)}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  expect(states).toContain("scanning");
  expect(version).toBeGreaterThan(0);
  const id = sources[0]?.id ?? "";

  expect(await client.request("musicLibrary.overview", {})).toMatchObject({ tracks: 2, folders: 1, streamTracks: 2, missing: 0 });
  const { albums } = await client.request("musicLibrary.albums", {});
  expect(albums).toMatchObject([{ title: "Evening", artist: "Nora Vale", count: 2 }]);
  const page = await client.request("musicLibrary.album", { id: albums[0]?.id ?? "" });
  expect(page.tracks).toHaveLength(2);
  expect((await client.request("musicLibrary.artists", {})).total).toBe(1);
  // The playlists' part of it is the player's, which may not answer.
  expect(await client.request("musicLibrary.search", { query: "cafe nora" })).toMatchObject({ totals: { tracks: 1, playlists: 0 } });
  const track = page.tracks[0]?.track;
  if (!track) throw new Error("no track");
  await client.request("musicLibrary.setFavourite", { tracks: [{ provider: "local", id: track.id }], on: true });
  expect((await client.request("musicLibrary.favourites", {})).tracks).toMatchObject([{ id: track.id, favourite: true }]);
  await client.request("musicLibrary.setLabel", { source: id, path: "Shore", label: "listen-only" });
  await client.request("musicLibrary.setNote", { source: id, note: "Mine" });
  expect(await client.request("musicLibrary.folder", { source: id })).toMatchObject({
    source: { note: "Mine", label: "stream" },
    folders: [{ name: "Shore", tracks: 2, label: "listen-only", ownLabel: true }],
  });
  expect(await client.request("musicLibrary.missing", {})).toEqual({ count: 0, groups: [] });
  await client.request("musicLibrary.lookAgain", {});
  await client.request("musicLibrary.scan", { id });
  await expect(client.request("musicLibrary.album", { id: "none" })).rejects.toMatchObject({ code: "bad_request" });
  await expect(client.request("musicLibrary.findMissing", { group: "none", path: music })).rejects.toMatchObject({ code: "bad_request" });

  const port = core.overlayAddress()?.port ?? 0;
  const picture = await fetch(`http://127.0.0.1:${port}${albums[0]?.artwork ?? ""}`);
  expect([picture.status, picture.headers.get("content-type")]).toEqual([200, "image/png"]);
  expect(Buffer.from(await picture.arrayBuffer())).toEqual(PNG);
  expect((await fetch(`http://127.0.0.1:${port}/music-art/art-none`)).status).toBe(404);

  await client.request("musicLibrary.removeFolder", { id });
  expect((await client.request("musicLibrary.sources", {})).sources.filter((source) => source.provider === "local")).toEqual([]);
});
