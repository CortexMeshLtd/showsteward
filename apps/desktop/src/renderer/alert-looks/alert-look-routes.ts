/**
 * What the rest of ShowSteward says of an alert's HTML that failed (S-O71). Apart from alert-looks-format.ts, which brings the
 * overlay's player with it: the health pop-over needs only this.
 */
import type { AlertCardFault, AlertLookState, LookListState } from "@showsteward/protocol";
import { lookFaults, themeRoute } from "../overlays/look-routes.js";

export const alertRoute = (id: string, page?: "variations"): string => `#alerts/${encodeURIComponent(id)}${page ? `/${page}` : ""}`;

export interface LookNews {
  readonly key: string;
  readonly title: string;
  readonly text: string;
  readonly route: string;
}

/** What went wrong with this alert last, while there is still something to say of it. */
export const faultOf = (state: AlertLookState | null, alert: string): AlertCardFault | null => state?.faults.find((f) => f.alert === alert) ?? null;

/** Each alert whose HTML couldn't show all of it. Tests are no news, and too many at once is no HTML's fault. */
export const alertFaults = (state: AlertLookState | null): LookNews[] =>
  (state?.faults ?? []).flatMap((f) =>
    f.test || f.alert === null || f.how === "crowded"
      ? []
      : [
          {
            key: `alert-look-${f.id}`,
            title: "Your HTML couldn't show all of an alert",
            text: "The alert was still seen in full",
            // Once its HTML has gone, what became of the alert is on the alert's own page.
            route: f.home ? themeRoute(f.home.theme, f.home.place, "html") : alertRoute(f.alert),
          },
        ],
  );

/** D-04 and S-23: the widgets and the alerts that went back to what is built in, and where to see why. */
export function lookNews(looks: LookListState | null, alerts: AlertLookState | null): LookNews[] {
  const told = alertFaults(alerts).map((n) => n.key);
  // Turned off by a test, or before ShowSteward was started again, when which alert it was isn't known any more.
  const off = (looks?.looks ?? []).filter(
    (l) => l.type === "alert" && l.fault && l.alerts && !alerts?.faults.some((f) => f.look === l.id && told.includes(`alert-look-${f.id}`)),
  );
  return [
    ...lookFaults(looks).map(({ look, title, route }) => ({ key: look, title, text: "Your viewers can still see it", route })),
    ...alertFaults(alerts),
    ...off.map((l) => ({
      key: l.id,
      title: "Alerts went back to the built-in card",
      text:
        l.fault?.kind === "stuck" && l.fault.page
          ? "Your HTML made your whole overlay stand still. If it still does, refresh its browser source in OBS"
          : "Your viewers can still see them",
      route: themeRoute(l.home.theme, l.home.place, "html"),
    })),
  ];
}
