/**
 * "Ask me first" (S-26, decision record 19): when an AI assistant asks for something costly or hard
 * to undo, the Core holds the call and every open window shows this question. The first answer
 * counts; the question goes from every window as soon as it is answered or runs out of time (no
 * answer is "Not now"). Esc and "Not now" both say no, and focus starts on "Not now".
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { AssistantApproval } from "@showsteward/protocol";
import { Button, Dialog, Icon, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { waitLine } from "./assistants-format.js";

export function AssistantQuestions(): ReactElement | null {
  const state = useTopic("assistants.state");
  const first = state?.approvals[0] ?? null;
  if (!first) return null;
  return <Question key={first.id} approval={first} more={(state?.approvals.length ?? 1) - 1} />;
}

function Question({ approval, more }: { approval: AssistantApproval; more: number }): ReactElement {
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
    void bridge.request("assistants.answer", { approval: approval.id, allow }).then(
      (done) => {
        if (done.ok) toaster.show(allow ? { kind: "done", title: `Allowed: ${approval.title}` } : { kind: "done", title: "Not done", text: approval.title });
        // Too late: it ran out of time, or another window answered. "Not now" changes nothing either way.
        else if (allow) toaster.show({ kind: "problem", title: "That came too late", text: done.message });
      },
      (err: unknown) => toaster.show({ kind: "problem", title: "Could not answer", text: err instanceof Error ? err.message : "Try again." }),
    );
  };

  return (
    <Dialog
      ref={dialog}
      question
      className="dialog ai-question"
      labelledBy={`${ids}-title`}
      describedBy={`${ids}-why`}
      onClose={(value) => answer(value === "allow")}
    >
      <div className="row">
        <Icon name="sparkle" />
        <h2 id={`${ids}-title`}>{approval.assistantName} asks to</h2>
      </div>
      <p className="ai-question-what">{approval.title}</p>
      <p id={`${ids}-why`} className="muted">
        {approval.why} Nothing happens unless you allow it.
      </p>
      <p className="small dim" aria-live="off">
        {waitLine(approval.expiresAt, now)}
        {more > 0 ? ` ${more} more ${more === 1 ? "question waits" : "questions wait"} after this one.` : ""}
      </p>
      <div className="row end">
        <Button ref={notNow} label="Not now" variant="ghost" onClick={() => dialog.current?.close("no")} />
        <Button label="Allow" variant="primary" onClick={() => dialog.current?.close("allow")} />
      </div>
    </Dialog>
  );
}
