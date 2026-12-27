/** Decisions 77 and 78: layout groups and game layouts, told of every change of what their state is made of, and a game as a file. */
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { AssetStore } from "../../assets/index.js";
import { countersArea, idFromName, type Counters } from "../../counters/index.js";
import type { createRuleStore } from "../../engine/index.js";
import {
  createGameFiles,
  createGameLayouts,
  overlayLayoutArea,
  ownThemesArea,
  type createOverlay,
  type createOverlayTheme,
  type createOwnThemes,
  type SceneLayouts,
} from "../../overlay/index.js";
import type { SettingsFileSystem } from "../../settings/index.js";
import { showsArea } from "../../shows/index.js";
import { stateTopic } from "../state-topics.js";
import type { Shared } from "./shared.js";

export interface GameLayoutsNeeds {
  overlayLayout: ReturnType<typeof createOverlay>;
  sceneLayouts: SceneLayouts;
  overlayTheme: ReturnType<typeof createOverlayTheme>;
  ownThemes: ReturnType<typeof createOwnThemes>;
  assets: AssetStore;
  counters: Counters;
  rules: Pick<ReturnType<typeof createRuleStore>, "list">;
  fs: SettingsFileSystem;
}

export function assembleGameLayouts({ deps, settings, clock, logger, cleanups, publish }: Shared, needs: GameLayoutsNeeds) {
  const { overlayLayout, sceneLayouts, overlayTheme, ownThemes, assets, counters, rules, fs } = needs;
  let started = false;
  const gameLayouts = createGameLayouts({
    overlay: overlayLayout,
    scenes: sceneLayouts,
    theme: overlayTheme,
    ownThemes: () => ownThemes.list(),
    publish: (state) => publish("gameLayouts.state", state),
    newId: randomUUID,
    logger,
  });
  /** A step that names the counter, or words with its number in them ({counter_deaths}). */
  const counterUsed = (id: string): boolean => {
    const text = JSON.stringify([rules.list(), settings.get(showsArea).shows]);
    return text.includes(JSON.stringify(id)) || text.includes(`{counter_${id}}`);
  };
  const gameFiles = createGameFiles({
    games: gameLayouts,
    overlay: overlayLayout,
    scenes: sceneLayouts,
    theme: overlayTheme,
    ownThemes,
    assets,
    counters: {
      list: () => counters.list(),
      idFor: idFromName,
      create: (id, name) => counters.create({ id, name, chat: { enabled: false } }),
      remove: (id) => counters.remove(id),
      used: counterUsed,
    },
    leftovers: {
      file: path.join(deps.dataRoot, "game-import.json"),
      fs,
      canTell: () => [overlayLayoutArea, ownThemesArea, countersArea].every((area) => !["unreadable", "too-new"].includes(settings.status(area).state)),
    },
    newId: randomUUID,
    clock,
    logger,
  });
  /** Before the start there is nobody to tell, and the scenes aren't followed yet. */
  const refresh = (): void => {
    if (started) gameLayouts.refresh();
  };
  return {
    refresh,
    files: gameFiles,
    handlers: { ...gameLayouts.handlers, ...gameFiles.handlers },
    topics: [stateTopic("gameLayouts.state", () => gameLayouts.state(), null)],
    start(): void {
      started = true;
      cleanups.push(
        settings.subscribe(overlayLayoutArea, refresh),
        settings.onReplaced((areas) => void gameLayouts.replaced(areas)),
        overlayTheme.subscribe(refresh),
        ownThemes.subscribe(refresh),
      );
      gameLayouts.start();
    },
  };
}
