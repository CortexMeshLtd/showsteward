import { describe, expect, it } from "vitest";
import { AssetsError, type AssetStore } from "../assets/index.js";
import { IpcMethodError } from "../ipc/index.js";
import { createAssetsHandlers } from "./assets-ipc.js";

describe("assets IPC", () => {
  it("passes the store's sentences through as bad_request, a failed save as internal, and sends on only what the window gave", async () => {
    const imports: unknown[] = [];
    const store = {
      rename: () => Promise.reject(new AssetsError("read-only", "Built-in files cannot be renamed.")),
      setStreamSafety: () => Promise.reject(new AssetsError("write-failed", "ShowSteward could not save the media library.")),
      import: (input: unknown) => {
        imports.push(input);
        return Promise.resolve({ added: false, reason: "The file is empty." });
      },
      usage: () => [{ where: "alert", id: "alert-cheer", name: "Cheer alert" }],
    } as unknown as AssetStore;
    const handlers = createAssetsHandlers(store);

    const renaming = handlers["assets.rename"]({ id: "soft-chime.ogg", name: "x" });
    await expect(renaming).rejects.toBeInstanceOf(IpcMethodError);
    await expect(renaming).rejects.toMatchObject({ code: "bad_request", message: "Built-in files cannot be renamed." });
    await expect(handlers["assets.setStreamSafety"]({ id: "soft-chime.ogg", streamSafety: "stream-safe" })).rejects.toMatchObject({ code: "internal" });
    expect(await handlers["assets.import"]({ path: "C:\\clips\\empty.wav" })).toEqual({ added: false, reason: "The file is empty." });
    expect(imports).toEqual([{ path: "C:\\clips\\empty.wav" }]);
    expect(await handlers["assets.usage"]({ id: "a.ogg" })).toEqual({ usedBy: [{ where: "alert", id: "alert-cheer", name: "Cheer alert" }] });
  });
});
