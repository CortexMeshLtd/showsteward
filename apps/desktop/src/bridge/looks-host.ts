/**
 * The window process's end of saving a widget's HTML as a file (looks-api.ts; S-O38). It names the
 * file and hands the path to the Core, so a page can't make the Core write a file of its choosing.
 */
import type { IpcClient } from "@showsteward/core/ipc-client";
import { lookFileName, lookIdSchema, type AppContract } from "@showsteward/protocol";
import type { BridgeResponse } from "./api.js";
import { exportedFiles, type ExportsOptions } from "./exported-files.js";
import { LOOK_CHANNELS, type LookExported } from "./looks-api.js";
import { handle, refuse, stopHandling } from "./trusted.js";

const GONE = "That widget's HTML is not there any more.";

export function startLooksHost(client: IpcClient<AppContract>, options: ExportsOptions = {}): () => void {
  const files = exportedFiles(options);

  /** Called by its theme and what it is for, "creeper-cosy-goal-bar", as in the file. */
  const lookNamed = async (raw: unknown): Promise<{ id: string; fileName: string } | null> => {
    const id = lookIdSchema.safeParse(raw);
    if (!id.success) return null;
    const look = await client.request("widgetLooks.exportCheck", { id: id.data });
    return look && { id: look.id, fileName: lookFileName(look.name) };
  };

  const write = async (id: string, file: string, replace: boolean): Promise<BridgeResponse> => {
    const exported: LookExported = await files.write(file, () => client.request("widgetLooks.export", { id, path: file, replace }, { timeoutMs: 60_000 }));
    return { ok: true, result: exported };
  };

  handle(LOOK_CHANNELS.exportFile, async (_event, raw) => {
    const look = await lookNamed(raw).catch(() => null);
    if (!look) return refuse("bad_request", GONE);
    return write(look.id, await files.free(look.fileName), false);
  });

  handle(LOOK_CHANNELS.saveCopy, async (event, raw) => {
    const look = await lookNamed(raw).catch(() => null);
    if (!look) return refuse("bad_request", GONE);
    const chosen = await files.chooseCopy(event, { title: "Save a copy of the widget", fileName: look.fileName, kind: "look" });
    if (!chosen) return { ok: true, result: null };
    return write(look.id, chosen.file, chosen.replace);
  });

  handle(LOOK_CHANNELS.showFile, (_event, raw) => files.show(raw));

  return () => stopHandling(Object.values(LOOK_CHANNELS));
}
