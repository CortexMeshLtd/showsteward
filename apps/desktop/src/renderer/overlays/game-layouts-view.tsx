/**
 * S-O80 Game layouts (decision 77), at #game-layouts: a row for each game with its layouts and its theme,
 * picked from the groups made on Overlay layouts (S-O81) and the themes there are. The game is put on
 * stream from the Dashboard's top bar (D-58), a deck button or a hotkey, never from here; changing the
 * one that is on stream shows at once, and the page says so. A game has nothing to do with Twitch's category.
 *
 * Export… in a game's menu (S-O82) saves it as a file, and Import a game… (S-O83) checks one, chosen or dropped on the
 * window, before anything is added (decision 78).
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import {
  DEFAULT_LAYOUT_GROUP_NAME,
  GAME_FILE_EXTENSION,
  GAME_LAYOUT_LIMITS,
  gameLayoutNameProblem,
  mayBeGame,
  type GameLayoutInfo,
  type GameLayoutRemoved,
  type LayoutGroupInfo,
} from "@showsteward/protocol";
import { Button, Chip, EmptyState, Icon, MenuButton, PageHeader, useToaster } from "@showsteward/ui";
import type { ConnectionState, PickedFile } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { ExportGame } from "./game-export-dialog.js";
import { ImportGameDialog } from "./game-import-dialog.js";
import { useGameLayouts } from "./game-layouts-data.js";
import { layoutsToOffer, themeChoices, WRONG_WORDS } from "./game-layouts-format.js";
import { NameDialog } from "./name-dialog.js";
import { useThemeData } from "./own-themes-data.js";
import { themeNameOf } from "./own-themes-format.js";
import type { FileToCheck } from "./use-file-check.js";
import { useWindowFileDrop } from "./window-file-drop.js";

/** A select's value for Default, whose id is null, and for what has been deleted. No id has a colon. */
const DEFAULT = ":default";
const GONE = ":gone";
const groupId = (value: string): string | null => (value === DEFAULT ? null : value);

type Themes = ReturnType<typeof themeChoices>;
type OpenDialog = { kind: "add" } | { kind: "rename" | "export"; game: GameLayoutInfo } | { kind: "import"; chosen: FileToCheck };

function GroupOptions({ groups }: { groups: readonly LayoutGroupInfo[] }): ReactElement {
  return (
    <>
      {groups.map((g) => (
        <option key={g.id ?? DEFAULT} value={g.id ?? DEFAULT}>
          {g.name}
        </option>
      ))}
    </>
  );
}

