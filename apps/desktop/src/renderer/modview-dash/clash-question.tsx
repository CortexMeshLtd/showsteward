/**
 * D-51's question (decision record 64): a change a mod prepared while ShowSteward was closed meets one of yours. Asked
 * once in each start, after the start-up checks and never in the middle of going live; Not now leaves it in Activity with Choose
 * (`chooseClash`), until the Core's `until`. Keep yours, Use theirs and Not now are `modView.answerClash`; the mod sees
 * which on their page.
 *
 * Drawn in every window that can ask (lesson 117): the dashboard (full and compact) and the Studio. An answer in one
 * window closes it in the others, as the Core's state then has it answered.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { ModClash, ModViewClashParams } from "@showsteward/protocol";
import { autofocus, Dialog, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { useConnection } from "../connections/use-connection.js";
import { useNow } from "../connections/use-now.js";
import { clashToAsk, clashWords } from "./dash-format.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";

// ---------- Choose, from Activity ----------

const choosers = new Set<(id: string) => void>();

/** Activity's Choose: asks this clash again, in the windows that draw the question. */
export function chooseClash(id: string): void {
  for (const choose of choosers) choose(id);
}

/**
 * The clash question for this window. `holdBack` while the window is still starting up (its start-up checks, the
 * set-up wizard, or opening): the question waits until they are done.
 */
export function ClashQuestions({ holdBack = false }: { holdBack?: boolean }): ReactElement | null {
  const connection = useConnection();
  const state = useTopic("modView.state");
  const shows = useTopic("shows.state");
  const now = useNow(60_000);
  /** Chosen from Activity: asked again, whether or not it was asked before. */
  const [chosen, setChosen] = useState<string | null>(null);
  /** Answered here: not shown again while the Core's state still has it. */
  const [answered, setAnswered] = useState<readonly string[]>([]);
  useEffect(() => {
    const choose = (id: string): void => {
      // "Not now" was an answer here too, and this asks again.
      setAnswered((a) => a.filter((one) => one !== id));
      setChosen(id);
    };
    choosers.add(choose);
    return () => void choosers.delete(choose);
  }, []);
  if (connection !== "connected" || !state) return null;
  const open = (c: ModClash): boolean => !answered.includes(c.id) && c.until > now;
  const picked = chosen === null ? null : (state.clashes.find((c) => c.id === chosen && open(c)) ?? null);
  // Never in the middle of going live, nor over the show's own question.
  const goingLive = shows?.starting === true || shows?.goingLive === true || shows?.asking != null;
  const first = holdBack || goingLive ? null : clashToAsk({ ...state, clashes: state.clashes.filter(open) }, now);
  const clash = picked ?? first;
  if (clash === null) return null;
  return (
    <ClashQuestion
      key={clash.id}
      clash={clash}
      now={now}
      onAnswered={() => {
        setAnswered((a) => [...a, clash.id]);
        if (chosen === clash.id) setChosen(null);
      }}
    />
  );
}

function ClashQuestion({ clash, now, onAnswered }: { clash: ModClash; now: number; onAnswered: () => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const words = clashWords(clash, now);
  const answer = (value: string): void => {
    const picked: ModViewClashParams["answer"] = value === "keep" ? "keep" : value === "theirs" ? "theirs" : "later";
    onAnswered();
    bridge.request("modView.answerClash", { clashId: clash.id, answer: picked }).then(
      (result) => {
        if (!result.ok) toaster.show({ kind: "problem", title: "Your answer didn't get through", text: result.message ?? NO_ANSWER });
      },
      () => toaster.show({ kind: "problem", title: "Your answer didn't get through", text: NO_ANSWER }),
    );
  };
  return (
    <Dialog ref={dialog} question size="wide" className="dialog mvd-clash" labelledBy={`${ids}-title`} describedBy={`${ids}-body`} onClose={answer}>
      <h2 id={`${ids}-title`}>{words.title}</h2>
      <p id={`${ids}-body`}>
        {words.before}
        <b className="mvd-clash-what">{words.what}</b>
        {words.after}
      </p>
      <div className="mvd-both">
        <div>
          <b>{words.yours.head}</b>
          <span className="small dim">{words.yours.when}</span>
          <span>{words.yours.words}</span>
        </div>
        <div>
          <b>{words.theirs.head}</b>
          <span className="small dim">{words.theirs.when}</span>
          <span>{words.theirs.words}</span>
        </div>
      </div>
      <div className="row end wrap">
        <button type="button" className="btn ghost" onClick={() => dialog.current?.close("later")}>
          Not now
        </button>
        <button type="button" className="btn" onClick={() => dialog.current?.close("theirs")}>
          {words.use}
        </button>
        <button type="button" className="btn primary" ref={autofocus} onClick={() => dialog.current?.close("keep")}>
          Keep yours
        </button>
      </div>
      <span className="small dim">{words.footer}</span>
    </Dialog>
  );
}
