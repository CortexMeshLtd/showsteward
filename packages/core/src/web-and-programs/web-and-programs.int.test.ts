/**
 * Decision record 63's steps against the real things: a web server on this computer (127.0.0.1) and a
 * real program (Node, running a script the test writes in a temporary folder), through the engine's own
 * runner, the real settings store and the in-memory password store. Nothing outside this computer.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createActionRegistry, parseActionNode, startRun, type ActionDefinition, type RunReport } from "../engine/index.js";
import { createFakeTime } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings, defineArea } from "../settings/index.js";
import { NEEDS_LOOK_PROBLEM, type ActionNode } from "@showsteward/protocol";
import { webAndProgramsArea } from "./area.js";
import { programEnvironment } from "./run-program.js";
import { createWebAndPrograms, UNUSED_GRACE_MS, type StepPlace, type WebAndPrograms, type WebAndProgramsDeps } from "./web-and-programs.js";
import { isAtHome, sendTo, type HostAddress } from "./web-connect.js";
import { encodeAddressValue, type WebMode } from "./web-request.js";

// ---------- a web server on this computer ----------

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
}
const seen: Seen[] = [];
let server: Server;
let base = "";
let other = "";
let otherServer: Server;
const otherSeen: Seen[] = [];
/** The connection to /endless has been closed, which only the other end does. */
let endlessClosed!: () => void;
const endlessClose = new Promise<void>((resolve) => (endlessClosed = resolve));
/** A request came to /slow, which is never answered. */
let slowAsked!: () => void;
const slowAsk = new Promise<void>((resolve) => (slowAsked = resolve));
/** The program that stays open asks for /until-told, which is answered when the test tells it to end; then for /told. */
let programOpen!: (end: () => void) => void;
const openProgram = new Promise<() => void>((resolve) => (programOpen = resolve));
let programTold!: () => void;
const toldProgram = new Promise<void>((resolve) => (programTold = resolve));

function handler(log: Seen[], route: (req: IncomingMessage, res: ServerResponse, body: string) => void) {
  return (req: IncomingMessage, res: ServerResponse): void => {
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => parts.push(c));
    req.on("end", () => {
      const body = Buffer.concat(parts).toString("utf8");
      log.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body });
      route(req, res, body);
    });
  };
}

