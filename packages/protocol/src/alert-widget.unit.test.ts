/**
 * S-O03's Alerts widget: which length an alert plays for (its own, else the layout's, else the
 * animation's), and the settings a widget may hold.
 */
import { describe, expect, it } from "vitest";
import { ALERT_WIDGET_DEFAULTS, alertLengthMs, alertWidgetSettingsOf, parseAlertWidgetSettings } from "./alert-widget.js";
import { builtInAnimation } from "./animation-catalogue.js";

const adjustable = { lengthAdjustable: true };

describe("alertLengthMs: the alert's own time, else the layout's, else the animation's own", () => {
  it("keeps an alert's own time whatever the layout says", () => {
    expect(alertLengthMs(10_000, 4000, adjustable)).toBe(10_000);
    expect(alertLengthMs(10_000, null, adjustable)).toBe(10_000);
  });

  it("gives an alert with no time of its own the layout's", () => {
    expect(alertLengthMs(null, 4000, adjustable)).toBe(4000);
  });

  it("plays the animation's own length when neither sets one", () => {
    expect(alertLengthMs(null, null, adjustable)).toBeNull();
  });

  it("leaves an animation that can't change its length, or that stays until hidden, at its own length", () => {
    // Would turn red if the layout's time were sent for an animation with no exit marker (it would be cut off),
    // or for a lower third (it would stop holding).
    expect(alertLengthMs(null, 4000, { lengthAdjustable: false })).toBeNull();
    expect(alertLengthMs(null, 4000, { lengthAdjustable: true, untilHidden: true })).toBeNull();
  });

  it("works on the built-in follow card, which can change its length", () => {
    const follow = builtInAnimation("marquee-follow");
    expect(follow).toBeDefined();
    expect(alertLengthMs(null, 9000, follow!)).toBe(9000);
  });
});

describe("the Alerts widget's settings", () => {
  it("are the defaults when left out", () => {
    expect(parseAlertWidgetSettings({ lane: "alerts" })).toEqual({ ok: true, value: ALERT_WIDGET_DEFAULTS });
    expect(ALERT_WIDGET_DEFAULTS).toEqual({ durationMs: null, entrance: "animation" });
  });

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
