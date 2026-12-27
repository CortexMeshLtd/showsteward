/**
 * Before ShowSteward restarts for an update or quits from the tray, each open window settles its unsaved
 * work (renderer/shell/leave-guard.tsx): saved, given up, or kept, and then nothing is stopped. One window
 * at a time, so there is one question on the screen. A page that is gone or stuck has nothing to say.
 */
import type { SettleAnswer } from "../bridge/api.js";

export interface SettlePage {
  ask: (id: number) => void;
  /** Its page went: closed, crashed or loaded anew. Returns an unsubscribe function. */
  onGone: (run: () => void) => () => void;
  /** Brings the window forward, for its question. */
  show: () => void;
}

/** A page that has not said it is there by now is stuck. It may take as long as it likes after that. */
export const HERE_MS = 2_000;

export function createSettler(pages: () => SettlePage[]): { settle: () => Promise<boolean>; answer: (id: number, answer: SettleAnswer) => void } {
  let lastId = 0;
  let waiting: { id: number; hear: (answer: SettleAnswer) => void } | null = null;
  let running: Promise<boolean> | null = null;

  const settlePage = (page: SettlePage): Promise<boolean> =>
    new Promise((resolve) => {
      const id = ++lastId;
      const done = (ok: boolean): void => {
        clearTimeout(timer);
        stop();
        waiting = null;
        resolve(ok);
      };
      const stop = page.onGone(() => done(true));
      const timer = setTimeout(() => done(true), HERE_MS);
      waiting = {
        id,
        hear: (answer) => {
          clearTimeout(timer);
          if (answer === "asking") page.show();
          else if (answer !== "here") done(answer === "settled");
        },
      };
      page.ask(id);
    });
  const settleAll = async (): Promise<boolean> => {
    for (const page of pages()) if (!(await settlePage(page))) return false;
    return true;
  };

  return {
    /** True once every window's work is saved or given up; false when somebody keeps editing. */
    settle: () => (running ??= settleAll().finally(() => (running = null))),
    answer(id, answer) {
      if (waiting?.id === id) waiting.hear(answer);
    },
  };
}
