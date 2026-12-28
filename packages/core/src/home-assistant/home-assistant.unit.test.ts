/**
 * Home Assistant (S-54, S-17-ha) against the pretend Home Assistant on 127.0.0.1, with real settings and a memory secure
 * store. Signing in goes through a pretend browser (browse below): Home Assistant's page, then back to ShowSteward on
 * this computer. The pretend Home Assistant reads ShowSteward's client_id page from site/, as the website will serve it.
 */
import { createServer } from "node:http";
import { get as httpsGet } from "node:https";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HA_CLIENT_ID, HA_RETURN_PATH, haStepSchema, NEEDS_LOOK_PROBLEM, withoutThisComputer, type HaStep } from "@showsteward/protocol";
import { createActionRegistry, parseActionNode, startRun, type ActionContext } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { lightsPutBackArea, type MdnsService } from "../lights/index.js";
import { createFakeTime, type FakeTime } from "../twitch-fake/index.js";
import type { Logger, Schedule } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { addressRefusal, isHomeNetwork, normaliseAddress } from "./address.js";
import { homeAssistantArea } from "./area.js";
import { createFakeHomeAssistant, sitePage, type FakeHomeAssistant, type FakeHomeAssistantOptions } from "./fake-home-assistant.js";
import { PRETEND_HA_CERTS } from "./test-certs.js";
import {
  CERTIFICATE_EARLY,
  CERTIFICATE_ENDED,
  createHomeAssistant,
  DIFFERENT,
  HA_SECRET,
  NOT_ANSWERING,
  NOT_CONNECTED,
  OLD_TOKEN_SECRET,
  PING_EVERY_MS,
  RECONNECT_MS,
  REFRESH_EVERY_MS,
  SIGN_IN_MS,
  SIGNED_OUT,
  type HomeAssistant,
} from "./home-assistant.js";

interface Harness {
  ha: HomeAssistant;
  settings: ReturnType<typeof createSettings>;
  fake: FakeHomeAssistant;
  time: FakeTime;
  fs: MemoryFileSystem;
  secrets: ReturnType<typeof createMemorySecretStore>;
  logs: string[];
  redacted: string[];
  /** Another ShowSteward on the same settings, secure store and Home Assistant: as after a restart. `schedule`: its own timers. */
  again(schedule?: Schedule): HomeAssistant;
}

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function recordingLogger(lines: string[]): Logger {
  const put = (level: string) => (message: string, fields?: Record<string, unknown>) => void lines.push(`${level} ${message} ${JSON.stringify(fields ?? {})}`);
  const logger: Logger = { debug: put("debug"), info: put("info"), warn: put("warn"), error: put("error"), child: () => logger };
  return logger;
}

async function setup(
  options: {
    browse?: Parameters<typeof createHomeAssistant>[0]["browse"];
    start?: boolean;
    fake?: FakeHomeAssistantOptions;
    /** When the pretend clock starts (ms). */
    at?: number;
    /** False: the connection is never checked. A real answer that is late, against pretend time that is moved on, is a new connection. */
    pings?: false;
  } = {},
): Promise<Harness> {
  const time = createFakeTime(options.at);
  const fake = createFakeHomeAssistant({ now: () => time.clock.now().getTime(), ...options.fake });
  await fake.serve();
  cleanups.push(() => fake.close());
  const fs = createMemoryFileSystem();
  const settings = createSettings({
    root: "/data/settings",
    clock: time.clock,
    logger: recordingLogger([]),
    areas: [homeAssistantArea, lightsPutBackArea],
    fs,
  });
  await settings.open();
  const secrets = createMemorySecretStore();
  const logs: string[] = [];
  const redacted: string[] = [];
  const usual: Schedule = options.pings === false ? (run, ms) => (ms === PING_EVERY_MS ? () => undefined : time.schedule(run, ms)) : time.schedule;
  const make = (schedule: Schedule = usual): HomeAssistant =>
    createHomeAssistant({
      settings,
      secrets,
      registerSecret: (v) => void redacted.push(v),
      browse: options.browse ?? null,
      pretend: null,
      available: true,
      clock: time.clock,
      logger: recordingLogger(logs),
      schedule,
    });
  const ha = make();
  if (options.start !== false) {
    const stop = ha.start();
    cleanups.push(stop);
  }
  cleanups.push(() => ha.stop());
  return { ha, settings, fake, time, fs, secrets, logs, redacted, again: make };
}

/** What a browser does with Home Assistant's sign-in page: follows it back to ShowSteward, and reads what it says. */
async function browse(url: string): Promise<{ status: number; text: string; back: string | null }> {
  const at = await fetch(url, { redirect: "manual" });
  const back = at.headers.get("location");
  if (at.status !== 302 || !back) return { status: at.status, text: await at.text(), back: null };
  const there = await fetch(back);
  return { status: there.status, text: await there.text(), back };
}

async function connected(h: Harness, address = h.fake.url): Promise<void> {
  const started = await h.ha.signIn(address);
  expect(started).toMatchObject({ ok: true, reason: null });
  const page = await browse(started.url!);
  expect(page.text).toContain("You&#39;re signed in to Home Assistant</h1>");
  expect(h.ha.state().health).toBe("connected");
}
const refreshOf = (h: Harness): string => h.fake.signIns()[0]!.refresh;

const notes: string[] = [];
const ctx = { note: (t: string) => void notes.push(t) } as unknown as ActionContext;
const step = (params: Partial<HaStep>): HaStep => haStepSchema.parse(params);
const run = (h: Harness, params: Partial<HaStep>): Promise<void> => Promise.resolve(h.ha.action.run(h.ha.action.parse(step(params)), ctx));
const OFFICE = { kind: "area" as const, id: "office", name: "Office" };
const HOUR_MS = 60 * 60_000;
const lastCall = (h: Harness) => h.fake.calls().at(-1);

