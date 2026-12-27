/**
 * Recording from rules (D-31, decision record 38).
 *
 * - RecordingQuestions: a rule that starts or stops OBS recording waits for this question in every
 *   open window. The first answer counts. Focus starts on "Not now", so a stray Enter while
 *   typing in chat never starts or stops a recording; Tab goes to Allow; Esc is Not now. No answer
 *   in 60 seconds means it is not done.
 * - What happened afterwards (the mock-up's "What Activity shows afterwards") is listed in the
 *   dashboard's Activity panel (D-19, activity-panel.tsx), with "Start recording" / "Stop
 *   recording" where a rule's request was not done.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { ObsRecordingQuestion } from "@showsteward/protocol";
import { Button, Dialog, Icon, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { answerToast, questionAsks, questionWait, questionWhat, questionWhy } from "./obs-recording-format.js";

export function RecordingQuestions(): ReactElement | null {
  const state = useTopic("obs.recording");
  const first = state?.questions[0] ?? null;
  if (!first) return null;
  return <Question key={first.id} question={first} more={(state?.questions.length ?? 1) - 1} />;
}

function Question({ question, more }: { question: ObsRecordingQuestion; more: number }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const notNow = useRef<HTMLButtonElement>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    notNow.current?.focus();
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  const answer = (allow: boolean): void => {
    void bridge.request("obs.answerRecording", { question: question.id, allow }).then(
      (done) => {
        if (done.ok) toaster.show({ kind: "done", title: answerToast(question, allow) });
      },
      (err: unknown) => toaster.show({ kind: "problem", title: "Could not answer", text: err instanceof Error ? err.message : "Try again." }),
    );
  };

  return (
    <Dialog
      ref={dialog}
      question
      className="dialog ai-question rec-question"
      labelledBy={`${ids}-title`}
      describedBy={`${ids}-asks ${ids}-why`}
      onClose={(value) => answer(value === "allow")}
    >
      <div className="row">
        <Icon name="disc" className="rec-ico" />
        <h2 id={`${ids}-title`}>{questionWhat(question)}</h2>
      </div>
      {/* UX-112: the heading is the whole question; whose question it is comes under it. */}
      <p className="rec-asks" id={`${ids}-asks`}>
        {questionAsks(question)}
      </p>
      <p id={`${ids}-why`}>{questionWhy(question)}</p>
      <p className="small dim" aria-live="off">
        {questionWait(question, more, now)}
      </p>
      <div className="row end">
        <Button ref={notNow} label="Not now" variant="ghost" onClick={() => dialog.current?.close("no")} />
        <Button label="Allow" variant="primary" onClick={() => dialog.current?.close("allow")} />
      </div>
    </Dialog>
  );
}
