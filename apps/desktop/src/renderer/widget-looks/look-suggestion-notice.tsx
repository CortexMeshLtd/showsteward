/**
 * S-O37: "Claude Desktop suggests a change to Goal: Nether fund", on the AI assistants page, the dashboard and, given
 * `type`, a widget's own page or the Alerts list. It only says so: a suggestion never opens by itself.
 */
import { useEffect, useState, type ReactElement } from "react";
import type { LookSuggestionSummary, LookType } from "@showsteward/protocol";
import { Banner, Button } from "@showsteward/ui";
import { useTopic } from "../bridge.js";
import { noticeText, suggestionTitle } from "./suggestion-format.js";

/** The time in the words turns into a date at midnight. */
function useMinute(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

export interface LookSuggestionNoticesProps {
  onLook: (suggestion: LookSuggestionSummary) => void;
  /** Only suggestions for this kind of widget. */
  type?: LookType;
  /** One line for all of them, for the dashboard; `onAll` goes to where they are listed. */
  onAll?: () => void;
  className?: string;
}

export function LookSuggestionNotices({ onLook, type, onAll, className }: LookSuggestionNoticesProps): ReactElement {
  const state = useTopic("lookSuggestions.state");
  const waiting = (state?.waiting ?? []).filter((s) => type === undefined || s.type === type);
  const now = useMinute(waiting.length > 0);
  const [first] = waiting;
  const several = onAll !== undefined && waiting.length > 1;
  return (
    <div role="status" className="look-notices">
      {(several ? [first!] : waiting).map((s) => (
        <Banner
          key={s.id}
          tone="info"
          icon="sparkle"
          title={suggestionTitle(s)}
          text={noticeText(s, now) + (several ? ` · ${waiting.length - 1} more ${waiting.length === 2 ? "is" : "are"} waiting too` : "")}
          asWritten
          {...(className ? { className } : {})}
          actions={
            <Button
              label={several ? "Look at them" : "Look at it"}
              variant="primary"
              size="sm"
              {...(several ? {} : { "aria-label": `Look at it: ${suggestionTitle(s)}` })}
              onClick={() => (several ? onAll() : onLook(s))}
            />
          }
        />
      ))}
    </div>
  );
}
