/**
 * Choose your alerts (W-09): every alert as the theme just chosen has it (decision 92), each with its switch and Play, which
 * sends it to OBS as a test. A switch works at once, as on the Alerts page. Continue and Skip change nothing more: what an
 * alert says, how loud it is and another animation for it are in the Studio.
 */
import { useCallback, useEffect, useState, type ReactElement } from "react";
import { alertSummary, builtInAnimation, type AlertRow, type AlertsList, type LookSummary, type ThemeAlert } from "@showsteward/protocol";
import { Banner, Button, Icon, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { artLook } from "../alert-looks/alert-looks-format.js";
import { useAlertCatalogue } from "../alert-looks/alert-sound.js";
import { AlertArt } from "../alerts/alert-art.js";
import { alertLabel, groupAlerts, type AlertTypeInfoMessage } from "../alerts/alerts-format.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import type { PreviewedLook } from "../overlays/look-preview.js";
import { gameCurrencyName } from "../points/points-format.js";
import { useThemeAlerts } from "../overlays/theme-alerts-data.js";
import { plays } from "../overlays/theme-alerts-format.js";
import { playedWords } from "./alerts-format.js";
import { AwayNote, StepFailed, useStepSave } from "./look-shared.js";
import { SetupFrame } from "./setup-frame.js";
import type { SetupStepProps } from "./setup-step.js";

const NO_LOOKS: readonly LookSummary[] = [];

/** The alerts as the Core has them, read again after every change to them. */
function useAlertsNow(connection: ConnectionState | null): { list: AlertsList | null; unread: string | null; load: () => Promise<void> } {
  const bridge = useBridge();
  const [list, setList] = useState<AlertsList | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const load = useCallback(async (): Promise<void> => {
    try {
      setList(await bridge.request("alerts.list", {}));
      setUnread(null);
    } catch (err) {
      setUnread(failureText(err, "change"));
    }
  }, [bridge]);
  useEffect(() => {
    if (connection === "connected") void load();
  }, [connection, load]);
  useEffect(
    () =>
      bridge.subscribe("settings.changed", ({ area }) => {
        if (area === "rules") void load();
      }),
    [bridge, load],
  );
  return { list, unread, load };
}

export function AlertsStep({ connection, back, done, skip }: SetupStepProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const { list, unread, load } = useAlertsNow(connection);
  const catalogue = useAlertCatalogue();
  const looks = useTopic("alertLooks.state");
  const html = useTopic("widgetLooks.state")?.looks ?? NO_LOOKS;
  const theme = looks?.theme ?? null;
  const themed = useThemeAlerts(theme?.id ?? null, connection);
  const points = useTopic("points.state");
  const games = useTopic("games.state");
  const [playing, setPlaying] = useState(false);
  const save = useStepSave();
  const away = connection !== "connected";

  const go = (): void =>
    void save.run(async () => {
      await done();
      return null;
    });

  const play = async (row: AlertRow, label: string): Promise<void> => {
    if (playing) return;
    setPlaying(true);
    try {
      // With no overlay open nothing is sent, so what is said not to have played doesn't come up later.
      const { played, message, noPage = false } = await bridge.request("alerts.test", { id: row.id, onlyIfOpen: true });
      // Answered: another can be played while OBS is read. Asked afresh, as it may have opened, or the source been added, a moment ago.
      setPlaying(false);
      const [obs, check] = await Promise.all([bridge.request("obs.getState", {}).catch(() => null), bridge.request("obs.checkSources", {}).catch(() => null)]);
      const nothing = played.length === 0;
      // In no scene at all, the step before this one adds it. Otherwise what stopped it is said as it is.
      const nowhere = nothing && check?.overlay?.status === "missing";
      if (nothing && !noPage && !nowhere) toaster.show({ kind: "problem", title: "Nothing played", text: message.replace(/^No test was played\. /, "") });
      else toaster.show(playedWords(label, !noPage && !nowhere, obs, check));
    } catch (err) {
      toaster.show({ kind: "problem", title: "Nothing played", text: failureText(err, "change") });
    } finally {
      setPlaying(false);
    }
  };

  if (save.problem) return <StepFailed step="alerts" problem={save.problem} onRetry={go} onSkip={skip} onBack={() => save.setProblem(null)} />;
  return (
    <SetupFrame
      step="alerts"
      heading="Choose your alerts"
      lead={`They look and sound as ${theme?.name ?? "your theme"} has them. Switch off any you don't want, and press play to see one in OBS.`}
      onBack={back}
      onSkip={() => void skip()}
      primary={<Button label="Continue" variant="primary" busy={save.busy} disabled={away || list === null} onClick={go} />}
    >
      {unread && connection === "connected" && (
        <Banner
          tone="warn"
          title="Your alerts could not be loaded"
          text={unread}
          asWritten
          actions={<Button label="Try again" size="sm" onClick={() => void load()} />}
        />
      )}
      {groupAlerts(list?.alerts ?? []).map((group) => (
        <section key={group.id} className="alerts-group" aria-labelledby={`setup-alerts-${group.id}`}>
          <h2 id={`setup-alerts-${group.id}`}>{group.label}</h2>
          <ul className="panel alerts-rows">
            {group.rows.map((row) => (
              <StepRow
                key={row.id}
                row={row}
                info={catalogue?.types.find((t) => t.key === row.type)}
                themed={themed.alerts?.find((a) => a.alert === row.id && a.variation === null)}
                look={artLook(
                  html,
                  looks?.alerts.find((a) => a.id === row.id),
                )}
                currency={row.type === "big-heist" ? gameCurrencyName(points, games, "heist") : row.currency}
                away={away}
                onPlay={(label) => void play(row, label)}
              />
            ))}
          </ul>
        </section>
      ))}
      <p className="small dim">What each one says, how loud it is and another animation for it are in the Studio, in Alerts and in Themes.</p>
      <AwayNote connection={connection} />
    </SetupFrame>
  );
}

function StepRow({
  row,
  info,
  themed,
  look,
  currency,
  away,
  onPlay,
}: {
  row: AlertRow;
  info: AlertTypeInfoMessage | undefined;
  themed: ThemeAlert | undefined;
  look: PreviewedLook;
  /** What its "Only from" is in, for money and points. */
  currency: string | undefined;
  away: boolean;
  onPlay: (label: string) => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [on, setOn] = useState(row.enabled);
  useEffect(() => setOn(row.enabled), [row.enabled]);
  const label = alertLabel(row, info);
  const animation = themed && plays(themed);
  const turn = async (next: boolean): Promise<void> => {
    setOn(next);
    try {
      await bridge.request("alerts.setEnabled", { id: row.id, enabled: next });
    } catch (err) {
      setOn(!next);
      toaster.show({
        kind: "problem",
        title: next ? `Could not switch the ${label} alert on` : `Could not switch the ${label} alert off`,
        text: failureText(err, "change"),
      });
    }
  };
  return (
    <li className={on ? "alerts-row" : "alerts-row off"} data-alert={row.id}>
      <AlertArt
        animation={animation === undefined ? null : { id: animation, set: builtInAnimation(animation)?.set ?? null, forAlert: row.type }}
        alert={row.type}
        look={look}
        icon={info?.icon ?? "film"}
      />
      <span className="grow">
        <b>{label}</b>
        <small>{info && alertSummary(info, row.onlyFor, currency)}</small>
      </span>
      <button
        type="button"
        className="btn icon sm"
        aria-label={`Play the ${label} alert in OBS`}
        title={on ? "Play it in OBS" : "Switch it on to play it"}
        disabled={away || !on}
        onClick={() => onPlay(label)}
      >
        <Icon name="play" size="sm" />
      </button>
      <Switch label={`${label} alert on`} on={on} disabled={away} onChange={(next) => void turn(next)} />
    </li>
  );
}
