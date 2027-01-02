/**
 * The Alerts page (S-09, docs/v2/mockups/redesign/studio.js alerts): every alert under its heading, Twitch, Donations and
 * Ko-fi, Big wins, Sounds and Catch-up (UX-123), each with its picture in the theme on stream, its switch, Test and Edit. Test
 * plays it once on the overlay, one that is off too, which stays off. "How they look in Hearth" goes to that theme's own
 * Alerts (S-O84, decision 92). The page's other tab is Taking turns (S-18, decision 99).
 *
 * The big wins (S-09-wins, decision record 60) play only while their game is on: with it off, the row is greyed and says "Slots
 * is off" or "The heist is off". Big heist's line names the heist's currency.
 */
import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import { alertSummary, builtInAnimation, lowerFirst, type AlertRow, type LookSummary, type ThemeAlert } from "@showsteward/protocol";
import { Banner, Button, Icon, PageColumns, PageHeader, Switch, useToaster } from "@showsteward/ui";
import { artLook } from "../alert-looks/alert-looks-format.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import type { PreviewedLook } from "../overlays/look-preview.js";
import { themeTabRoute } from "../overlays/look-routes.js";
import { useThemeAlerts } from "../overlays/theme-alerts-data.js";
import { plays } from "../overlays/theme-alerts-format.js";
import { gameCurrencyName, gameOffWords, type PointsGame } from "../points/points-format.js";
import { SoundsAlertRow } from "../sounds/sounds-links.js";
import { LookSuggestionNotices } from "../widget-looks/look-suggestion-notice.js";
import { suggestionRoute } from "../widget-looks/suggestion-format.js";
import { AlertArt } from "./alert-art.js";
import { alertLabel, groupAlerts, sizesWords } from "./alerts-format.js";
import { AlertsTabs } from "./alerts-tabs.js";
import { openInStudio } from "./edit-in-studio.js";
import type { AlertsLoad, AlertsReady } from "./alerts-view.js";

const NO_LOOKS: readonly LookSummary[] = [];

/** The game a big win's alert belongs to; null for every other alert. */
const ALERT_GAME: Readonly<Partial<Record<AlertRow["type"], PointsGame>>> = { "slots-jackpot": "slots", "big-heist": "heist" };

/** For a big win's row: the name of its game's currency, and why it is greyed (null while its game is on). */
interface GameWords {
  currency: string;
  off: string | null;
}

function AlertRowView({
  row,
  data,
  reload,
  game,
  themed,
  look,
  onTest,
}: {
  row: AlertRow;
  data: AlertsReady;
  reload: () => Promise<void>;
  game: GameWords | null;
  /** What the theme on stream plays for it; undefined until it is known. */
  themed: ThemeAlert | undefined;
  /** HTML of the streamer's own that it has on stream. */
  look: PreviewedLook;
  onTest: (label: string) => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const info = data.catalogue.types.find((t) => t.key === row.type);
  const label = alertLabel(row, info);
  const [on, setOn] = useState(row.enabled);
  useEffect(() => setOn(row.enabled), [row.enabled]);
  const animation = themed && plays(themed);

  async function setEnabled(enabled: boolean): Promise<void> {
    setOn(enabled);
    try {
      await bridge.request("alerts.setEnabled", { id: row.id, enabled });
    } catch (err) {
      setOn(!enabled);
      toaster.show({
        kind: "problem",
        title: enabled ? `Could not switch the ${label} alert on` : `Could not switch the ${label} alert off`,
        text: failureText(err, "change"),
      });
    }
    await reload();
  }

  const says = [info && alertSummary(info, row.onlyFor, game?.currency ?? row.currency), sizesWords(row.variations.count, row.variations.by)]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className={["alerts-row", !on && "off", game?.off && "is-game-off"].filter(Boolean).join(" ")} data-alert={row.id}>
      <AlertArt
        animation={animation === undefined ? null : { id: animation, set: builtInAnimation(animation)?.set ?? null, forAlert: row.type }}
        alert={row.type}
        look={look}
        icon={info?.icon ?? "film"}
      />
      {info && <Icon name={info.icon} size="sm" className="alerts-row-icon" />}
      <span className="grow">
        <a className="alerts-name" href={`#alerts/${encodeURIComponent(row.id)}`}>
          <b>{label}</b>
        </a>
        <small>{says}</small>
        {game?.off && <small className="alerts-game-off">{game.off}</small>}
        {row.problem && (
          <small className="alerts-problem">
            <Icon name="alert" size="sm" /> {row.problem}
          </small>
        )}
        {!row.editable && <small className="alerts-problem">Changed in the rule editor: open it to see what it does.</small>}
      </span>
      <Switch label={`${label} alert on`} on={on} onChange={(next) => void setEnabled(next)} />
      <Button label="Test" variant="ghost" size="sm" aria-label={`Test the ${label} alert`} onClick={() => onTest(label)} />
      <a className="btn sm" href={`#alerts/${encodeURIComponent(row.id)}`} aria-label={`Edit the ${label} alert`}>
        Edit
      </a>
    </li>
  );
}

