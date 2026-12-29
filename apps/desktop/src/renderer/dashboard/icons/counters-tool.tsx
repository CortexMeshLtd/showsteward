/** The Counters icon and its panel (D-65): each counter with one fewer, its number (click it to type one) and one more, and Open counters. */
import type { ReactElement } from "react";
import { Button, RailItem, RailPanel, useRailPanel } from "@showsteward/ui";
import { CounterRows } from "../../status/counters-panel.js";
import { useOpenStudio, type ToolProps } from "./tool.js";

export function CountersTool({ data: { connection } }: ToolProps): ReactElement {
  const panel = useRailPanel("counters");
  const open = useOpenStudio(panel);
  return (
    <>
      <RailItem label="Counters" icon="hash" panel={panel} />
      <RailPanel
        panel={panel}
        title="Counters"
        icon="hash"
        width={320}
        footer={
          <>
            <span className="spacer" />
            <Button label="Open counters" size="sm" onClick={() => open("#counters")} />
          </>
        }
      >
        <CounterRows connection={connection} small />
      </RailPanel>
    </>
  );
}