function ThemeOptions({ themes }: { themes: Themes }): ReactElement {
  return (
    <>
      {themes.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </>
  );
}

const OnStream = (): ReactElement => (
  <Chip tone="accent">
    <>
      <span className="dot live" aria-hidden="true" /> On stream
    </>
  </Chip>
);

export function GameLayoutsView({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const { state, settle } = useGameLayouts();
  const themeData = useThemeData(connection);
  const own = themeData.own ?? [];
  const themes = themeChoices(own);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [group, setGroup] = useState(DEFAULT);
  const [theme, setTheme] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);
  /** A game's row went with the button that had the focus: "Add a game" takes it. */
  const [refocus, setRefocus] = useState(0);
  useEffect(() => {
    if (refocus > 0) addButton.current?.focus();
  }, [refocus]);
  const offline = connection !== "connected";
  const full = state !== null && state.games.length >= GAME_LAYOUT_LIMITS.games;

  const change = async (game: GameLayoutInfo, to: { group: string | null } | { theme: string }): Promise<void> => {
    try {
      const { state: now, note } = await settle(bridge.request("gameLayouts.update", { id: game.id, ...to }));
      if (now.game === game.id) toaster.show({ kind: "done", title: "Changed on stream", ...(note ? { text: note } : {}) });
    } catch (err) {
      toaster.show({ kind: "problem", title: "That change was not made", text: failureText(err, "change") });
    }
  };
  const restore = async (removed: GameLayoutRemoved): Promise<void> => {
    try {
      await settle(bridge.request("gameLayouts.restore", { removed }));
    } catch (err) {
      toaster.show({ kind: "problem", title: `${removed.name} was not brought back`, text: failureText(err, "change") });
    }
  };
  const remove = async (game: GameLayoutInfo): Promise<void> => {
    try {
      const { removed } = await settle(bridge.request("gameLayouts.remove", { id: game.id }));
      setRefocus((n) => n + 1);
      toaster.show({ kind: "done", title: `${game.name} deleted`, action: { label: "Undo", run: () => void restore(removed) } });
    } catch (err) {
      toaster.show({ kind: "problem", title: `${game.name} was not deleted`, text: failureText(err, "delete") });
    }
  };
  const add = async (name: string): Promise<void> => {
    await settle(bridge.request("gameLayouts.add", { name, group: groupId(group), theme }));
    toaster.show({ kind: "done", title: `${name} added. Pick it on the Dashboard to use it.` });
  };
  const rename = async (game: GameLayoutInfo, name: string): Promise<void> => {
    await settle(bridge.request("gameLayouts.update", { id: game.id, name }));
  };
  const askAdd = (): void => {
    if (!state) return;
    setGroup(layoutsToOffer(state) ?? DEFAULT);
    setTheme(state.themeWithoutGame);
    setDialog({ kind: "add" });
  };

  /** S-O83: checked in its dialog, which shows once there is something to show. */
  const pickFile = async (): Promise<void> => {
    try {
      const [file] = await bridge.files.pick("game");
      if (file) setDialog({ kind: "import", chosen: { file } });
    } catch (err) {
      toaster.show({ kind: "problem", title: "The file window didn't open", text: failureText(err, "change") });
    }
  };
  const dropped = async (files: File[]): Promise<void> => {
    const given = await bridge.files.dropped(files).catch(() => [] as PickedFile[]);
    const file = given.find((f) => mayBeGame(f.name));
    if (file) setDialog({ kind: "import", chosen: { file } });
    else toaster.show({ kind: "info", title: "That isn't a game", text: `Games end in ${GAME_FILE_EXTENSION}.` });
  };
  // Any other dialog is about something else, so it takes no files.
  const dropping = useWindowFileDrop(!offline && state !== null && (dialog === null || dialog.kind === "import"), (files) => void dropped(files));

  const importAGame = <Button label="Import a game…" icon="download" disabled={offline || state === null} onClick={() => void pickFile()} />;
  const addAGame = (
    <Button
      ref={addButton}
      label="Add a game"
      icon="plus"
      variant="primary"
      disabled={offline || state === null || full}
      title={full ? `${GAME_LAYOUT_LIMITS.games} is the most` : undefined}
      onClick={askAdd}
    />
  );
  const both = (
    <>
      {importAGame}
      {addAGame}
    </>
  );
  const asking = { onClose: () => setDialog(null), fallbackFocus: () => addButton.current };

  return (
    <section className={`gl-page${dropping ? " ot-dropping" : ""}`} aria-labelledby="game-layouts-title">
      <PageHeader
        title="Game layouts"
        headingId="game-layouts-title"
        lead="Give a game its own layouts and theme, then pick it at the top of the Dashboard. With the mixer on, it keeps its own volumes and scenes too."
        actions={state && state.games.length > 0 ? both : undefined}
      />
      {!state ? (
        <p className="muted">{offline ? "Your games show once ShowSteward's background service is connected." : "Reading your games…"}</p>
      ) : state.games.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon="gamepad"
            title="No games yet"
            text="Add a game and choose the layouts and theme it uses. Nothing changes on stream until you pick it on the Dashboard."
            action={<div className="row">{both}</div>}
          />
        </div>
      ) : (
        <div className="gl-games">
          <div className="gl-head" aria-hidden="true">
            <span>Game</span>
            <span>Layouts</span>
            <span>Theme</span>
            <span />
          </div>
          <div role="list" aria-label="Games">
            <div className="gl-row" role="listitem">
              <div className="gl-name">
                <Icon name="home" size="sm" />
                <b>{DEFAULT_LAYOUT_GROUP_NAME}</b>
                {state.game === null && <OnStream />}
                <span className="gl-sub">When no game is picked</span>
              </div>
              <span className="gl-fixed">{DEFAULT_LAYOUT_GROUP_NAME}</span>
              <span className="gl-fixed">{themeNameOf(state.themeWithoutGame, own)}</span>
              <span />
            </div>
            {state.games.map((game) => {
              const layoutsGone = game.wrong.includes("layouts-gone");
              const themeGone = game.wrong.includes("theme-gone");
              return (
                <div key={game.id} className="gl-row" role="listitem">
                  <div className="gl-name">
                    <Icon name="gamepad" size="sm" />
                    <b title={game.name}>{game.name}</b>
                    {state.game === game.id && <OnStream />}
                  </div>
                  <select
                    className="select"
                    aria-label={`Layouts for ${game.name}`}
                    aria-describedby={layoutsGone ? `${ids}-${game.id}-layouts-gone` : undefined}
                    disabled={offline}
                    value={layoutsGone ? GONE : (game.group ?? DEFAULT)}
                    onChange={(e) => void change(game, { group: groupId(e.currentTarget.value) })}
                  >
                    {layoutsGone && (
                      <option value={GONE} disabled>
                        Default (deleted)
                      </option>
                    )}
                    <GroupOptions groups={state.groups} />
                  </select>
                  <select
                    className="select"
                    aria-label={`Theme for ${game.name}`}
                    aria-describedby={themeGone ? `${ids}-${game.id}-theme-gone` : undefined}
                    disabled={offline}
                    value={themeGone ? GONE : game.theme}
                    onChange={(e) => void change(game, { theme: e.currentTarget.value })}
                  >
                    {themeGone && (
                      <option value={GONE} disabled>
                        Choose a theme
                      </option>
                    )}
                    {/* One of their own, until those are read. */}
                    {!themeGone && !themes.some((t) => t.id === game.theme) && <option value={game.theme}>Your theme</option>}
                    <ThemeOptions themes={themes} />
                  </select>
                  <MenuButton
                    label={`More for ${game.name}`}
                    items={() => [
                      { label: "Rename…", icon: "edit", onSelect: () => setDialog({ kind: "rename", game }) },
                      { label: "Export…", icon: "upload", onSelect: () => setDialog({ kind: "export", game }) },
                      { label: "Delete", icon: "trash", danger: true, onSelect: () => void remove(game) },
                    ]}
                    trigger={<Button label={`More for ${game.name}`} asWritten icon="more" iconOnly size="sm" variant="ghost" disabled={offline} />}
                  />
                  {game.wrong.map((wrong) => (
                    <p key={wrong} className="gl-why" id={`${ids}-${game.id}-${wrong}`}>
                      <Icon name="alert" size="sm" />
                      {WRONG_WORDS[wrong]}
                    </p>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <p className="small muted gl-foot">
        Make layouts for a game in <a href="#overlay-layout">Overlay layouts</a>, and themes in <a href="#overlay-themes">Overlay themes</a>.
      </p>

      {state && dialog?.kind === "add" && (
        <NameDialog {...asking} title="Add a game" label="Game" confirm="Add game" problemOf={(name) => gameLayoutNameProblem(name, state.games)} onSave={add}>
          <div className="field">
            <label htmlFor={`${ids}-layouts`}>Layouts</label>
            <select id={`${ids}-layouts`} className="select" value={group} onChange={(e) => setGroup(e.currentTarget.value)}>
              <GroupOptions groups={state.groups} />
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${ids}-theme`}>Theme</label>
            <select id={`${ids}-theme`} className="select" value={theme} onChange={(e) => setTheme(e.currentTarget.value)}>
              <ThemeOptions themes={themes} />
            </select>
          </div>
        </NameDialog>
      )}
      {state && dialog?.kind === "rename" && (
        <NameDialog
          {...asking}
          title={`Rename ${dialog.game.name}`}
          label="Game"
          start={dialog.game.name}
          confirm="Rename"
          problemOf={(name) => gameLayoutNameProblem(name, state.games, dialog.game.id)}
          onSave={(name) => rename(dialog.game, name)}
        />
      )}
      {state && dialog?.kind === "export" && (
        <ExportGame key={dialog.game.id} game={dialog.game} state={state} themes={themeData} onClose={() => setDialog(null)} />
      )}
      {state && dialog?.kind === "import" && (
        <ImportGameDialog chosen={dialog.chosen} games={state.games} settle={settle} onChooseAgain={() => void pickFile()} onClose={() => setDialog(null)} />
      )}
    </section>
  );
}
