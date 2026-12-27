/** Decision 77's words: the groups in the drop-down (S-O81), the games on Game layouts (S-O80) and in the Dashboard's drop-down (D-58). */
import type { GameLayoutInfo, GameLayoutsState } from "@showsteward/protocol";
import { expect, it } from "vitest";
import { crowdedWords, deleteGroupWords, gameLine, gameNow, groupHint, layoutsToOffer } from "./game-layouts-format.js";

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
const [byDefault, minecraft] = STATE.groups;

it("says what a group holds, and what deleting it takes", () => {
  expect([groupHint(byDefault!), groupHint(minecraft!)]).toEqual(["On stream · 1 layout", "3 layouts"]);
  expect(deleteGroupWords(minecraft!)).toBe("This deletes 3 layouts: Building, Chatting, Breaks. You can undo it.");
});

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

it("says how many overlay sources a scene of the open layout holds, only when it is crowded", () => {
  const crowded = [
    { scene: "Gameplay", sources: 4 },
    { scene: "BRB", sources: 5 },
  ];
  expect(crowdedWords(crowded, ["Webcam"])).toBeNull();
  expect(crowdedWords(crowded, ["Gameplay"])).toBe("Gameplay holds 4 overlay sources. OBS keeps a page loaded for each.");
  expect(crowdedWords(crowded, ["Gameplay", "BRB"])).toBe(
    "Gameplay holds 4 overlay sources and BRB holds 5 overlay sources. OBS keeps a page loaded for each.",
  );
});
