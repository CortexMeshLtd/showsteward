/**
 * The mod view's parts of the dashboard (decision record 64) on the parts page (parts-page.tsx), for
 * modview-dash.int.test.ts: D-49's chip, MV-18's chip, D-53's shield and the taken-away banner, D-52's cards, MV-20's question, D-50 and
 * D-51's lines in Activity, and D-51's question, all from the stand-in `modView.state`.
 */
import type { ReactElement } from "react";
import type { ActivityEntry, RegularWho } from "@showsteward/protocol";
import { RailPanels } from "@showsteward/ui";
import { useTopic } from "../bridge.js";
import { timeStyle } from "../clock.js";
import { ClashQuestions } from "../modview-dash/clash-question.js";
import { ModChannelsRail, TakenAwayBanner } from "../modview-dash/mod-channels.js";
import { ModActivityLine } from "../modview-dash/mod-lines.js";
import { RaidSuggestionCards, type RaidAsk } from "../modview-dash/raid-suggestions.js";
import { UnmuteAsks } from "../modview-dash/unmute-asks.js";
import { ModdingChip, ModsHereChip } from "../modview-dash/top-bar-chips.js";

/** What the parts asked to open, for the test to read (`window.modviewOpened`). */
const opened: { kind: string; what: unknown }[] = [];
(window as unknown as { modviewOpened: typeof opened }).modviewOpened = opened;
const onRaid = (ask: RaidAsk): void => void opened.push({ kind: "raid", what: ask });
const onCard = (who: RegularWho): void => void opened.push({ kind: "card", what: who });

export function ModViewParts({ lines }: { lines: readonly ActivityEntry[] }): ReactElement {
  const state = useTopic("modView.state");
  return (
    <div className="window-body">
      <nav className="rail" id="rail" aria-label="Main">
        <RailPanels>
          <ModChannelsRail state={state} />
        </RailPanels>
      </nav>
      <div className="main-col">
        <header className="topbar" id="topbar">
          <span className="spacer" />
          <ModdingChip state={state} />
          <ModsHereChip state={state} />
        </header>
        <TakenAwayBanner state={state} />
        <UnmuteAsks />
        <RaidSuggestionCards onRaid={onRaid} />
        <ul className="activity-list" aria-label="Activity">
          {lines.map((entry) => (
            <ModActivityLine key={entry.id} entry={entry} clock={timeStyle()} offline={false} onCard={onCard} onRaid={onRaid} />
          ))}
        </ul>
        <ClashQuestions />
      </div>
    </div>
  );
}
