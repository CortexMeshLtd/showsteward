import type { MusicLabel, WebPlayerState, WebSoundServerMessage } from "@showsteward/protocol";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type Settings } from "../settings/index.js";
import { webPlayerArea } from "./area.js";
import { cleanAnswer, cleanOffer } from "./sdp.js";
import { createWebPlayer, REPORT_WITHIN_MS, SILENCE_MS, type WebPlayer } from "./web-player.js";
import type { NoMediaSessions } from "../other-apps/index.js";
import type { WebMediaSession, WebSource } from "./types.js";

const OWN = "192.168.1.20";
const OFFER = [
  "v=0",
  "o=- 1 2 IN IP4 127.0.0.1",
  "s=-",
  "t=0 0",
  "m=audio 54321 UDP/TLS/RTP/SAVPF 111",
  `c=IN IP4 ${OWN}`,
  `a=candidate:1 1 udp 2122260223 ${OWN} 54321 typ host generation 0`,
  "a=candidate:2 1 udp 1686052607 81.2.69.160 54321 typ srflx raddr 0.0.0.0 rport 0",
  "a=candidate:3 1 udp 2122260223 10.9.9.9 54321 typ host generation 0",
  "a=ice-ufrag:abcd",
  "a=rtpmap:111 opus/48000/2",
  "",
].join("\r\n");
const ANSWER = OFFER.replace("a=candidate:3 1 udp 2122260223 10.9.9.9", "a=candidate:3 1 udp 2122260223 81.2.69.160");

/** A clock run by hand. */
function fakeTime() {
  let now = 0;
  const jobs = new Set<{ at: number; run: () => void }>();
  return {
    schedule: (run: () => void, ms: number) => {
      const job = { at: now + ms, run };
      jobs.add(job);
      return () => void jobs.delete(job);
    },
    pass(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = [...jobs].filter((j) => j.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        now = next.at;
        jobs.delete(next);
        next.run();
      }
      now = end;
    },
  };
}

interface Rig {
  web: WebPlayer;
  settings: Settings;
  time: ReturnType<typeof fakeTime>;
  turns: string[];
  source: () => WebSource;
  states: WebPlayerState[];
  keys: string[];
  /** The computer's media controls now have these. */
  sessions(list: WebMediaSession[]): void;
  watching: () => boolean;
  label(id: string, label: MusicLabel): void;
  /** The sources the music library lists. */
  labelled(): string[];
  send: { on: boolean };
}

async function rig(options: { media?: boolean; unavailable?: NoMediaSessions; saved?: string } = {}): Promise<Rig> {
  const time = fakeTime();
  const settings = createSettings({
    root: "/data",
    clock: { now: () => new Date(0) },
    logger: silentLogger,
    areas: [webPlayerArea],
    fs: createMemoryFileSystem(options.saved === undefined ? {} : { [join("/data", "web-player.json")]: options.saved }),
  });
  await settings.open();
  const labels = new Map<string, MusicLabel>();
  const labelled = new Set<() => void>();
  const turns: string[] = [];
  const keys: string[] = [];
  const states: WebPlayerState[] = [];
  const send = { on: true };
  let source: WebSource | null = null;
  let heard: ((list: readonly WebMediaSession[]) => void) | null = null;
  const web = createWebPlayer({
    settings,
    labels: {
      registerSource: ({ id, label }) => void (labels.has(id) || labels.set(id, label)),
      storedSource: (id) => (labels.has(id) ? { label: labels.get(id)! } : null),
      removeSource: (id) => void labels.delete(id),
      onSources: (listener) => (labelled.add(listener), () => void labelled.delete(listener)),
    },
    player: {
      takeOver: (s) => {
        source = s;
        if (turns.at(-1) !== "web") turns.push("web");
      },
      giveBack: ({ quiet } = {}) => void turns.push(quiet ? "nobody" : "queue"),
      outsideChanged: () => undefined,
    },
    media:
      options.media === false
        ? null
        : {
            watch: (_match, listener) => ((heard = listener), () => (heard = null)),
            control: (id, action) => (keys.push(`${id} ${action}`), true),
            unavailable: () => options.unavailable ?? null,
          },
    mediaApps: ["com.showsteward.app"],
    sendToStream: () => send.on,
    logger: silentLogger,
    schedule: time.schedule,
    ownAddresses: () => ["127.0.0.1", OWN],
  });
  web.subscribe((state) => states.push(state));
  web.start();
  return {
    web,
    settings,
    time,
    turns,
    source: () => source!,
    states,
    keys,
    sessions: (list) => heard?.(list),
    watching: () => heard !== null,
    label(id, label) {
      labels.set(id, label);
      for (const listener of labelled) listener();
    },
    labelled: () => [...labels.keys()],
    send,
  };
}

