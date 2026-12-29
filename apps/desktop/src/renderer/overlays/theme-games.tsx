/**
 * The built-in themes by the kind of game they are made for: the row of kinds above the cards
 * wherever themes are picked from pictures, so that nobody has to look through all of them.
 */
import { useState, type ReactElement } from "react";
import { OVERLAY_THEMES, THEMES_BY_GAME, type OverlayThemeId, type ThemeGame } from "@showsteward/protocol";
import { Segmented } from "@showsteward/ui";

/** "all": every one of them. */
export type GameShown = ThemeGame | "all";

/** The kind of game a built-in theme is for; "any" for a theme of the streamer's own, and for none. */
export const gameOfTheme = (id: string | null | undefined): ThemeGame => OVERLAY_THEMES.find((t) => t.id === id)?.game ?? "any";

/** The ids of the built-in themes shown for this kind, in the order they are offered. */
export const themesShown = (shown: GameShown): readonly OverlayThemeId[] => OVERLAY_THEMES.filter((t) => shown === "all" || t.game === shown).map((t) => t.id);

/** Which kind is on show: the one of `start` until another is pressed. */
export function useGameShown(start: string | null | undefined): [ThemeGame, (game: GameShown) => void] {
  const [pressed, setPressed] = useState<ThemeGame | null>(null);
  return [pressed ?? gameOfTheme(start), (game) => game !== "all" && setPressed(game)];
}

/** `all`: with "All" first. */
export function ThemeGames({ value, onChange, all = false }: { value: GameShown; onChange: (game: GameShown) => void; all?: boolean }): ReactElement {
  const kinds: readonly { game: GameShown; name: string }[] = [...(all ? [{ game: "all" as const, name: "All" }] : []), ...THEMES_BY_GAME];
  return (
    <Segmented
      label="Made for"
      className="theme-games"
      options={kinds.map(({ name }) => ({ label: name }))}
      value={kinds.findIndex(({ game }) => game === value)}
      onChange={(i) => onChange(kinds[i]!.game)}
    />
  );
}

/** The built-in themes in a menu, under the kind of game each is for. `onStream`: the one to say `says` of. */
export function ThemeOptions({ onStream, says = "on stream" }: { onStream?: string | null; says?: string }): ReactElement {
  return (
    <>
      {THEMES_BY_GAME.map(({ game, name, themes }) => (
        <optgroup key={game} label={name}>
          {themes.map((t) => (
            <option key={t.id} value={t.id}>
              {t.id === onStream ? `${t.name} (${says})` : t.name}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}
