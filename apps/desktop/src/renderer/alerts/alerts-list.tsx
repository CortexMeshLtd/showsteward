/**
 * The Alerts list, mock-up S-09 (docs/v2/mockups/studio.html, section "S-09 alerts"): heading and
 * the alert set button, the table (On, When this happens, Animation, Sound, Variations, Test and
 * Edit) and the line under it. What the Core cannot do yet (a set with no animations) keeps its
 * place and says so. "Set per reward" opens Channel rewards (S-14). "Browse all animations" opens
 * the Animation Studio library, and "Queues" the Studio's S-18, in the Studio window (edit-in-studio.ts).
 *
 * The alert set menu lists the built-in sets, then the streamer's own (mock-ups S-A15 and S-A16,
 * `animationSets.list`), and "Use" works the same for both.
 *
 * The big wins (S-09-wins, decision record 60) play only while their game is on: with it off, the row is
 * greyed and says "Slots is off" or "The heist is off". Big heist's summary names the heist's currency.
 *
 * "How they look" opens the theme in use at its alerts (S-O77, decision 76), and a row says so where its alert has HTML of its own.
 *
 * Decision 62 (UX-123): the rows sit under four headings, Twitch, Donations and Ko-fi, Big wins and
 * Catch-up (alerts-format.ts ALERT_GROUP). In a page under 760 px wide, Sound (and under 600 px,
 * Variations) moves under the animation's name, so Test and Edit stay in view.
 */
import { Fragment, useEffect, useState, type ReactElement, type ReactNode } from "react";
import { alertSummary, type AlertLookState, type AlertRow, type AnimationSet, type LookSummary } from "@showsteward/protocol";
import { Banner, Button, Icon, MenuButton, PageHeader, Switch, useToaster } from "@showsteward/ui";
import { artLook } from "../alert-looks/alert-looks-format.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { gameCurrencyName, gameOffWords, type PointsGame } from "../points/points-format.js";
import { LookSuggestionNotices } from "../widget-looks/look-suggestion-notice.js";
import { suggestionRoute } from "../widget-looks/suggestion-format.js";
import { AlertArt } from "./alert-art.js";
import { groupAlerts, variationsCell, type AlertTypeInfoMessage, type AnimationOption } from "./alerts-format.js";
import { useEditTheme } from "../overlays/edit-theme.js";
import type { PreviewedLook } from "../overlays/look-preview.js";
import type { EditorAt, EditorTab } from "../overlays/look-routes.js";
import { typePlace } from "../overlays/theme-places.js";
import { openInStudio } from "./edit-in-studio.js";
import type { AlertsLoad, AlertsReady } from "./alerts-view.js";
import { SoundsAlertGroup } from "../sounds/sounds-links.js";

const NO_LOOKS: readonly LookSummary[] = [];

/** The row's name as S-09 shows it: the type's label ("Cheer") for an alert named after its type. */
export const alertLabel = (row: Pick<AlertRow, "name">, info: AlertTypeInfoMessage | undefined): string =>
  info && row.name === `${info.label} alert` ? info.label : row.name;

export function animationById(data: AlertsReady, id: string | null | undefined): AnimationOption | undefined {
  if (!id) return undefined;
  for (const group of data.catalogue.groups) {
    const found = group.animations.find((a) => a.id === id);
    if (found) return found;
  }
  return undefined;
}

/** The game a big win's alert belongs to; null for every other alert. */
const ALERT_GAME: Readonly<Partial<Record<AlertRow["type"], PointsGame>>> = { "slots-jackpot": "slots", "big-heist": "heist" };