const playing = (title = "Golden Hour"): WebMediaSession => ({
  id: "1:com.showsteward.app",
  app: "com.showsteward.app",
  name: "ShowSteward",
  playing: true,
  title,
  artist: "Ana Lune",
});
const ES = "epidemic-sound";
const open = (r: Rig, audible = true, session: "panel" | "unsure" | "other" = "panel"): void => r.web.report({ open: ES, audible, problem: null, session });

describe("the web player's sites", () => {
  let r: Rig;
  beforeEach(async () => void (r = await rig()));

  it("keeps a site's label with it, so it is right in a set-up file, and follows sites that come and go with one (SEC2-2)", async () => {
    await r.web.addSite({ name: "My label", url: "https://music.example.com", label: "stream" });
    const { id } = r.web.state().sites[1]!;
    r.label(`web/${id}`, "listen-only");
    expect(r.settings.get(webPlayerArea).sites).toMatchObject([{ id, label: "listen-only" }]);
    const theirs = { id: "site-abcd", name: "Theirs", url: "https://songs.example.com/", label: "listen-only" as const };
    await r.settings.update(webPlayerArea, (now) => ({ ...now, sites: [theirs] }));
    expect(r.labelled()).toEqual([`web/${ES}`, "web/site-abcd"]);
    expect(r.web.state().sites[1]).toMatchObject({ name: "Theirs", label: "listen-only" });
  });
});

