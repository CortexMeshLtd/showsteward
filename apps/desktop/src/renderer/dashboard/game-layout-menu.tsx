/**
 * D-58 (decision 77): the game whose layouts and theme are on stream, in the Dashboard's top bar once a
 * game has been added on Game layouts (S-O80). Picking one puts its layouts and theme on stream at once;
 * Default, first, goes back to the usual ones. OBS isn't touched, so it is safe while live. When the bar
 * is short the name goes and the icon stays, with the name as its tip (top-bar.tsx FOLDS).
 */
import { useRef, type ReactElement } from "react";
import { DEFAULT_LAYOUT_GROUP_NAME, type GameLayoutsState } from "@showsteward/protocol";
import { Icon, MenuButton, useToaster, type MenuItem } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { gameLine, gameNow } from "../overlays/game-layouts-format.js";
import { useThemeData } from "../overlays/own-themes-data.js";

/** `state` has at least one game. */
export function GameLayoutMenu({ state, connection }: { state: GameLayoutsState; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const own = useThemeData(connection).own ?? [];
  const now = gameNow(state);
  /** A switch on its way: a second press waits for its answer. */
  const busy = useRef(false);

  const pick = async (id: string | null, name: string): Promise<void> => {
    if (busy.current || id === state.game) return;
    busy.current = true;
    try {
      const { note } = await bridge.request("gameLayouts.use", { id });
      toaster.show({ kind: "done", title: `${name} is on stream`, ...(note ? { text: note } : {}) });
    } catch (err) {
      toaster.show({ kind: "problem", title: `${name} was not put on stream`, text: failureText(err, "change") });
    } finally {
      busy.current = false;
    }
  };
  const items = (): MenuItem[] => [
    {
      label: DEFAULT_LAYOUT_GROUP_NAME,
      description: "Your usual layouts and theme",
      checked: state.game === null,
      onSelect: () => void pick(null, DEFAULT_LAYOUT_GROUP_NAME),
    },
    ...state.games.map((game): MenuItem => ({
      label: game.name,
      title: game.name,
      description: gameLine(game, state, own),
      checked: game.id === state.game,
      onSelect: () => void pick(game.id, game.name),
    })),
    { label: "Change game layouts…", icon: "edit", divider: true, onSelect: () => void bridge.windows.open("studio", "#game-layouts") },
  ];

  return (
    <MenuButton
      label="Game layout"
      heading="Game layout"
      className="gl-menu"
      items={items}
      trigger={
        <button
          type="button"
          className="btn sm gl-pick"
          id="game-layout-button"
          title={`Game layout: ${now}`}
          aria-label={`Game layout: ${now}`}
          disabled={connection !== "connected"}
        >
          <Icon name="gamepad" size="sm" />
          <b className="game-words">{now}</b>
          <Icon name="down" size="sm" />
        </button>
      }
    />
  );
}
