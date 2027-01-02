/**
 * D-01's ad chip ("Next ad in 12:40") and the Advertisements pop-over it opens (D-14): the next
 * scheduled ad, its length, the pre-roll free time and the snoozes left, "Snooze the next ad", and
 * "Run an ad now" with D-14's five lengths, each asked first (X-07's "Run a 90-second ad now?").
 *
 * Shown only while live on a channel Twitch runs ads for. Without Twitch's ads permission the
 * chip says "Ads" and the pop-over offers "Allow on Twitch" (X-03), as the rest of the app does.
 * Keyboard: Enter or Space opens it, the arrow keys move between its buttons, Esc closes it and
 * puts the focus back on the chip.
 *
 * The Ads panel (ads-panel.tsx, D-24-panels) shows the same: it uses `useAdActions` and `AdsMenu` from here.
 */
import { useState, type ReactElement, type ReactNode } from "react";
import type { StreamStats, TwitchAuthState } from "@showsteward/protocol";
import { Icon, useConfirm, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { errorWords, PermissionOff, usePermissionAsk } from "../connections/twitch-shared.js";
import { useNow } from "../connections/use-now.js";
import { Popover } from "../shell/popover.js";
import { AD_RUN_LENGTHS, AD_SNOOZE_MINUTES, adChip, adMenuRows, lengthWords, runLabel, runLook, runQuestion, snoozeLook } from "./stream-stats-format.js";

/** What D-14 says without Twitch's ads permission, over "Allow on Twitch". */
export const ADS_PERMISSION_WORDS = "ShowSteward needs Twitch's permission to show when the next ad is, snooze it and run one.";

export interface AdActions {
  /** X-07's "Run a 90-second ad now?" first, then the ad, with a toast saying how it went. */
  run: (seconds: number) => Promise<void>;
  /** Snooze Next Ad, with a toast saying how it went. */
  snooze: () => Promise<void>;
  /** A snooze is on its way. */
  busy: boolean;
  /** Asks Twitch for the ads permission (X-03). */
  allow: () => void;
  /** Not now was the answer: X-03's "Ads are switched off in ShowSteward" stands where Allow on Twitch was. */
  switchedOff: boolean;
  /** The question and the permission dialog: draw them where the actions are used. */
  dialogs: ReactNode;
}

/** D-14's actions, shared by the pop-over and the Ads panel. */
export function useAdActions(auth: TwitchAuthState | null): AdActions {
  const bridge = useBridge();
  const toaster = useToaster();
  const [needs, askDialog] = usePermissionAsk(auth);
  const [confirm, confirmDialog] = useConfirm();
  const [busy, setBusy] = useState(false);
  const [switchedOff, setSwitchedOff] = useState(false);
  const allow = async (): Promise<void> => setSwitchedOff(!(await needs("ads")));

  const run = async (seconds: number): Promise<void> => {
    const ok = await confirm({
      title: runQuestion(seconds),
      body: "Viewers without Turbo or a sub will see ads straight away. Twitch then makes you wait before the next one, usually 8 minutes.",
      confirmLabel: "Run ad",
      tone: "primary",
    });
    if (!ok) return;
    try {
      const result = await bridge.request("ads.start", { seconds });
      toaster.show({
        kind: "done",
        title: `Ad started · ${lengthWords(result.lengthSeconds || seconds)}`,
        ...(result.message ? { text: result.message } : {}),
      });
    } catch (err) {
      toaster.show({ kind: "problem", title: "The ad did not start", text: errorWords(err) });
    }
  };

  const snooze = async (): Promise<void> => {
    setBusy(true);
    try {
      await bridge.request("ads.snooze", {});
      toaster.show({ kind: "done", title: `Next ad snoozed by ${AD_SNOOZE_MINUTES} minutes` });
    } catch (err) {
      toaster.show({ kind: "problem", title: "The next ad was not snoozed", text: errorWords(err) });
    } finally {
      setBusy(false);
    }
  };

  const dialogs =
    askDialog || confirmDialog ? (
      <>
        {confirmDialog}
        {askDialog}
      </>
    ) : null;
  return { run, snooze, busy, allow: () => void allow(), switchedOff, dialogs };
}

export function AdsPopover({ stats, live, auth }: { stats: StreamStats | null; live: boolean; auth: TwitchAuthState | null }): ReactElement | null {
  const actions = useAdActions(auth);
  const now = useNow(live && stats?.ads ? 1_000 : null);
  const look = adChip(stats, live, now);
  if (!look || !stats) return actions.dialogs ? <>{actions.dialogs}</> : null;

  return (
    <>
      <Popover
        id="ads-button"
        trigger={
          <>
            <Icon name="megaphone" size="sm" />
            <span>
              <span className="adchip-words">{look.words}</span>
              {look.time !== null && (
                <>
                  {" "}
                  <b className="num">{look.time}</b>
                </>
              )}
            </span>
            <Icon name="down" size="sm" />
          </>
        }
        triggerClass="adchip"
        triggerLabel="Advertisements"
        label="Advertisements"
        className="ads-pop"
      >
        {(close) =>
          look.kind === "permission" ? (
            <>
              <h4>Advertisements</h4>
              {/* Stays open while it asks: Not now is answered here, and Carry on comes back to the menu. */}
              {actions.switchedOff ? (
                <PermissionOff feature="ads" onAsk={actions.allow} />
              ) : (
                <>
                  <p className="ads-pop-note small muted">{ADS_PERMISSION_WORDS}</p>
                  <button type="button" onClick={actions.allow}>
                    <Icon name="external" size="sm" /> Allow on Twitch
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <h4>Advertisements</h4>
              <AdsMenu
                place="pop"
                stats={stats}
                now={now}
                busy={actions.busy}
                onSnooze={() => {
                  close();
                  void actions.snooze();
                }}
                onRun={(seconds) => {
                  close();
                  void actions.run(seconds);
                }}
              />
            </>
          )
        }
      </Popover>
      {actions.dialogs}
    </>
  );
}

/**
 * D-14's four figures, Snooze the next ad, and Run an ad now. `place`: "pop" draws them as the pop-over's menu
 * (D-14); "panel" as the Ads panel's (D-24-panels), with buttons and figures that take their form from its width.
 */
export function AdsMenu({
  place,
  stats,
  now,
  busy,
  onSnooze,
  onRun,
}: {
  place: "pop" | "panel";
  stats: StreamStats;
  now: number;
  busy: boolean;
  onSnooze: () => void;
  onRun: (seconds: number) => void;
}): ReactElement {
  const snooze = snoozeLook(stats, now);
  const run = runLook(stats, now);
  const pop = place === "pop";
  // The pop-over and the panel can both be open: each has its own ids.
  const id = pop ? "ads" : "ads-panel";
  const snoozeButton = (
    <button
      type="button"
      id={`${id}-snooze`}
      className={pop ? undefined : "btn sm"}
      disabled={!snooze.enabled || busy}
      aria-describedby={snooze.why ? `${id}-snooze-why` : undefined}
      onClick={onSnooze}
    >
      <Icon name="clock" size="sm" /> Snooze the next ad <span className={pop ? "hint" : "dim"}>{AD_SNOOZE_MINUTES} min</span>
    </button>
  );
  return (
    <>
      <dl className={pop ? "ads-pop-rows" : "ads-panel-figures"}>
        {adMenuRows(stats, now).map((row) => (
          <div key={row.key} className={pop ? "row between" : "ads-panel-figure"} data-row={row.key}>
            <dt className="muted">{row.label}</dt>
            <dd>
              <b className={row.num ? "num" : undefined}>{row.value}</b>
            </dd>
          </div>
        ))}
      </dl>
      {pop ? (
        <>
          <hr />
          {snoozeButton}
        </>
      ) : (
        <div className="row wrap ads-panel-snooze">{snoozeButton}</div>
      )}
      {snooze.why && (
        <p className={pop ? "ads-pop-note small muted" : "ads-panel-note small muted"} id={`${id}-snooze-why`}>
          {snooze.why}
        </p>
      )}
      <h4>Run an ad now</h4>
      <div
        className={pop ? "row wrap ads-run" : "row wrap ads-panel-run"}
        role="group"
        aria-label="Run an ad now"
        aria-describedby={run.why ? `${id}-run-why` : undefined}
      >
        {AD_RUN_LENGTHS.map((seconds) => (
          <button
            key={seconds}
            type="button"
            className="btn sm"
            aria-label={runQuestion(seconds).slice(0, -1)}
            disabled={!run.enabled}
            onClick={() => onRun(seconds)}
          >
            {runLabel(seconds)}
          </button>
        ))}
      </div>
      {run.why && (
        <p className={pop ? "ads-pop-note small muted" : "ads-panel-note small muted"} id={`${id}-run-why`}>
          {run.why}
        </p>
      )}
    </>
  );
}
