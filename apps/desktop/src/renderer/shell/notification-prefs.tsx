/**
 * X-08 "Notification preferences": Other messages, the last section of Warnings (decision 99). For each kind of event,
 * whether it shows in the app, goes to Windows (or macOS), and plays a sound, folded to one line; and "Quiet while live".
 * Saved in the `notifications` settings area, which the Core reads for every notice.
 *
 * Stream problems are told as the rest of that page (S-42) chooses, so they have no row here (decision record 58).
 *
 * Also X-11's "Show tips again" on General, which clears the `guidance` area's tipsDone.
 */
import { useId, type ReactElement } from "react";
import { NOTICE_EVENT_LABELS, parseNotificationPrefs, type NoticeEvent, type NoticeRoute, type NotificationPrefs } from "@showsteward/protocol";
import { Button, FoldRow, SettingRow, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { noticesWords, SHOWN_NOTICES } from "../warnings/warnings-format.js";
import { useGuidanceArea } from "./guidance.js";
import { useSettingsArea } from "./settings-area.js";

const COLUMNS: readonly { key: keyof NoticeRoute; label: (system: string) => string }[] = [
  { key: "app", label: () => "In the app" },
  { key: "system", label: (system) => system },
  { key: "sound", label: () => "Sound" },
];

/** "Windows" or "macOS": what the system column is called. Linux has notifications too. */
export function NotificationPrefsSection({
  connection,
  system,
  open,
  onOpen,
}: {
  connection: ConnectionState | null;
  system: string;
  open: boolean;
  onOpen: (open: boolean) => void;
}): ReactElement {
  const toaster = useToaster();
  const ids = useId();
  const offline = connection !== "connected";
  const [prefs, change] = useSettingsArea("notifications", parseNotificationPrefs, connection);

  const save = async (what: (prefs: NotificationPrefs) => NotificationPrefs): Promise<void> => {
    const problem = await change(what);
    if (problem) toaster.show({ kind: "problem", title: "Could not save that", text: problem });
  };
  const setRoute = (event: NoticeEvent, key: keyof NoticeRoute, on: boolean): void => {
    void save((now) => ({ ...now, events: { ...now.events, [event]: { ...now.events[event], [key]: on } } }));
  };

  return (
    <section className="sec" aria-labelledby={`${ids}-title`}>
      <h2 id={`${ids}-title`}>Other messages</h2>
      <div className="card setting-list">
        <div className="setting has-more">
          <FoldRow
            id="wn-notifications"
            title="Raids, donations, updates and more"
            text={prefs ? noticesWords(prefs, system) : "Where each one shows, and whether it plays a sound"}
            open={open}
            onOpen={onOpen}
            controls={`${ids}-part`}
          />
          {open && (
            <div className="setting-more folded-part" id={`${ids}-part`}>
              <p className="small muted">
                Toasts show at the bottom right of the window. {system} notifications are sent only when no ShowSteward window is on screen. Sounds play on this
                computer only, never on stream.
              </p>
              <table className="table notice-table">
                <thead>
                  <tr>
                    <th scope="col">Event</th>
                    {COLUMNS.map((c) => (
                      <th key={c.key} scope="col">
                        {c.label(system)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {SHOWN_NOTICES.map((event) => {
                    const words = NOTICE_EVENT_LABELS[event];
                    return (
                      <tr key={event}>
                        <th scope="row">
                          {words.label} {words.detail && <span className="dim small">{words.detail}</span>}
                        </th>
                        {COLUMNS.map((c) => (
                          <td key={c.key}>
                            <input
                              className="switch"
                              type="checkbox"
                              role="switch"
                              aria-label={`${words.label}: ${c.label(system)}`}
                              checked={prefs?.events[event][c.key] ?? false}
                              disabled={!prefs || offline}
                              onChange={(e) => setRoute(event, c.key, e.currentTarget.checked)}
                            />
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <SettingRow
          toggles
          title="Quiet while live"
          text="Only connection changes are shown while you are streaming. Everything else is still on your overlay."
          control={(names) => (
            <Switch
              {...names}
              on={prefs?.quietWhileLive ?? true}
              disabled={!prefs || offline}
              onChange={(on) => void save((now) => ({ ...now, quietWhileLive: on }))}
            />
          )}
        />
      </div>
    </section>
  );
}

/** X-11: "Show tips again" (the dashboard shows its three tips the next time it opens, or at once if it is open), and notes hidden with "Hide this" come back. */
export function ShowTipsAgain({ connection }: { connection: ConnectionState | null }): ReactElement {
  const toaster = useToaster();
  const [guidance, change] = useGuidanceArea(connection);
  const again = async (): Promise<void> => {
    const problem = await change({ tipsDone: false, hiddenNotes: [], chatNoteHidden: false });
    if (problem) toaster.show({ kind: "problem", title: "Could not do that", text: problem });
    else toaster.show({ kind: "done", title: "The tips and hidden notes show again" });
  };
  return (
    <SettingRow
      title="Dashboard tips"
      text="Three short tips that point out the status pill, Test and Studio, and any notes you hid."
      control={<Button label="Show tips again" icon="refresh" size="sm" disabled={connection !== "connected" || !guidance} onClick={() => void again()} />}
    />
  );
}
