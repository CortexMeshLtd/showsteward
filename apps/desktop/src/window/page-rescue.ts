/**
 * A window whose page has gone (it crashed, or ran out of memory) shows nothing, and Electron opens no page again by
 * itself (REL-12, REL-22). The page is opened again at once, a few times; when it keeps going, the streamer is asked, so
 * no window is ever left empty without a word. A page that only hangs is never ended without asking: it may hold work
 * that isn't saved, and it may come back.
 */

/** A page said to hang has this long to answer before anybody is told. */
export const ANSWER_MS = 5_000;

/** A page is opened again by itself at most this often. */
export const RESCUES = 3;
export const RESCUES_MS = 10 * 60_000;

export interface PageRescueDeps {
  /** The window has closed, or ShowSteward is closing: nothing is done any more. */
  gone(): boolean;
  reload(): void;
  /** Resolves once the page has answered a question of ours. One that hangs never does. */
  answered(): Promise<unknown>;
  /** For the log and Diagnostics, in words. */
  report(what: string): void;
  /** The page keeps stopping, or hangs. True: open it again. `signal` ends the question when the page answers by itself. */
  ask(about: "stopped" | "hangs", signal: AbortSignal): Promise<boolean>;
  /** At least this long between two pages opened again by themselves. Default: at once. */
  gapMs?: number;
}

export interface PageRescue {
  /** The page's program has gone, with Electron's reason. */
  stopped(reason: string): void;
  /** The page doesn't answer. */
  hangs(): void;
  /** It answers again. */
  answers(): void;
  /** The window has closed. */
  end(): void;
}

export function createPageRescue(deps: PageRescueDeps): PageRescue {
  const rescued: number[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let question: AbortController | null = null;
  /** Set while a page said to hang is asked whether it is there. */
  let asking: ReturnType<typeof setTimeout> | undefined;
  const stopAsking = (): void => {
    clearTimeout(asking);
    asking = undefined;
  };

  const reload = (): void => {
    if (deps.gone()) return;
    rescued.push(Date.now());
    deps.reload();
  };

  const ask = async (about: "stopped" | "hangs"): Promise<void> => {
    if (question) {
      // One question at a time; that it has stopped is said over that it hangs.
      if (about === "hangs") return;
      question.abort();
    }
    const mine = (question = new AbortController());
    const again = await deps.ask(about, mine.signal).catch(() => false);
    if (question !== mine) return;
    question = null;
    if (!again || mine.signal.aborted || deps.gone()) return;
    // Asked for: it counts from the start again.
    rescued.length = 0;
    deps.reload();
  };

  return {
    stopped(reason) {
      if (reason === "clean-exit" || deps.gone()) return;
      const now = Date.now();
      while (rescued.length > 0 && rescued[0]! <= now - RESCUES_MS) rescued.shift();
      const again = rescued.length < RESCUES;
      deps.report(again ? `stopped (${reason}), and was opened again` : `keeps stopping (${reason})`);
      clearTimeout(timer);
      stopAsking();
      if (!again) return void ask("stopped");
      question?.abort();
      question = null;
      const last = rescued.at(-1);
      // Never from inside the event: the page that went is still being cleared away.
      timer = setTimeout(reload, last === undefined ? 0 : Math.max(0, last + (deps.gapMs ?? 0) - now));
    },
    hangs() {
      if (deps.gone() || asking !== undefined) return;
      // Electron says so too of a page that only holds its window open, to ask about work that isn't saved.
      asking = setTimeout(() => {
        asking = undefined;
        if (deps.gone()) return;
        deps.report("stopped answering");
        void ask("hangs");
      }, ANSWER_MS);
      const mine = asking;
      deps.answered().then(
        () => void (asking === mine && stopAsking()),
        () => undefined, // It couldn't be asked: that is no answer.
      );
    },
    answers() {
      stopAsking();
      question?.abort();
      question = null;
    },
    end() {
      clearTimeout(timer);
      stopAsking();
      question?.abort();
      question = null;
    },
  };
}

/** What the question says. `page`: "The dashboard", "The Studio", "The mod view for Alex". */
export function pageRescueWords(page: string, about: "stopped" | "hangs"): { message: string; detail: string; again: string; leave: string } {
  return about === "stopped"
    ? {
        message: `${page} keeps closing unexpectedly`,
        detail: "ShowSteward opened it again a few times. Your alerts, overlays and commands carry on without it.",
        again: "Open it again",
        leave: "Leave it",
      }
    : {
        message: `${page} isn't answering`,
        detail:
          "You can wait for it, or open it again. Anything in it that you haven't saved would be lost. Your alerts, overlays and commands carry on either way.",
        again: "Open it again",
        leave: "Wait",
      };
}
