/**
 * D-45 in compact mode: the most important of the dashboard's warnings (all-warnings.ts), with "Unmute", "I'm being quiet", "5 more minutes" or "Start it again"; and "We can
 * hear you again" for 5 seconds once the microphone is heard again. The full dashboard's strip has the rest.
 *
 * UX-011 (mock-up dashboard-compact.html): at the strip's own size the warning is a chip in the status row, a few words
 * and its button, with the whole sentence as its tooltip; in a taller strip it is a row of its own. The strip says which
 * (`form`); `useTopWarning` works out what to show, so the strip also knows whether there is one.
 */
import type { ReactElement } from "react";
import type { ObsWindowState } from "@showsteward/protocol";
import { Icon } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { WARNING_CHIP, warningSentence } from "../dashboard/compact-format.js";
import { useMusicLive } from "../music/live.js";
import type { WarningLook } from "../status/stream-warnings.js";
import { useLayouts } from "../overlays/overlay-frame.js";
import { useWarnings } from "./use-warnings.js";
import { OwnWarningActions, useWarningPresses } from "./warning-actions.js";
import { allWarnings } from "./all-warnings.js";

const NONE = new Set<never>();

/** The warning compact mode shows: the first in D-18's order and how many more; or the microphone heard again. */
export type TopWarning = { kind: "warning"; look: WarningLook; more: number } | { kind: "cleared"; title: string };

export function useTopWarning(connection: ConnectionState | null, obs: ObsWindowState | null): TopWarning | null {
  const state = useWarnings(connection);
  const layouts = useLayouts(connection).state;
  const routing = useMusicLive("music.routing", connection).value;
  const music = useMusicLive("music.state", connection).value;
  if (connection !== "connected") return null;
  const looks = allWarnings({ obs, dismissed: NONE, own: state, layouts, routing, music });
  const first = looks[0];
  if (first) return { kind: "warning", look: first, more: looks.length - 1 };
  return state?.cleared ? { kind: "cleared", title: state.cleared.title } : null;
}

export function CompactWarning({ top, form }: { top: TopWarning; form: "row" | "chip" }): ReactElement {
  const presses = useWarningPresses();
  if (top.kind === "cleared")
    return form === "chip" ? (
      <span className="chip good compact-warning-chip" id="compact-warning" role="status" title={top.title}>
        <Icon name="check" size="sm" />
        <span className="truncate">{top.title}</span>
      </span>
    ) : (
      <div className="row compact-warning" id="compact-warning" role="status">
        <Icon name="check" size="sm" />
        <span className="grow truncate">{top.title}</span>
      </div>
    );
  const { look, more } = top;
  const sentence = warningSentence(look, more);
  if (form === "chip")
    return (
      <span className={`chip ${look.tone} compact-warning-chip`} id="compact-warning" role="status" title={sentence}>
        <Icon name={look.icon} size="sm" />
        <span className="truncate" aria-hidden="true">
          {WARNING_CHIP[look.code]}
        </span>
        <span className="sr-only">{sentence}</span>
        <OwnWarningActions look={look} presses={presses} compact />
      </span>
    );
  return (
    <div className={`row compact-warning ${look.tone}`} id="compact-warning" role="status" title={look.text || undefined}>
      <Icon name={look.icon} size="sm" />
      <b className="grow truncate">{look.title}</b>
      {more > 0 && <span className="small muted">and {more} more</span>}
      <OwnWarningActions look={look} presses={presses} compact />
    </div>
  );
}
