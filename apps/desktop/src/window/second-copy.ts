/**
 * X-13, a second copy (UX-098). Opening ShowSteward while it runs hands over to the copy that is
 * running (Electron's single-instance lock), which shows its window. That copy also answers on a
 * local channel of its own (second-copy-link.ts), so the new copy can tell it heard. If no answer
 * comes within ANSWER_MS, the new copy shows the X-13 dialog: "ShowSteward is already running" with
 * Bring it to the front, which asks once more; if that goes unanswered too, "It isn't responding"
 * with Restart ShowSteward, which ends the stuck window process and starts the window again. The
 * Core is a process of its own and keeps running; the new window connects to it.
 *
 * Pure, so it is tested alone: what the dialog shows, and what the new copy does next.
 */

/** How long the copy that is running has to answer before the dialog shows. */
export const ANSWER_MS = 3_000;

/**
 * waiting: no dialog yet (the first ask). running: "ShowSteward is already running". trying: Bring
 * it to the front was pressed and the answer is awaited. stuck: "It isn't responding" is open, with
 * Restart ShowSteward. ending: the stuck copy is being ended. cannot-end: it could not be ended.
 */
export type SecondCopyView = "waiting" | "running" | "trying" | "stuck" | "ending" | "cannot-end";

export interface SecondCopyState {
  view: SecondCopyView;
  /** A second try went unanswered (the banner says so). */
  triedAgain: boolean;
}

export type SecondCopyEvent =
  /** The copy that is running answered (now, or late): it has its window, so this copy goes. */
  | { kind: "answered" }
  /** ANSWER_MS passed with no answer to the latest ask. */
  | { kind: "no-answer" }
  /** Bring it to the front. */
  | { kind: "front" }
  /** The dialog's "It isn't responding". */
  | { kind: "not-responding" }
  /** Restart ShowSteward. */
  | { kind: "restart" }
  /** The stuck copy has ended. */
  | { kind: "ended" }
  /** The stuck copy could not be ended (not found, or not allowed). */
  | { kind: "not-ended" }
  /** Close this, or the dialog's window closed. */
  | { kind: "close" };

/** show: make or update the dialog. ask: ask the running copy again. end-first: end the stuck copy. restart: start the window program again. exit: this copy goes. */
export type SecondCopyEffect = "show" | "ask" | "end-first" | "restart" | "exit";

export const SECOND_COPY_START: SecondCopyState = { view: "waiting", triedAgain: false };

export function secondCopyStep(state: SecondCopyState, event: SecondCopyEvent): { state: SecondCopyState; effects: SecondCopyEffect[] } {
  const to = (view: SecondCopyView, effects: SecondCopyEffect[], triedAgain = state.triedAgain): { state: SecondCopyState; effects: SecondCopyEffect[] } => ({
    state: { view, triedAgain },
    effects,
  });
  const same = { state, effects: [] as SecondCopyEffect[] };
  switch (event.kind) {
    case "close":
      // While the stuck copy is being ended, the restart finishes first (a second at most).
      return state.view === "ending" ? same : to(state.view, ["exit"]);
    case "answered":
      // Once the stuck copy is being ended, a late answer changes nothing: the restart goes ahead.
      return state.view === "ending" ? same : to(state.view, ["exit"]);
    case "no-answer":
      if (state.view === "waiting") return to("running", ["show"]);
      if (state.view === "trying") return to("stuck", ["show"], true);
      return same;
    case "front":
      return state.view === "running" || state.view === "stuck" || state.view === "cannot-end" ? to("trying", ["show", "ask"]) : same;
    case "not-responding":
      return state.view === "running" ? to("stuck", ["show"]) : same;
    case "restart":
      return state.view === "stuck" ? to("ending", ["show", "end-first"]) : same;
    case "ended":
      return state.view === "ending" ? to("ending", ["restart", "exit"]) : same;
    case "not-ended":
      return state.view === "ending" ? to("cannot-end", ["show"]) : same;
  }
}

/** What the dialog's page (src/renderer/second-copy.tsx) is told; the window process calls `secondCopy.show(...)` on it. */
export interface SecondCopyPageState extends SecondCopyState {
  /** S-19's theme and accent colour, read from the saved settings ("dark", "pink" when not known). */
  theme: "dark" | "light";
  accent: string;
}

/** What the page hands back, one at a time, from `secondCopy.next()`. */
export type SecondCopyChoice = "front" | "not-responding" | "restart" | "close";
export const SECOND_COPY_CHOICES: readonly SecondCopyChoice[] = ["front", "not-responding", "restart", "close"];

/** The page's global the window process calls (as web-player/sound-host.ts does): no preload, no channel. */
export const SECOND_COPY_PAGE_GLOBAL = "secondCopy";

/** The local channel the copy that is running answers on: beside the Core's own (ipcEndpoint), one per data folder. */
export function windowEndpoint(coreEndpoint: string): string {
  return coreEndpoint.endsWith(".sock") ? `${coreEndpoint.slice(0, -".sock".length)}-window.sock` : `${coreEndpoint}-window`;
}

/** What the copy that is running writes at start (window.json): its process, and the channel it answers on. */
export interface WindowHint {
  pid: number;
  endpoint: string;
}

/** The process to end for "Restart ShowSteward": the hint's, if it is for this channel and is not this process. */
export function stuckProcess(hint: unknown, endpoint: string, self: number): number | null {
  if (typeof hint !== "object" || hint === null) return null;
  const { pid, endpoint: theirs } = hint as Partial<WindowHint>;
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0 || pid === self) return null;
  return theirs === endpoint ? pid : null;
}

/**
 * The arguments to start the window program again with: this copy's own, less the ones Chromium or a
 * debugger added (they belong to this process, not to ShowSteward).
 */
export function restartArgs(argv: readonly string[]): string[] {
  return argv.slice(1).filter((arg) => !/^--(inspect|remote-debugging-port|original-process-start-time)(=|$)/.test(arg));
}