describe("taking turns with ShowSteward's own queue", () => {
  it("has the sound while it plays, keeps its turn while paused, and starts nothing when it is closed paused (decision 104)", async () => {
    const r = await rig();
    open(r);
    r.sessions([playing()]);
    expect(r.turns).toEqual(["web"]);
    expect(r.source().state()).toEqual({ playing: true, title: "Golden Hour", artist: "Ana Lune", name: "Epidemic Sound", label: "stream" });
    r.sessions([{ ...playing(), playing: false }]);
    open(r, false);
    r.time.pass(5_000);
    open(r, false);
    r.time.pass(SILENCE_MS);
    expect(r.turns).toEqual(["web"]);
    // Another page of ShowSteward has the media controls by now, or the tray icon has gone: it is still paused.
    open(r, false, "other");
    r.sessions([]);
    open(r, false);
    r.time.pass(SILENCE_MS);
    expect(r.turns).toEqual(["web"]);
    r.web.report({ open: null, audible: false, problem: null });
    expect(r.turns).toEqual(["web", "nobody"]);
  });

  it("without media controls, keeps its turn when its next song begins before the silence is over", async () => {
    const r = await rig({ media: false });
    open(r);
    open(r, false);
    r.time.pass(SILENCE_MS - 1);
    open(r); // the next song
    r.time.pass(SILENCE_MS);
    expect(r.turns).toEqual(["web"]);
  });

  it("doesn't take a silent moment of a site that says it plays for a pause", async () => {
    // Between two songs, buffering, or with the site's own volume at 0: its session still says it plays.
    const silent = async () => {
      const r = await rig();
      open(r);
      r.sessions([playing()]);
      open(r, false);
      r.time.pass(SILENCE_MS - 1);
      open(r, false);
      r.time.pass(SILENCE_MS);
      expect(r.turns).toEqual(["web"]);
      return r;
    };
    const closed = await silent();
    closed.web.report({ open: null, audible: false, problem: null });
    expect(closed.turns).toEqual(["web", "queue"]);

    // On to a page with no session of its own: it can't be told any more, so its turn ends after the silence.
    const moved = await silent();
    moved.sessions([]);
    open(moved, false, "other");
    moved.time.pass(SILENCE_MS - 1);
    expect(moved.turns).toEqual(["web"]);
    moved.time.pass(1);
    expect(moved.turns).toEqual(["web", "queue"]);

    // Played again after a pause, and closed before any sound of it was heard.
    const again = await silent();
    again.sessions([{ ...playing(), playing: false }]);
    again.sessions([playing()]);
    again.web.report({ open: null, audible: false, problem: null });
    expect(again.turns).toEqual(["web", "queue"]);
  });

  it("sends no key and takes no title when the session may be another page's of the app", async () => {
    const r = await rig();
    const quiet = (why: string): void => {
      expect(r.source().state(), why).toMatchObject({ title: null, artist: null });
      r.source().control("next");
      r.source().control("pause");
      expect(r.keys, why).toEqual([]);
      expect(r.web.state().controls, why).toBe(false);
      r.source().control("play");
      expect(r.keys, why).toEqual([]);
    };
    open(r, true, "other");
    r.sessions([playing("Listen's own song")]);
    quiet("another page has it");
    r.web.report({ open: ES, audible: true, problem: null });
    quiet("the window process did not say");
    open(r);
    r.sessions([playing(), { ...playing("Listen's own song"), id: "2:com.showsteward.app" }]);
    quiet("two of them");
    r.sessions([{ ...playing("A song in Spotify"), app: "Spotify.exe" }]);
    quiet("another app's");
    open(r, true, "unsure");
    r.sessions([{ ...playing("A sound tried in the Studio"), playing: false }]);
    quiet("the other page's, paused");
  });

  it("has no song of a site that doesn't share it: its session then has a title of its page's, and no artist", async () => {
    const r = await rig();
    const on = (pageTitle: string): void => r.web.report({ open: ES, audible: true, problem: null, session: "panel", pageTitle });
    const shares = (title: string, artist: string): void => r.sessions([{ ...playing(title), artist }]);
    on("Home | Epidemic Sound");
    shares("Home | Epidemic Sound", "");
    expect(r.source().state()).toMatchObject({ title: null, artist: null, name: "Epidemic Sound" });
    expect(r.web.state()).toMatchObject({ title: null, artist: null, controls: true });
    // The page has another title by now, and the computer's media controls still the one before.
    on("Moods | Epidemic Sound");
    expect(r.web.state().title).toBeNull();
    shares("Moods | Epidemic Sound", "");
    expect(r.web.state().title).toBeNull();
    // A song, with nobody's name or with one, though the page may be called after it.
    shares("Golden Hour", "");
    expect(r.web.state()).toMatchObject({ title: "Golden Hour", artist: null });
    on("Golden Hour");
    shares("Golden Hour", "Ana Lune");
    expect(r.web.state()).toMatchObject({ title: "Golden Hour", artist: "Ana Lune" });
  });

  it("knows the session for the panel's again once it plays and nothing else does", async () => {
    const r = await rig();
    open(r, true, "unsure");
    r.sessions([playing()]);
    expect(r.web.state()).toMatchObject({ title: "Golden Hour", controls: true });
    r.source().control("pause");
    r.sessions([{ ...playing(), playing: false }]);
    open(r, false, "unsure");
    r.source().control("play");
    expect(r.keys).toEqual(["1:com.showsteward.app pause", "1:com.showsteward.app play"]);
    open(r, false, "other");
    r.source().control("play");
    expect(r.keys).toHaveLength(2);
  });

  it("says why the controls don't reach the site, before it plays as well as while it does, and sends no key", async () => {
    const words = async (unavailable: NoMediaSessions | undefined): Promise<(string | null)[]> => {
      const r = await rig(unavailable ? { unavailable } : {});
      open(r, false);
      const before = r.web.state().noControls;
      open(r);
      r.sessions([playing()]); // whatever a list says, where there is none
      const during = r.web.state();
      expect(during.controls, unavailable).toBe(unavailable === undefined);
      const skipped = r.source().control("next");
      expect(r.keys, unavailable).toEqual(unavailable ? [] : ["1:com.showsteward.app next"]);
      expect(skipped === null, unavailable).toBe(unavailable === undefined);
      expect(r.source().control("pause"), "pause holds the sound back wherever it is").toBeNull();
      r.source().control("play");
      expect(during.title, unavailable).toBe(unavailable ? null : "Golden Hour");
      return [before, during.noControls];
    };
    expect(await words("mac")).toEqual([
      "On a Mac, ShowSteward has no way to reach them, so use the site's own buttons",
      "On a Mac, ShowSteward has no way to reach them, so use the site's own buttons",
    ]);
    expect((await words("linux"))[1]).toBe("On Linux, ShowSteward doesn't reach them yet, so use the site's own buttons");
    expect((await words("helper"))[0]).toMatch(/tray icon reaches them, and it isn't running/);
    expect(await words(undefined)).toEqual([null, null]);
    // Windows, playing, and not listed by Windows (yet).
    const r = await rig();
    open(r);
    expect(r.web.state()).toMatchObject({ controls: false, noControls: "ShowSteward can't reach them just now" });
    expect(r.source().control("previous")).toBe("ShowSteward can't reach Epidemic Sound's own buttons just now. Go back a track on its page.");
    const mac = await rig({ unavailable: "mac" });
    open(mac);
    expect(mac.source().control("next")).toBe("ShowSteward can't reach Epidemic Sound's own buttons on a Mac. Skip the track on its page.");
  });

  it("takes the window process for gone when it stops reporting", async () => {
    const r = await rig();
    open(r);
    r.time.pass(REPORT_WITHIN_MS - 1);
    expect(r.web.state().playing).toBe(true);
    r.time.pass(1);
    expect(r.web.state()).toMatchObject({ open: null, playing: false });
    expect(r.turns).toEqual(["web", "queue"]);
    expect(r.watching()).toBe(false);
  });
});

describe("where its sound goes", () => {
  it("connects a page: the checked offer to it, its answer back, and then says viewers hear it", async () => {
    const r = await rig();
    open(r);
    const got: WebSoundServerMessage[] = [];
    const page = r.web.sound.join("stream", (m) => got.push(m));
    const { id, key } = r.web.sound.links().links[0]!;
    r.web.sound.offer(id, "an-old-key-123", OFFER);
    expect(got).toEqual([]);
    r.web.sound.offer(id, key, OFFER);
    expect(got).toHaveLength(1);
    const offer = got[0] as Extract<WebSoundServerMessage, { kind: "live" }>;
    expect(offer.key).toBe(key);
    expect(offer.sdp.match(/a=candidate.*/g)).toEqual([`a=candidate:1 1 udp 2122260223 ${OWN} 54321 typ host generation 0`]);
    page.say({ kind: "live", key, sdp: ANSWER });
    expect(r.web.sound.links().links[0]!.answer).not.toContain("a=candidate");
    expect(r.web.state().sound).toEqual({ stream: "no-source", listen: false });
    page.say({ kind: "live-state", key, state: "connected" });
    expect(r.web.state().sound).toEqual({ stream: "reaching", listen: false });
    page.leave();
    expect(r.web.state().sound).toEqual({ stream: "no-source", listen: false });
  });

  it("tries a lost connection again with a new key, waiting longer each time", async () => {
    const r = await rig();
    open(r);
    const page = r.web.sound.join("listen", () => undefined);
    const first = r.web.sound.links().links[0]!;
    page.say({ kind: "live-state", key: first.key, state: "lost" });
    expect(r.web.sound.links().links).toEqual([]);
    r.time.pass(1_000);
    const second = r.web.sound.links().links[0]!;
    expect(second.key).not.toBe(first.key);
    r.web.sound.offer(second.id, second.key, null); // this time the window's end failed
    r.time.pass(1_999);
    expect(r.web.sound.links().links).toEqual([]);
    r.time.pass(1);
    expect(r.web.sound.links().links).toHaveLength(1);
  });

  it("tells those who ask only when something changed", async () => {
    const r = await rig();
    open(r);
    const before = r.states.length;
    open(r);
    open(r);
    expect(r.states).toHaveLength(before);
  });
});

describe("the saved sites", () => {
  it("says when they could not be read, so nothing of theirs is cleared", async () => {
    expect((await rig()).web.state().sitesUnread).toBeUndefined();
    expect((await rig({ saved: JSON.stringify({ schemaVersion: 99, data: {} }) })).web.state().sitesUnread).toBe(true);
  });
});

describe("the messages that connect the sound", () => {
  it("keeps an offer to sound, from this computer's own addresses", () => {
    expect(cleanOffer(OFFER, [OWN])).not.toContain("81.2.69.160");
    expect(cleanOffer(OFFER, [OWN])).not.toContain("10.9.9.9");
    expect(cleanOffer(OFFER, ["172.16.0.9"])).toBeNull();
    const hidden = OFFER.replaceAll(`${OWN} 54321 typ`, "3b6f2c1e-0d7a-4c57-9f00-7f0a1f7a2b3c.local 54321 typ");
    expect(cleanOffer(hidden, [])).toContain(".local 54321 typ host");
  });

  it("drops every address from an answer, and anything that is not sound", () => {
    const answer = cleanAnswer(ANSWER)!;
    expect(answer).not.toMatch(/candidate|81\.2\.69\.160|192\.168/);
    expect(answer).toContain("a=ice-ufrag:abcd");
    expect(cleanAnswer(`${ANSWER}m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n`)).toBeNull();
    expect(cleanAnswer(ANSWER.replace("m=audio", "m=video"))).toBeNull();
    expect(cleanAnswer(`${ANSWER}<script>\r\n`)).toBeNull();
    expect(cleanAnswer("hello")).toBeNull();
  });
});