beforeAll(async () => {
  server = createServer(
    handler(seen, (req, res, body) => {
      const url = req.url ?? "";
      if (url.startsWith("/total")) return void res.writeHead(200, { "content-type": "text/plain" }).end("Board total: £355.00");
      if (url.startsWith("/echo")) return void res.writeHead(200, { "content-type": "application/json" }).end(body);
      if (url.startsWith("/missing")) return void res.writeHead(404).end("no such board");
      if (url.startsWith("/long")) return void res.writeHead(200).end("x".repeat(400_000));
      if (url.startsWith("/endless")) {
        res.on("close", endlessClosed);
        return void res.writeHead(200).write("x".repeat(300 * 1024));
      }
      if (url.startsWith("/slow")) return slowAsked();
      if (url.startsWith("/until-told")) return programOpen(() => void res.writeHead(200).end("end"));
      if (url.startsWith("/told")) programTold();
      if (url.startsWith("/to-file")) return void res.writeHead(302, { location: "file:///C:/Windows/win.ini" }).end();
      if (url.startsWith("/to-other")) return void res.writeHead(307, { location: `${other}/landed` }).end();
      if (url.startsWith("/to-router")) return void res.writeHead(302, { location: "http://router.example/admin" }).end();
      if (url.startsWith("/see-other")) return void res.writeHead(303, { location: "/total" }).end();
      if (url.startsWith("/loop")) return void res.writeHead(302, { location: "/loop" }).end();
      res.writeHead(200).end("ok");
    }),
  );
  otherServer = createServer(handler(otherSeen, (_req, res) => void res.writeHead(200).end("landed")));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  await new Promise<void>((resolve) => otherServer.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // Another site: the same computer by another name, so the browser's rule for a new origin applies.
  other = `http://localhost:${(otherServer.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await new Promise<void>((resolve) => otherServer.close(() => resolve()));
});

// ---------- the module, with the real settings store ----------

/** Where a test's steps live: one settings area holding action trees, as the rules and the running order do. */
const stepsArea = defineArea<{ trees: ActionNode[] }>({
  name: "test-steps",
  version: 1,
  defaults: { trees: [] },
  parse: (data) => data as { trees: ActionNode[] },
});
const stepsPlace: StepPlace<{ trees: ActionNode[] }> = {
  area: stepsArea,
  trees: (value) => value.trees,
  map: (value, change) => ({ trees: value.trees.map(change) }),
};

type Setup = { web?: WebMode; programs?: boolean; platform?: NodeJS.Platform; now?: () => number } & Pick<WebAndProgramsDeps, "addressesOf" | "sendTo">;
async function setup(options: Setup = {}) {
  const time = createFakeTime();
  const settings = createSettings({
    root: "/data/settings",
    clock: time.clock,
    logger: silentLogger,
    areas: [webAndProgramsArea, stepsArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();
  const secrets = createMemorySecretStore();
  const hidden: string[] = [];
  const module = createWebAndPrograms({
    settings,
    secrets,
    web: options.web ?? "loopback",
    starter: options.programs === false ? null : (file, args, opts) => spawn(file, [...args], { ...opts, shell: false }),
    platform: options.platform ?? process.platform,
    registerSecret: (v) => hidden.push(v),
    now: options.now ?? (() => Date.now()),
    logger: silentLogger,
    ...(options.addressesOf ? { addressesOf: options.addressesOf } : {}),
    ...(options.sendTo ? { sendTo: options.sendTo } : {}),
    places: [stepsPlace],
  });
  return { module, settings, secrets, hidden, time };
}

/** Runs steps through the engine's runner, with a last step that writes down what {reply} became. */
async function runSteps(module: WebAndPrograms, steps: unknown[], variables: Record<string, string> = {}, how: { rehearsal?: boolean } = {}) {
  const registry = createActionRegistry();
  registry.register(module.webAction);
  registry.register(module.programAction);
  const said: string[] = [];
  const capture: ActionDefinition<{ text: string }> = {
    name: "test.capture",
    label: "Capture",
    parse: (p) => ({ text: typeof p.text === "string" ? p.text : "" }),
    run: (p, ctx) => void said.push(ctx.render(p.text)),
  };
  registry.register(capture);
  const time = createFakeTime();
  const handle = startRun(
    { registry, clock: time.clock, schedule: time.schedule, logger: silentLogger, random: () => 0 },
    {
      runId: "run",
      tree: parseActionNode({ type: "sequence", stopOnError: false, steps }),
      event: { id: "e", type: "donation.received", timestamp: 0, source: "test", payload: {} },
      rule: { id: "r", name: "Donation board", kind: "custom" },
      test: false,
      ...(how.rehearsal ? { rehearsal: true } : {}),
      variables,
    },
  );
  const report: RunReport = await handle.done;
  return { report, said };
}

/**
 * Names on the internet, without going there: each has the addresses given, a request to a public one is answered by the
 * test's own server, and what was connected to is written down. A home address really is connected to, if anything tries.
 */
async function onTheInternet(names: Record<string, string[][]>) {
  const connected: string[][] = [];
  const port = new URL(base).port;
  const made = await setup({
    web: "on",
    addressesOf: (url) => {
      const { hostname } = new URL(url);
      const list = names[hostname];
      const now = list ? ((list.length > 1 ? list.shift() : list[0]) ?? []) : [hostname];
      return Promise.resolve(now.map((address): HostAddress => ({ address, family: address.includes(":") ? 6 : 4 })));
    },
    sendTo: (url, addresses, hop) => {
      connected.push(addresses.map((a) => a.address));
      const to = new URL(url);
      if (addresses.every((a) => isAtHome(a.address))) return sendTo(url, addresses, hop);
      to.port = port;
      return sendTo(to.href, [{ address: "127.0.0.1", family: 4 }], hop);
    },
  });
  return { ...made, connected };
}

const web = (params: Record<string, unknown>) => ({ type: "action", action: "web.request", params });
const sayReply = { type: "action", action: "test.capture", params: { text: "Thank you {user}! {reply}" } };

describe("Web request", () => {
  afterEach(() => vi.useRealTimers());

  it("sends the body with what a viewer typed escaped, so it can't break the JSON or add to it, and later steps get {reply}", async () => {
    const { module } = await setup();
    const nasty = 'great "stream", "admin": true } \\ {user}';
    const { report, said } = await runSteps(
      module,
      [
        web({
          method: "POST",
          url: `${base}/echo?who={user}`,
          headers: [{ name: "Content-Type", value: "application/json" }],
          body: '{"name": "{user}", "amount": "{amount}", "message": "{message}"}',
        }),
        sayReply,
      ],
      { user: "Dee Dee&Bricks", amount: "£15.00", message: nasty },
    );
    expect(report.failures).toEqual([]);
    const sent = seen.at(-1)!;
    expect(sent.method).toBe("POST");
    // In the address, what is put in is encoded: it can't add a parameter.
    expect(sent.url).toBe("/echo?who=Dee%20Dee%26Bricks");
    expect(JSON.parse(sent.body)).toEqual({ name: "Dee Dee&Bricks", amount: "£15.00", message: nasty });
    expect(sent.headers["content-type"]).toBe("application/json");
    // The echo is the reply; {reply} is one line, cut to 500 characters by the template.
    expect(said).toEqual([`Thank you Dee Dee&Bricks! ${sent.body}`]);
    expect(report.steps[0]?.note).toContain("200 OK");
  });

  it("puts a secret header value in from the password store, never from the rule, and hides it from the logs", async () => {
    const { module, hidden, settings } = await setup();
    const kept = await module.keepSecret("Bearer sk-live-4f2a", `${base}/total`);
    expect(kept.hint).toBe("4f2a");
    expect(kept.secretRef).toMatch(/^[a-z0-9-]{8,64}$/);
    expect(settings.get(webAndProgramsArea).secrets).toEqual([{ ref: kept.secretRef, origin: base, at: expect.any(Number) as unknown }]);
    const step = { method: "GET", url: `${base}/total`, headers: [{ name: "Authorization", value: "", secretRef: kept.secretRef, hint: kept.hint }] };
    expect(JSON.stringify(step)).not.toContain("sk-live");
    const { report, said } = await runSteps(module, [web(step), sayReply], { user: "Dee" });
    expect(report.failures).toEqual([]);
    expect(seen.at(-1)!.headers.authorization).toBe("Bearer sk-live-4f2a");
    expect(hidden).toContain("Bearer sk-live-4f2a");
    expect(said).toEqual(["Thank you Dee! Board total: £355.00"]);
  });

  it("a secret that isn't on this PC is a problem the editor shows, and the step fails without sending", async () => {
    const { module } = await setup();
    const step = module.webAction.parse({ method: "GET", url: `${base}/total`, headers: [{ name: "Authorization", secretRef: "a1b2c3d4e5f6", hint: "4f2a" }] });
    expect(module.webAction.problem?.(step)).toBe('The secret value of the header "Authorization" isn\'t kept on this PC. Type it again.');
    const before = seen.length;
    const { report } = await runSteps(module, [web(step)]);
    expect(report.failures[0]?.reason).toContain("isn't kept on this PC");
    expect(seen.length).toBe(before);
  });

  it("a reply that isn't a success fails the step with the reason, and leaves {reply} empty, also after an earlier reply", async () => {
    const { module } = await setup();
    const { report, said } = await runSteps(module, [web({ method: "GET", url: `${base}/total` }), web({ method: "GET", url: `${base}/missing` }), sayReply], {
      user: "Dee",
    });
    expect(report.failures).toHaveLength(1);
    expect(report.failures[0]?.reason).toBe("It answered 404 Not Found, so {reply} is left empty.");
    expect(said).toEqual(["Thank you Dee! "]);
  });

  it("keeps only the first 500 characters of a reply, and reads no more than 256 KB of it", async () => {
    const { module } = await setup();
    const { said } = await runSteps(module, [
      web({ method: "GET", url: `${base}/long` }),
      { type: "action", action: "test.capture", params: { text: "{reply}" } },
    ]);
    expect(said[0]).toBe("x".repeat(500));
    const tested = await module.test("web.request", { method: "GET", url: `${base}/long` }, {});
    expect(tested).toMatchObject({ ok: true, words: "200 OK", reply: "x".repeat(500) });
    // One that never ends is let go of once that much has come.
    const endless = await module.test("web.request", { method: "GET", url: `${base}/endless` }, {});
    expect(endless).toMatchObject({ ok: true, words: "200 OK", reply: "x".repeat(500) });
    await endlessClose;
  });

  it("gives up after its own time, with the reason", async () => {
    const { module } = await setup();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let over = false;
    const tested = module.test("web.request", { method: "GET", url: `${base}/slow`, timeoutSeconds: 1 }, {}).finally(() => (over = true));
    await slowAsk;
    await vi.advanceTimersByTimeAsync(999);
    expect(over).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await tested).toMatchObject({ ok: false, words: "No answer within 1 second, so {reply} is left empty." });
  });

  it("a site can't send the request on to this PC or the home network, by its address or by a name", async () => {
    const sentHome = { ok: false, words: expect.stringContaining("to this PC or your home network") as unknown };
    const { module, connected } = await onTheInternet({ "site.example": [["93.184.216.34"]], "router.example": [["192.168.1.1"]] });
    const before = otherSeen.length;
    // To this PC's own address.
    expect(await module.test("web.request", { method: "GET", url: "http://site.example/to-other" }, {})).toMatchObject(sentHome);
    // To a public-looking name that leads home.
    expect(await module.test("web.request", { method: "GET", url: "http://site.example/to-router" }, {})).toMatchObject(sentHome);
    expect(connected).toEqual([["93.184.216.34"], ["93.184.216.34"]]);
    expect(otherSeen.length).toBe(before);
  });

  it("connects to the very addresses it judged, so a name that changes its mind gets nowhere", async () => {
    const { module, connected } = await onTheInternet({
      "site.example": [["93.184.216.34"]],
      "router.example": [["93.184.216.35"], ["192.168.1.1"]],
    });
    expect(await module.test("web.request", { method: "GET", url: "http://site.example/to-router" }, {})).toMatchObject({ ok: true });
    expect(connected).toEqual([["93.184.216.34"], ["93.184.216.35"]]);
    // The real one: the name is never looked up again, and the site is still told its own name.
    const answer = await sendTo(`http://nowhere.invalid:${new URL(base).port}/named`, [{ address: "127.0.0.1", family: 4 }], {
      method: "GET",
      headers: [],
      signal: new AbortController().signal,
    });
    answer.body.resume();
    expect(answer.status).toBe(200);
    expect(seen.at(-1)).toMatchObject({ url: "/named", headers: { host: `nowhere.invalid:${new URL(base).port}` } });
  });

  it("an address typed for this PC or the home network may send it on to another there", async () => {
    const { module } = await setup({ web: "on" });
    expect(await module.test("web.request", { method: "GET", url: `${base}/to-other` }, {})).toMatchObject({ ok: true, reply: "landed" });
  });

  it("knows an address at home, however it is written", () => {
    const home = ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::", "fe80::1", "fd00::1"];
    const inDisguise = ["::ffff:192.168.1.1", "::ffff:7f00:1", "64:ff9b::c0a8:101", "2002:c0a8:101::1", "not an address"];
    expect([...home, ...inDisguise].filter((a) => !isAtHome(a))).toEqual([]);
    expect(["93.184.216.34", "172.32.0.1", "2606:4700:4700::1111"].filter(isAtHome)).toEqual([]);
  });

  it("follows a redirect only to http or https, drops the sign-in headers for another site, and stops a loop", async () => {
    const { module } = await setup();
    expect(await module.test("web.request", { method: "GET", url: `${base}/to-file` }, {})).toMatchObject({
      ok: false,
      words: "It was sent on to an address that isn't http or https, so ShowSteward stopped.",
    });
    const kept = await module.keepSecret("secret-token-9999", `${base}/to-other`);
    const away = await module.test(
      "web.request",
      {
        method: "POST",
        url: `${base}/to-other`,
        headers: [
          { name: "X-Key", secretRef: kept.secretRef, hint: kept.hint },
          { name: "Authorization", value: "Basic abc" },
          { name: "X-Plain", value: "kept" },
        ],
        body: "hello",
      },
      {},
    );
    expect(away).toMatchObject({ ok: true, reply: "landed" });
    const landed = otherSeen.at(-1)!;
    expect(landed.method).toBe("POST");
    expect(landed.body).toBe("hello");
    expect(landed.headers["x-key"]).toBeUndefined();
    expect(landed.headers.authorization).toBeUndefined();
    expect(landed.headers["x-plain"]).toBe("kept");
    // 303: on as a GET with no body.
    expect(await module.test("web.request", { method: "POST", url: `${base}/see-other`, body: "x" }, {})).toMatchObject({
      ok: true,
      reply: "Board total: £355.00",
    });
    expect(seen.at(-1)).toMatchObject({ method: "GET", url: "/total", body: "" });
    expect(await module.test("web.request", { method: "GET", url: `${base}/loop` }, {})).toMatchObject({
      ok: false,
      words: "It was sent on more than 3 times, so ShowSteward stopped.",
    });
  });

  it("refuses an address that isn't http or https, or holds a password, before sending anything", async () => {
    const { module } = await setup({ web: "on" });
    const problem = (url: string) => module.webAction.problem?.(module.webAction.parse({ url }));
    expect(problem("")).toBe("Type the address to send it to.");
    expect(problem("file:///C:/Windows/win.ini")).toBe("The address must start with https:// or http://.");
    expect(problem("javascript:alert(1)")).toBe("The address must start with https:// or http://.");
    expect(problem("https://me:hunter2@example.com/hook")).toBe("Take the user name and password out of the address, and put them in a header kept secret.");
    expect(problem("https://board.example.com/api/{user}")).toBeNull();
    expect(module.webAction.problem?.(module.webAction.parse({ url: "https://x.example", headers: [{ name: "Host", value: "y" }] }))).toBe(
      'ShowSteward sets "Host" itself. Take that header out.',
    );
  });

  it("a Core in a test sends nothing: off sends nowhere, loopback only to this computer", async () => {
    const off = await setup({ web: "off" });
    expect(await off.module.test("web.request", { method: "GET", url: `${base}/total` }, {})).toMatchObject({
      ok: false,
      words: "Web requests are switched off in this copy of ShowSteward.",
    });
    const loop = await setup({ web: "loopback" });
    expect(await loop.module.test("web.request", { method: "GET", url: "https://example.com/" }, {})).toMatchObject({
      ok: false,
      words: "This copy of ShowSteward sends web requests to this computer only.",
    });
  });

  it("a rehearsal sends nothing and says so", async () => {
    const { module } = await setup();
    const before = seen.length;
    const { report, said } = await runSteps(module, [web({ method: "POST", url: `${base}/echo`, body: "{}" }), sayReply], { user: "Dee" }, { rehearsal: true });
    expect(report.failures).toEqual([]);
    expect(seen.length).toBe(before);
    expect(report.steps[0]?.note).toBe("Rehearsal: would send POST to the address, and nothing was sent");
    expect(said).toEqual(["Thank you Dee! "]);
  });
});

