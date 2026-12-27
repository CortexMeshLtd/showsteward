/**
 * The window process's end of saving a game as a file (game-files-api.ts; decision 78, S-O82). It names the file and hands
 * the path to the Core, so a page can't make the Core write a file of its choosing.
 */
import type { IpcClient } from "@showsteward/core/ipc-client";
import { gameFileName, gameLayoutIdSchema, type AppContract } from "@showsteward/protocol";
import type { BridgeResponse } from "./api.js";
import { exportedFiles, type ExportsOptions } from "./exported-files.js";
import { GAME_FILE_CHANNELS, type GameExported } from "./game-files-api.js";
import { handle, refuse, stopHandling } from "./trusted.js";

const GONE = "That game is not there any more.";

export function startGameFilesHost(client: IpcClient<AppContract>, options: ExportsOptions = {}): () => void {
  const files = exportedFiles(options);

  const gameNamed = async (raw: unknown): Promise<{ id: string; fileName: string } | null> => {
    const id = gameLayoutIdSchema.safeParse(raw);
    if (!id.success) return null;
    const { games } = await client.request("gameLayouts.get", {});
    const game = games.find((g) => g.id === id.data);
    return game ? { id: game.id, fileName: gameFileName(game.name) } : null;
  };

  const write = async (id: string, theme: boolean, file: string, replace: boolean): Promise<BridgeResponse> => {
    // Long enough for many big pictures to be read and packed.
    const exported: GameExported = await files.write(file, () =>
      client.request("gameLayouts.export", { id, path: file, theme, replace }, { timeoutMs: 10 * 60_000 }),
    );
    return { ok: true, result: exported };
  };

  handle(GAME_FILE_CHANNELS.exportFile, async (_event, raw, theme) => {
    const game = await gameNamed(raw).catch(() => null);
    if (!game) return refuse("bad_request", GONE);
    return write(game.id, theme === true, await files.free(game.fileName), false);
  });

  handle(GAME_FILE_CHANNELS.saveCopy, async (event, raw, theme) => {
    const game = await gameNamed(raw).catch(() => null);
    if (!game) return refuse("bad_request", GONE);
    const chosen = await files.chooseCopy(event, { title: "Save a copy of the game", fileName: game.fileName, kind: "game" });
    if (!chosen) return { ok: true, result: null };
    return write(game.id, theme === true, chosen.file, chosen.replace);
  });

  handle(GAME_FILE_CHANNELS.showFile, (_event, raw) => files.show(raw));

  return () => stopHandling(Object.values(GAME_FILE_CHANNELS));
}
