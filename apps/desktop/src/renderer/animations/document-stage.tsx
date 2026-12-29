/** An animation's document as it is now, saved or not, over a stand-in for the game, on a clock of its page's (S-O87, S-O88). */
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { AnimationDocument, PlayerTheme } from "@showsteward/protocol";
import type { AlertClock } from "../alert-looks/alert-clock.js";
import { useClockCommand } from "../alert-looks/time-line.js";
import type { FollowedRun } from "./library-player.js";
import { loadLibraryPlayer } from "./library-stage.js";

/** Its pictures and fonts are there by then, and its words are as big as they will be. */
const SETTLED_MS = 500;
const NONE: Readonly<Record<string, string>> = {};

export function DocumentStage({
  doc,
  theme,
  clock,
  label,
  variables = NONE,
  leads = true,
  onCut,
  onFrames,
  className,
  children,
}: {
  doc: AnimationDocument;
  /** Null until it is known. */
  theme: PlayerTheme | null;
  clock: AlertClock;
  label: string;
  /** In place of its own samples. */
  variables?: Readonly<Record<string, string>>;
  /** It says how long the animation is. */
  leads?: boolean;
  /** Whether some of its words are cut off; null while that isn't known. */
  onCut?: (cut: boolean | null) => void;
  /** How long each frame took, each time it has played to its end. */
  onFrames?: (frames: readonly number[]) => void;
  className?: string;
  children?: ReactNode;
}): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const command = useClockCommand(clock);
  const latest = useRef({ command, onCut, onFrames });
  latest.current = { command, onCut, onFrames };
  const [run, setRun] = useState<FollowedRun | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let here = true;
    let started: FollowedRun | null = null;
    let settled: ReturnType<typeof setTimeout> | undefined;
    setProblem(null);
    latest.current.onCut?.(null);
    void loadLibraryPlayer().then((player) => {
      if (!here) return;
      if (leads) clock.setTimes(player.timesOf(doc));
      try {
        started = player.startFollowedRun(box.current!, doc, { variables, theme, onProblem: setProblem });
      } catch {
        return setProblem("It can't be drawn as it is.");
      }
      started.follow(latest.current.command);
      setRun(started);
      settled = setTimeout(() => latest.current.onCut?.(started!.cut()), SETTLED_MS);
    });
    return () => {
      here = false;
      clearTimeout(settled);
      started?.stop();
      setRun(null);
    };
  }, [doc, theme, variables, clock, leads]);
  useEffect(() => run?.follow(command), [run, command]);

  // Each frame while it plays: what is late here is likely to be late in OBS.
  useEffect(() => {
    if (!run || !command.playing || !latest.current.onFrames) return;
    const frames: number[] = [];
    let last: number | null = null;
    let id = requestAnimationFrame(function each(time) {
      if (last !== null) frames.push(time - last);
      last = time;
      id = requestAnimationFrame(each);
    });
    return () => {
      cancelAnimationFrame(id);
      latest.current.onFrames?.(frames);
    };
  }, [run, command]);

  return (
    <div className={["stage game af-doc", className].filter(Boolean).join(" ")} role="img" aria-label={label}>
      <div ref={box} className="af-doc-box" />
      {children}
      {problem && (
        <p className="af-doc-note" role="status">
          {problem}
        </p>
      )}
    </div>
  );
}