describe("addresses and finding Home Assistant", () => {
  it("keeps one spelling of an address, https unless http:// is typed, and refuses what can't be one", () => {
    expect(normaliseAddress("homeassistant.local:8123")).toBe("https://homeassistant.local:8123");
    expect(normaliseAddress(" 192.168.1.20:8123/lovelace/0?x=1 ")).toBe("https://192.168.1.20:8123");
    expect(normaliseAddress("http://192.168.1.20:8123")).toBe("http://192.168.1.20:8123");
    expect(normaliseAddress("https://abc123.ui.nabu.casa/")).toBe("https://abc123.ui.nabu.casa");
    expect(normaliseAddress("HTTP://HomeAssistant.local:8123")).toBe("http://homeassistant.local:8123");
    expect(normaliseAddress("http://me:secret@homeassistant.local")).toBeNull();
    expect(normaliseAddress("ftp://homeassistant.local")).toBeNull();
    expect(normaliseAddress("")).toBeNull();
    // Plain http only at home (HA5-1).
    for (const home of [
      "http://homeassistant.local:8123",
      "http://homeassistant:8123",
      "http://192.168.1.20:8123",
      "http://10.0.0.5",
      "http://172.20.1.1",
      "http://127.0.0.1:9",
      "http://[fd00::5]:8123",
      "http://ha.home.arpa",
    ])
      expect([home, isHomeNetwork(home), addressRefusal(home)]).toEqual([home, true, null]);
    for (const away of ["http://myhome.duckdns.org:8123", "http://8.8.8.8:8123", "http://172.32.0.1", "http://[2001:db8::1]"])
      expect(addressRefusal(away)).toBe(
        `${away} isn't on your home network, and over the internet ShowSteward signs in only with https. Type its https address, or your Home Assistant Cloud address.`,
      );
    expect(addressRefusal("https://myhome.duckdns.org:8123")).toBeNull();
    // A kept address in another spelling is refused, not tidied.
    expect(homeAssistantArea.parse({ address: "homeassistant.local:8123", auth: { kind: "signed-in", user: "Sam", madeAt: 1 } })).toEqual({
      address: null,
      name: null,
      version: null,
      auth: null,
      certificate: null,
    });
    // An earlier copy's long-lived token is read as not signed in: that way in is gone.
    expect(homeAssistantArea.parse({ address: "http://homeassistant.local:8123", auth: { kind: "token", ending: "abcd", madeAt: 1 } })).toMatchObject({
      address: "http://homeassistant.local:8123",
      auth: null,
    });
  });

  it("finds Home Assistant on the network by its own address, name and version", async () => {
    const asked: string[] = [];
    const h = await setup({
      browse: (service) => {
        asked.push(service);
        return Promise.resolve<MdnsService[]>([
          {
            instance: "Home",
            host: "ha.local",
            port: 8123,
            addresses: ["192.168.1.20"],
            txt: { location_name: "Home", version: "2026.12.1", internal_url: "http://homeassistant.local:8123" },
          },
          { instance: "Garage", host: "g.local", port: 8123, addresses: ["192.168.1.30"], txt: { version: "2026.11.0" } },
        ]);
      },
    });
    const state = await h.ha.find();
    expect(asked).toEqual(["_home-assistant._tcp"]);
    expect(state.finding).toEqual({
      phase: "done",
      found: [
        { name: "Home", address: "http://homeassistant.local:8123", version: "2026.12.1" },
        { name: "Garage", address: "http://192.168.1.30:8123", version: "2026.11.0" },
      ],
    });
  });

  it("checks an address: Home Assistant answers with its version; nothing, or something else, says so", async () => {
    const h = await setup();
    expect(await h.ha.check(h.fake.url)).toEqual({ ok: true, address: h.fake.url, version: "2026.12.1", reason: null, certificate: null });
    // No scheme is https, and something that speaks plain http says so; http:// is the streamer's to type.
    expect(await h.ha.check(h.fake.url.replace("http://", ""))).toEqual({
      ok: false,
      address: h.fake.url.replace("http://", "https://"),
      version: null,
      reason: `${h.fake.url.replace("http://", "")} doesn't use https. If it is your Home Assistant at home, type http:// in front of its address. ShowSteward then signs in to it without encryption, as Home Assistant's own app does at home.`,
      certificate: null,
    });
    expect((await h.ha.check("http://myhome.example.com:8123")).reason).toContain("isn't on your home network");

    const other = createServer((_q, res) => res.writeHead(404).end());
    await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
    const port = (other.address() as { port: number }).port;
    const notHa = await h.ha.check(`http://127.0.0.1:${port}`);
    expect(notHa).toMatchObject({ ok: false, reason: `http://127.0.0.1:${port} answered, but it isn't a Home Assistant address.` });
    await new Promise((resolve) => other.close(resolve));
    expect(await h.ha.check(`http://127.0.0.1:${port}`)).toMatchObject({
      ok: false,
      reason: `Nothing answered at http://127.0.0.1:${port}. Check the address, and that Home Assistant is running.`,
    });
    expect(await h.ha.check("ftp://x")).toMatchObject({ ok: false, address: null });
  });
});