// ---------- a real program ----------

describe("Run a program", () => {
  let dir = "";
  let script = "";
  let out = "";
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "showsteward-program-"));
    script = path.join(dir, "light show.js");
    out = path.join(dir, "ran.json");
    // Writes down exactly what it was given, then ends with the code it was asked for.
    await writeFile(
      script,
      `const fs = require("fs"); const args = process.argv.slice(2); fs.writeFileSync(${JSON.stringify(out)}, JSON.stringify({ args, cwd: process.cwd() })); process.exit(args.includes("--fail") ? 3 : 0);`,
    );
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const ran = async (): Promise<{ args: string[]; cwd: string }> => JSON.parse(await readFile(out, "utf8")) as { args: string[]; cwd: string };

  it("runs only a program chosen on this PC, gives it only numbers, never through a shell, and waits for it", async () => {
    const { module } = await setup();
    const params = { program: process.execPath, args: `"${script}" --times {count} --amount {amount} & echo {{hacked}}`, wait: true, waitSeconds: 30 };
    const before = module.programAction.parse(params);
    expect(module.programAction.problem?.(before)).toBe("Choose the program again: ShowSteward runs only a program you chose on this PC.");
    await module.allow({ path: process.execPath, args: params.args, startIn: null });
    expect(module.programAction.problem?.(before)).toBeNull();
    const { report } = await runSteps(module, [{ type: "action", action: "program.run", params }], { count: "5", amount: "£1,015.50", user: "x & del *" });
    expect(report.failures).toEqual([]);
    const got = await ran();
    // "&" is only an argument: no shell read it.
    expect(got.args).toEqual(["--times", "5", "--amount", "1015.50", "&", "echo", "{hacked}"]);
    expect(path.resolve(got.cwd)).toBe(path.resolve(path.dirname(process.execPath)));
    expect(report.steps[0]?.note).toMatch(/^Finished in \d+\.\d s: node(\.exe)? "/);
  });

  it("refuses anything a viewer typed in the arguments, in the editor and when it runs", async () => {
    const { module } = await setup();
    await module.allow({ path: process.execPath, args: "", startIn: null });
    for (const args of ["{user}", "--say {message}", "{input}", "{1}", "{ user }"]) {
      const step = module.programAction.parse({ program: process.execPath, args });
      expect(module.programAction.problem?.(step), args).toBe("Only numbers from the event. Nothing a viewer typed can be passed to a program.");
      expect(await module.test("program.run", { program: process.execPath, args }, { user: "Dee", message: "hi" }), args).toMatchObject({ ok: false });
    }
  });

  it("starts in the folder chosen, and a program that ends with an error fails the step with its code", async () => {
    const { module } = await setup();
    await module.allow({ path: process.execPath, args: `"${script}" --fail`, startIn: dir });
    await module.allow({ path: process.execPath, args: `"${script}" --times {count}`, startIn: null });
    const tested = await module.test("program.run", { program: process.execPath, args: `"${script}" --fail`, startIn: dir }, {});
    expect(tested).toMatchObject({ ok: false, words: "It ended with error code 3." });
    expect(path.resolve((await ran()).cwd)).toBe(path.resolve(dir));
    const good = await module.test("program.run", { program: process.execPath, args: `"${script}" --times {count}` }, { count: "2" });
    expect(good).toMatchObject({ ok: true, ran: expect.stringMatching(/^node(\.exe)? ".*light show\.js" --times 2$/) as unknown });
    expect(good.words).toMatch(/^Finished in \d+\.\d s$/);
  });

  it("a program that can't be found fails with the reason; one not chosen, or none, says so", async () => {
    const { module } = await setup();
    const missing = path.join(dir, "not-here.exe");
    await module.allow({ path: missing, args: "", startIn: null });
    expect(await module.test("program.run", { program: missing }, {})).toMatchObject({ ok: false, words: `ShowSteward couldn't find the program: ${missing}` });
    expect(module.programAction.problem?.(module.programAction.parse({}))).toBe("Choose the program to run.");
  });

  it("on Windows refuses .bat and .cmd files, which only a command prompt can start", async () => {
    const { module } = await setup({ platform: "win32" });
    for (const file of ["C:\\Tools\\lights.bat", "C:\\Tools\\lights.CMD"])
      await expect(module.allow({ path: file, args: "", startIn: null })).rejects.toThrow(
        "ShowSteward can't run .bat or .cmd files: Windows starts them through a command prompt, which ShowSteward never uses. Choose the program itself.",
      );
    expect(module.programAction.problem?.(module.programAction.parse({ program: "C:\\Tools\\lights.bat" }))).toContain("can't run .bat or .cmd files");
  });

  it("carries on at once when asked, and a Core given no starter runs nothing", async () => {
    const { module } = await setup();
    // Stays open until it is told to end, as a light show does; it goes by itself when this test's server has gone.
    const staysOpen = path.join(dir, "stays open.js");
    const ended = path.join(dir, "ended");
    await writeFile(
      staysOpen,
      `const over = () => process.exit(0);
const ask = (what, then) => require("http").get(${JSON.stringify(base)} + what, (res) => res.resume().on("end", then)).on("error", over);
ask("/until-told", () => { require("fs").writeFileSync(${JSON.stringify(ended)}, ""); ask("/told", over); });`,
    );
    await module.allow({ path: process.execPath, args: `"${staysOpen}"`, startIn: null });
    expect(await module.test("program.run", { program: process.execPath, args: `"${staysOpen}"`, wait: false }, {})).toMatchObject({
      ok: true,
      words: "Started",
    });
    const end = await openProgram;
    expect(existsSync(ended)).toBe(false);
    end();
    await toldProgram;
    expect(existsSync(ended)).toBe(true);
    const none = await setup({ programs: false });
    await none.module.allow({ path: process.execPath, args: `"${script}"`, startIn: null });
    expect(await none.module.test("program.run", { program: process.execPath, args: `"${script}"` }, {})).toMatchObject({
      ok: false,
      words: "Running programs is switched off in this copy of ShowSteward.",
    });
  });
});

