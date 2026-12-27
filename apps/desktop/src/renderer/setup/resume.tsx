/** Resume unfinished setup (mock-up W-18). What is done says what it is really set to, read now. */
import type { ReactElement, ReactNode } from "react";
import { SETUP_STEP_WORDS, type SetupState, type SetupStep } from "@showsteward/protocol";
import { Button, Chip, Icon, Progress } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { FactRow } from "./fact-row.js";
import { countedSteps, doneCount, minutesLeft, type SetupFact } from "./setup-facts.js";
import { SetupFrame } from "./setup-frame.js";
import { useSetupFacts } from "./use-setup-facts.js";

export interface ResumeProps {
  connection: ConnectionState | null;
  setup: SetupState;
  onContinue: () => void;
  onLater: () => void;
  onRestart: () => void;
}

export function Resume({ connection, setup, onContinue, onLater, onRestart }: ResumeProps): ReactElement {
  const bridge = useBridge();
  const facts = useSetupFacts(setup, connection, false);
  const done = doneCount(setup.steps);
  const steps = countedSteps(setup.leftOut);
  const total = steps.length;
  const next = setup.next;
  // Finish is the end, not a step (UX-050): it is listed only when it is next.
  const rest = steps.filter((s) => setup.steps[s] === "todo" && s !== next);
  const factOf = (step: SetupStep): SetupFact =>
    setup.steps[step] === "skipped" ? { state: "no", text: "Skipped" } : step === "finish" ? { state: "ok", text: "Done" } : facts.steps[step];
  const row = (step: SetupStep): ReactNode => {
    if (step === next)
      return (
        <div key={step} aria-current="step">
          <Icon name="right" className="setup-here" />
          <div className="grow">
            <b>{SETUP_STEP_WORDS[step]}</b>
            <div className="muted small">Next up</div>
          </div>
          <Chip tone="accent">You are here</Chip>
        </div>
      );
    return setup.steps[step] === "todo" ? null : <FactRow key={step} name={SETUP_STEP_WORDS[step]} fact={factOf(step)} />;
  };
  return (
    <SetupFrame
      step="none"
      cardClass="setup-resume"
      heading="Welcome back"
      lead={
        next === null || next === "finish"
          ? "You have been through every step. Everything you set up has been kept."
          : `Setup is ${done} of ${total} steps done. Everything you set up last time has been kept.`
      }
      left={<Button label="Start again" variant="ghost" onClick={onRestart} />}
      onSkip={onLater}
      skipLabel="Finish later"
      primary={<Button label={`Continue with ${SETUP_STEP_WORDS[next ?? "finish"]}`} variant="primary" onClick={onContinue} />}
    >
      <Progress value={done / total} label="Steps done" />
      <div className="card tick-list setup-list">
        {facts.imported && (
          <FactRow
            name="Brought across"
            fact={{ state: "ok", text: facts.imported }}
            action={
              <Button
                label="Review"
                size="sm"
                variant="ghost"
                aria-label="Review what was brought across"
                onClick={() => void bridge.windows.open("studio", "#import-export/last")}
              />
            }
          />
        )}
        {steps.map(row)}
        {next === "finish" && row("finish")}
        {/* The steps still to do after the next one; with none left, no row (Finish is not a step, UX-050). */}
        {next !== null && rest.length > 0 && (
          <div>
            <Icon name="min" className="no" />
            <div className="grow muted">{rest.map((s) => SETUP_STEP_WORDS[s]).join(" · ")}</div>
            <span className="small dim">{minutesLeft(setup.steps, setup.leftOut)}</span>
          </div>
        )}
      </div>
    </SetupFrame>
  );
}
