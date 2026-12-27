/**
 * S-02's Clock: how the windows show times of day, 24-hour ("19:02") or 12-hour ("7:02 pm"). The
 * setting is the Core's (area "app", `clock`); each window follows it with useClockSetting at its
 * root, and every time of day on screen goes through timeOfDay. Pure apart from the one setting, so
 * the formatters that use it stay testable (24-hour unless a test sets otherwise).
 */
import { useEffect, useState } from "react";
import type { ConnectionState, ShowStewardBridge } from "../bridge/api.js";
import { dateLocale } from "./language.js";

export type ClockStyle = "24h" | "12h";

/** The clock in use in this window. */
let style: ClockStyle = "24h";

/** Changes this window's clock (the root's hook does it when the setting changes; tests call it directly). */
export function setClockStyle(next: ClockStyle): void {
  style = next;
}

/** Which clock and which English: what a time or a date on screen looks like. */
export type TimeStyle = `${ClockStyle} ${ReturnType<typeof dateLocale>}`;

/** The style times are written in now. A line kept with `memo` takes it as a prop, so it is drawn again when either setting changes. */
export const timeStyle = (): TimeStyle => `${style} ${dateLocale()}`;

/** "19:02" or "7:02 pm" ("7:02 PM" in American English); with seconds, "19:02:05" or "7:02:05 pm". */
export function timeOfDay(at: Date | number, seconds = false): string {
  const d = typeof at === "number" ? new Date(at) : at;
  const twelve = style === "12h";
  return d.toLocaleTimeString(dateLocale(), {
    hour: twelve ? "numeric" : "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" as const } : {}),
    // 24-hour as h23 ("00:05"): American English's hour12: false can give "24:05" just after midnight.
    ...(twelve ? { hour12: true } : { hourCycle: "h23" as const }),
  });
}

const isClockStyle = (value: unknown): value is ClockStyle => value === "24h" || value === "12h";

/**
 * Follows the Core's clock setting in this window. Call once at the window's root: the root renders
 * again when it changes, so every time on screen follows.
 */
export function useClockSetting(bridge: ShowStewardBridge, connection: ConnectionState | null): ClockStyle {
  const [current, setCurrent] = useState<ClockStyle>(style);
  useEffect(() => {
    const apply = (value: unknown): void => {
      const next = (value as { clock?: unknown } | null)?.clock;
      if (!isClockStyle(next)) return;
      setClockStyle(next);
      setCurrent(next);
    };
    const stop = bridge.subscribe("settings.changed", ({ area, value }) => {
      if (area === "app") apply(value);
    });
    if (connection === "connected")
      void bridge.request("settings.get", { area: "app" }).then(
        (doc) => apply(doc.value),
        () => undefined,
      );
    return stop;
  }, [bridge, connection]);
  return current;
}
