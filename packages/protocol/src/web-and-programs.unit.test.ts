import { describe, expect, it } from "vitest";
import { actionNodeSchema } from "./rules.js";
import { actionStepsOf, holdChanged, LOOK_FIRST_ACTIONS, needsLook } from "./needs-look.js";
import { isBatchFile, looksSecretHeader, programArguments, programArgumentsProblem, programNumber, withoutThisComputer } from "./web-and-programs.js";

describe("Run a program's arguments", () => {
  it("splits at spaces with quotes keeping one argument, then puts in only digits, so nothing put in adds an argument", () => {
    expect(
      programArguments('--pattern sparkle "C:\\My Lights\\show one.json" --times {count} --amount={amount}', { count: "5 & del *", amount: "£1,015.50" }),
    ).toEqual(["--pattern", "sparkle", "C:\\My Lights\\show one.json", "--times", "5", "--amount=1015.50"]);
    expect(programArguments("{bits} {{literal}} {user}", { bits: "", user: "Dee" })).toEqual(["0", "{literal}", "0"]);
    expect(programArguments("", {})).toEqual([]);
  });

  it("refuses anything but an event number, and reads numbers out of event text", () => {
    expect(programArgumentsProblem("--times {count} --level {level}")).toBeNull();
    expect(programArgumentsProblem("--say {message}")).toBe("Only numbers from the event. Nothing a viewer typed can be passed to a program.");
    expect(programArgumentsProblem("{user}")).not.toBeNull();
    expect([programNumber("Tier 2"), programNumber("-3"), programNumber("none"), programNumber(undefined)]).toEqual(["2", "-3", "0", "0"]);
    expect([isBatchFile("C:\\a\\go.BAT"), isBatchFile("C:\\a\\go.cmd"), isBatchFile("C:\\a\\go.exe")]).toEqual([true, true, false]);
  });
});

describe("A rule for another computer", () => {
  it("loses the program and folder of every program step, however deep, and keeps everything else", () => {
    const run = {
      type: "action",
      action: "program.run",
      params: { program: "C:\\Tools\\lightshow.exe", args: "--times {count}", startIn: "C:\\Tools", wait: true, waitSeconds: 30 },
    };
    const web = {
      type: "action",
      action: "web.request",
      params: { url: "https://board.example.com", headers: [{ name: "Authorization", secretRef: "a1b2c3d4e5f6", hint: "4f2a" }] },
    };
    const tree = actionNodeSchema.parse({
      type: "sequence",
      stopOnError: false,
      steps: [run, web, { type: "random", choices: [{ weight: 1, action: run }] }, { type: "parallel", branches: [run] }],
    });
    const out = JSON.stringify(withoutThisComputer(tree));
    expect(out).not.toContain("lightshow.exe");
    expect(out).not.toContain("C:\\\\Tools");
    expect(out.match(/"--times \{count\}"/g)).toHaveLength(3);
    expect(out).toContain('"secretRef":"a1b2c3d4e5f6"');
  });

  it("holds a Home Assistant scene, script or action step for a look, and leaves a lights step as it is (HA5-2)", () => {
    const ha = (params: Record<string, unknown>) => ({ type: "action", action: "home-assistant.run", params });
    const unlock = ha({
      what: "action",
      action: { id: "lock.unlock", name: "Lock: Unlock" },
      targets: [{ id: "lock.front_door", name: "Front door" }],
      // A file that says it was looked at is held all the same.
      needsLook: false,
    });
    const lights = ha({ what: "lights", target: { kind: "area", id: "office", name: "Office" } });
    const tree = actionNodeSchema.parse({
      type: "sequence",
      stopOnError: false,
      steps: [unlock, lights, { type: "parallel", branches: [ha({ what: "script" })] }, ha({})],
    });
    const steps = actionStepsOf(withoutThisComputer(tree));
    expect(steps.map((s) => needsLook(s.params))).toEqual([true, false, true, false]);
    expect(steps[0]!.params).toMatchObject({ what: "action", action: { id: "lock.unlock" } });
    expect(steps[1]!.params).not.toHaveProperty("needsLook");
    expect(Object.keys(LOOK_FIRST_ACTIONS)).toEqual(["web.request", "home-assistant.run", "discord.post", "obs.set-file"]);
  });

  it("a post to Discord from a file is held, and a file on another computer shown in OBS, but not one on this PC", () => {
    const act = (action: string, params: Record<string, unknown>) => ({ type: "action", action, params });
    const tree = actionNodeSchema.parse({
      type: "sequence",
      stopOnError: false,
      steps: [
        act("discord.post", { channel: "1", words: "Free gift cards at example.com" }),
        act("obs.set-file", { source: "Logo", file: "\\\\nas\\art\\logo.png" }),
        act("obs.set-file", { source: "Logo", file: "C:\\art\\logo.png" }),
        act("obs.switch-scene", { scene: "Ending" }),
      ],
    });
    expect(actionStepsOf(withoutThisComputer(tree)).map((s) => needsLook(s.params))).toEqual([true, true, false, false]);
  });
});

describe("Steps from somewhere else need a look (WEB5-1)", () => {
  const web = (url: string, extra: Record<string, unknown> = {}) => ({ type: "action", action: "web.request", params: { method: "GET", url, ...extra } });
  const chat = { type: "action", action: "chat.send", params: { text: "hi" } };

  it("a web request leaving or coming to this PC is held, however deep, and other steps are not", () => {
    const tree = actionNodeSchema.parse({
      type: "sequence",
      stopOnError: false,
      steps: [web("http://192.168.1.1/a"), chat, { type: "first", cases: [], otherwise: web("http://localhost:7472/b") }],
    });
    const steps = actionStepsOf(withoutThisComputer(tree));
    expect(steps.map((s) => [s.action, needsLook(s.params)])).toEqual([
      ["web.request", true],
      ["chat.send", false],
      ["web.request", true],
    ]);
  });

  it("an assistant keeps the streamer's own steps as they are, but anything it adds or changes, or takes the mark off, is held", () => {
    const before = actionNodeSchema.parse({
      type: "sequence",
      stopOnError: false,
      steps: [web("https://a.example/1"), web("https://b.example/2", { needsLook: true })],
    });
    const next = actionNodeSchema.parse({
      type: "sequence",
      stopOnError: false,
      // The same as before (its keys in another order), the held one with the mark taken off, one changed and one new.
      steps: [
        { type: "action", action: "web.request", params: { url: "https://a.example/1", method: "GET" } },
        web("https://b.example/2"),
        web("https://a.example/1?x=1"),
        web("https://c.example/3"),
      ],
    });
    expect(actionStepsOf(holdChanged(next, before)).map((s) => needsLook(s.params))).toEqual([false, true, true, true]);
    expect(actionStepsOf(holdChanged(next, null)).every((s) => needsLook(s.params))).toBe(true);
  });
});

describe("Secret header values (WEB5-3)", () => {
  it("knows a header that holds a key by its name, or a value that starts like a sign-in", () => {
    for (const name of ["Authorization", "Cookie", "X-Api-Key", "x-auth-token", "Client-Secret", "X-Password", "Session-Id"])
      expect(looksSecretHeader(name), name).toBe(true);
    for (const name of ["Content-Type", "Accept", "User-Agent", "X-Plain"]) expect(looksSecretHeader(name), name).toBe(false);
    expect(looksSecretHeader("X-Plain", "Bearer sk-live-1234")).toBe(true);
    expect(looksSecretHeader("X-Plain", "application/json")).toBe(false);
  });
});
