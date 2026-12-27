/**
 * The button for the overlay in the scene on air (decision record 61), on D-18's warning, D-30's
 * "Not on stream" and the OBS panel (D-17). Its layout's source taken out: "Put it back", which opens
 * X-20's own dialog (Put it back, or Leave it without one). No layout: X-20's "Give it a layout" menu.
 * Both are X-20's (states/layout-overlay.tsx), so each changes only that one scene and says what the
 * Core answered; the warning goes when the layouts' state says the scene has its overlay.
 *
 * The dialog is held by the screen, not the button: once Put it back works the warning and its button
 * go, and the dialog must not go with them before it has closed itself.
 */
import { useState, type ReactElement } from "react";
import { Button } from "@showsteward/ui";
import type { LayoutsData } from "../overlays/overlay-frame.js";
import { GiveLayoutMenu, LayoutProblemDialog } from "../states/layout-overlay.js";
import type { OnAirProblem } from "./overlay-scene-format.js";

type TakenOut = Extract<OnAirProblem, { kind: "taken-out" }>;

export function OnAirFix({
  problem,
  layouts,
  testId,
  onPutBack,
}: {
  problem: OnAirProblem;
  layouts: LayoutsData;
  /** On "Put it back". */
  testId: string;
  onPutBack: (problem: TakenOut) => void;
}): ReactElement | null {
  const state = layouts.state;
  if (!state) return null;
  if (problem.kind === "no-overlay") return <GiveLayoutMenu scene={problem.scene} state={state} settle={layouts.settle} />;
  return <Button label="Put it back" size="sm" variant="primary" data-testid={testId} aria-haspopup="dialog" onClick={() => onPutBack(problem)} />;
}

/** X-20's dialog for Put it back, held where it outlives the button that opened it. */
export function useOnAirDialog(layouts: LayoutsData | null): { open: (problem: TakenOut) => void; dialog: ReactElement | null } {
  const [problem, setProblem] = useState<TakenOut | null>(null);
  const state = layouts?.state ?? null;
  const close = (): void => {
    setProblem(null);
    // The button that opened it has gone once the source is back: the keyboard goes to the page.
    requestAnimationFrame(() => {
      if (document.activeElement === null || document.activeElement === document.body) document.getElementById("content")?.focus();
    });
  };
  return {
    open: setProblem,
    dialog: problem && state ? <LayoutProblemDialog problem={problem} state={state} settle={layouts?.settle} onClose={close} /> : null,
  };
}
