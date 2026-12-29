import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryKeyringBackend } from "./memory.js";
import { watchSecrets } from "./kept.js";
import { createSecretStore } from "./store.js";

const locked = Object.assign(new Error("no storage access"), { code: "NoStorageAccess" });

function make() {
  const backend = createMemoryKeyringBackend();
  let now = 0;
  const kept = watchSecrets(createSecretStore({ service: "test", logger: silentLogger, backend }), { now: () => now, platform: "win32" });
  return { backend, kept, later: (ms: number) => void (now += ms) };
}

describe("whether sign-ins are kept", () => {
  it("says so as the Core starts, when the PC's store can't be used", async () => {
    const { backend, kept } = make();
    backend.failWith = locked;
    await kept.check();
    expect(kept.health()).toMatchObject({ state: "degraded" });
    expect(kept.health().reason).toContain("Windows Credential Manager can't be used, so your sign-ins won't be kept");
  });

  it("goes by every read and write after that", async () => {
    const { backend, kept } = make();
    await kept.store.set("twitch.refreshToken", "a");
    expect(kept.health().state).toBe("ok");
    backend.failWith = locked;
    await expect(kept.store.set("twitch.refreshToken", "b")).rejects.toThrow();
    expect(kept.health().state).toBe("degraded");
    backend.failWith = null;
    expect(await kept.store.get("twitch.refreshToken")).toBe("a");
    expect(kept.health().state).toBe("ok");
  });

  it("isn't put out by one name the store won't take", async () => {
    const { kept } = make();
    await expect(kept.store.set("not a name", "a")).rejects.toThrow();
    expect(kept.health().state).toBe("ok");
  });

  it("asks again after a minute, once it may have been unlocked", async () => {
    const { backend, kept, later } = make();
    // Everything under it is in memory: an ask is answered within one turn, as the last line shows.
    const turn = () => new Promise((resolve) => setImmediate(resolve));
    backend.failWith = locked;
    await kept.check();
    backend.failWith = null;
    expect(kept.health().state).toBe("degraded");
    await turn();
    expect(kept.health().state).toBe("degraded");
    later(60_000);
    kept.health();
    await turn();
    expect(kept.health().state).toBe("ok");
  });
});
