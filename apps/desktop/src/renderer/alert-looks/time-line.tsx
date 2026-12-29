/** Play, and the time line under an alert's preview (S-O64): its three moments, how far it has got, and any moment to stop at. */
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactElement } from "react";
import { autofocus, Button } from "@showsteward/ui";
import { createAlertClock, keyTo, momentAt, momentLengths, MOMENTS, tenths, type AlertClock, type ClockCommand } from "./alert-clock.js";

/** A clock of this screen's own, stopped as it goes. */
export function useAlertClock(): AlertClock {
  const [clock] = useState(() => createAlertClock());
  useEffect(() => () => clock.stop(), [clock]);
  return clock;
}
export const useClockCommand = (clock: AlertClock): ClockCommand => useSyncExternalStore(clock.subscribe, clock.command);

export function TimeLine({
  clock,
  mark,
  focusFirst,
  withPlay = true,
  label = "Time in the alert",
}: {
  clock: AlertClock;
  /** Where the built-in card took over, ms. */ mark?: number;
  focusFirst?: boolean;
  /** False where the page has a Play button of its own. */
  withPlay?: boolean;
  label?: string;
}): ReactElement {
  const { times, at, playing, loop } = useSyncExternalStore(clock.subscribe, clock.now);
  const line = useRef<HTMLDivElement>(null);
  const { lengthMs } = times;
  const moment = momentAt(times, at);
  const lengths = momentLengths(times);
  useEffect(() => {
    if (focusFirst) line.current?.focus({ preventScroll: true });
  }, [focusFirst]);

  const slide = (event: PointerEvent<HTMLDivElement>): void => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    if (width > 0) clock.go(((event.clientX - left) / width) * lengthMs);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === " ") clock.toggle();
    else {
      const to = keyTo(event.key, { at, times });
      if (to === null) return;
      clock.go(to);
    }
    event.preventDefault();
  };
  const percent = (ms: number): string => `${lengthMs > 0 ? (ms / lengthMs) * 100 : 0}%`;
  return (
    <div className="al-tp">
      <div className="al-tp-row">
        {withPlay && (
          <Button
            label={playing ? "Pause" : "Play"}
            icon={playing ? "pause" : "play"}
            iconOnly
            size="sm"
            title={playing ? "Pause (Space)" : "Play (Space)"}
            onClick={() => clock.toggle()}
          />
        )}
        <Button
          label="Play again and again"
          icon="repeat"
          iconOnly
          size="sm"
          variant="ghost"
          pressed={loop}
          title="Play again and again"
          onClick={() => clock.setLoop(!loop)}
        />
        <div
          ref={(el) => {
            line.current = el;
            // In a dialog that opens with it.
            if (focusFirst) autofocus(el);
          }}
          className="al-tl"
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={Number(tenths(lengthMs))}
          aria-valuenow={Number(tenths(at))}
          aria-valuetext={`${tenths(at)} of ${tenths(lengthMs)} seconds, ${MOMENTS.find((m) => m.id === moment)!.label.toLowerCase()}`}
          onKeyDown={onKeyDown}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            event.currentTarget.focus({ preventScroll: true });
            slide(event);
          }}
          onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && slide(event)}
        >
          {MOMENTS.map(({ id }, i) => (
            <span key={id} className={id === moment ? "al-tl-z is-now" : "al-tl-z"} style={{ width: percent(lengths[i]!) }} />
          ))}
          {mark !== undefined && <span className="al-tl-mark" style={{ left: percent(mark) }} />}
          <b style={{ left: percent(at) }} />
        </div>
        <span className="al-tp-time num">
          {tenths(at)} / {tenths(lengthMs)} s
        </span>
      </div>
      <div className="al-tp-words">
        {MOMENTS.map(({ id, label }, i) => (
          <span key={id} className={id === moment ? "is-now" : undefined}>
            {label} {tenths(lengths[i]!)} s
          </span>
        ))}
      </div>
    </div>
  );
}
