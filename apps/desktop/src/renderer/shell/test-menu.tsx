/**
 * D-21: "Send a test" (a pretend follow, sub, gift, cheer, raid or donation on the overlay, or a
 * few made-up chat lines in the chat log) and the Test mode switch, with its banner under the top
 * bar while it is on. Test alerts play on the overlay only; in test mode every rule runs as a test,
 * so alerts and commands play but nothing is sent to Twitch. "A sound" (D-54, decision record 66) plays the most
 * played sound at once on the overlay, skipping the queue, and says what the Core answered.
 */
import { useEffect, useState, type ReactElement } from "react";
import { Button, Icon, useToaster, type IconName, type MenuItem } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { askToRehearse, useLiveForRehearsal, useRehearsing } from "../rehearsal/rehearsal-ui.js";
import { Popover } from "./popover.js";
import { TEST_SENDS, type TestSend } from "./shell-format.js";

const errorText = (err: unknown): string => {
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : "The background service did not answer. Try again.";
};

/** Test mode as the Core has it (off until it says otherwise). */
export function useTestMode(connection: ConnectionState | null): boolean {
  const bridge = useBridge();
  const [on, setOn] = useState(false);
  useEffect(() => bridge.subscribe("testMode.state", ({ on: now }) => setOn(now)), [bridge]);
  // Not connected: the Core may have restarted (test mode starts off), so show it off until told.
  return connection === "connected" && on;
}

/** What the Test menu does, for its pop-over and for a panel's More menu once Test has moved there (UX-009). */
export interface TestActions {
  offline: boolean;
  /** D-47: with no running order, Rehearse is in the menu. Not while live. */
  canRehearse: boolean;
  send: (kind: TestSend) => Promise<void>;
  setTestMode: (on: boolean) => Promise<void>;
}

export function useTestActions(connection: ConnectionState | null): TestActions {
  const bridge = useBridge();
  const toaster = useToaster();
  const offline = connection !== "connected";
  const shows = useTopic("shows.state");
  const live = useLiveForRehearsal();
  const rehearsing = useRehearsing();
  const canRehearse = shows !== null && shows.shows.length === 0 && !live && !rehearsing;

  const send = async (kind: TestSend): Promise<void> => {
    try {
      if (kind === "chat") {
        const { added } = await bridge.request("chat.testLines", {});
        toaster.show({ kind: "done", title: added > 0 ? "Test chat lines added" : "No test chat lines were added", text: "They are marked as tests in Chat." });
        return;
      }
      if (kind === "sound") {
        const result = await bridge.request("sounds.test", {});
        toaster.show({ kind: result.ok ? "done" : "problem", title: result.message });
        return;
      }
      const result = await bridge.request("alerts.test", { kind });
      toaster.show({ kind: result.played.length > 0 ? "done" : "problem", title: result.message });
    } catch (err) {
      toaster.show({ kind: "problem", title: "ShowSteward could not send the test", text: errorText(err) });
    }
  };

  const setTestMode = async (on: boolean): Promise<void> => {
    try {
      await bridge.request("testMode.set", { on });
    } catch (err) {
      toaster.show({ kind: "problem", title: on ? "Test mode did not turn on" : "Test mode did not turn off", text: errorText(err) });
    }
  };

  return { offline, canRehearse, send, setTestMode };
}

/**
 * UX-009: the Test menu as the second list of "Test" in a panel's More menu: the same sends, Rehearse, and Test mode
 * as an on/off item.
 */
export function testMenuItems(actions: TestActions, testMode: boolean): MenuItem[] {
  const off = actions.offline ? { later: "Not connected" } : {};
  return [
    ...TEST_SENDS.map((item) => ({ label: item.label, icon: item.icon as IconName, ...off, onSelect: () => void actions.send(item.kind) })),
    ...(actions.canRehearse ? [{ label: "Rehearse", icon: "film" as const, ...off, onSelect: () => askToRehearse(null, null) }] : []),
    { label: "Test mode", toggle: true, checked: testMode, divider: true, ...off, onSelect: () => void actions.setTestMode(!testMode) },
  ];
}

/**
 * `id`: the button's id. The Activity panel (D-19) has its own Test button beside the top bar's,
 * so each needs its own. `short`: the narrow form, the flag alone (UX-009).
 */
export function TestMenu({
  connection,
  testMode,
  id = "test-menu-button",
  short = false,
}: {
  connection: ConnectionState | null;
  testMode: boolean;
  id?: string;
  short?: boolean;
}): ReactElement {
  const { offline, canRehearse, send, setTestMode } = useTestActions(connection);

  return (
    <Popover
      id={id}
      trigger={
        short ? (
          <Icon name="flag" size="sm" />
        ) : (
          <>
            <Icon name="flag" size="sm" />
            <span>Test</span>
            <Icon name="down" size="sm" />
          </>
        )
      }
      triggerClass={[short ? "btn sm ghost icon test-trigger" : "btn sm ghost test-trigger", testMode && "on"].filter(Boolean).join(" ")}
      triggerLabel={testMode ? "Test (test mode is on)" : "Test"}
      label="Send a test"
      className="test-menu"
    >
      {(close) => (
        <>
          <h4>Send a test</h4>
          {TEST_SENDS.map((item) => (
            <button
              key={item.kind}
              type="button"
              disabled={offline}
              onClick={() => {
                close();
                void send(item.kind);
              }}
            >
              <Icon name={item.icon as IconName} size="sm" /> {item.label}
            </button>
          ))}
          {canRehearse && (
            <button
              type="button"
              className="test-rehearse"
              disabled={offline}
              onClick={() => {
                close();
                askToRehearse(null, null);
              }}
            >
              <Icon name="film" size="sm" /> Rehearse
            </button>
          )}
          <hr />
          <label className="setting test-mode-row">
            <div className="grow">
              <b>Test mode</b>
              <span>Nothing is sent to Twitch</span>
            </div>
            <input
              className="switch"
              type="checkbox"
              role="switch"
              checked={testMode}
              disabled={offline}
              onChange={(event) => void setTestMode(event.currentTarget.checked)}
            />
          </label>
        </>
      )}
    </Popover>
  );
}

/** D-21's words while test mode is on: the banner's, and the compact strip's. */
export const TEST_MODE_WORDS = "Test mode is on. Alerts and commands play, but nothing is sent to Twitch.";

/** D-21's banner under the top bar while test mode is on. */
export function TestModeBanner({ on }: { on: boolean }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  if (!on) return null;
  return (
    <div className="test-banner" role="status" id="test-banner">
      <Icon name="flag" size="sm" />
      <span className="grow">{TEST_MODE_WORDS}</span>
      <Button
        label="Turn off"
        size="sm"
        onClick={() =>
          void bridge
            .request("testMode.set", { on: false })
            .catch((err: unknown) => toaster.show({ kind: "problem", title: "Test mode did not turn off", text: errorText(err) }))
        }
      />
    </div>
  );
}
