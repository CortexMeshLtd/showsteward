/**
 * X-13 (UX-098): the dialog a second copy of ShowSteward shows when the copy that is running does not
 * answer (mock-up docs/v2/mockups/states.html#X-13). The window process (window/second-copy-window.ts)
 * drives it as web-player/sound-host.ts drives its page: it calls `secondCopy.show(state)` with what
 * to show, and `secondCopy.next()` for the next button pressed. The page has no bridge.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { Banner, Button, Icon } from "@showsteward/ui";
import { SECOND_COPY_PAGE_GLOBAL, type SecondCopyChoice, type SecondCopyPageState } from "../window/second-copy.js";

const choices: SecondCopyChoice[] = [];
let waiting: ((choice: SecondCopyChoice) => void) | null = null;
function choose(choice: SecondCopyChoice): void {
  if (!waiting) return void choices.push(choice);
  const done = waiting;
  waiting = null;
  done(choice);
}

let setShown: ((state: SecondCopyPageState) => void) | null = null;
/** The latest state shown: the page may be told before React has drawn it, or between its first draw and its effect. */
let latest: SecondCopyPageState | null = null;

(globalThis as Record<string, unknown>)[SECOND_COPY_PAGE_GLOBAL] = {
  show(state: SecondCopyPageState): void {
    const root = document.documentElement;
    root.dataset.theme = state.theme;
    if (state.accent === "pink") delete root.dataset.accent;
    else root.dataset.accent = state.accent;
    latest = state;
    setShown?.(state);
  },
  next(): Promise<SecondCopyChoice> {
    const now = choices.shift();
    if (now) return Promise.resolve(now);
    return new Promise((resolve) => (waiting = resolve));
  },
};

function SecondCopy(): ReactElement | null {
  const [state, setState] = useState<SecondCopyPageState | null>(latest);
  const front = useRef<HTMLButtonElement>(null);
  const restart = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setShown = setState;
    if (latest) setState(latest);
    return () => void (setShown = null);
  }, []);
  const view = state?.view ?? "waiting";
  const open = view === "stuck" || view === "ending" || view === "cannot-end";
  useEffect(() => {
    if (view === "running") front.current?.focus();
    // A second try went unanswered: what to do now is the restart.
    if (view === "stuck" && state?.triedAgain) restart.current?.focus();
  }, [view, state?.triedAgain]);
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key === "Escape") choose("close");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  if (!state || view === "waiting") return null;
  return (
    <>
      <header className="titlebar">
        <span className="brand">ShowSteward</span>
        <span className="title">Starting up</span>
      </header>
      <main className="x13-body" role="alertdialog" aria-labelledby="x13-title" aria-describedby="x13-text">
        <div className="x13-head">
          <Icon name="copy" size="lg" />
          <h1 id="x13-title">ShowSteward is already running</h1>
        </div>
        <p id="x13-text">
          It is open in the background, possibly in the system tray next to the clock. Only one copy can run at a time, so that alerts don't play twice.
        </p>
        <div className="x13-actions">
          <Button variant="ghost" label="Close this" onClick={() => choose("close")} />
          <Button ref={front} variant="primary" label="Bring it to the front" busy={view === "trying"} onClick={() => choose("front")} />
        </div>
        {view === "trying" && (
          <p className="x13-note" role="status">
            Asking it to come to the front…
          </p>
        )}
        <p className="x13-note">
          In practice this happens by itself: opening ShowSteward a second time simply shows the window you already have. This dialog appears only if that
          fails.
        </p>
        <div>
          <Button
            variant="ghost"
            size="sm"
            label="It isn't responding"
            aria-expanded={open}
            aria-controls="x13-stuck"
            onClick={() => !open && choose("not-responding")}
          />
        </div>
        <div id="x13-stuck" hidden={!open}>
          {open && (
            <>
              {state.triedAgain && view === "stuck" && <p className="x13-said">It didn't come to the front: it isn't responding.</p>}
              <Banner
                tone="neutral"
                icon="power"
                title={view === "cannot-end" ? "ShowSteward could not close it" : "Close the stuck copy and start again"}
                text={
                  view === "cannot-end" ? "Close ShowSteward in Task Manager, then open it again." : "Your settings are saved as you go, so nothing is lost."
                }
                actions={
                  view === "cannot-end" ? undefined : (
                    <Button ref={restart} size="sm" label="Restart ShowSteward" busy={view === "ending"} onClick={() => choose("restart")} />
                  )
                }
              />
            </>
          )}
        </div>
      </main>
    </>
  );
}

if (navigator.userAgent.includes("Macintosh")) document.documentElement.dataset.platform = "mac";
const root = document.getElementById("app");
if (!root) throw new Error("missing #app");
createRoot(root).render(<SecondCopy />);