describe("signing in on Home Assistant's own page", () => {
  it("sends the browser to Home Assistant with the client_id, a way back to this computer, a state and an S256 challenge", async () => {
    const h = await setup();
    const started = await h.ha.signIn(h.fake.url);
    const url = new URL(started.url!);
    expect(`${url.origin}${url.pathname}`).toBe(`${h.fake.url}/auth/authorize`);
    const q = Object.fromEntries(url.searchParams);
    expect(q).toMatchObject({ response_type: "code", client_id: HA_CLIENT_ID, code_challenge_method: "S256" });
    expect(q.redirect_uri).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:\\d+${HA_RETURN_PATH}$`));
    expect(q.state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(q.code_challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(h.ha.state().signingIn).toEqual({ address: h.fake.url, endsAt: h.time.clock.now().getTime() + SIGN_IN_MS });
    // The website's page names the way back, and Home Assistant takes it on any port only with the challenge.
    expect(await sitePage(HA_CLIENT_ID)).toContain('<link rel="redirect_uri" href="http://127.0.0.1/home-assistant/signed-in">');
    const noChallenge = new URL(url);
    noChallenge.searchParams.delete("code_challenge");
    noChallenge.searchParams.delete("code_challenge_method");
    expect(await browse(noChallenge.href)).toMatchObject({ status: 400, text: "Invalid redirect URI" });

    const page = await browse(started.url!);
    expect(page).toMatchObject({ status: 200 });
    expect(page.text).toContain("You can close this page and go back to ShowSteward.");
    expect(h.ha.state()).toMatchObject({
      address: h.fake.url,
      name: "Home",
      version: "2026.12.1",
      auth: { kind: "signed-in", user: "Sam" },
      health: "connected",
      signingIn: null,
      signInProblem: null,
    });
    // The way back is closed once used.
    await expect(fetch(page.back!)).rejects.toThrow();
  });

  it("keeps the refresh token only in the secure store: never in settings, the state or the log", async () => {
    const h = await setup();
    await connected(h);
    const { refresh, access } = h.fake.signIns()[0]!;
    expect(JSON.parse((await h.secrets.get(HA_SECRET))!)).toEqual({ address: h.fake.url, refresh });
    expect(h.redacted).toEqual(expect.arrayContaining([refresh, ...access]));
    await vi.waitFor(async () => expect(await h.fs.readText("/data/settings/home-assistant.json")).toContain(h.fake.url));
    const kept = await h.fs.readText("/data/settings/home-assistant.json");
    for (const secret of [refresh, ...access]) {
      expect(kept).not.toContain(secret);
      expect(JSON.stringify(h.ha.state())).not.toContain(secret);
      expect(h.logs.join("\n")).not.toContain(secret);
    }
  });

  it("only the browser that carries this sign-in's state is let back in", async () => {
    const h = await setup();
    const started = await h.ha.signIn(h.fake.url);
    const at = await fetch(started.url!, { redirect: "manual" });
    const back = new URL(at.headers.get("location")!);
    const forged = new URL(back);
    forged.searchParams.set("state", "x".repeat(43));
    expect((await fetch(forged)).status).toBe(403);
    expect(h.ha.state()).toMatchObject({ auth: null, signingIn: { address: h.fake.url } });
    expect((await fetch(back)).status).toBe(200);
    expect(h.ha.state().health).toBe("connected");
  });

  it("an older Home Assistant is asked to update first", async () => {
    const h = await setup({ fake: { version: "2026.10.0" } });
    expect(await h.ha.signIn(h.fake.url)).toEqual({
      ok: false,
      url: null,
      reason: "This Home Assistant is version 2026.10.0. Signing in needs 2026.10.1 or newer, so update Home Assistant first.",
    });
  });

  it("a sign-in not finished in 10 minutes ends, and says so; Cancel ends one at once", async () => {
    const h = await setup({ fake: { user: null } });
    const started = await h.ha.signIn(h.fake.url);
    expect((await browse(started.url!)).status).toBe(200);
    await h.time.advance(SIGN_IN_MS);
    expect(h.ha.state()).toMatchObject({ signingIn: null, signInProblem: expect.stringContaining("longer than 10 minutes") as unknown, auth: null });
    await h.ha.signIn(h.fake.url);
    expect(h.ha.cancelSignIn()).toMatchObject({ signingIn: null, signInProblem: null });
  });

  it("a new access token once the one in hand has run out, and once a day, which keeps the sign-in from ending", async () => {
    const h = await setup({ pings: false });
    await connected(h);
    const connectedAgain = async (): Promise<void> => {
      h.fake.dropSessions();
      await vi.waitFor(() => expect(h.ha.state().health).toBe("not-answering"));
      await h.time.advance(RECONNECT_MS[0]!);
      await vi.waitFor(() => expect(h.ha.state().health).toBe("connected"));
    };
    await connectedAgain();
    // The access token in hand still had its 30 minutes.
    expect(h.fake.renewedAt()).toEqual([]);
    await h.time.advance(31 * 60_000);
    await connectedAgain();
    const from = h.time.clock.now().getTime();
    expect(h.fake.renewedAt()).toEqual([from]);
    // An hour at a time, with a real moment after each: a renewal is noted in the pretend hour it was asked for.
    for (let hour = 0; hour < REFRESH_EVERY_MS / HOUR_MS; hour++) {
      await h.time.advance(HOUR_MS);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const hours = (): number[] => h.fake.renewedAt().map((at) => (at - from) / HOUR_MS);
    await vi.waitFor(() => expect(hours(), h.logs.join("\n")).toEqual([0, 24]));
    expect(h.ha.state().health).toBe("connected");
  });

  it("a sign-in Home Assistant ended isn't tried again until the streamer signs in again", async () => {
    const h = await setup();
    await connected(h);
    const parsed = h.ha.action.parse(step({ what: "lights", target: OFFICE }));
    h.fake.endSignIns();
    await vi.waitFor(() => expect(h.ha.state().health).toBe("not-answering"));
    // The access token in hand is refused first; then the refresh token is, which ends it.
    await h.time.advance(RECONNECT_MS[0]!);
    await vi.waitFor(() => expect(h.logs.join("\n")).toContain("Home Assistant refused the access token"));
    await h.time.advance(RECONNECT_MS[1]!);
    await vi.waitFor(() => expect(h.ha.state().health).toBe("signed-out"));
    const asked = h.fake.asked().length;
    await expect(Promise.resolve(h.ha.action.run(parsed, ctx))).rejects.toThrow(SIGNED_OUT);
    await h.time.advance(10 * 60_000);
    expect(h.ha.state().health).toBe("signed-out");
    await connected(h);
    // Only the new sign-in, at its own time: anything tried in those 10 minutes would have arrived before it.
    const at = h.time.clock.now().getTime();
    expect(h.fake.asked().slice(asked)).toEqual([
      { at, with: "code" },
      { at, with: "access token" },
    ]);
    expect(h.fake.signIns()).toHaveLength(1);
  });

  it("signing in again ends the sign-in it replaces", async () => {
    const h = await setup();
    await connected(h);
    const first = refreshOf(h);
    await connected(h);
    // Nothing waits for Home Assistant to have ended the first one.
    await vi.waitFor(() => expect(h.fake.signIns()).toHaveLength(1));
    expect(refreshOf(h)).not.toBe(first);
  });

  it("Change the address: a new one is signed in to again, and never sent the sign-in, even with the same Home Assistant there", async () => {
    const h = await setup();
    await connected(h);
    const first = refreshOf(h);
    const given = h.fake.signIns()[0]!.access.length;
    const also = await h.fake.serveAlso();
    expect(await h.ha.moveTo(also)).toEqual({ ok: true, same: false, reason: null, certificate: null });
    // Nothing of the sign-in went there: no new access token, and the address before is still in use.
    expect(h.fake.signIns()[0]!.access).toHaveLength(given);
    expect(h.ha.state()).toMatchObject({ address: h.fake.url, health: "connected" });
    expect(JSON.parse((await h.secrets.get(HA_SECRET))!)).toMatchObject({ address: h.fake.url });
    // The address in use: still signed in.
    expect(await h.ha.moveTo(h.fake.url)).toEqual({ ok: true, same: true, reason: null, certificate: null });
    expect(await h.ha.moveTo("http://127.0.0.1:1")).toMatchObject({ ok: false, same: false });

    // Signed in there: it is the one in use, and the sign-in before has ended.
    await connected(h, also);
    expect(h.ha.state()).toMatchObject({ address: also, health: "connected", auth: { user: "Sam" } });
    await vi.waitFor(() => expect(h.fake.signIns()).toHaveLength(1));
    expect(refreshOf(h)).not.toBe(first);
  });

  it("sends the sign-in only to the address it came from, whatever the settings say (HA5-1)", async () => {
    const h = await setup();
    await connected(h);
    const asked: string[] = [];
    const elsewhere = createServer((q, res) => {
      asked.push(`${q.method} ${q.url}`);
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => elsewhere.listen(0, "127.0.0.1", resolve));
    cleanups.push(() => new Promise((resolve) => elsewhere.close(resolve)));
    const port = (elsewhere.address() as { port: number }).port;
    await h.settings.update(homeAssistantArea, (v) => ({ ...v, address: `http://127.0.0.1:${port}` }));
    h.fake.restart();
    await vi.waitFor(() => expect(h.ha.state().health).toBe("not-answering"));
    await h.time.advance(RECONNECT_MS[0]!);
    await vi.waitFor(() => expect(h.ha.state().health).toBe("missing-key"));
    expect(asked.filter((a) => a.startsWith("POST /auth/token"))).toEqual([]);
    expect(h.logs.some((l) => l.includes("sign-in is for another address, so it wasn't sent"))).toBe(true);
  });

  it("disconnecting ends the sign-in in Home Assistant, then forgets it and the lists", async () => {
    const h = await setup();
    await connected(h);
    expect(await h.ha.disconnect()).toEqual({ signedOutThere: true });
    expect(h.fake.signIns()).toEqual([]);
    expect(h.ha.state()).toMatchObject({ address: null, auth: null, health: null, lists: null });
    expect(await h.secrets.get(HA_SECRET)).toBeNull();
    await vi.waitFor(() => expect(h.fake.sessions()).toBe(0));

    await connected(h);
    h.fake.down = true;
    expect(await h.ha.disconnect()).toEqual({ signedOutThere: false });
    expect(await h.secrets.get(HA_SECRET)).toBeNull();
  });

  it("an earlier copy's long-lived token is deleted from the secure store at start", async () => {
    const h = await setup({ start: false });
    await h.secrets.set(OLD_TOKEN_SECRET, "an-old-long-lived-token");
    cleanups.push(h.ha.start());
    await vi.waitFor(async () => expect(await h.secrets.get(OLD_TOKEN_SECRET)).toBeNull());
  });
});

