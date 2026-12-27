/**
 * Setup problem (mock-up W-17): one shape for any step that fails. What happened, try again, or skip and
 * carry on; the details are for whoever helps, so they never hold a key, a link or a token.
 */
import { useId, useState, type ReactElement } from "react";
import { Button, Icon, useToaster } from "@showsteward/ui";
import { SETUP_STEP_WORDS, type SetupStep } from "@showsteward/protocol";
import { copyText } from "../app-pages/app-pages-data.js";
import { SetupFrame } from "./setup-frame.js";

export interface SetupProblemProps {
  step: SetupStep;
  /** "Setup · Connect Twitch". */
  title?: string;
  /** "We could not reach Twitch". */
  heading: string;
  text: string;
  /** Lines for whoever helps: what was tried, when, and what came back. */
  details?: readonly string[];
  /** Trying again now. */
  retrying?: boolean;
  onRetry: () => void;
  onSkip: () => void;
  onBack: () => void;
}

const HELP_PAGE = "https://showsteward.com/guides/";

export function SetupProblem({ step, title, heading, text, details, retrying, onRetry, onSkip, onBack }: SetupProblemProps): ReactElement {
  const [open, setOpen] = useState(false);
  const toaster = useToaster();
  const id = useId();
  return (
    <SetupFrame
      step={step}
      title={title ?? `Setup · ${SETUP_STEP_WORDS[step]}`}
      cardClass="setup-problem"
      heading={
        <>
          <Icon name="alert" size="xl" />
          {heading}
        </>
      }
      lead={text}
      onBack={onBack}
    >
      <div className="row">
        <Button label="Try again" icon="refresh" variant="primary" size="lg" busy={retrying} onClick={onRetry} />
        <Button label="Skip this step" size="lg" onClick={onSkip} />
      </div>
      <p className="small muted">
        Nothing you have already set up is lost. A skipped step can be finished later from{" "}
        {step === "family" ? "Studio → Stream → Chat filters" : "Studio → Connections"}.
      </p>
      <p className="small">
        {details && details.length > 0 && (
          <>
            <button type="button" className="linklike" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
              {open ? "Hide details" : "Show details"}
            </button>{" "}
            ·{" "}
          </>
        )}
        <a href={HELP_PAGE} target="_blank" rel="noreferrer">
          Get help
        </a>
      </p>
      {details && open && (
        <div className="card setup-problem-details" id={id}>
          <div className="mono small muted">
            {details.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
          <div className="row end">
            <Button
              label="Copy details"
              icon="copy"
              size="sm"
              onClick={() =>
                void copyText([heading, ...details].join("\n")).then((copied) =>
                  toaster.show(copied ? { kind: "done", title: "Details copied" } : { kind: "problem", title: "The details could not be copied" }),
                )
              }
            />
          </div>
        </div>
      )}
    </SetupFrame>
  );
}
