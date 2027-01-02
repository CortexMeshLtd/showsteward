/**
 * In both programs of the built app, for a @journey scenario (app-world.ts): Node reads this before the program's own code (`-r`), so
 * nothing in the app knows of it and none of it is in a build. It does three things.
 *   - The program's time is the scenario's: it stands still, and moves when the scenario moves it.
 *   - It says when the program has finished what it was doing: what is on its way, what it still reads, and when its next timer is due.
 *   - The Core's stand-ins (Twitch, OBS, the password store) are the scenario's own, in the process that tells it: in-core.mjs.
 * All of it goes over one connection to doors.ts, on this computer, in lines of JSON and in turn: what was said before a question has
 * come in before its answer.
 */
"use strict";
const { SHOWSTEWARD_FEATURE_DOOR: door, SHOWSTEWARD_FEATURE_NOW: started } = process.env;
const isWindows = process.type === "browser";
const isCore = !isWindows && /[\\/]core[\\/]dist[\\/]app[\\/]main\.js$/.test(process.argv[1] ?? "");
if (door && (isWindows || isCore) && require("node:worker_threads").isMainThread) begin();

function begin() {
  const path = require("node:path");
  const { pathToFileURL } = require("node:url");
  const [port, key] = door.split(":");
  const time = pretendClock(Number(started));

  // ---------------------------------------------------------- the connection. First, so that it isn't counted as one of the app's.
  const socket = require("node:net").connect(Number(port), "127.0.0.1");
  socket.setNoDelay(true);
  socket.setEncoding("utf8");
  const say = (what) => socket.write(`${JSON.stringify(what)}\n`);
  // The scenario has ended without a word: nothing of it goes on.
  socket.on("error", () => process.exit(1));
  say({ hello: isCore ? "core" : "windows", pid: process.pid, key });

  const network = require(path.resolve(__dirname, "../../../../packages/core/dist/ports/testing/network.js"));
  const turn = () => new Promise((resolve) => setImmediate(resolve));
  /** Programs of the app that were started here. Until each has said hello, nothing is at rest. */
  let begun = 0;
  const pages = { said: 0, told: 0 };
  const busy = () => network.notSentYet() ?? network.beside() ?? network.working();
  const orders = {
    async rest({ over }) {
      let what = null;
      for (let quiet = 0, turns = 0; quiet < 20 && turns < 500; turns++) {
        await turn();
        what = busy();
        quiet = what === null ? quiet + 1 : 0;
      }
      return { busy: what, done: network.finishedEver(), begun, pages, ends: network.endsNow(over), timers: time.timers() };
    },
    move: ({ ms }) => time.move(ms),
    /** The scenario is over: time runs by itself, so that the app can close as it does. */
    run: () => time.run(),
    go: () => letGo(),
  };

  const waiting = new Map();
  const told = new Map();
  let made = 0;
  let text = "";
  socket.on("data", (part) => {
    text += part;
    const lines = text.split("\n");
    text = lines.pop();
    for (const line of lines) hear(JSON.parse(line));
  });
  function hear(it) {
    if ("order" in it) {
      Promise.resolve(orders[it.order](it)).then(
        (answer) => say({ done: it.id, answer: answer ?? null }),
        (err) => say({ done: it.id, wrong: String(err?.stack ?? err) }),
      );
    } else if ("tell" in it) told.get(it.tell)?.(it.what, it.args);
    else {
      const { resolve, reject } = waiting.get(it.answers);
      waiting.delete(it.answers);
      if (it.wrong) reject(Object.assign(new Error(it.wrong.message), it.wrong));
      else resolve(it.answer ?? null);
    }
  }
  /** For in-core.mjs. */
  globalThis.showstewardDoors = {
    /** Asks the stand-in called `of` for something, and gives its answer. */
    ask: (of, what, args) => new Promise((resolve, reject) => (waiting.set(++made, { resolve, reject }), say({ ask: made, of, what, args }))),
    /** Opens something of the stand-in's (a connection, the tray's program) that says things of itself: `hears` is told each. */
    opens(of, args, hears) {
      const id = ++made;
      told.set(id, hears);
      say({ opens: id, of, args });
      return (what, ...args) => say({ tells: id, what, args });
    },
    /** Tells the stand-in, which gives no answer. */
    tells: (of, args) => say({ says: of, args }),
  };

  // ---------------------------------------------------------- the programs it starts
  const child = require("node:child_process");
  const { spawn, execFile } = child;
  const isOurs = (command, args) => [command, ...(args ?? [])].some((arg) => /[\\/]core[\\/]dist[\\/]app[\\/]main\.js$/.test(String(arg)));
  /** A Core begins at the time it is here. */
  const withTime = (options) => ({ ...options, env: { ...(options?.env ?? process.env), SHOWSTEWARD_FEATURE_NOW: String(time.now()) } });
  child.spawn = function (command, args, options) {
    if (isOurs(command, args)) return (begun++, spawn(command, args, withTime(options)));
    // The Core opens a window with a program of its own, or lets the one that runs do it. The scenario starts it, to have hold of it.
    if (isCore && command === process.env.SHOWSTEWARD_WINDOW_COMMAND) {
      say({ says: "the window program", args: [args.slice(JSON.parse(process.env.SHOWSTEWARD_WINDOW_ARGS || "[]").length)] });
      return Object.assign(new (require("node:events"))(), { pid: undefined, unref: () => undefined });
    }
    return spawn(command, args, options);
  };
  child.execFile = function (command, args, options, done) {
    if (!isOurs(command, args)) return execFile.apply(this, arguments);
    begun++;
    return execFile(command, args, withTime(options), done);
  };
  const nodeModule = require("node:module");

  let letGo = () => undefined;
  if (isCore) {
    nodeModule.registerHooks({
      resolve: (what, from, next) =>
        what === "./core.js" && /\/core\/dist\/app\/main\.js$/.test(from.parentURL ?? "")
          ? { url: pathToFileURL(path.join(__dirname, "in-core.mjs")).href, shortCircuit: true }
          : next(what, from),
    });
  } else windowProgram();
  nodeModule.syncBuiltinESMExports();

  // ---------------------------------------------------------- the window program
  function windowProgram() {
    // Playwright takes NODE_OPTIONS away from this program. The Core it starts reads this file too.
    process.env.NODE_OPTIONS = `--require "${__filename.replaceAll("\\", "/")}"`;
    const { app, clipboard, ipcMain } = require("electron");
    // Its first window opens once the pages' clock and their stand-ins are in place.
    const held = new Promise((resolve) => (letGo = resolve));
    const ready = app.whenReady.bind(app);
    app.whenReady = () => ready().then((event) => held.then(() => event));
    // What it opens on this computer, and what I pick in a file dialog, are the scenario's. Put there as it is let go: after the plan
    // suite's own, which only write down what was asked (tests/plan/support/app.ts).
    const go = letGo;
    letGo = () => {
      const { dialog, shell } = require("electron");
      const { ask } = globalThis.showstewardDoors;
      const picked = (args) => ask("computer", "ask", [args.at(-1)?.title ?? ""]);
      dialog.showOpenDialog = (...args) => picked(args).then((filePaths) => ({ canceled: filePaths.length === 0, filePaths }));
      dialog.showSaveDialog = (...args) => picked(args).then(([filePath]) => ({ canceled: filePath === undefined, filePath }));
      const opens = (what) => ask("computer", "opens", [what]).then(() => "");
      shell.openExternal = opens;
      shell.openPath = opens;
      shell.showItemInFolder = (file) => void opens(file);
      go();
    };
    // What a page copies never reaches what whoever sits at this computer has copied.
    let copied = "";
    Object.assign(clipboard, {
      writeText: (text) => void (copied = text),
      readText: () => copied,
      write: ({ text }) => void (copied = text ?? ""),
      clear: () => void (copied = ""),
    });

    // Everything between a page and here, in the order it goes. `app.ping` with `atRest` is the scenario's: what went to the page before the answer has come in there.
    const handle = ipcMain.handle.bind(ipcMain);
    ipcMain.handle = (channel, run) =>
      handle(channel, async (event, ...args) => {
        if (args[1]?.atRest) return { ok: true, result: null };
        pages.said++;
        if (channel === "showsteward:request") say({ says: "asked", args: [args[0], args[1] ?? null] });
        // Hidden windows have no front: it is the one that was asked for last.
        if (channel === "showsteward:windows-open") say({ says: "in front", args: [args[0]] });
        try {
          return await run(event, ...args);
        } finally {
          pages.told++;
        }
      });
    const emit = ipcMain.emit.bind(ipcMain);
    ipcMain.emit = (...args) => (pages.said++, emit(...args));
    // Electron can't be asked how it draws a title bar.
    const titles = (globalThis.showstewardTitles = new Map());
    app.on("browser-window-created", (_, win) => {
      const draws = win.setTitleBarOverlay?.bind(win);
      if (draws) win.setTitleBarOverlay = (how) => (titles.set(win.id, how), draws(how));
    });
    app.on("web-contents-created", (_, contents) => {
      const send = contents.send.bind(contents);
      contents.send = (...args) => (pages.told++, send(...args));
    });
  }

  // ---------------------------------------------------------- time
  function pretendClock(start) {
    const timers = require("node:timers");
    const promises = require("node:timers/promises");
    const real = { setTimeout, clearTimeout, setInterval, clearInterval, Date, now: performance.now.bind(performance) };
    const LONGEST = 2 ** 31 - 1;
    const waits = new Set();
    let now = start;
    let order = 0;
    /** Since when it runs by itself, by the real clock; null while it stands. */
    let runs = null;
    const current = () => (runs === null ? now : now + real.now() - runs);

    class PretendTimer {
      constructor(run, ms, args, again) {
        if (typeof run !== "function") throw new TypeError("The callback of a timer must be a function");
        const wait = Number(ms);
        Object.assign(this, { run, args, again, ms: wait >= 1 && wait <= LONGEST ? Math.trunc(wait) : 1, id: ++order });
        this.start();
      }
      start() {
        this.due = current() + this.ms;
        waits.add(this);
        if (runs !== null) this.arm();
      }
      arm() {
        real.clearTimeout(this.handle);
        this.handle = real.setTimeout(() => this.fire(), Math.max(0, this.due - current()));
      }
      fire() {
        this.stop();
        if (this.again) this.start();
        this.run.apply(this, this.args);
      }
      stop() {
        real.clearTimeout(this.handle);
        waits.delete(this);
      }
      ref() {
        return this;
      }
      unref() {
        return this;
      }
      hasRef() {
        return true;
      }
      refresh() {
        this.start();
        return this;
      }
      close() {
        this.stop();
        return this;
      }
      [Symbol.toPrimitive]() {
        return this.id;
      }
      [Symbol.dispose]() {
        this.stop();
      }
    }
    /** Node's own (`fetch`) and Playwright's: held back, nothing would be sent. */
    const isNodes = () => /^\s*at .*(node:internal|node:electron|[\\/]playwright-core[\\/])/.test(new Error().stack?.split("\n")[3] ?? "");
    const clear = (timer) => {
      if (timer instanceof PretendTimer) return timer.stop();
      if (typeof timer === "number" || typeof timer === "string") for (const one of waits) if (one.id === Number(timer)) return one.stop();
      real.clearTimeout(timer);
    };
    const later = (run, ms, ...args) => (isNodes() ? real.setTimeout(run, ms, ...args) : new PretendTimer(run, ms, args, false));
    const every = (run, ms, ...args) => (isNodes() ? real.setInterval(run, ms, ...args) : new PretendTimer(run, ms, args, true));
    const wait = (ms, value, { signal } = {}) =>
      new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason);
        const timer = new PretendTimer(() => resolve(value), ms, [], false);
        signal?.addEventListener("abort", () => (timer.stop(), reject(signal.reason)), { once: true });
      });
    Object.defineProperty(later, require("node:util").promisify.custom, { value: wait });
    const pretend = { setTimeout: later, clearTimeout: clear, setInterval: every, clearInterval: clear };
    Object.assign(globalThis, pretend);
    Object.assign(timers, pretend);
    promises.setTimeout = wait;
    AbortSignal.timeout = (ms) => {
      const late = new AbortController();
      new PretendTimer(() => late.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError")), ms, [], false);
      return late.signal;
    };
    performance.now = () => current() - start;
    globalThis.Date = class extends real.Date {
      constructor(...args) {
        if (args.length === 0) super(current());
        else super(...args);
      }
      static now() {
        return Math.trunc(current());
      }
      // Dates the system makes (a file's) are dates too.
      static [Symbol.hasInstance](value) {
        return value instanceof real.Date;
      }
    };
    /** For what has nothing to do with the app's time: hidden windows are drawn every so often (tests/plan/support/app.ts). */
    globalThis.showstewardRealTime = { setInterval: real.setInterval };
    return {
      now: () => now,
      /** How long each still waits, and how long a wait it is. */
      timers: () => [...waits].map(({ due, ms }) => [Math.max(0, due - now), ms]),
      async move(ms) {
        now += ms;
        const late = [...waits].filter(({ due }) => due <= now).sort((a, b) => a.due - b.due || a.id - b.id);
        for (const timer of late) {
          // One before it may have stopped it.
          if (!waits.has(timer)) continue;
          try {
            timer.fire();
          } catch (error) {
            // As from a timer of Node's own: an error nobody caught, and the clock goes on.
            setImmediate(() => {
              throw error;
            });
          }
          for (let i = 0; i < 3; i++) await new Promise((resolve) => setImmediate(resolve));
        }
      },
      run() {
        runs ??= real.now();
        for (const timer of waits) timer.arm();
      },
    };
  }
}