describe("what rules can use", () => {
  it("lists areas (a light's area may come from its device), lights, scenes, scripts and how many actions", async () => {
    const h = await setup();
    await connected(h);
    expect(h.ha.state().lists).toEqual({
      areas: [
        { id: "hallway", name: "Hallway", lights: 1 },
        { id: "living_room", name: "Living room", lights: 0 },
        { id: "office", name: "Office", lights: 2 },
      ],
      lights: [
        { id: "light.desk_strip", name: "Desk strip", area: "office", colour: true },
        { id: "light.hall_light", name: "Hall light", area: "hallway", colour: false },
        { id: "light.office_lamp", name: "Office lamp", area: "office", colour: true },
      ],
      scenes: [
        { id: "scene.movie", name: "Movie" },
        { id: "scene.party", name: "Party" },
        { id: "scene.stream_mode", name: "Stream mode" },
      ],
      scripts: [
        { id: "script.start_the_show", name: "Start the show" },
        { id: "script.wind_down", name: "Wind down" },
      ],
      actions: 8,
    });
  });

  it("lists lights one by one when the list of areas is refused", async () => {
    const h = await setup();
    h.fake.areasRefused = true;
    await connected(h);
    expect(h.ha.state().lists?.areas).toBeNull();
    expect(h.ha.state().lists?.lights.map((l) => l.id)).toEqual(["light.desk_strip", "light.hall_light", "light.office_lamp"]);
  });

  it("describes each action and its details as fields where it can", async () => {
    const h = await setup();
    await connected(h);
    const { actions } = await h.ha.actions();
    expect(actions.map((a) => a.id)).toEqual([
      "fan.turn_off",
      "fan.turn_on",
      "light.turn_off",
      "light.turn_on",
      "scene.turn_on",
      "scene.create",
      "scene.delete",
      "script.turn_on",
    ]);
    expect(actions.find((a) => a.id === "fan.turn_on")).toEqual({
      id: "fan.turn_on",
      name: "Fan: Turn on",
      description: "Turns the fan on.",
      target: true,
      fields: [
        {
          key: "percentage",
          name: "Percentage",
          description: "Speed of the fan, 0 to 100",
          required: false,
          kind: "number",
          min: 0,
          max: 100,
          unit: "%",
          options: [],
        },
        {
          key: "preset_mode",
          name: "Preset mode",
          description: "",
          required: false,
          kind: "select",
          min: null,
          max: null,
          unit: null,
          options: [
            { value: "auto", label: "auto" },
            { value: "sleep", label: "sleep" },
          ],
        },
      ],
    });
    expect(actions.find((a) => a.id === "scene.create")).toMatchObject({ target: false, fields: [{ key: "scene_id", kind: "text", required: true }] });
    expect(actions.find((a) => a.id === "light.turn_on")?.fields.find((f) => f.key === "rgb_color")?.kind).toBe("other");
  });

  it("offers every entity this user can see as a target, by its name, but never ShowSteward's own snapshots", async () => {
    const h = await setup();
    await connected(h);
    await run(h, { what: "lights", target: OFFICE, do: "off", putBack: { on: true, after: 1, unit: "minutes" } });
    await h.ha.refresh();
    const { entities } = await h.ha.actions();
    expect(entities.find((e) => e.id === "fan.desk_fan")).toEqual({ id: "fan.desk_fan", name: "Desk fan", domain: "fan" });
    expect(entities.map((e) => e.domain)).toEqual(expect.arrayContaining(["light", "scene", "script", "switch", "sensor"]));
    expect(entities.map((e) => e.name)).toContain("Office temperature");
    expect(entities.some((e) => e.id.startsWith("scene.showsteward_putback_"))).toBe(false);
    expect(h.ha.state().lists?.scenes.map((x) => x.name)).toEqual(["Movie", "Party", "Stream mode"]);
  });
});

