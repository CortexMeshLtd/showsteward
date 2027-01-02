/**
 * D-04: the top bar's health pill opens "Connections": Twitch, OBS, the overlays, each donation
 * service set up ("Listening · last donation 9 minutes ago"), Plex and Decks when there are any, and
 * ShowSteward itself, each with a coloured dot and one line, and a Fix button where Diagnostics (S-23)
 * has a fix for it (the same actions and messages). Plex's Fix brings up its card on the dashboard
 * (X-04). "Open diagnostics" opens S-23 in the Studio.
 */
import type { ReactElement, ReactNode } from "react";
import type { HealthReport, MusicRouting, ObsWindowState, TwitchAuthState } from "@showsteward/protocol";
import { Button, Icon } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import type { HealthFix } from "../app-pages/app-pages-format.js";
import { useHealthFixRunner } from "../app-pages/health-fix-runner.js";
import { useMusicTopic } from "../music/topics.js";
import { Popover } from "./popover.js";
import { connectionRows, type ConnectionRow } from "./shell-format.js";

/** What opens somewhere else, or asks first, takes the pop-over away with it. */
const LEAVES: ReadonlySet<HealthFix["kind"]> = new Set(["open-studio", "plex-card", "obs-restart", "add-overlay"]);

/** What each dot means, for screen readers. */
const ROW_WORDS: Readonly<Record<ConnectionRow["tone"], string>> = {
  good: ": working",
  neutral: ": not set up or closed",
  warn: ": needs a look",
  bad: ": not working",
};

export function StatusPopover({
  pill,
  connection,
  health,
  obs,
  auth,
  musicSource = null,
}: {
  pill: ReactNode;
  connection: ConnectionState | null;
  health: HealthReport | null;
  obs: ObsWindowState | null;
  auth: TwitchAuthState | null;
  /** "ShowSteward Music" in OBS, for OBS's line; null while not known. */
  musicSource?: MusicRouting["source"] | null;
}): ReactElement {
  const bridge = useBridge();
  const fixer = useHealthFixRunner();
  const offline = connection !== "connected";
  const donations = useTopic("donations.state");
  const remote = useTopic("remote.state");
  const plex = useMusicTopic("plex.state");
  const looks = useTopic("widgetLooks.state");
  const alertLooks = useTopic("alertLooks.state");

  return (
    <>
      <Popover
        id="status-pop-button"
        trigger={pill}
        triggerClass="pill-button"
        triggerLabel="Connections: what ShowSteward is connected to"
        label="Connections"
        className="status-pop"
      >
        {(close) => {
          const rows =
            health && !offline ? connectionRows(health, obs, auth, musicSource, { donations, plex, remote, looks, alertLooks, now: Date.now() }) : [];
          return (
            <>
              <h4>Connections</h4>
              {offline ? (
                <p className="status-pop-note muted small">The background service is not answering, so nothing can be checked. ShowSteward keeps trying.</p>
              ) : rows.length === 0 ? (
                <p className="status-pop-note muted small">Checking…</p>
              ) : (
                <ul className="status-pop-list" aria-label="Connections">
                  {rows.map((row) => (
                    <li key={row.key} className="item" data-row={row.key}>
                      <span className={`dot ${row.tone}`} aria-hidden="true" />
                      <div className="grow">
                        <div className="t">
                          {row.title}
                          <span className="sr-only">{ROW_WORDS[row.tone]}</span>
                        </div>
                        <div className="s">{row.text}</div>
                      </div>
                      {row.fix && (
                        <Button
                          label={row.button ?? "Fix"}
                          size="sm"
                          aria-label={row.button ? `${row.button}: ${row.title}` : `Fix ${row.title}: ${row.fix.what.says}`}
                          title={row.fix.what.says}
                          busy={fixer.fixing === row.fix.check}
                          onClick={() => {
                            const { check, what } = row.fix!;
                            if (LEAVES.has(what.kind)) close();
                            void fixer.run(check, what);
                          }}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <hr />
              <button
                type="button"
                onClick={() => {
                  close();
                  void bridge.windows.open("studio", "#diagnostics");
                }}
              >
                <Icon name="help" size="sm" /> Open diagnostics
              </button>
            </>
          );
        }}
      </Popover>
      {fixer.dialog}
    </>
  );
}