export function AlertsListView({ state, reload }: { state: AlertsLoad; reload: () => Promise<void> }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const data = state.kind === "ready" ? state.data : null;
  const points = useTopic("points.state");
  const games = useTopic("games.state");
  const looks = useTopic("alertLooks.state");
  const html = useTopic("widgetLooks.state")?.looks ?? NO_LOOKS;
  const theme = looks?.theme ?? null;
  const themed = useThemeAlerts(theme?.id ?? null);
  const gameWords = (type: AlertRow["type"]): GameWords | null => {
    const game = ALERT_GAME[type];
    return game ? { currency: gameCurrencyName(points, games, game), off: gameOffWords(games, game) } : null;
  };

  /** Opens a Studio page; from the dashboard, in the Studio window. */
  async function open(route: string): Promise<void> {
    try {
      await openInStudio(bridge, route);
    } catch {
      toaster.show({ kind: "problem", title: "The Studio did not open", text: "Try again in a moment." });
    }
  }

  async function test(id: string, label: string): Promise<void> {
    try {
      const result = await bridge.request("alerts.test", { id });
      if (result.played.length) toaster.show({ kind: "done", title: `Test ${lowerFirst(label)} played`, text: result.message });
      else toaster.show({ kind: "warning", title: `The ${label} alert was not tested`, text: result.message });
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not test the ${label} alert`, text: failureText(err, "change") });
    }
  }

  const groups = data ? groupAlerts(data.list.alerts) : [];

  let list: ReactNode;
  let problem: ReactNode = null;
  if (state.kind === "loading") {
    list = (
      <div className="panel empty">
        <span className="spinner" aria-hidden="true" />
        <p>Loading your alerts…</p>
      </div>
    );
  } else if (state.kind === "error") {
    problem = (
      <Banner
        tone="warn"
        title="Your alerts could not be loaded"
        text="ShowSteward's background service did not answer. They load again as soon as it does."
        actions={<Button label="Try again" size="sm" onClick={() => void reload()} />}
      />
    );
    list = (
      <div className="panel empty">
        <Icon name="bell" size="xl" />
        <b>Nothing to show yet</b>
        <p>Your alerts appear here once they have loaded.</p>
      </div>
    );
  } else {
    const ready = state.data;
    const sounds = <SoundsAlertRow key="sounds" open={(route) => void open(route)} />;
    const last = groups.findIndex((g) => g.id === "catch-up");
    const parts = groups.map((group) => (
      <section key={group.id} aria-labelledby={`alerts-group-${group.id}`} className="sec">
        <h2 id={`alerts-group-${group.id}`}>{group.label}</h2>
        <ul className="panel alerts-rows">
          {group.rows.map((row) => (
            <AlertRowView
              key={row.id}
              row={row}
              data={ready}
              reload={reload}
              game={gameWords(row.type)}
              themed={themed.alerts?.find((a) => a.alert === row.id && a.variation === null)}
              look={artLook(
                html,
                looks?.alerts.find((a) => a.id === row.id),
              )}
              onTest={(label) => void test(row.id, label)}
            />
          ))}
        </ul>
      </section>
    ));
    // Decision record 66: Sounds sits after Big wins, before Catch-up.
    parts.splice(last === -1 ? parts.length : last, 0, sounds);
    list = <PageColumns>{parts}</PageColumns>;
  }

  return (
    <section className="alerts-page" aria-labelledby="alerts-title">
      <PageHeader
        title="Alerts"
        headingId="alerts-title"
        lead="What makes an alert play, what it says and how loud it is. How it looks comes from your theme."
        actions={
          theme && (
            <a className="btn" href={themeTabRoute(theme.id, "alerts")}>
              <Icon name="palette" size="sm" />
              <span>
                How they look in <span translate="no">{theme.name}</span>
              </span>
            </a>
          )
        }
      />
      <AlertsTabs tab="alerts">
        <LookSuggestionNotices type="alert" onLook={(s) => void open(suggestionRoute(s.id))} />
        <div role="status">{problem}</div>
        {list}
      </AlertsTabs>
    </section>
  );
}