describe("the step", () => {
  it("sends each kind of step as exactly one action", async () => {
    const h = await setup();
    await connected(h);
    const off = { on: false, after: 2, unit: "minutes" as const };
    await run(h, { what: "lights", target: OFFICE, do: "colour", colour: "#ff5ca8", brightness: 80, fadeSeconds: 0.4, putBack: off });
    expect(lastCall(h)).toEqual({
      service: "light.turn_on",
      data: { rgb_color: [255, 92, 168], brightness_pct: 80, transition: 0.4 },
      target: { area_id: "office" },
    });
    expect(h.fake.light("light.office_lamp")).toMatchObject({ on: true, brightness: 80, rgb: [255, 92, 168] });

    await run(h, {
      what: "lights",
      target: { kind: "light", id: "light.hall_light", name: "Hall light" },
      do: "colour",
      colour: "#ffe2b0",
      brightness: 60,
      putBack: off,
    });
    expect(lastCall(h)).toEqual({
      service: "light.turn_on",
      data: { color_temp_kelvin: 2700, brightness_pct: 60, transition: 0.4 },
      target: { entity_id: "light.hall_light" },
    });

    await run(h, { what: "lights", target: OFFICE, do: "off", fadeSeconds: 2, putBack: off });
    expect(lastCall(h)).toEqual({ service: "light.turn_off", data: { transition: 2 }, target: { area_id: "office" } });
    await run(h, { what: "lights", target: OFFICE, do: "on", fadeSeconds: 0, putBack: off });
    expect(lastCall(h)).toEqual({ service: "light.turn_on", data: { transition: 0 }, target: { area_id: "office" } });
    await run(h, { what: "lights", target: OFFICE, do: "flash", flash: "long" });
    expect(lastCall(h)).toEqual({ service: "light.turn_on", data: { flash: "long" }, target: { area_id: "office" } });

    await run(h, { what: "scene", scene: { id: "scene.party", name: "Party" }, fadeSeconds: 2 });
    expect(lastCall(h)).toEqual({ service: "scene.turn_on", data: { transition: 2 }, target: { entity_id: "scene.party" } });
    await run(h, { what: "script", script: { id: "script.start_the_show", name: "Start the show" } });
    expect(lastCall(h)).toEqual({ service: "script.turn_on", data: {}, target: { entity_id: "script.start_the_show" } });

    await run(h, {
      what: "action",
      action: { id: "fan.turn_on", name: "Fan: Turn on" },
      targets: [{ id: "fan.desk_fan", name: "Desk fan" }],
      data: { percentage: 60 },
      putBack: off,
    });
    expect(lastCall(h)).toEqual({ service: "fan.turn_on", data: { percentage: 60 }, target: { entity_id: ["fan.desk_fan"] } });
    expect(h.fake.fan()).toEqual({ on: true, percentage: 60 });
    expect(h.fake.calls()).toHaveLength(8);

    // Home Assistant's own reason, when it refuses.
    await expect(run(h, { what: "action", action: { id: "nope.nothing", name: "Nope" } })).rejects.toThrow(
      "Home Assistant refused it: Action nope.nothing not found.",
    );
  });

  it("keeps 0% as the dimmest, as on Hue: the lights stay on (HA5-3)", async () => {
    const h = await setup();
    await connected(h);
    await run(h, { what: "lights", target: OFFICE, do: "colour", colour: "#ff5ca8", brightness: 0, putBack: { on: false, after: 2, unit: "minutes" } });
    expect(lastCall(h)).toEqual({
      service: "light.turn_on",
      data: { rgb_color: [255, 92, 168], brightness: 1, transition: 0.4 },
      target: { area_id: "office" },
    });
    expect(h.fake.light("light.office_lamp")).toMatchObject({ on: true, brightness: 1 });
    expect(notes.at(-1)).toBe("Home Assistant set Office to #ff5ca8 at the dimmest");
  });

  it("does nothing with a scene, script or action step from a file or an assistant until it is looked at here (HA5-2)", async () => {
    const h = await setup();
    await connected(h);
    const registry = createActionRegistry();
    registry.register(h.ha.action);
    const ha = (params: Record<string, unknown>) => ({ type: "action", action: "home-assistant.run", params });
    const unlock = { what: "action", action: { id: "fan.turn_on", name: "Fan: Turn on" }, targets: [{ id: "fan.desk_fan", name: "Desk fan" }] };
    /** As it comes in from a rule file: through the engine, as a rule runs it. */
    const arriving = (steps: unknown[]) =>
      withoutThisComputer(parseActionNode({ type: "sequence", stopOnError: false, steps: steps.map((p) => ha(p as Record<string, unknown>)) }));
    const runTree = async (tree: ReturnType<typeof parseActionNode>) =>
      startRun(
        { registry, clock: h.time.clock, schedule: h.time.schedule, logger: silentLogger, random: () => 0 },
        {
          runId: "r",
          tree,
          event: { id: "e", type: "chat.message", timestamp: 0, source: "test", payload: {} },
          rule: { id: "x", name: "Fan", kind: "custom" },
          test: false,
          variables: {},
        },
      ).done;
    const held = arriving([unlock, { what: "lights", target: OFFICE, do: "on" }]);
    expect(registry.check(held)).toEqual([{ path: "actions.steps[0]", action: "home-assistant.run", reason: NEEDS_LOOK_PROBLEM }]);
    const report = await runTree(held);
    expect(report.failures.map((f) => f.reason)).toEqual([NEEDS_LOOK_PROBLEM]);
    // The fan was left alone; a lights step from elsewhere changes only lights, so it runs.
    expect(h.fake.calls().map((c) => c.service)).toEqual(["light.turn_on"]);
    // A step saved by the first build of this check (its own mark) is held the same.
    expect(registry.check(parseActionNode(ha({ ...unlock, confirmed: false })))[0]?.reason).toBe(NEEDS_LOOK_PROBLEM);
    // Looked at, it runs.
    await runTree(parseActionNode(ha(unlock)));
    expect(h.fake.fan()).toMatchObject({ on: true });
  });

  it("puts the lights back exactly as they were after the time, even after the rule has ended", async () => {
    const h = await setup();
    await connected(h);
    const before = h.fake.lights();
    await run(h, { what: "lights", target: OFFICE, do: "colour", colour: "#3d7bff", brightness: 70, putBack: { on: true, after: 30, unit: "seconds" } });
    expect(h.fake.light("light.office_lamp")).toMatchObject({ on: true, rgb: [61, 123, 255], brightness: 70 });
    // One snapshot for each light (LIGHT5-2).
    const creates = h.fake.calls().filter((c) => c.service === "scene.create");
    expect(creates.map((c) => c.data.snapshot_entities)).toEqual([["light.desk_strip"], ["light.office_lamp"]]);
    expect(creates[0]).toEqual({
      service: "scene.create",
      data: { scene_id: expect.stringMatching(/^showsteward_putback_[a-z0-9]+_\d+$/) as unknown, snapshot_entities: ["light.desk_strip"] },
      target: null,
    });
    await h.time.advance(29_000);
    expect(h.fake.light("light.office_lamp").rgb).toEqual([61, 123, 255]);
    await h.time.advance(1_000);
    await vi.waitFor(() => expect(h.fake.lights()).toEqual(before));
    await vi.waitFor(() => expect(h.fake.snapshots()).toEqual([]));
  });

  it("a later step on the same lights wins: with its own put back they end as before both; without, they stay", async () => {
    const h = await setup();
    await connected(h);
    const before = h.fake.lights();
    const back = { on: true, after: 30, unit: "seconds" as const };
    await run(h, { what: "lights", target: OFFICE, do: "colour", colour: "#ff5ca8", putBack: back });
    await h.time.advance(10_000);
    await run(h, { what: "lights", target: { kind: "light", id: "light.office_lamp", name: "Office lamp" }, do: "colour", colour: "#3d7bff", putBack: back });
    // No new snapshot: the later step took over the lamp's; the desk strip keeps its own put back, at its own time (LIGHT5-2).
    expect(h.fake.calls().filter((c) => c.service === "scene.create")).toHaveLength(2);
    await h.time.advance(20_000);
    await vi.waitFor(() => expect(h.fake.light("light.desk_strip")).toEqual(before.find((l) => l.id === "light.desk_strip")));
    expect(h.fake.light("light.office_lamp").rgb).toEqual([61, 123, 255]);
    await h.time.advance(10_000);
    await vi.waitFor(() => expect(h.fake.lights()).toEqual(before));

    await run(h, { what: "lights", target: OFFICE, do: "colour", colour: "#ff5ca8", putBack: back });
    await h.time.advance(10_000);
    await run(h, { what: "lights", target: OFFICE, do: "colour", colour: "#4fd27a", putBack: { ...back, on: false } });
    await vi.waitFor(() => expect(h.fake.snapshots()).toEqual([]));
    await h.time.advance(60_000);
    expect(h.fake.light("light.office_lamp").rgb).toEqual([79, 210, 122]);
  });

  it("a flash leaves an earlier put back alone, so the lights still go back (LIGHT5-2)", async () => {
    const h = await setup();
    await connected(h);
    const before = h.fake.lights();
    await run(h, { what: "lights", target: OFFICE, do: "colour", colour: "#ff5ca8", putBack: { on: true, after: 30, unit: "seconds" } });
    await run(h, { what: "lights", target: OFFICE, do: "flash" });
    expect(h.fake.snapshots()).toHaveLength(2);
    await h.time.advance(30_000);
    await vi.waitFor(() => expect(h.fake.lights()).toEqual(before));
  });

  it("the stop start() gives puts back before it closes, whichever comes first (LIGHT5-1)", async () => {
    const h = await setup({ start: false });
    const stop = h.ha.start();
    await connected(h);
    const before = h.fake.lights();
    await run(h, { what: "lights", target: OFFICE, do: "off", putBack: { on: true, after: 5, unit: "minutes" } });
    await stop();
    expect(h.fake.lights()).toEqual(before);
    expect(h.fake.snapshots()).toEqual([]);
  });

  it("a put back waiting when ShowSteward stops without closing is done by the next start, at its time (LIGHT5-3)", async () => {
    const h = await setup({ pings: false });
    await connected(h);
    const before = h.fake.lights();
    // A copy whose timers never fire, as one that crashed, on the same sign-in.
    const crashed = h.again(() => () => undefined);
    void crashed.start();
    await vi.waitFor(() => expect(crashed.state().health).toBe("connected"));
    await crashed.action.run(crashed.action.parse(step({ what: "lights", target: OFFICE, do: "off", putBack: { on: true, after: 1, unit: "minutes" } })), ctx);
    await vi.waitFor(() => expect(h.settings.get(lightsPutBackArea).homeAssistant).toHaveLength(1));
    expect(h.fake.light("light.desk_strip").on).toBe(false);
    const next = h.again();
    cleanups.push(next.start());
    cleanups.push(() => next.stop());
    await vi.waitFor(() => expect(next.state().health).toBe("connected"));
    await h.time.advance(59_000);
    expect(h.fake.light("light.desk_strip").on).toBe(false);
    await h.time.advance(1_000);
    await vi.waitFor(() => expect(h.fake.lights()).toEqual(before));
    await vi.waitFor(() => expect(h.settings.get(lightsPutBackArea).homeAssistant).toEqual([]));
  });

  it("a Home Assistant restart loses the snapshot: nothing is put back, and the log says why", async () => {
    const h = await setup();
    await connected(h);
    await run(h, { what: "lights", target: OFFICE, do: "colour", colour: "#3d7bff", putBack: { on: true, after: 30, unit: "seconds" } });
    h.fake.restart();
    await vi.waitFor(() => expect(h.ha.state().health).toBe("not-answering"));
    await h.time.advance(RECONNECT_MS[0]!);
    // The lists read again, which say that the snapshot has gone, before their pretend 10 seconds can pass.
    await vi.waitFor(() => expect(h.ha.state()).toMatchObject({ health: "connected", listsAt: h.time.clock.now().getTime() }));
    await h.time.advance(30_000);
    await vi.waitFor(() => expect(h.logs.join("\n")).toContain("Home Assistant lost the snapshot"));
    expect(h.fake.calls().filter((c) => c.service === "scene.turn_on")).toEqual([]);
    expect(h.fake.light("light.office_lamp").rgb).toEqual([61, 123, 255]);
  });

  it("a put back due while Home Assistant isn't answering waits for it, and happens when it answers", async () => {
    const h = await setup();
    await connected(h);
    const before = h.fake.lights();
    await run(h, { what: "lights", target: OFFICE, do: "off", putBack: { on: true, after: 5, unit: "seconds" } });
    h.fake.dropSessions();
    await vi.waitFor(() => expect(h.ha.state().health).toBe("not-answering"));
    h.fake.down = true;
    await h.time.advance(5_000);
    await vi.waitFor(() => expect(h.logs.join("\n")).toContain("Home Assistant didn't answer"));
    expect(h.logs.join("\n")).toContain("a put back waits for Home Assistant to answer");
    expect(h.fake.light("light.desk_strip").on).toBe(false);
    // Kept on disk while it waits, so a restart meanwhile still does it (LIGHT5-3).
    await vi.waitFor(() => expect(h.settings.get(lightsPutBackArea).homeAssistant).toHaveLength(1));
    h.fake.down = false;
    await h.time.advance(RECONNECT_MS[1]!);
    await vi.waitFor(() => expect(h.fake.lights()).toEqual(before));
    await vi.waitFor(() => expect(h.settings.get(lightsPutBackArea).homeAssistant).toEqual([]));
  });

  it("closing ShowSteward puts back what waits at once", async () => {
    const h = await setup();
    await connected(h);
    const before = h.fake.lights();
    await run(h, { what: "lights", target: OFFICE, do: "off", putBack: { on: true, after: 5, unit: "minutes" } });
    expect(h.fake.light("light.desk_strip").on).toBe(false);
    await h.ha.stop();
    expect(h.fake.lights()).toEqual(before);
  });

  it("not connected: the step needs a look, and fails at once with the reason; not answering: it is skipped", async () => {
    const h = await setup();
    const parsed = h.ha.action.parse(step({ what: "lights", target: OFFICE }));
    expect(h.ha.action.problem?.(parsed)).toBe(NOT_CONNECTED);
    await expect(Promise.resolve(h.ha.action.run(parsed, ctx))).rejects.toThrow(NOT_CONNECTED);

    await connected(h);
    expect(h.ha.action.problem?.(parsed)).toBeNull();
    h.fake.down = true;
    await vi.waitFor(() => expect(h.ha.state().health).toBe("not-answering"));
    await expect(Promise.resolve(h.ha.action.run(parsed, ctx))).rejects.toThrow(NOT_ANSWERING);
    expect(await h.ha.tryLight("light.office_lamp")).toEqual({ ok: false, reason: "Home Assistant isn't answering." });
  });

  it("connects again after Home Assistant restarts, and reads the lists again", async () => {
    const h = await setup();
    await connected(h);
    const reads = (): number => h.fake.received().filter((t) => t === "get_states").length;
    expect(reads()).toBe(1);
    h.fake.dropSessions();
    await vi.waitFor(() => expect(h.ha.state().health).toBe("not-answering"));
    await h.time.advance(RECONNECT_MS[0]!);
    await vi.waitFor(() => expect(h.ha.state().health).toBe("connected"));
    await vi.waitFor(() => expect(reads()).toBe(2));
  });
});