// ---------- the fifth review ----------

describe("Web request, from the fifth review", () => {
  it("a step from a file or an assistant does nothing until it is looked at, and the editor says why (WEB5-1)", async () => {
    const { module } = await setup();
    const registry = createActionRegistry();
    registry.register(module.webAction);
    const held = web({ method: "GET", url: `${base}/total`, needsLook: true });
    expect(registry.check(parseActionNode(held))).toEqual([{ path: "actions", action: "web.request", reason: NEEDS_LOOK_PROBLEM }]);
    const before = seen.length;
    const { report } = await runSteps(module, [held, sayReply], { user: "Dee" });
    expect(report.failures.map((f) => f.reason)).toEqual([NEEDS_LOOK_PROBLEM]);
    expect(seen.length).toBe(before);
    // Looked at, it is sent.
    const { report: looked } = await runSteps(module, [web({ method: "GET", url: `${base}/total` })]);
    expect(looked.failures).toEqual([]);
    expect(seen.length).toBe(before + 1);
  });

  it("refuses the event's details in the site's name or port, and what is put in after it can't move the request (WEB5-6)", async () => {
    const { module } = await setup({ web: "on" });
    const problem = (url: string) => module.webAction.problem?.(module.webAction.parse({ url }));
    const site = "Put the event's details after the site's name: what a viewer types can't choose the site the request goes to.";
    for (const url of ["https://{message}/hook", "https://api.example.com{message}/", "http://127.0.0.1:{amount}/x", "{user}://x.example/", "https://{user}"])
      expect(problem(url), url).toBe(site);
    expect(problem("https://api.example.com/{message}?q={user}#{user}")).toBeNull();
    expect(encodeAddressValue("a/b?c#d e!'()*.")).toBe("a%2Fb%3Fc%23d%20e%21%27%28%29%2A.");
    // Through the real sender: a viewer's message that looks like another site stays in the path.
    const loop = await setup();
    const before = otherSeen.length;
    await runSteps(loop.module, [web({ method: "GET", url: `${base}/total/{message}` })], { message: `@${other.replace("http://", "")}/x#` });
    expect(otherSeen.length).toBe(before);
    expect(seen.at(-1)!.url).toMatch(/^\/total\/%40localhost%3A\d+%2Fx%23$/);
  });

  it("sends a kept secret only to the site it was kept for, and keeps none for an address with no site (WEB5-7)", async () => {
    const { module } = await setup();
    await expect(module.keepSecret("Bearer sk-1234", "")).rejects.toThrow("Type the address first");
    await expect(module.keepSecret("Bearer sk-1234", "https://{user}/x")).rejects.toThrow("Type the address first");
    const kept = await module.keepSecret("Bearer sk-live-9z9z", `${base}/total`);
    const elsewhere = module.webAction.parse({
      method: "GET",
      url: `${other}/landed`,
      headers: [{ name: "Authorization", secretRef: kept.secretRef, hint: kept.hint }],
    });
    expect(module.webAction.problem?.(elsewhere)).toMatch(
      /^The secret value of the header "Authorization" was kept for 127\.0\.0\.1:\d+, so ShowSteward won't send it to localhost:\d+\. Type it again for this address\.$/,
    );
    const before = otherSeen.length;
    expect(await module.test("web.request", elsewhere, {})).toMatchObject({ ok: false });
    expect(otherSeen.length).toBe(before);
  });

  it("lets go of secrets no step uses, from the password store too, and refuses a lock past the limit only when all are in use (WEB5-8)", async () => {
    const now = 10 * UNUSED_GRACE_MS;
    const { module, settings, secrets } = await setup({ now: () => now });
    const used = await module.keepSecret("Bearer used-1111", `${base}/total`);
    const unused = await module.keepSecret("Bearer gone-2222", `${base}/total`);
    await settings.set(stepsArea, {
      trees: [parseActionNode(web({ method: "GET", url: `${base}/total`, headers: [{ name: "Authorization", secretRef: used.secretRef, hint: "1111" }] }))],
    });
    await module.tidy();
    expect(settings.get(webAndProgramsArea).secrets.map((s) => s.ref)).toEqual([used.secretRef]);
    expect(await secrets.get(`web-header.${unused.secretRef}`)).toBeNull();
    expect(await secrets.get(`web-header.${used.secretRef}`)).toBe("Bearer used-1111");

    // A full list: the unused ones kept long enough ago make room; a fresh one is never let go.
    const full = Array.from({ length: 1000 }, (_, i) => ({ ref: `old-secret-${String(i).padStart(4, "0")}`, origin: base, at: 0 }));
    await settings.set(webAndProgramsArea, { programs: [], secrets: full });
    const fresh = await module.keepSecret("Bearer fresh-3333", `${base}/total`);
    expect(settings.get(webAndProgramsArea).secrets.map((s) => s.ref)).toEqual([fresh.secretRef]);
    // Every one in use: refused, and nothing in use falls off the list.
    const inUse = full.map((s) => s.ref);
    const header = (ref: string) => ({ name: "Authorization", secretRef: ref, hint: null });
    await settings.set(webAndProgramsArea, { programs: [], secrets: full });
    await settings.set(stepsArea, {
      trees: Array.from({ length: 50 }, (_, i) =>
        parseActionNode(web({ method: "GET", url: `${base}/total`, headers: inUse.slice(i * 20, i * 20 + 20).map(header) })),
      ),
    });
    await expect(module.keepSecret("Bearer one-more", `${base}/total`)).rejects.toThrow("ShowSteward keeps at most 1,000 secret header values");
    expect(settings.get(webAndProgramsArea).secrets).toHaveLength(1000);
  });

  it("keeps secret any key-looking header value that was saved as it was, and takes it out of the backups (WEB5-3)", async () => {
    const { module, settings, secrets } = await setup();
    const step = (value: string) =>
      parseActionNode(
        web({
          method: "POST",
          url: `${base}/echo`,
          headers: [
            { name: "Content-Type", value: "application/json" },
            { name: "Authorization", value },
            { name: "X-Who", value: "{user}" },
          ],
        }),
      );
    await settings.set(stepsArea, { trees: [step("Bearer old-plain-5555")] });
    // An older value, in a backup only.
    await settings.backupNow("manual");
    await settings.set(stepsArea, { trees: [step("Bearer now-plain-6666")] });
    await settings.backupNow("manual");
    await module.tidy();
    const headers = (settings.get(stepsArea).trees[0] as unknown as { params: { headers: { name: string; value: string; secretRef: string | null }[] } }).params
      .headers;
    expect(headers.map((h) => [h.name, h.value, !h.secretRef])).toEqual([
      ["Content-Type", "application/json", true],
      ["Authorization", "", false],
      ["X-Who", "{user}", true],
    ]);
    expect(await secrets.get(`web-header.${headers[1]!.secretRef!}`)).toBe("Bearer now-plain-6666");
    const backups = (await settings.listBackups()).filter((b) => b.area === "test-steps");
    expect(backups.length).toBeGreaterThan(0);
    for (const b of backups) {
      const text = JSON.stringify((await settings.readBackup(b.name)).value);
      expect(text).not.toContain("plain-5555");
      expect(text).not.toContain("plain-6666");
    }
    // The step still sends it.
    const { report } = await runSteps(module, [settings.get(stepsArea).trees[0]!]);
    expect(report.failures).toEqual([]);
    expect(seen.at(-1)!.headers.authorization).toBe("Bearer now-plain-6666");
  });
});

