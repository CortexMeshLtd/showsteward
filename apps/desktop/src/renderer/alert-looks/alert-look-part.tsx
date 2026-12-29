/** "Looks as in Hearth" on an alert's page and its variations': what the theme on stream plays for it, and the way to it there (S-O84). */
import type { ReactElement } from "react";
import type { LookSummary, ThemeAlert } from "@showsteward/protocol";
import { Icon } from "@showsteward/ui";
import { themeTabRoute } from "../overlays/look-routes.js";
import { looksLine } from "../overlays/theme-alerts-format.js";

export function LooksAsIn({
  theme,
  alert,
  plays,
  look,
}: {
  theme: { readonly id: string; readonly name: string };
  /** The alert, as its theme's picks know it (themePickKey). */
  alert: string;
  /** Null until it is known. */
  plays: ThemeAlert | null;
  /** HTML of the streamer's own that the theme has for it. */
  look: Pick<LookSummary, "held" | "passes"> | null;
}): ReactElement {
  const off = look?.held
    ? "The built-in card is used until you have looked at its HTML."
    : look && !look.passes
      ? "Its HTML doesn't pass the checks, so the built-in card is used."
      : null;
  return (
    <div className="th-box" data-testid="alert-looks-as-in">
      <div className="th-line">
        <Icon name="palette" size="sm" />
        <span className="grow">
          <b>
            Looks as in <span translate="no">{theme.name}</span>
          </b>
          <small>{plays && looksLine(plays)}</small>
          {off && <small className="alerts-problem">{off}</small>}
        </span>
        <a className="btn sm" href={themeTabRoute(theme.id, "alerts", alert)} aria-label={`Change how it looks in ${theme.name}`}>
          Change <Icon name="right" size="sm" />
        </a>
      </div>
    </div>
  );
}
