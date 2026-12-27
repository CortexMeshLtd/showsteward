/** An alert's HTML from a file, played with made-up events before it is used (S-O70). */
import { useState, type ReactElement } from "react";
import type { PlayerTheme } from "@showsteward/protocol";
import { useTopic } from "../bridge.js";
import type { PreviewedItem, PreviewedLook } from "../overlays/look-preview.js";
import { AlertStage, DONATION, TryAs, usePlayOnce, useTry } from "./alert-stage.js";
import { TimeLine, useAlertClock } from "./time-line.js";

export function AlertTryOut({
  look,
  name,
  theme,
  onItem,
}: {
  look: PreviewedLook;
  name: string;
  theme?: PlayerTheme | undefined;
  onItem: (item: PreviewedItem | null) => void;
}): ReactElement {
  const state = useTopic("alertLooks.state");
  const clock = useAlertClock();
  const [ask, setAsk] = useTry(clock, DONATION);
  const [drawn, setDrawn] = useState(false);
  usePlayOnce(clock, drawn);
  return (
    <>
      <AlertStage
        look={look}
        ask={ask}
        clock={clock}
        label={`${name}, as it looks`}
        theme={theme}
        measure
        onItem={(item) => {
          setDrawn(Boolean(item?.drawn));
          onItem(item);
        }}
      />
      <TimeLine clock={clock} focusFirst />
      <TryAs state={state} ask={ask} onChange={setAsk} words="Try it as" moneyFirst />
    </>
  );
}
