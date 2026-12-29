/**
 * Alerts' two tabs (decision 99): the alerts (S-09) and Taking turns (S-18), which was the page Queues. Each has an address
 * of its own, so a link opens either.
 */
import type { ReactElement, ReactNode } from "react";
import { rovingKeys } from "../shell/roving-keys.js";
import { TAKING_TURNS } from "../studio/studio-routes.js";

export type AlertsTab = "alerts" | "turns";

const TABS: readonly { id: AlertsTab; label: string; href: string }[] = [
  { id: "alerts", label: "Alerts", href: "#alerts" },
  { id: "turns", label: "Taking turns", href: TAKING_TURNS },
];

export function AlertsTabs({ tab, children }: { tab: AlertsTab; children: ReactNode }): ReactElement {
  return (
    <>
      <div className="tabs alerts-tabs">
        <div role="tablist" aria-label="Alerts" onKeyDown={rovingKeys}>
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`alerts-tab-${t.id}`}
              aria-controls="alerts-panel"
              aria-selected={t.id === tab}
              tabIndex={t.id === tab ? 0 : -1}
              className={t.id === tab ? "on" : undefined}
              onClick={() => {
                location.hash = t.href;
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div id="alerts-panel" role="tabpanel" aria-labelledby={`alerts-tab-${tab}`}>
        {children}
      </div>
    </>
  );
}
