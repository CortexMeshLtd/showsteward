/**
 * The Mixer icon and its panel (D-64): each sound heard in the scene on air with its mute, its volume for viewers and its
 * level, then Listen to the mix and Open mixer. The rows are the Mixer panel's (D-59). Off, not set up or
 * on a computer it can't run on, the panel says so, under the two volumes that work without it (decision 100). Levels are listened to only while it is open.
 */
import type { ReactElement } from "react";
import { Button, RailItem, RailPanel, useRailPanel } from "@showsteward/ui";
import { useMeters } from "../../mixer/mixer-meter.js";
import { mixerWorks, NotWorking, Sounds } from "../../mixer/mixer-panel.js";
import { PreviewMix } from "../../mixer/mixer-sample.js";
import { useMixer } from "../../mixer/use-mixer.js";
import { useOpenStudio, type ToolProps } from "./tool.js";

export function MixerTool({ data: { connection } }: ToolProps): ReactElement {
  const panel = useRailPanel("mixer");
  const open = useOpenStudio(panel);
  return (
    <>
      <RailItem label="Mixer" icon="sliders" panel={panel} />
      {panel.open && <MixerPop offline={connection !== "connected"} panel={panel} onOpen={() => open("#mixer")} />}
    </>
  );
}

function MixerPop({ panel, offline, onOpen }: { panel: ReturnType<typeof useRailPanel>; offline: boolean; onOpen: () => void }): ReactElement {
  const mixer = useMixer();
  const meters = useMeters();
  const { state } = mixer;
  const works = mixerWorks(state);
  return (
    <RailPanel
      panel={panel}
      title="Mixer"
      icon="sliders"
      width={364}
      className="rail-mixer"
      footer={
        <>
          {works && <PreviewMix mixer={mixer} state={state} disabled={offline} named="Listen to the mix" />}
          <span className="spacer" />
          <Button label="Open mixer" size="sm" onClick={onOpen} />
        </>
      }
    >
      {works ? (
        <Sounds mixer={mixer} state={state} meters={meters} side="stream" disabled={offline} />
      ) : (
        <NotWorking state={state} disabled={offline} onOpen={onOpen} />
      )}
    </RailPanel>
  );
}