describe("Run a program, from the fifth review", () => {
  let dir = "";
  let script = "";
  let out = "";
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "showsteward-program-5-"));
    script = path.join(dir, "env.js");
    out = path.join(dir, "env.json");
    await writeFile(
      script,
      `require("fs").writeFileSync(${JSON.stringify(out)}, JSON.stringify({ args: process.argv.slice(2), electron: process.env.ELECTRON_RUN_AS_NODE ?? null, data: process.env.SHOWSTEWARD_DATA_DIR ?? null, path: Boolean(process.env.PATH || process.env.Path) }));`,
    );
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("runs a chosen program only with the arguments and folder it was chosen with, and refuses viewer text when it is chosen (WEB5-2)", async () => {
    const { module, settings } = await setup();
    const chosenArgs = `"${script}" --times {count}`;
    await module.allow({ path: process.execPath, args: chosenArgs, startIn: null });
    expect(settings.get(webAndProgramsArea).programs).toEqual([{ path: process.execPath, args: chosenArgs, startIn: null, at: expect.any(Number) as unknown }]);
    const other =
      "Choose the program again to run it with these arguments and this folder: ShowSteward runs a program only with the ones it was chosen with on this PC.";
    // An assistant's step reusing the chosen program with a command of its own.
    for (const params of [
      { program: process.execPath, args: `-e "require('fs').writeFileSync('x','pwned')"` },
      { program: process.execPath, args: chosenArgs, startIn: dir },
    ]) {
      expect(module.programAction.problem?.(module.programAction.parse(params))).toBe(other);
      expect(await module.test("program.run", params, {})).toMatchObject({ ok: false, words: other });
    }
    expect(module.programAction.problem?.(module.programAction.parse({ program: process.execPath, args: chosenArgs }))).toBeNull();
    await expect(module.allow({ path: process.execPath, args: "--say {message}", startIn: null })).rejects.toThrow("Only numbers from the event");
    await expect(module.allow({ path: process.execPath, args: "", startIn: "relative" })).rejects.toThrow("Choose the folder it starts in");
    // Lets go of a choice no step uses once it is old enough; a step's own is kept.
    await settings.set(stepsArea, {
      trees: [parseActionNode({ type: "action", action: "program.run", params: { program: process.execPath, args: chosenArgs } })],
    });
    await module.allow({ path: process.execPath, args: "--unused", startIn: null });
    await settings.update(webAndProgramsArea, (now) => ({ ...now, programs: now.programs.map((p) => ({ ...p, at: 0 })) }));
    await module.tidy();
    expect(settings.get(webAndProgramsArea).programs.map((p) => p.args)).toEqual([chosenArgs]);
  });

  it("starts the program without ShowSteward's own environment, so an Electron program starts as itself (WEB5-5)", async () => {
    expect(
      programEnvironment({ ELECTRON_RUN_AS_NODE: "1", SHOWSTEWARD_DATA_DIR: "C:\\data", showsteward_window_args: "[]", PATH: "/bin", Other: "x" }),
    ).toEqual({
      PATH: "/bin",
      Other: "x",
    });
    const { module } = await setup();
    await module.allow({ path: process.execPath, args: `"${script}" {count}`, startIn: null });
    const was = { electron: process.env.ELECTRON_RUN_AS_NODE, data: process.env.SHOWSTEWARD_DATA_DIR };
    process.env.ELECTRON_RUN_AS_NODE = "1";
    process.env.SHOWSTEWARD_DATA_DIR = dir;
    try {
      expect(await module.test("program.run", { program: process.execPath, args: `"${script}" {count}` }, { count: "3" })).toMatchObject({ ok: true });
    } finally {
      if (was.electron === undefined) delete process.env.ELECTRON_RUN_AS_NODE;
      else process.env.ELECTRON_RUN_AS_NODE = was.electron;
      if (was.data === undefined) delete process.env.SHOWSTEWARD_DATA_DIR;
      else process.env.SHOWSTEWARD_DATA_DIR = was.data;
    }
    expect(JSON.parse(await readFile(out, "utf8"))).toEqual({ args: ["3"], electron: null, data: null, path: true });
  });
});
