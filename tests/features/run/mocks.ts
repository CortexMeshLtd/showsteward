/** Before anything of the app is loaded (vitest.config.ts): the scenario's own disk goes in front of Node's (file-system.ts). */
import type * as Fs from "node:fs";
import type * as Files from "node:fs/promises";
import type * as Threads from "node:worker_threads";
import { vi } from "vitest";

vi.mock("node:fs/promises", async (original) => {
  const { files } = await import("./file-system.js");
  return files(await original<typeof Files>());
});
vi.mock("node:fs", async (original) => {
  const real = await original<typeof Fs>();
  const { watching } = await import("./file-system.js");
  return { ...real, watch: watching(real.watch as never) };
});
/** Electron's window that nobody sees, for the Studio's previews: a page in the run's own browser. */
vi.mock("../../../apps/desktop/src/look-preview/preview-window.js", async () => {
  const { openPreviewWindow } = await import("./look-preview.js");
  return { openPreviewWindow };
});
/** A thread has a Node of its own: the one that reads songs is told where a file really is. */
vi.mock("node:worker_threads", async (original) => {
  const real = await original<typeof Threads>();
  const { reads, under } = await import("./file-system.js");
  class Worker extends real.Worker {
    override postMessage(message: unknown): void {
      const { request } = message as { request?: { file?: unknown; gainOnly?: boolean } };
      if (typeof request?.file !== "string") return super.postMessage(message);
      reads({ ...request, file: request.file });
      super.postMessage({ ...(message as object), request: { ...request, file: under(request.file) } });
    }
  }
  return { ...real, Worker };
});