describe("a Home Assistant at home with a certificate of its own (HA5-1)", () => {
  const HOME = PRETEND_HA_CERTS.home;
  const RENEWED = PRETEND_HA_CERTS.renewed;

  /** As a browser does once the streamer has clicked past its warning about Home Assistant's own certificate. */
  function browsePast(url: string): Promise<{ status: number; text: string; back: string | null }> {
    return new Promise((resolve, reject) => {
      httpsGet(url, { rejectUnauthorized: false }, (res) => {
        res.resume();
        const back = res.headers.location ?? null;
        if (res.statusCode !== 302 || !back) return resolve({ status: res.statusCode ?? 0, text: "", back: null });
        fetch(back).then(async (there) => resolve({ status: there.status, text: await there.text(), back }), reject);
      }).on("error", reject);
    });
  }

  /** Trusted as shown, then signed in over it. */
  async function signedInTrusting(h: Harness): Promise<void> {
    expect(await h.ha.trust(h.fake.url, HOME.fingerprint)).toMatchObject({ ok: true });
    const started = await h.ha.signIn(h.fake.url);
    expect(started).toMatchObject({ ok: true, reason: null });
    const page = await browsePast(started.url!);
    expect(page.text).toContain("You&#39;re signed in to Home Assistant</h1>");
    expect(h.ha.state().health).toBe("connected");
  }
  const accessGiven = (h: Harness): number => h.fake.signIns().reduce((n, s) => n + s.access.length, 0);

  it("shows the certificate once, trusts only the one shown, and then signs in over it and nothing else", async () => {
    const h = await setup({ fake: { certificate: "home" } });
    const url = h.fake.url;
    expect(url).toMatch(/^https:\/\/127\.0\.0\.1:\d+$/);
    const checked = await h.ha.check(url);
    expect(checked).toMatchObject({
      ok: false,
      address: url,
      reason: `This PC doesn't trust the certificate of ${url.replace("https://", "")}, so ShowSteward didn't sign in there. If it is your own Home Assistant at home, you can trust its certificate.`,
      certificate: { fingerprint: HOME.fingerprint, name: "homeassistant.local", changed: false },
    });
    expect(checked.certificate!.validTo).toBe(Date.UTC(2126, 10, 29, 7, 40, 36));
    // Not trusted yet: nothing is signed in to.
    expect(await h.ha.signIn(url)).toMatchObject({ ok: false, url: null });
    expect(h.fake.authorizeAsked()).toEqual([]);

    // Another fingerprint than the one answering now is never trusted: the one answering is shown instead.
    expect(await h.ha.trust(url, RENEWED.fingerprint)).toMatchObject({
      ok: false,
      reason: expect.stringContaining("changed after it was shown to you, so it wasn't trusted") as unknown,
      certificate: { fingerprint: HOME.fingerprint, changed: false },
    });
    expect((await h.ha.check(url)).ok).toBe(false);

    expect(await h.ha.trust(url, HOME.fingerprint)).toEqual({ ok: true, address: url, version: "2026.12.1", reason: null, certificate: null });
    expect(await h.ha.check(url)).toEqual({ ok: true, address: url, version: "2026.12.1", reason: null, certificate: null });
    // Trusting keeps nothing until a sign-in is made over it.
    expect(h.settings.get(homeAssistantArea).certificate).toBeNull();

    const started = await h.ha.signIn(url);
    const page = await browsePast(started.url!);
    expect(page.text).toContain("You can close this page and go back to ShowSteward.");
    expect(h.ha.state()).toMatchObject({ address: url, health: "connected", auth: { user: "Sam" }, certificate: { fingerprint: HOME.fingerprint } });
    // Kept with the address, and beside the sign-in in the secure store.
    expect(h.settings.get(homeAssistantArea).certificate).toEqual({ pem: HOME.cert, fingerprint: HOME.fingerprint });
    expect(JSON.parse((await h.secrets.get(HA_SECRET))!)).toMatchObject({ address: url, pin: HOME.fingerprint });

    // After a restart it is known again, by itself.
    await h.ha.stop();
    const next = h.again();
    cleanups.push(next.start());
    await vi.waitFor(() => expect(next.state().health).toBe("connected"));
    // An address away from home is never offered one, and Disconnect forgets it.
    expect((await next.trust("https://myhome.example.com:8123", HOME.fingerprint)).reason).toBe(
      "ShowSteward trusts a certificate of your own only for an https address on your home network. Use your Home Assistant Cloud address, or an address with a certificate this PC trusts.",
    );
    expect(await next.disconnect()).toEqual({ signedOutThere: true });
    expect(h.settings.get(homeAssistantArea).certificate).toBeNull();
    expect((await next.check(url)).certificate).toMatchObject({ fingerprint: HOME.fingerprint, changed: false });
  });

  it("refuses the certificate once it changes: nothing is sent, steps say why, and trusting the new one keeps the sign-in", async () => {
    const h = await setup({ fake: { certificate: "home" } });
    await signedInTrusting(h);
    const given = accessGiven(h);
    h.fake.useCertificate("renewed");
    await vi.waitFor(() => expect(h.ha.state().health).toBe("not-answering"));
    await h.time.advance(RECONNECT_MS[0]!);
    await vi.waitFor(() => expect(h.ha.state().health).toBe("different"));
    const parsed = h.ha.action.parse(step({ what: "lights", target: OFFICE }));
    await expect(Promise.resolve(h.ha.action.run(parsed, ctx))).rejects.toThrow(DIFFERENT);
    // Once the access token in hand has run out, the refresh token isn't sent over the new certificate either.
    await h.time.advance(31 * 60_000);
    await vi.waitFor(
      async () => {
        await h.time.advance(RECONNECT_MS.at(-1)!);
        expect(h.logs.some((l) => l.includes("Home Assistant gave no access token") && l.includes('"kind":"different"'))).toBe(true);
      },
      { timeout: 10_000 },
    );
    expect(h.ha.state().health).toBe("different");
    expect(accessGiven(h)).toBe(given);
    expect(h.fake.sessions()).toBe(0);

    // Looking at it again shows it changed; trusting it keeps the same sign-in.
    const moved = await h.ha.moveTo(h.fake.url);
    expect(moved).toMatchObject({ ok: false, same: false, certificate: { fingerprint: RENEWED.fingerprint, changed: true } });
    expect((await h.ha.check(h.fake.url)).certificate).toMatchObject({ fingerprint: RENEWED.fingerprint, changed: true });
    expect(await h.ha.trust(h.fake.url, RENEWED.fingerprint)).toMatchObject({ ok: true });
    expect(await h.ha.moveTo(h.fake.url)).toEqual({ ok: true, same: true, reason: null, certificate: null });
    expect(h.ha.state()).toMatchObject({ health: "connected", certificate: { fingerprint: RENEWED.fingerprint } });
    expect(JSON.parse((await h.secrets.get(HA_SECRET))!)).toMatchObject({ pin: RENEWED.fingerprint });
    expect(h.fake.signIns()).toHaveLength(1);
  });

  it("a restore that left the certificate out: the very one signed in with is kept again, and any other is refused (H10)", async () => {
    const h = await setup({ fake: { certificate: "home" } });
    await signedInTrusting(h);
    await h.ha.stop();
    const given = accessGiven(h);
    /** ShowSteward opened again after backups for another address and then this one: no certificate, the sign-in still here. */
    const restored = async (): Promise<HomeAssistant> => {
      await h.settings.update(homeAssistantArea, (v) => ({ ...v, certificate: null }));
      const ha = h.again();
      cleanups.push(ha.start());
      return ha;
    };
    h.fake.useCertificate("renewed");
    const other = await restored();
    await vi.waitFor(() => expect(other.state().health).toBe("different"));
    expect(accessGiven(h)).toBe(given);
    expect(h.settings.get(homeAssistantArea).certificate).toBeNull();
    await other.stop();

    h.fake.useCertificate("home");
    const same = await restored();
    await vi.waitFor(() => expect(same.state().health).toBe("connected"));
    expect(h.settings.get(homeAssistantArea).certificate).toEqual({ pem: HOME.cert, fingerprint: HOME.fingerprint });
  });

  it("trusting a certificate doesn't send the sign-in to an address the settings changed to", async () => {
    // Bug: moveTo skipped the address check once a certificate had been trusted there.
    const h = await setup();
    await connected(h);
    const other = createFakeHomeAssistant({ name: "Elsewhere", certificate: "home" });
    const there = await other.serve();
    cleanups.push(() => other.close());
    await h.settings.update(homeAssistantArea, (v) => ({ ...v, address: there }));
    expect(await h.ha.trust(there, HOME.fingerprint)).toMatchObject({ ok: true });
    expect(await h.ha.moveTo(there)).toEqual({ ok: true, same: false, reason: null, certificate: null });
    expect(h.logs.some((l) => l.includes("sign-in is for another address, so it wasn't sent"))).toBe(true);
    expect(other.asked()).toEqual([]);
  });

  it("never sends the sign-in over a certificate written into the settings by anything else (lesson 205)", async () => {
    const h = await setup({ fake: { certificate: "home" } });
    await signedInTrusting(h);
    const given = accessGiven(h);
    // Something that can write the settings, and answers at the address with a certificate of its own.
    await h.settings.update(homeAssistantArea, (v) => ({ ...v, certificate: { pem: RENEWED.cert, fingerprint: RENEWED.fingerprint } }));
    h.fake.useCertificate("renewed");
    await vi.waitFor(() => expect(h.ha.state().health).toBe("not-answering"));
    await h.time.advance(RECONNECT_MS[0]!);
    await vi.waitFor(() => expect(h.ha.state().health).toBe("different"));
    expect(h.logs.some((l) => l.includes("isn't the one ShowSteward signed in with, so the sign-in wasn't sent"))).toBe(true);
    expect(accessGiven(h)).toBe(given);
    expect(h.fake.sessions()).toBe(0);
  });

  it("says the trusted certificate has ended, or isn't good yet, and never that it changed; another's that has ended is still another's", async () => {
    const h = await setup({ fake: { certificate: "home" } });
    await signedInTrusting(h);
    await h.ha.stop();
    const given = accessGiven(h);
    const { refresh } = JSON.parse((await h.secrets.get(HA_SECRET))!) as { refresh: string };
    /** Signed in over this certificate, and it (or `answers`) is the one that answers now. */
    const startedOn = async (trusted: "ended" | "early", answers: "ended" | "endedOther" | "early"): Promise<HomeAssistant> => {
      const { cert, fingerprint } = PRETEND_HA_CERTS[trusted];
      await h.settings.update(homeAssistantArea, (v) => ({ ...v, certificate: { pem: cert, fingerprint } }));
      await h.secrets.set(HA_SECRET, JSON.stringify({ address: h.fake.url, refresh, pin: fingerprint }));
      h.fake.useCertificate(answers);
      const ha = h.again();
      cleanups.push(ha.start());
      return ha;
    };
    const skipped = (ha: HomeAssistant): Promise<void> => Promise.resolve(ha.action.run(ha.action.parse(step({ what: "lights", target: OFFICE })), ctx));

    const ended = await startedOn("ended", "ended");
    await vi.waitFor(() => expect(ended.state().health).toBe("certificate-ended"));
    await expect(skipped(ended)).rejects.toThrow(CERTIFICATE_ENDED);
    // The WebSocket session's own check says the same.
    expect(await ended.check(h.fake.url)).toMatchObject({
      ok: false,
      reason: expect.stringContaining("has ended, going by this PC's clock") as unknown,
      certificate: null,
    });
    await ended.stop();

    const early = await startedOn("early", "early");
    await vi.waitFor(() => expect(early.state().health).toBe("certificate-early"));
    await expect(skipped(early)).rejects.toThrow(CERTIFICATE_EARLY);
    expect(await early.check(h.fake.url)).toMatchObject({ ok: false, reason: expect.stringContaining("isn't good yet") as unknown, certificate: null });
    await early.stop();

    // Node gives the same reason (CERT_HAS_EXPIRED) for somebody else's that has ended: that one is "another certificate".
    const other = await startedOn("ended", "endedOther");
    await vi.waitFor(() => expect(other.state().health).toBe("different"));
    await expect(skipped(other)).rejects.toThrow(DIFFERENT);
    // None of them was sent anything.
    expect(accessGiven(h)).toBe(given);
    expect(h.fake.sessions()).toBe(0);
  });

  it("doesn't offer a certificate that has ended", async () => {
    const h = await setup({ fake: { certificate: "home" }, at: Date.UTC(2127, 0, 1) });
    const ended = `The certificate of ${h.fake.url.replace("https://", "")} has ended, so ShowSteward can't trust it. Make Home Assistant a new one, then try again.`;
    expect(await h.ha.check(h.fake.url)).toMatchObject({ ok: false, reason: ended, certificate: null });
    expect(await h.ha.trust(h.fake.url, HOME.fingerprint)).toMatchObject({ ok: false, reason: ended, certificate: null });
  });
});
