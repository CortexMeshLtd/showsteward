/** Decision 77's words: the groups in the drop-down (S-O81), the games on Game layouts (S-O80) and in the Dashboard's drop-down (D-58). */
import type { GameLayoutInfo, GameLayoutsState } from "@showsteward/protocol";
import { expect, it } from "vitest";
import { gameLine, gameNow, layoutsToOffer } from "./game-layouts-format.js";

const layouts = (...names: string[]) => names.map((name) => ({ id: name.toLowerCase(), name, scenes: [] }));
const game = (name: string, more: Partial<GameLayoutInfo> = {}): GameLayoutInfo => ({
  ...{ id: `g-${name.toLowerCase()}`, name, group: null, theme: "neon", wrong: [] },
  ...more,
});
const STATE: GameLayoutsState = {
  groups: [
    { id: null, name: "Default", layouts: layouts("Main"), defaultLayout: "main", inUse: true },
    { id: "minecraft", name: "Minecraft", layouts: layouts("Building", "Chatting", "Breaks"), defaultLayout: "building", inUse: false },
  ],
  games: [game("Minecraft", { group: "minecraft", theme: "own-creeper" }), game("Mario Kart")],
  ...{ group: null, game: null, themeWithoutGame: "marquee", crowded: [] },
};

it("says what a game puts on stream, which is Default's for what has been deleted", () => {
  const own = [{ id: "own-creeper", name: "Creeper Cosy" }];
  expect(STATE.games.map((g) => gameLine(g, STATE, own))).toEqual(["Minecraft layouts · Creeper Cosy", "Default layouts · Neon"]);
  const gone = game("Minecraft", { group: "deleted", theme: "own-deleted", wrong: ["layouts-gone", "theme-gone"] });
  expect(gameLine(gone, STATE, own)).toBe("Default layouts · Marquee");
  expect([gameNow(STATE), gameNow({ ...STATE, game: "g-mario kart" })]).toEqual(["Default", "Mario Kart"]);
});

it("offers a new game the layouts no game uses yet", () => {
  expect(layoutsToOffer(STATE)).toBeNull();
  expect(layoutsToOffer({ ...STATE, games: [] })).toBe("minecraft");
});
