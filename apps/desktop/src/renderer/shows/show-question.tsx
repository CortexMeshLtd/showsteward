/**
 * The running order's questions (D-43). The Core asks; every open window shows the question, over
 * whatever is in it, and an answer in one closes it in the others. With none open the Core opens the
 * dashboard.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { preshowVerdict, type ShowQuestion, type ShowsResult } from "@showsteward/protocol";
import { autofocus, Dialog, Icon } from "@showsteward/ui";
import type { ConnectionState, WindowTarget } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { useConnection } from "../connections/use-connection.js";
import { PreshowProblems } from "../preshow/preshow-card.js";
import { questionWords } from "./shows-format.js";
import { useAskShows, type AskShows } from "./use-shows.js";

export function ShowQuestions({ target }: { target: WindowTarget }): ReactElement | null {
  const bridge = useBridge();
  const ask = useAskShows();
  const connection = useConnection();
  const asking = useTopic("shows.state")?.asking ?? null;
  /** The question whose answer wasn't taken, and how often: it opens again. */
  const [again, setAgain] = useState({ id: "", times: 0 });
  const id = connection === "connected" ? (asking?.id ?? null) : null;
  useEffect(() => {
    // Asked by a hotkey or a deck: the window may be behind a game, or minimised.
    if (id === null || document.hasFocus()) return;
    // One window comes to the front: the dashboard when it is open.
    if (target === "dashboard") return void bridge.windows.open("dashboard");
    void bridge.request("app.getStatus", {}).then(
      ({ windowsOpen }) => {
        if (!windowsOpen.dashboard) void bridge.windows.open(target);
      },
      () => undefined,
    );
  }, [bridge, id, target]);
  if (id === null || !asking) return null;
  const times = again.id === id ? again.times : 0;
  return <Question key={`${id}-${times}`} question={asking} connection={connection} ask={ask} onNotTaken={() => setAgain({ id, times: times + 1 })} />;
}

interface QuestionProps {
  question: ShowQuestion;
  connection: ConnectionState | null;
  ask: AskShows;
  onNotTaken: () => void;
}

function Question({ question, connection, ask, onNotTaken }: QuestionProps): ReactElement {
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const check = useTopic("preshow.state")?.check ?? null;
  const words = questionWords(question);
  const problem = ("problem" in question && question.problem) || null;
  // Everything it found was put right from here.
  const ready = question.kind === "not-ready" && check?.phase === "done" && preshowVerdict(check) === "ready";
  const failed = (refused: Extract<ShowsResult, { ok: false }> | null): string | null => {
    if (refused === null) return "Your answer didn't get through";
    // It was tried, and the question that came back says why it didn't work.
    if (refused.state.asking !== null && refused.state.asking.id !== question.id) return null;
    return question.kind === "not-ready" || question.kind === "go-live" ? "The show didn't start" : "The show didn't end";
  };
  const answer = (value: string): void =>
    void ask("shows.answer", { id: question.id, answer: value === "yes" || value === "show-only" ? value : "no" }, failed).then((result) => {
      if (!result) onNotTaken();
    });
  return (
    <Dialog
      ref={dialog}
      question
      className={question.kind === "not-ready" ? "dialog ro-question wide" : "dialog ro-question"}
      labelledBy={`${ids}-title`}
      describedBy={words.body === null ? undefined : `${ids}-body`}
      onClose={answer}
    >
      <h2 id={`${ids}-title`}>{ready ? "You are ready" : words.title}</h2>
      {words.body !== null && <p id={`${ids}-body`}>{words.body}</p>}
      {problem !== null && (
        <p className="small ro-failed" role="alert">
          <Icon name="alert" size="sm" /> {problem}
        </p>
      )}
      {question.kind === "not-ready" && (
        <div className="panel">
          <PreshowProblems connection={connection} />
        </div>
      )}
      <div className="row end wrap">
        <button type="button" className="btn ghost" ref={autofocus} onClick={() => dialog.current?.close("no")}>
          {words.no}
        </button>
        {words.only && (
          <button type="button" className="btn" onClick={() => dialog.current?.close("show-only")}>
            {words.only}
          </button>
        )}
        <button type="button" className={words.danger ? "btn danger" : "btn primary"} onClick={() => dialog.current?.close("yes")}>
          {ready ? "Start show" : words.yes}
        </button>
      </div>
    </Dialog>
  );
}
