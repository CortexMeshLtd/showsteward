/** What W-08, W-09 and W-10 share: saving on Continue with W-17 when it fails, and the line for when the Core is away. */
import { useEffect, useRef, useState, type ReactElement } from "react";
import { keptIn, type SetupStep } from "@showsteward/protocol";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { SetupProblem } from "./setup-problem.js";

/** What an import from V1 made, while it can still be taken out (UX-053, UX-054); null when there was none. */
export interface ImportMade {
  /** "From V1". */
  chip: string;
  theme: { id: string; name: string } | null;
  /** The scenes V1's layouts were placed in (W-06). */
  scenes: string[];
}

/** What the last import made, read once when the Core is there: W-08 lists its theme first. */
export function useImportMade(connection: ConnectionState | null): ImportMade | null {
  const bridge = useBridge();
  const [made, setMade] = useState<ImportMade | null>(null);
  useEffect(() => {
    if (connection !== "connected") return;
    let live = true;
    bridge.request("settingsImport.last", {}).then(
      ({ last }) => {
        const v1 = last?.canUndo && last.source === "v1" ? last.v1 : null;
        if (live) setMade(v1 ? { chip: "From V1", theme: v1.theme, scenes: v1.layouts.flatMap((l) => l.scenes) } : null);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge, connection]);
  return made;
}

export interface StepProblem {
  heading: string;
  text: string;
  details: string[];
}

/** W-17's words for a Continue that did not work: what was tried, when, and what came back. */
export function stepProblem(heading: string, tried: string, err: unknown, now = new Date()): StepProblem {
  const code = typeof err === "object" && err !== null && "code" in err ? `${String(err.code)}: ` : "";
  const came = err instanceof Error ? err.message : String(err);
  const text = failureText(err, "change");
  const said = keptIn(text) ?? { title: heading, text };
  return { heading: said.title, text: said.text, details: [`Tried: ${tried}`, `At: ${now.toLocaleString("en-GB")}`, `Answer: ${code}${came}`] };
}

export interface StepSave {
  busy: boolean;
  problem: StepProblem | null;
  setProblem: (problem: StepProblem | null) => void;
  /** Runs one save at a time. `save` moves on by itself (null), or gives back why it could not. */
  run: (save: () => Promise<StepProblem | null>) => Promise<void>;
}

export function useStepSave(): StepSave {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<StepProblem | null>(null);
  const run = async (save: () => Promise<StepProblem | null>): Promise<void> => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      setProblem(await save());
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, problem, setProblem, run };
}

/** W-17 for a step here. Back goes to the page as it was left, with what was picked or typed. */
export function StepFailed({
  step,
  problem,
  onRetry,
  onSkip,
  onBack,
}: {
  step: SetupStep;
  problem: StepProblem;
  onRetry: () => void;
  onSkip: () => Promise<void>;
  onBack: () => void;
}): ReactElement {
  return (
    <SetupProblem
      step={step}
      heading={problem.heading}
      text={problem.text}
      details={problem.details}
      onRetry={onRetry}
      onSkip={() => void onSkip()}
      onBack={onBack}
    />
  );
}

/** Under the page while the Core is away. Always there, so the change is read out. */
export function AwayNote({ connection }: { connection: ConnectionState | null }): ReactElement {
  return (
    <p className="small setup-away" role="status">
      {connection !== null && connection !== "connected" ? "Waiting for ShowSteward's background service. What you picked is kept." : ""}
    </p>
  );
}
