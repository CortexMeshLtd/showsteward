/**
 * S-44 "As viewers see it": the wheel as it is drawn here, saved or not, and Try a spin. The Core
 * picks as it does on stream (wheels.try) and nothing else happens: no chat, nothing taken off, and
 * nothing on the overlay. With reduced motion the wheel goes straight to where it lands.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import { WHEEL_LIMITS, WHEEL_TIMES, wheelAt, wheelSlices, type Wheel, type WheelOnStream } from "@showsteward/protocol";
import { Button } from "@showsteward/ui";
import { lessMotion } from "../less-motion.js";
import { useBridge } from "../bridge.js";
import { choiceColour } from "./wheels-format.js";

type Spin = Pick<WheelOnStream, "choices" | "landed" | "spot" | "turns" | "startedAt">;

/** The conic gradient's stops, each choice in its colour on the list. */
function gradient(shares: readonly number[], colours: readonly string[]): string {
  return wheelSlices(shares)
    .map((s, i) => `${colours[i]} ${Math.round(s.start * 100) / 100}deg ${Math.round(s.end * 100) / 100}deg`)
    .join(", ");
}

export function WheelPreview({ wheel, online }: { wheel: Wheel; online: boolean }): ReactElement {
  const bridge = useBridge();
  /** The choices still on the wheel, with the colour each has in the list. */
  const on = wheel.choices.flatMap((c, i) => (c.off ? [] : [{ label: c.label, shares: c.shares, colour: choiceColour(i) }]));
  const key = JSON.stringify(on);
  const [spin, setSpin] = useState<{ spin: Spin; key: string } | null>(null);
  const [turn, setTurn] = useState(0);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const frame = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );
  // A change to the choices starts the drawing again from the top.
  useEffect(() => {
    if (spin && spin.key !== key) {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      setSpin(null);
      setTurn(0);
      setSaid("");
      setBusy(false);
    }
  }, [key, spin]);

  const tryIt = async (): Promise<void> => {
    if (busy || on.length === 0) return;
    setBusy(true);
    setSaid("");
    let picked: { landed: number; spot: number; turns: number };
    try {
      picked = await bridge.request("wheels.try", { shares: on.map((c) => c.shares) });
    } catch {
      setSaid("It didn't spin, because ShowSteward's background service did not answer. Try again in a moment.");
      setBusy(false);
      return;
    }
    const next: Spin = { choices: on.map(({ label, shares }) => ({ label, shares })), ...picked, startedAt: Date.now() - WHEEL_TIMES.inMs };
    setSpin({ spin: next, key });
    const landed = (): void => {
      frame.current = null;
      setBusy(false);
      setSaid(`Landed on ${on[picked.landed]?.label ?? ""}.`);
    };
    if (lessMotion()) {
      setTurn(wheelAt(next, next.startedAt + WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs).turn);
      return landed();
    }
    const step = (): void => {
      const at = wheelAt(next, Date.now());
      setTurn(at.turn);
      if (at.phase === "coming" || at.phase === "spinning") frame.current = requestAnimationFrame(step);
      else landed();
    };
    step();
  };

  const slices = wheelSlices(on.map((c) => c.shares));
  const labelled = on.length <= WHEEL_LIMITS.labelled;
  const landedAt = spin && !busy ? spin.spin.landed : null;
  return (
    <section className="col whl-preview" aria-labelledby="whl-preview">
      <div className="row">
        <h2 className="panel-title" id="whl-preview">
          As viewers see it
        </h2>
        <span className="spacer" />
        <Button
          label="Try a spin"
          icon="play"
          size="sm"
          disabled={!online || busy || on.length === 0}
          title={on.length === 0 ? "Every choice is taken off. Reset puts them back." : undefined}
          onClick={() => void tryIt()}
        />
      </div>
      <div className="card whl-card">
        <div className="whl-stage" role="img" aria-labelledby="whl-preview" aria-describedby="whl-said">
          <div
            className="whl-disc"
            style={{
              transform: `rotate(${turn}deg)`,
              background:
                on.length > 0
                  ? `conic-gradient(${gradient(
                      on.map((c) => c.shares),
                      on.map((c) => c.colour),
                    )})`
                  : undefined,
            }}
          >
            {labelled &&
              on.map((c, i) => {
                const slice = slices[i]!;
                const middle = (slice.start + slice.end) / 2;
                return (
                  <span key={i} className={landedAt === i ? "lb on" : "lb"} style={{ transform: `rotate(${middle - 90}deg) translateY(-50%)` }}>
                    {c.label}
                  </span>
                );
              })}
          </div>
          <span className="whl-pointer" aria-hidden="true" />
          <span className="whl-hub" aria-hidden="true" />
        </div>
        <p id="whl-said" className="small whl-said" role="status">
          {said}
        </p>
        <p className="small muted whl-only">Only here. Not on stream.</p>
      </div>
    </section>
  );
}
