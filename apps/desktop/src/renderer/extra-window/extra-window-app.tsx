/**
 * D-61 (decision 83): a window of the streamer's own, with its name and their panels and nothing else. The board is the
 * dashboard's (dashboard/dashboard-board.tsx); the grid icon in the title bar edits the window: its name, its panels,
 * and Delete window.
 *
 * What the app shows over the whole dashboard (panic, the pre-show questions, warnings and connection cards, setup, an
 * assistant's questions, notices and their sound) is on the dashboard only, which is always open while this is. Only
 * the rehearsal's stripe is on every window (D-47). A dialog, a drawer or a message a panel opens is in the window the
 * panel is in.
 *
 * Its address says which window it is (`#<id>`, `#<id>/edit` for one just made: window/extra-windows.ts). The id is only
 * looked up in the list; one that isn't there shows nothing, and the window process closes such a window.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import { MAX_EXTRA_WINDOW_NAME, type DashboardLayout, type ExtraWindow } from "@showsteward/protocol";
import { Banner, Button, Icon, MenuButton, ToastProvider, useToaster } from "@showsteward/ui";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { useAppearance } from "../appearance.js";
import { BridgeContext, useTopic } from "../bridge.js";
import { useChattersFromDashboard } from "../chat/chatters-feed.js";
import { useClockSetting } from "../clock.js";
import { useConnection } from "../connections/use-connection.js";
import { PanelBoard, roomOnBoard } from "../dashboard/dashboard-board.js";
import { withoutWindow, withWindow, withWindowLayout, withWindowName } from "../dashboard/extra-windows-model.js";
import { addPanel, panelsToAdd, putBack } from "../dashboard/layout-model.js";
import { usePanelTopics } from "../dashboard/panel-topics.js";
import { PANELS, type PanelData } from "../dashboard/panels.js";
import { useLayouts } from "../dashboard/use-layouts.js";
import { useLanguageSetting } from "../language-setting.js";
import { useMusicLive } from "../music/live.js";
import { useLayouts as useOverlayLayouts } from "../overlays/overlay-frame.js";
import { RehearsalQuestion, RehearsalStripe } from "../rehearsal/rehearsal-ui.js";
import { SetupUnfinished, WizardHere } from "../setup/setup-links.js";
import { CONNECTION_LOOK } from "../status/format.js";
import { tellWindows } from "../shell/between-windows.js";
import { LeaveGuardHost } from "../shell/leave-guard.js";
import { useTestMode } from "../shell/test-menu.js";
import { keptToast } from "../shell/why-not.js";

/** Which window this is, and whether it was just made. Loaded again (its page stopped), it is only opened. */
function readAddress(): { id: string; made: boolean } {
  const [id = "", then] = location.hash.slice(1).split("/");
  if (then) history.replaceState(null, "", `#${id}`);
  return { id, made: then === "edit" };
}

export function ExtraWindowApp({ bridge }: { bridge: ShowStewardBridge }): ReactElement {
  const [{ id, made }] = useState(readAddress);
  return (
    <BridgeContext.Provider value={bridge}>
      <ToastProvider reword={keptToast} problemLifetimeMs={30_000}>
        <Shell bridge={bridge} id={id} made={made} />
        <LeaveGuardHost />
        <RehearsalQuestion />
      </ToastProvider>
    </BridgeContext.Provider>
  );
}

