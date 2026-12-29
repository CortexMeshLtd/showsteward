/**
 * The Running order icon and its panel (D-69), awake only while live or in a rehearsal. During a show: every part, the
 * one under way with its time, and Back and Next. Live with no show: which one, the check and Start show, as the Running
 * order panel has them (D-41). Its pieces are that panel's (shows-panel.tsx).
 */
import type { ReactElement } from "react";
import { RailItem, RailPanel, useRailPanel, type RailPanelControl } from "@showsteward/ui";
import type { ConnectionState } from "../../../bridge/api.js";
import {
  BeforeShow,
  NoShows,
  PartRows,
  ShowNotes,
  ShowPicker,
  ShowSteps,
  useKeptFocus,
  useRunningView,
  useShowsPanel,
  useSpoken,
} from "../../shows/shows-panel.js";
import { asleepLabel } from "./icons-format.js";
import { useSleeps, type ToolProps } from "./tool.js";

const TITLE = "Running order";

export function OrderTool({ data: { connection }, awake, onBoard }: ToolProps): ReactElement {
  const panel = useRailPanel("running-order");
  useSleeps(panel, awake);
  return (
    <>
      <RailItem label={awake ? TITLE : asleepLabel(TITLE)} icon="flag" asleep={!awake} panel={panel} />
      {panel.open && <OrderPop panel={panel} connection={connection} onBoard={onBoard} />}
    </>
  );
}

function OrderPop({ panel, connection, onBoard }: { panel: RailPanelControl; connection: ConnectionState | null; onBoard: boolean }): ReactElement {
  const shows = useShowsPanel(connection);
  const { state, running, offline, ask, studio } = shows;
  const said = useSpoken(state, true);
  const view = useRunningView(state, running);
  const on = view && running && { view, running, offline, ask, studio };
  useKeptFocus(panel.panel);
  return (
    <RailPanel
      panel={panel}
      title={TITLE}
      icon="flag"
      width={340}
      actions={!running && state && state.shows.length > 0 && <ShowPicker data={shows} />}
      footer={on && <ShowSteps {...on} small />}
    >
      {/* Only one of the two says what changes aloud. */}
      <p className="sr-only" role="status">
        {onBoard ? "" : said}
      </p>
      {on ? (
        <>
          <ShowNotes {...on} />
          <PartRows {...on} small />
        </>
      ) : !state ? (
        <p className="small muted rail-note">{offline ? "Your running order shows here once ShowSteward's background service is running." : "Loading…"}</p>
      ) : running ? null : state.shows.length === 0 ? (
        <NoShows connection={connection} studio={studio} />
      ) : (
        <BeforeShow state={state} connection={connection} ask={ask} studio={studio} />
      )}
    </RailPanel>
  );
}
