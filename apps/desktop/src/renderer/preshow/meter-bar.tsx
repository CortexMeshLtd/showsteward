import type { CSSProperties, ReactElement } from "react";

/** What the microphone hears now, 0 to 1. The words beside it say the same, so a screen reader passes it by. */
export function MeterBar({ level }: { level: number }): ReactElement {
  return (
    <div className="ck-meter" aria-hidden="true" data-level={level.toFixed(2)}>
      <i style={{ "--v": `${Math.round(level * 100)}%` } as CSSProperties} />
    </div>
  );
}