function Shell({ bridge, id, made }: { bridge: ShowStewardBridge; id: string; made: boolean }): ReactElement {
  const connection = useConnection();
  useClockSetting(bridge, connection);
  useLanguageSetting(bridge, connection);
  useAppearance(bridge, connection);
  const toaster = useToaster();
  const { layouts, change, settled } = useLayouts(bridge, connection, "extra");
  const at = layouts.windows.findIndex((w) => w.id === id);
  const shown = at === -1 ? null : layouts.windows[at]!;
  const [editing, setEditing] = useState(made);
  const editButton = useRef<HTMLButtonElement>(null);

  const topics = usePanelTopics(bridge);
  const chatters = useChattersFromDashboard(connection, topics.auth);
  const testMode = useTestMode(connection);
  const overlayLayouts = useOverlayLayouts(connection);
  const musicRouting = useMusicLive("music.routing", connection);
  const setup = useTopic("setup.state");
  const unfinished = connection === "connected" && setup !== null && setup.status !== "finished";
  const data: PanelData = {
    ...topics,
    connection,
    testMode,
    chatters,
    overlayLayouts,
    musicSource: connection === "connected" ? (musicRouting.value?.source ?? null) : null,
  };

  const name = shown?.name ?? null;
  useEffect(() => {
    document.title = name === null ? "ShowSteward" : `${name} · ShowSteward`;
  }, [name]);

  const setLayout = (next: (now: DashboardLayout) => DashboardLayout): void => change((now) => withWindowLayout(now, id, next));

  const done = (): void => {
    setEditing(false);
    editButton.current?.focus();
    void settled().then((result) => {
      if (result === "saved") toaster.show({ kind: "done", title: "Window saved" });
      else if (result === "waiting")
        toaster.show({
          kind: "warning",
          title: "Window not saved yet",
          text: "It is kept as it is here, and saved when ShowSteward's background service is back.",
        });
    });
  };

  /** Once the Core has the list without it the window process closes this window; the dashboard says so, with Undo. */
  const remove = async (gone: ExtraWindow): Promise<void> => {
    tellWindows({ what: "window-deleted", window: gone, at });
    change((now) => withoutWindow(now, id));
    const saved = await settled();
    if (saved === "saved") return;
    tellWindows({ what: "window-kept", id });
    change((now) => withWindow(now, gone, at));
    if (saved === "waiting")
      toaster.show({ kind: "problem", title: "The window was not deleted", text: "ShowSteward's background service isn't running. Try again in a moment." });
  };

  return (
    <SetupUnfinished value={unfinished}>
      <WizardHere value={false}>
        <header className="titlebar">
          <span className="brand">ShowSteward</span>
          <span className="title" id="view-title">
            {name}
          </span>
          {shown && (
            <button
              ref={editButton}
              type="button"
              id="edit-window-button"
              className={editing ? "btn ghost icon sm extra-edit on" : "btn ghost icon sm extra-edit"}
              title="Edit window"
              aria-label="Edit window"
              aria-pressed={editing}
              onClick={() => setEditing((on) => !on)}
            >
              <Icon name="grid" size="sm" />
            </button>
          )}
        </header>
        <RehearsalStripe />
        <div className="window-body">
          <div className="main-col">
            <h1 className="sr-only">{name}</h1>
            {shown && editing && (
              <EditBar
                shown={shown}
                nameFirst={made}
                onName={(typed) => change((now) => withWindowName(now, id, typed))}
                onLayout={setLayout}
                onDelete={() => void remove(shown)}
                onDone={done}
              />
            )}
            {/* Opened while the service is away, its name and panels can't be read: without this it would be empty. Once it
                has its panels they say so themselves, and the dashboard has this over all of it. */}
            <div role="status">
              {!shown && connection !== null && connection !== "connected" && (
                <Banner
                  tone={CONNECTION_LOOK[connection].tone}
                  title={CONNECTION_LOOK[connection].title}
                  text={CONNECTION_LOOK[connection].text}
                  icon={connection === "connecting" ? "wifi" : "alert"}
                  className="strip"
                />
              )}
            </div>
            <main className="content dash-content" id="content" tabIndex={-1}>
              {shown && (
                <PanelBoard
                  place="window"
                  owner={id}
                  name="window"
                  layout={shown.layout}
                  onLayout={(next) => setLayout(() => next)}
                  onPutBack={(panel, before) => setLayout((now) => putBack(now, panel, before))}
                  editing={editing}
                  onEditing={setEditing}
                  data={data}
                />
              )}
            </main>
          </div>
        </div>
      </WizardHere>
    </SetupUnfinished>
  );
}

/** The bar under the title bar while the window is edited. Each change is kept as it is made; Done only ends it. */
function EditBar({
  shown,
  nameFirst,
  onName,
  onLayout,
  onDelete,
  onDone,
}: {
  shown: ExtraWindow;
  /** A window just made: its name is selected, ready to be typed over. */
  nameFirst: boolean;
  onName: (typed: string) => void;
  onLayout: (next: (now: DashboardLayout) => DashboardLayout) => void;
  onDelete: () => void;
  onDone: () => void;
}): ReactElement {
  // As typed: the window keeps its last name while the box is empty, and the box shows it again once it is left.
  const [typed, setTyped] = useState(shown.name);
  const box = useRef<HTMLInputElement>(null);
  const first = useRef(nameFirst);
  useEffect(() => {
    if (!first.current) return;
    first.current = false;
    box.current?.focus();
    box.current?.select();
  }, []);
  const toAdd = panelsToAdd(shown.layout);
  return (
    <div className="edit-bar" role="region" aria-label="Editing window" id="edit-bar">
      <label className="extra-name">
        <span className="label">Name</span>
        <input
          ref={box}
          className="input"
          id="window-name"
          value={typed}
          maxLength={MAX_EXTRA_WINDOW_NAME}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setTyped(event.currentTarget.value);
            onName(event.currentTarget.value);
          }}
          onBlur={() => setTyped(shown.name)}
        />
      </label>
      <MenuButton
        label="Add a panel"
        heading="Add a panel"
        align="left"
        className="extra-add"
        trigger={
          <button type="button" className="btn sm" disabled={toAdd.length === 0} title={toAdd.length === 0 ? "Every panel is in this window" : undefined}>
            <Icon name="plus" size="sm" />
            <span>Add panel</span>
          </button>
        }
        items={() =>
          toAdd.map((panel) => ({
            id: panel,
            label: PANELS[panel].title,
            icon: PANELS[panel].icon,
            onSelect: () => {
              const room = roomOnBoard(shown.layout);
              onLayout((now) => addPanel(now, panel, room));
            },
          }))
        }
      />
      <span className="spacer" />
      <Button label="Delete window" icon="trash" variant="ghost" size="sm" onClick={onDelete} />
      <Button label="Done" variant="primary" size="sm" onClick={onDone} />
    </div>
  );
}
