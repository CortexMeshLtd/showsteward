/**
 * The Giveaway icon and its panel (D-70), awake only while live or in a rehearsal: the prize, how many entered and the
 * time left, and the button that moves it on, as the Giveaway panel has them (D-55 to D-57); the list of who entered is
 * on that panel. With nothing running, it runs a saved one or picks someone in chat.
 */
import type { ReactElement } from "react";
import { createPortal } from "react-dom";
import { RailItem, RailPanel, useRailPanel } from "@showsteward/ui";
import { GiveawayView, useGiveaway } from "../../giveaways-panel/giveaway-panel.js";
import { RegularDrawer } from "../../regulars/person-card.js";
import { asleepLabel } from "./icons-format.js";
import { useSleeps, type ToolProps } from "./tool.js";

const TITLE = "Giveaway";

export function GiveawayTool({ data: { connection, chatters }, awake }: ToolProps): ReactElement {
  const panel = useRailPanel("giveaway");
  useSleeps(panel, awake);
  const giveaway = useGiveaway(connection, { small: true, shown: panel.open });
  const { card } = giveaway;
  return (
    <>
      <RailItem label={awake ? TITLE : asleepLabel(TITLE)} icon="gift" asleep={!awake} panel={panel} />
      <RailPanel panel={panel} title={TITLE} icon="gift" width={340} className="rail-giveaway">
        <div className="gw-panel" data-phase={giveaway.phase}>
          <GiveawayView data={giveaway} connection={connection} chatters={chatters} />
        </div>
      </RailPanel>
      {giveaway.confirmDialog}
      {card &&
        createPortal(
          <div className="rail-card">
            <RegularDrawer key={card.id} who={card} onClose={giveaway.closeCard} fallbackFocus={() => panel.button.current} />
          </div>,
          document.body,
        )}
    </>
  );
}
