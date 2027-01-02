import type { RegularsResult, RegularsState, RegularWho } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createSupporters, supportersArea } from "./supporters.js";
const ada: RegularWho = { id: "u1", login: "ada", name: "Ada" };

describe("linking supporters to viewers (D-09)", () => {
  it("gives the streamer's own role, whatever its capitals, only to one who pays, and forgets all of a service it leaves", async () => {
    const settings = createSettings({
      root: "/data",
      clock: createFakeTime().clock,
      logger: silentLogger,
      areas: [supportersArea],
      fs: createMemoryFileSystem(),
    });
    await settings.open();
    const has = new Set<string>();
    const ok: RegularsResult = { ok: true, state: {} as RegularsState };
    const supporters = createSupporters({
      settings,
      logger: silentLogger,
      newId: () => "n1",
      roles: {
        roles: () => [{ id: "mine", name: "patron" }],
        saveRole: () => Promise.reject(new Error("there is one already")),
        giveRole: (_who, role, on) => (on ? has.add(role) : has.delete(role), Promise.resolve(ok)),
      },
    });
    const heard = (id: string, paying: boolean, ended = false) => supporters.heard("patreon", { id, name: id, tier: "Gold", paying, at: 0, ended });
    await heard("m1", true);
    await heard("m2", false);
    await supporters.link("patreon", "m1", ada);
    expect([...has]).toEqual(["mine"]);
    await supporters.link("patreon", "m2", ada);
    expect([...has]).toEqual([]);
    // One who left stays so until they pay again.
    const ended = () => supporters.get("patreon", "m1")?.ended;
    await heard("m1", false, true);
    await heard("m1", false);
    expect(ended()).toBe(true);
    await heard("m1", true);
    expect(ended()).toBe(false);
    await supporters.note("patreon", { at: 0, icon: "up", text: "M1 moved up to Gold" });
    await supporters.forget("patreon");
    expect([supporters.list(), supporters.notes("patreon")]).toEqual([[], []]);
  });

  it("reads back what it kept, leaving out what can't be read", () => {
    const parsed = supportersArea.parse({
      patreon: { people: [{ id: "m1", name: "A", paying: true, viewer: ada }, { id: "" }, 7], roleId: "Not An Id", connection: { account: {} } },
    });
    expect(parsed.patreon).toEqual({
      people: [{ id: "m1", name: "A", tier: "", paying: true, lastAt: 0, charge: "", cents: 0, viewer: ada, ended: false }],
      notes: [],
      roleId: null,
      connection: null,
    });
    expect(parsed.fourthwall.people).toEqual([]);
  });
});
