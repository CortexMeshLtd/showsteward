/**
 * W-05 "OBS needs a hand" (decision record 53): is OBS installed, and switching its WebSocket server on when the
 * streamer asks. OBS is asked to close, the one setting is changed in its own file (config-file.ts), and OBS is opened
 * again. The one place ShowSteward closes OBS or writes to a file of OBS's.
 *
 * Also "Restart OBS" (obs.restart), for an OBS whose own browser has stopped (obs-sources/page-watch.ts): the same asking to
 * close, no file touched, and OBS opened again. It waits a short while only: an OBS closed later stays closed.
 *
 * - Never by force, and never while live or recording. ShowSteward is not connected to OBS at this point, so Twitch
 *   says whether the channel is live; an OBS that records asks the streamer itself before it closes.
 * - With more than one OBS open nothing is closed: which one is meant is not known.
 * - The file is written only when OBS is known to be closed: "could not tell" is not closed.
 * - Until the file is replaced, stopping leaves the settings as they are. OBS may close all the same, as it has been
 *   asked to; that is said, with a way to open it. A failure leaves the file as it was and opens OBS again.
 * - The wait for the streamer to close OBS ends by itself, so an OBS closed at the end of the evening is not opened again.
 */
import path from "node:path";
import type { AppMethodHandlers, ObsInstall, ObsRestartResult, ObsServerSwitch } from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import { discoverObsServer, windowsObsCandidates, type Obs, type ObsLauncher, type ObsProblemCode } from "../obs/index.js";
import { steadyNow, systemClock, systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { CloseAnswer, ObsComputer, ObsProgram } from "./computer.js";
import { newObsPassword, ObsFileError, replaceSettings, settingsFileOf, switchedOn } from "./config-file.js";

export interface ObsSetupDeps {
  /** null: this copy does not look for OBS at all (tests). */
  obs: Pick<Obs, "state" | "subscribe" | "retryNow" | "configure"> | null;
  launcher: ObsLauncher | null;
  /** The OBS program and its files. null: this copy must not look at, close, start or write OBS. */
  computer: ObsComputer | null;
  /** Twitch says the channel is live. */
  live: () => boolean;
  /** diagnostics.registerSecret: OBS's password, before anything else sees it. */
  registerSecret: (value: string) => void;
  logger: Logger;
  clock?: Clock;
  schedule?: Schedule;
}

export interface ObsSetup {
  state(): ObsServerSwitch;
  subscribe(listener: (state: ObsServerSwitch) => void): () => void;
  stop(): void;
  /** This copy can close OBS and open it again. */
  canRestart(): boolean;
  readonly handlers: Pick<AppMethodHandlers, "obs.restart" | "obs.getInstall" | "obs.turnOnServer" | "obs.cancelServerSwitch" | "obs.getServerSwitch">;
}

/** How often OBS is looked at while it closes. */
export const LOOK_EVERY_MS = 500;
/** An OBS that has not closed by then may be asking the streamer something. */
export const SLOW_CLOSE_MS = 10_000;
/**
 * Windows: a projector of OBS's may have been what closed (computer.ts), so it is asked again, this often and this many
 * times at most. An OBS that is asking the streamer something takes no second request, so no second question comes.
 */
export const ASK_AGAIN_MS = 3_000;
const ASK_TIMES = 4;
/** An OBS that was asked to close before the switch was stopped may still do so for this long. */
export const CLOSES_LATE_MS = 60_000;
/** "Restart OBS" waits this long for OBS to close: the window waits for the answer. */
export const RESTART_CLOSE_MS = 15_000;
/** The wait for the streamer to close OBS ends after this. */
export const WAIT_LIMIT_MS = 10 * 60_000;
/** OBS starts and answers within this, or the streamer is told. */
export const OPEN_LIMIT_MS = 90_000;
/** The OBS connection's own tries get further apart, so it is told to start over this often. */
const RETRY_EVERY_MS = 20_000;
/** `obs.getInstall` is asked every few seconds: one look serves for this long. */
const INSTALL_FRESH_MS = 2_000;
/** What the installer wrote, while the streamer may be installing OBS; and an installed OBS's version, which changes when it is updated. */
const PLACES_FRESH_MS = 15_000;
const VERSION_FRESH_MS = 60_000;

const LIVE = "You are live on Twitch, so ShowSteward won't close OBS. Try again after your stream.";
const WENT_LIVE =
  "You went live on Twitch, so ShowSteward stopped. OBS had been asked to close by then: if it asks you about that, keep it open. Its settings are as they were.";
const CLOSED_LATE = "You stopped this, but OBS had been asked to close by then, and now it has. Its settings are as they were.";
const CLOSED_LATE_LIVE =
  "You went live on Twitch, so ShowSteward stopped, but OBS had been asked to close by then, and now it has. Its settings are as they were.";
const SEVERAL = "More than one OBS is open, so ShowSteward closed nothing. Close all but one and try again, or switch it on by hand.";
const BUSY_OBS = "OBS is streaming or recording, so ShowSteward won't close it. Try again when that has stopped.";
const CARRIES_ON = "ShowSteward carries on by itself when OBS has closed.";
const WAITING: Readonly<Record<CloseAnswer, string>> = {
  asked: `OBS has not closed yet. Look at OBS: it may be asking you something. ${CARRIES_ON}`,
  "no-window": `OBS is in the notification area by the clock, where ShowSteward can't reach it. Right-click its icon there and choose Exit. ${CARRIES_ON}`,
  busy: `OBS has another of its windows open, so it can't close. Close that window, then close OBS. ${CARRIES_ON}`,
  "not-allowed": `OBS is running as administrator, so ShowSteward can't ask it to close. Close OBS yourself. ${CARRIES_ON} It opens again without administrator rights.`,
  failed: `ShowSteward could not ask OBS to close. Close OBS yourself. ${CARRIES_ON}`,
};
const BY_HAND = "Close OBS yourself, then open it again.";
const NOT_CLOSED: Readonly<Record<CloseAnswer, string>> = {
  asked: "OBS has not closed. Look at OBS: it may be asking you something. When it has closed, open it again.",
  "no-window":
    "OBS is in the notification area by the clock, where ShowSteward can't reach it. Right-click its icon there and choose Exit, then open OBS again.",
  busy: "OBS has another of its windows open, so it can't close. Close that window, then close OBS and open it again.",
  "not-allowed": `OBS is running as administrator, so ShowSteward can't ask it to close. ${BY_HAND}`,
  failed: `ShowSteward could not ask OBS to close. ${BY_HAND}`,
};
const WENT_LIVE_RESTART =
  "You went live, or OBS began streaming or recording, so ShowSteward stopped restarting OBS. If OBS asks whether to close, choose to keep it open.";
const NO_READINGS = "ShowSteward could not tell whether OBS is streaming or recording, so it did not close it. Try again in a moment.";
const UNKNOWN = "ShowSteward could not tell whether OBS is open, so it changed nothing.";
const NOT_WRITTEN = "ShowSteward could not change OBS's settings file, so it is as it was.";
const ON_NOT_OPEN = "OBS's remote control is switched on, but OBS did not open. Open it yourself; ShowSteward connects as soon as it is running.";
const ON_NOT_CONNECTED =
  "OBS's remote control was switched on, but ShowSteward could not connect to OBS. Check that OBS has opened and isn't asking you something.";

/** OBS's server answered: the switch did its work, and what is left is another problem with its own way on. */
const ANSWERED: ReadonlySet<ObsProblemCode> = new Set(["too-old", "password-needed", "wrong-password", "port-in-use"]);

const UNSEEN: ObsInstall = { installed: null, version: null, running: null, canSwitch: false, serverOn: null };
const IDLE: ObsServerSwitch = { stage: "idle", message: null };

export function createObsSetup(deps: ObsSetupDeps): ObsSetup {
  const { obs, computer } = deps;
  const log = deps.logger.child("obs-setup");
  const schedule = deps.schedule ?? systemSchedule;
  const now = steadyNow(deps.clock ?? systemClock);
  const listeners = new Set<(state: ObsServerSwitch) => void>();
  const canSwitch = computer !== null && obs !== null && (computer.platform === "win32" || computer.platform === "darwin");

  // ------------------------------------------------------------ obs.getInstall

  let lastProgram: { exe: string; args: string[] } | null = null;
  let lastInstall: { at: number; answer: Promise<ObsInstall> } | null = null;
  let places: { at: number; list: string[] } | null = null;
  const versions = new Map<string, { at: number; version: string | null }>();
  let wasRunning = false;

  const argsOf = (exe: string): string[] => (lastProgram?.exe === exe ? lastProgram.args : []);

  async function versionOf(exe: string): Promise<string | null> {
    const known = versions.get(exe);
    if (known && now() - known.at < VERSION_FRESH_MS) return known.version;
    const version = await computer!.version(exe);
    versions.set(exe, { at: now(), version });
    return version;
  }

  /** Where OBS is installed, when it is not running to say so itself. */
  async function installedAt(pc: ObsComputer): Promise<string | null> {
    if (!places || now() - places.at >= PLACES_FRESH_MS) places = { at: now(), list: await pc.places() };
    const seen = [...(lastProgram ? [lastProgram.exe] : []), ...places.list];
    for (const exe of pc.platform === "win32" ? windowsObsCandidates(pc.env, seen) : seen) if (await pc.exists(exe)) return exe;
    return null;
  }

  async function look(pc: ObsComputer): Promise<ObsInstall> {
    const running = await pc.running();
    if (running && (!wasRunning || !lastProgram)) {
      const program = (await pc.programs())?.find((p) => p.exe !== null);
      if (program) lastProgram = { exe: program.exe!, args: program.args };
    }
    wasRunning = running === true;
    // Opened again since.
    if (running && closedLate) set("idle");
    const exe = running && lastProgram ? lastProgram.exe : await installedAt(pc);
    const server = await discoverObsServer(pc.locations, pc.files, deps.registerSecret, exe ? [{ exe, args: argsOf(exe) }] : []);
    return {
      // OBS's settings without its program: it is somewhere ShowSteward does not know of, or was removed.
      installed: exe !== null || running ? true : server.found || (pc.platform !== "win32" && pc.platform !== "darwin") ? null : false,
      version: exe ? await versionOf(exe) : null,
      running,
      canSwitch,
      serverOn: server.enabled,
    };
  }

  function getInstall(): Promise<ObsInstall> | ObsInstall {
    const st = obs?.state();
    if (st?.status === "connected") return { installed: true, version: st.version?.obs || null, running: true, canSwitch, serverOn: true };
    if (!computer) return UNSEEN;
    if (lastInstall && now() - lastInstall.at < INSTALL_FRESH_MS) return lastInstall.answer;
    const answer = look(computer).catch((err: unknown) => {
      log.warn("could not look for OBS on this computer", { error: err });
      return { ...UNSEEN, canSwitch };
    });
    lastInstall = { at: now(), answer };
    return answer;
  }

  // ------------------------------------------------------------ obs.turnOnServer

  let current = IDLE;
  /** Each switch has its own; a cancelled one finds another here after every wait, and stops. */
  let run = 0;
  /** OBS has been asked to close in this switch. */
  let asked = false;
  /** The failure shown is that OBS closed after the switch was stopped. */
  let closedLate = false;

  function set(stage: ObsServerSwitch["stage"], message: string | null = null): void {
    if (current.stage === stage && current.message === message) return;
    current = { stage, message };
    closedLate = false;
    // OBS has closed, opened or got its setting: what was seen before is old.
    lastInstall = null;
    log.info("switching OBS's WebSocket server on", { stage });
    for (const listener of [...listeners]) listener(current);
  }

  const wait = (ms: number): Promise<void> => new Promise((resolve) => void schedule(resolve, ms));
  const underWay = (): boolean => !["idle", "done", "failed"].includes(current.stage);

  async function open(program: ObsProgram | null): Promise<boolean> {
    const pc = computer!;
    try {
      // A second OBS would ask about running twice.
      if ((await pc.running()) === true) return true;
      const exe = program?.exe ?? null;
      if (exe === null) return (await deps.launcher?.launch())?.ok === true;
      if (pc.platform === "darwin") await pc.start("open", ["-a", exe.replace(/\/Contents\/MacOS\/OBS$/i, "")], null);
      else await pc.start(exe, program!.args, path.win32.dirname(exe));
      return true;
    } catch (err) {
      log.warn("OBS did not open again", { error: err });
      return false;
    }
  }

  /** Twice in a row, as one program may start another while it closes. */
  const hasClosed = async (pc: ObsComputer): Promise<boolean> => (await pc.running()) === false && (await pc.running()) === false;

  /** Resolves true when OBS has closed; false when the switch was stopped, or ended here with its reason shown. */
  async function closeObs(program: ObsProgram, wanted: () => boolean): Promise<boolean> {
    const pc = computer!;
    set("closing");
    if (deps.live()) return end(LIVE);
    const started = now();
    asked = true;
    let answer = await pc.askToClose(program);
    if (answer !== "asked") asked = false;
    log.info("asked OBS to close", { answer });
    const atOnce = !asked;
    let times = asked && pc.platform === "win32" ? 1 : ASK_TIMES;
    for (;;) {
      if (!wanted()) return false;
      if (await hasClosed(pc)) return wanted();
      if (!wanted()) return false;
      const waited = now() - started;
      if (deps.live()) {
        if (asked) void watchLateClose(CLOSED_LATE_LIVE);
        return end(asked ? WENT_LIVE : LIVE);
      }
      if (waited >= WAIT_LIMIT_MS) return end("OBS was not closed, so ShowSteward stopped waiting. Nothing was changed.");
      if (times < ASK_TIMES && waited >= times * ASK_AGAIN_MS) {
        times++;
        const said = await pc.askToClose(program);
        // "busy" now is OBS's own question on the screen. Without a window it is closing, or in the notification area.
        if (said === "no-window") answer = said;
        if (said !== "asked") times = ASK_TIMES;
        continue;
      }
      if (atOnce || waited >= SLOW_CLOSE_MS) set("waiting", WAITING[answer]);
      await wait(LOOK_EVERY_MS);
    }
  }

  /** The switch has stopped after OBS was asked to close: says so if it still does. */
  async function watchLateClose(message: string): Promise<void> {
    const mine = ++run;
    const started = now();
    while (now() - started < CLOSES_LATE_MS) {
      await wait(LOOK_EVERY_MS);
      // Connected: switched on by hand meanwhile, so whatever OBS does now is something else.
      if (mine !== run || obs!.state().status === "connected") return;
      if (!(await hasClosed(computer!))) continue;
      if (mine !== run) return;
      set("failed", message);
      closedLate = true;
      return;
    }
  }

  function end(message: string): false {
    set("failed", message);
    return false;
  }

  async function switchOn(wanted: () => boolean): Promise<void> {
    const pc = computer!;
    const programs = await pc.programs();
    if (!wanted()) return;
    if (programs === null) return void end(UNKNOWN);
    if (programs.length > 1) return void end(SEVERAL);
    const wasOpen = programs[0] ?? null;
    const exe = wasOpen ? null : await installedAt(pc);
    const program: ObsProgram | null = wasOpen ?? (exe ? { pid: 0, exe, args: argsOf(exe) } : null);
    const file = await settingsFileOf(pc, program, deps.registerSecret);
    // Before OBS is closed for nothing: a file that can't be read or understood.
    switchedOn(await pc.files.read(file), newObsPassword);
    if (!wanted()) return;

    if (wasOpen && !(await closeObs(wasOpen, wanted))) return;
    if (!wanted()) return;

    set("changing");
    try {
      const before = await pc.files.read(file);
      const next = switchedOn(before, newObsPassword);
      if (next.newPassword !== null) deps.registerSecret(next.newPassword);
      if (next.text !== null) {
        const closed = async (): Promise<boolean> => (await pc.running()) === false;
        await replaceSettings(pc.files, pc.platform, file, before, next.text, closed, () => wait(200));
        log.info("OBS's WebSocket server is switched on in its settings", { newFile: before === null, newPassword: next.newPassword !== null });
      }
    } catch (err) {
      log.warn("OBS's settings file was not changed", { error: err });
      const opened = !wasOpen || (await open(program));
      const why = err instanceof ObsFileError ? err.message : NOT_WRITTEN;
      return void end(opened ? why : `${why} OBS did not open again either, so open it yourself.`);
    }

    set("opening");
    // OBS now takes the password in its own settings, not one typed into ShowSteward before.
    if (obs!.state().connection?.passwordSource === "typed")
      await obs!.configure({ password: null }).catch((err: unknown) => log.warn("the OBS password typed before could not be forgotten", { error: err }));
    if (!(await open(program))) {
      if (wanted()) end(ON_NOT_OPEN);
      return;
    }
    const started = now();
    let retried = Number.NEGATIVE_INFINITY;
    while (wanted()) {
      const { status, problem } = obs!.state();
      if (status === "connected" || (status === "waiting" && problem && ANSWERED.has(problem.code))) return set("done");
      if (now() - started >= OPEN_LIMIT_MS) return void end(ON_NOT_CONNECTED);
      if (now() - retried >= RETRY_EVERY_MS) {
        retried = now();
        obs!.retryNow();
      }
      await wait(LOOK_EVERY_MS);
    }
  }

  // ------------------------------------------------------------ obs.restart

  let restarting = false;

  /** Why OBS must not be closed now, or null. Not knowing is a reason too. */
  function mustStayOpen(): string | null {
    const { status, readings } = obs!.state();
    if (deps.live()) return LIVE;
    if (status !== "connected") return `ShowSteward is not connected to OBS. ${BY_HAND}`;
    if (!readings) return NO_READINGS;
    return readings.streaming || readings.recording ? BUSY_OBS : null;
  }

  async function restart(): Promise<ObsRestartResult> {
    const pc = computer!;
    const no = (message: string): ObsRestartResult => ({ ok: false, message });
    const programs = await pc.programs();
    // None, with OBS connected, is one it can't see (a Mac's OBS under another name): opening "it" again would be a second OBS.
    const program = programs?.[0];
    if (!programs || !program) return no(`ShowSteward could not see which OBS is open, so it closed nothing. ${BY_HAND}`);
    if (programs.length > 1) return no("More than one OBS is open, so ShowSteward closed nothing. Close the one you stream with, then open it again.");
    // It may have gone live while the programs were read.
    const reason = mustStayOpen();
    if (reason !== null) return no(reason);
    const started = now();
    let answer = await pc.askToClose(program);
    log.info("asked OBS to close, to open it again", { answer });
    if (answer !== "asked") return no(NOT_CLOSED[answer]);
    let times = pc.platform === "win32" ? 1 : ASK_TIMES;
    while (!(await hasClosed(pc))) {
      // OBS is still open and went live meanwhile: it is not asked again. (Its connection may be gone, as it is closing.)
      const { readings } = obs!.state();
      if (deps.live() || readings?.streaming || readings?.recording) return no(WENT_LIVE_RESTART);
      const waited = now() - started;
      if (waited >= RESTART_CLOSE_MS) return no(NOT_CLOSED[answer]);
      if (times < ASK_TIMES && waited >= times * ASK_AGAIN_MS) {
        times++;
        // A projector may have been what closed. Anything else said now is OBS closing, or its own question.
        const said = await pc.askToClose(program);
        if (said === "no-window") answer = said;
        if (said !== "asked") times = ASK_TIMES;
      }
      await wait(LOOK_EVERY_MS);
    }
    lastInstall = null;
    if (!(await open(program))) return no("OBS has closed, but it did not open again. Open it yourself.");
    log.info("OBS was closed and opened again");
    return { ok: true, message: null };
  }

  const unsubscribe = obs?.subscribe((st) => {
    // Put right by hand, or OBS opened late: the failure is over.
    if (st.status === "connected" && current.stage === "failed") set("idle");
  });

  return {
    state: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    stop() {
      run++;
      unsubscribe?.();
      listeners.clear();
    },
    canRestart: () => canSwitch,
    handlers: {
      "obs.getInstall": () => getInstall(),
      "obs.restart": async () => {
        if (!canSwitch) throw new IpcMethodError("unavailable", `ShowSteward can't restart OBS here. ${BY_HAND}`);
        if (restarting || underWay()) throw new IpcMethodError("bad_request", "ShowSteward is already closing or opening OBS.");
        const reason = mustStayOpen();
        if (reason !== null) throw new IpcMethodError("bad_request", reason);
        restarting = true;
        try {
          return await restart();
        } finally {
          restarting = false;
        }
      },
      "obs.turnOnServer": () => {
        if (!canSwitch) throw new IpcMethodError("unavailable", "ShowSteward can't switch this on by itself here. Do it by hand in OBS.");
        if (underWay()) return current;
        if (restarting) throw new IpcMethodError("bad_request", "ShowSteward is already closing or opening OBS.");
        const { status, readings } = obs.state();
        if (deps.live()) throw new IpcMethodError("bad_request", LIVE);
        if (readings?.streaming || readings?.recording) throw new IpcMethodError("bad_request", BUSY_OBS);
        if (status === "off") throw new IpcMethodError("bad_request", "The OBS connection is switched off in ShowSteward. Switch it on first.");
        if (status === "connected") {
          set("done");
          return current;
        }
        const mine = ++run;
        asked = false;
        set("closing");
        void switchOn(() => mine === run).catch((err: unknown) => {
          log.warn("could not switch OBS's WebSocket server on", { error: err });
          if (mine === run) end(err instanceof ObsFileError ? err.message : "ShowSteward could not read OBS's settings file, so it changed nothing.");
        });
        return current;
      },
      "obs.cancelServerSwitch": () => {
        // Replacing the file takes a moment and is not left half done; OBS is opened again after it.
        if (current.stage === "changing") return current;
        const mayClose = asked && (current.stage === "closing" || current.stage === "waiting");
        run++;
        set("idle");
        if (mayClose) void watchLateClose(CLOSED_LATE);
        return current;
      },
      "obs.getServerSwitch": () => current,
    },
  };
}
