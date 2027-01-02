/**
 * In a journey's Core, in place of the module main.js takes createCore from (in-program.cjs): the same Core, with the scenario's
 * stand-ins where the shipped one would reach out of this computer. What can be written down is in a file the scenario wrote before it
 * started the app; the rest is asked of the scenario, one door each (doors.ts has their other sides).
 */
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { createCore as create } from "../../../../packages/core/dist/app/core.js";
import { createFakeEngines } from "../../../../packages/core/dist/read-aloud/testing.js";

export * from "../../../../packages/core/dist/app/core.js";

const { ask, opens, tells } = globalThis.showstewardDoors;
const http = (of) => ({ request: (request) => ask(of, "request", [request]) });

const DOORS = {
  http,
  discordHttp: http,
  fetchPicture: (of) => (url) => ask(of, "fetch", [url]),
  secrets: (of) => Object.fromEntries(["get", "set", "delete"].map((what) => [what, (...args) => ask(of, what, args)])),
  connectWebSocket: (of) => (url, events) => {
    const say = opens(of, [url], (what, args) => events[what](...args));
    return { close: (...args) => say("close", ...args) };
  },
  obsSocketForTests: (of) => (url, handlers) => {
    const say = opens(of, [url], (what, args) => handlers[what](...args));
    return { send: (text) => say("send", text), close: (...args) => say("close", ...args) };
  },
  spawnTrayHelper: (of) => (command, args) => {
    const heard = { onLine: [], onExit: [] };
    const say = opens(of, [command, args], (what, args) => {
      for (const listener of [...heard[what]]) listener(...args);
    });
    return {
      pid: 1,
      send: (text) => say("send", text),
      closeInput: () => say("closeInput"),
      kill: () => say("kill"),
      onLine: (listener) => void heard.onLine.push(listener),
      onExit: (listener) => void heard.onExit.push(listener),
    };
  },
  tts: (of) => createFakeEngines({ onSpeak: ({ text }) => tells(of, [text]) }),
  rulesForTests: (of) => (activity) => tells(of, [activity]),
  /** None is started: the scenario hears which would have been, and each is over at once, as in programs-world.ts. */
  programs: (of) => (file, args) => {
    tells(of, [file, args]);
    const program = Object.assign(new EventEmitter(), { pid: 1, stdout: null, stderr: null, stdin: null, unref: () => undefined, kill: () => true });
    setImmediate(() => ["spawn", "exit", "close"].forEach((what) => program.emit(what, 0, null)));
    return program;
  },
};

export function createCore(deps) {
  const { values, doors } = JSON.parse(readFileSync(process.env.SHOWSTEWARD_FEATURE_DEPS, "utf8"));
  const core = create({ ...deps, ...values, ...Object.fromEntries(doors.map((name) => [name, DOORS[name](name)])) });
  // Held back where a scenario does something before it is there.
  const start = core.start.bind(core);
  core.start = () => ask("core", "mayStart", []).then(start);
  return core;
}