/** Whether the theme in use has HTML just for this alert. */
const hasOwnHtml = (looks: AlertLookState | null, id: string): boolean =>
  looks?.alerts.some((a) => a.id === id && a.hasCard && a.now.from === "alert") ?? false;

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
  onHtml,
  look,
}: {
  row: AlertRow;
  data: AlertsReady;
  reload: () => Promise<void>;
  game: GameWords | null;
  /** Opens the HTML that is just for this alert; null without any. */
  onHtml: (() => void) | null;
  /** HTML of the streamer's own that it has on stream. */
  look: PreviewedLook;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const info = data.catalogue.types.find((t) => t.key === row.type);
  const label = alertLabel(row, info);
  const [on, setOn] = useState(row.enabled);
  useEffect(() => setOn(row.enabled), [row.enabled]);
  const animation = animationById(data, row.animation?.id);
  const variations = variationsCell(row.variations.count, row.variations.by);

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

  async function test(): Promise<void> {
    try {
      const result = await bridge.request("alerts.test", { id: row.id });
      if (result.played.length) toaster.show({ kind: "done", title: `Test ${label.toLowerCase()} played`, text: result.message });
      else toaster.show({ kind: "warning", title: `The ${label} alert was not tested`, text: result.message });
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not test the ${label} alert`, text: failureText(err, "change") });
    }
  }

  /** "Set per reward": each reward's own animation is set on Channel rewards (S-14), in the Studio. */
  async function openRewards(): Promise<void> {
    try {
      await openInStudio(bridge, "#rewards");
    } catch {
      toaster.show({ kind: "problem", title: "The Studio did not open", text: "Try again in a moment." });
    }
  }

  let variationCell: ReactNode;
  if (row.variations.by === "per-reward") {
    variationCell = (
      <button className="alerts-link" type="button" onClick={() => void openRewards()}>
        {variations.text}
      </button>
    );
  } else if (variations.link) {
    variationCell = <a href={`#alerts/${encodeURIComponent(row.id)}/variations`}>{variations.text}</a>;
  } else {
    variationCell = <span className="dim">{variations.text}</span>;
  }

  const ownLook = onHtml && (
    <button className="alerts-link small al-own" type="button" onClick={onHtml}>
      HTML of its own
    </button>
  );

  return (
    <tr className={[on ? "" : "off", game?.off ? "is-game-off" : ""].filter(Boolean).join(" ") || undefined}>
      <td>
        <Switch label={`${label} alert on`} on={on} onChange={(next) => void setEnabled(next)} />
      </td>
      <td>
        <a className="alerts-name" href={`#alerts/${encodeURIComponent(row.id)}`}>
          <b>
            {info && <Icon name={info.icon} size="sm" />} {label}
          </b>
        </a>
        <div className="small muted alerts-summary">{info ? alertSummary(info, row.onlyFor, game?.currency) : ""}</div>
        {game?.off && <div className="small alerts-game-off">{game.off}</div>}
        {row.problem && (
          <div className="small alerts-problem">
            <Icon name="alert" size="sm" /> {row.problem}
          </div>
        )}
        {!row.editable && <div className="small alerts-problem">Changed in the rule editor: open it to see what it does.</div>}
      </td>
      <td>
        {row.animation ? (
          <div className="row">
            <AlertArt animation={animation} alert={row.type} look={look} icon={info?.icon ?? "film"} />
            <div className="col alerts-anim-cell">
              <span className="small">{row.animation.name}</span>
              {ownLook}
              <span className="small muted alerts-under">{row.sound ? `Sound: ${row.sound.name}` : "No sound"}</span>
              <span className="small alerts-under alerts-under-var">{variationCell}</span>
            </div>
          </div>
        ) : (
          <div className="col alerts-anim-cell">
            <span className="small dim">None this screen can show</span>
            <span className="small muted alerts-under">{row.sound ? `Sound: ${row.sound.name}` : "No sound"}</span>
            <span className="small alerts-under alerts-under-var">{variationCell}</span>
          </div>
        )}
      </td>
      <td className="small alerts-col-sound">{row.sound ? row.sound.name : <span className="dim">None</span>}</td>
      <td className="small alerts-col-var">{variationCell}</td>
      <td>
        <div className="row end alerts-row-actions">
          <Button label="Test" variant="ghost" size="sm" aria-label={`Test the ${label} alert`} onClick={() => void test()} />
          <a className="btn sm" href={`#alerts/${encodeURIComponent(row.id)}`} aria-label={`Edit the ${label} alert`}>
            Edit
          </a>
        </div>
      </td>
    </tr>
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
  const [edit, editDialog] = useEditTheme();
  const editAlerts = (at: EditorAt, tab: EditorTab | null = null): void => (looks ? edit(looks.theme, at, tab) : undefined);
  const gameWords = (type: AlertRow["type"]): GameWords | null => {
    const game = ALERT_GAME[type];
    return game ? { currency: gameCurrencyName(points, games, game), off: gameOffWords(games, game) } : null;
  };
  const setId = data?.list.set ?? null;
  // The streamer's own sets: fetched again whenever the alerts are (a set may have been made or renamed).
  const [ownSets, setOwnSets] = useState<readonly AnimationSet[]>([]);
  useEffect(() => {
    if (!data) return;
    let current = true;
    bridge.request("animationSets.list", {}).then(
      (list) => {
        if (current) setOwnSets(list.sets);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [bridge, data]);
  const setName = setId ? (data?.catalogue.sets.find((s) => s.id === setId)?.name ?? ownSets.find((s) => s.id === setId)?.name ?? setId) : null;

  /** Opens a Studio page; from the dashboard, in the Studio window. */
  async function open(route: string): Promise<void> {
    try {
      await openInStudio(bridge, route);
    } catch {
      toaster.show({ kind: "problem", title: "The Studio did not open", text: "Try again in a moment." });
    }
  }

  async function chooseSet(id: string, name: string): Promise<void> {
    try {
      const result = await bridge.request("alerts.useSet", { set: id });
      if (result.skipped.length === 0) toaster.show({ kind: "done", title: `All alerts now use the ${name} set` });
      else
        toaster.show({
          kind: "warning",
          title: `${result.changed} ${result.changed === 1 ? "alert now uses" : "alerts now use"} the ${name} set`,
          text: `${result.skipped.length} ${result.skipped.length === 1 ? "was" : "were"} left as ${result.skipped.length === 1 ? "it was" : "they were"}: ${result.skipped[0]?.reason ?? ""}`,
        });
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not use the ${name} set`, text: failureText(err, "change") });
    }
    await reload();
  }

  let panel: ReactNode;
  let problem: ReactNode = null;
  if (state.kind === "loading") {
    panel = (
      <div className="empty">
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
    panel = (
      <div className="empty">
        <Icon name="bell" size="xl" />
        <b>Nothing to show yet</b>
        <p>Your alerts appear here once they have loaded.</p>
      </div>
    );
  } else {
    const ready = state.data;
    const groups = groupAlerts(ready.list.alerts);
    panel = (
      <table className="table alerts-table">
        <caption className="sr-only">Your alerts</caption>
        <thead>
          <tr>
            <th scope="col" className="alerts-col-on">
              On
            </th>
            <th scope="col">When this happens</th>
            <th scope="col">Animation</th>
            <th scope="col" className="alerts-col-sound">
              Sound
            </th>
            <th scope="col" className="alerts-col-var">
              Variations
            </th>
            <th scope="col">
              <span className="sr-only">Test and edit</span>
            </th>
          </tr>
        </thead>
        {groups.map((group) => (
          <Fragment key={group.id}>
            {/* Decision record 66: Sounds sits after Big wins, before Catch-up. */}
            {group.id === "catch-up" && <SoundsAlertGroup open={(route) => void open(route)} />}
            <tbody className="alerts-group">
              <tr className="alerts-group-head">
                <th scope="colgroup" colSpan={6} id={`alerts-group-${group.id}`}>
                  {group.label}
                </th>
              </tr>
              {group.rows.map((row) => (
                <AlertRowView
                  key={row.id}
                  row={row}
                  data={ready}
                  reload={reload}
                  game={gameWords(row.type)}
                  look={artLook(
                    html,
                    looks?.alerts.find((a) => a.id === row.id),
                  )}
                  onHtml={hasOwnHtml(looks, row.id) ? () => editAlerts({ kind: "alert", alert: row.id, variation: null }, "html") : null}
                />
              ))}
            </tbody>
          </Fragment>
        ))}
        {!groups.some((g) => g.id === "catch-up") && <SoundsAlertGroup open={(route) => void open(route)} />}
      </table>
    );
  }

  return (
    <section className="alerts-page" aria-labelledby="alerts-title">
      <PageHeader
        title="Alerts"
        headingId="alerts-title"
        lead={
          setName ? (
            <>{`What appears on stream when something happens. Each alert already has an animation from the ${setName} set, so they work as they are.`}</>
          ) : (
            "What appears on stream when something happens. Each alert already has an animation, so they work as they are."
          )
        }
        actions={
          <>
            <MenuButton
              label="Alert set"
              align="right"
              heading="Use one set for every alert"
              trigger={
                <button className="btn" type="button">
                  <span>{setName ? `Alert set: ${setName}` : data ? "Alert set: mixed" : "Alert set"}</span>
                  <Icon name="down" size="sm" />
                </button>
              }
              items={() => [
                ...(data?.catalogue.sets ?? []).map((s) => ({
                  label: s.name,
                  checked: s.id === setId,
                  later: s.available ? undefined : "later version",
                  onSelect: () => void chooseSet(s.id, s.name),
                })),
                ...ownSets.map((s, i) => ({ label: s.name, checked: s.id === setId, divider: i === 0, onSelect: () => void chooseSet(s.id, s.name) })),
                { label: "Browse all animations", icon: "film" as const, divider: true, onSelect: () => void open("#animations") },
              ]}
            />
            <Button label="How they look" icon="palette" disabled={looks === null} onClick={() => editAlerts(typePlace("alert"))} />
          </>
        }
      />
      {editDialog}
      <LookSuggestionNotices type="alert" onLook={(s) => void open(suggestionRoute(s.id))} />
      <div role="status">{problem}</div>
      <div className="panel">{panel}</div>
      <p className="small dim alerts-foot">
        {"Alerts wait their turn in a queue. To change how they play and the gap between them, see "}
        <button className="alerts-link" type="button" onClick={() => void open("#queues")}>
          Queues
        </button>
        {". Test plays on your overlay only; nothing is sent to Twitch."}
      </p>
    </section>
  );
}
