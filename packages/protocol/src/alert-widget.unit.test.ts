/**
 * S-O03's Alerts widget: which length an alert plays for (its own, else the layout's, else the
 * animation's), and the settings a widget may hold.
 */
import { describe, expect, it } from "vitest";
import { ALERT_WIDGET_DEFAULTS, alertLengthMs, alertWidgetSettingsOf, parseAlertWidgetSettings } from "./alert-widget.js";

describe("alertLengthMs: the alert's own time, else the layout's, else the animation's own", () => {
  it("plays an alert for its own time, whatever the layout says", () => {
    expect(alertLengthMs(10_000, 4000, { lengthAdjustable: true })).toBe(10_000);
    expect(alertLengthMs(null, 4000, { lengthAdjustable: true })).toBe(4000);
  });

  it("leaves an animation that can't change its length, or that stays until hidden, at its own length", () => {
    // Would turn red if the layout's time were sent for an animation with no exit marker (it would be cut off),
    // or for a lower third (it would stop holding).
    expect(alertLengthMs(null, 4000, { lengthAdjustable: false })).toBeNull();
    expect(alertLengthMs(null, 4000, { lengthAdjustable: true, untilHidden: true })).toBeNull();
  });
});

describe("the Alerts widget's settings", () => {
  it("take a whole number of ms from 1 to 60 seconds, or null, and one of the four entrances", () => {
    expect(parseAlertWidgetSettings({ durationMs: 9000, entrance: "left" })).toEqual({ ok: true, value: { durationMs: 9000, entrance: "left" } });
    expect(parseAlertWidgetSettings({ durationMs: null, entrance: "top" })).toEqual({ ok: true, value: { durationMs: null, entrance: "top" } });
    for (const bad of [999, 60_001, 2500.5, "9000", -1]) expect(parseAlertWidgetSettings({ durationMs: bad }).ok).toBe(false);
    for (const bad of ["bottom", "", 3]) expect(parseAlertWidgetSettings({ entrance: bad }).ok).toBe(false);
  });

  it("fall back to the defaults where a wrong value must not stop an alert", () => {
    expect(alertWidgetSettingsOf({ durationMs: "soon", entrance: "left" })).toEqual(ALERT_WIDGET_DEFAULTS);
    expect(alertWidgetSettingsOf({ durationMs: 5000 })).toEqual({ durationMs: 5000, entrance: "animation" });
  });
});
