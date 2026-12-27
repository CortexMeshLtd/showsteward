import type { RegularWho, RegularsResult, RegularsState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createSupporters, supportersArea, type HeardSupporter, type SupporterRoles } from "./supporters.js";

const AT = Date.UTC(2026, 11, 20, 18);
const ada: RegularWho = { id: "u1", login: "ada", name: "Ada" };
const bea: RegularWho = { id: "u2", login: "bea", name: "Bea" };

/** The regulars' roles as far as supporters use them: who has which role, and every role made. */
function fakeRoles(existing: { id: string; name: string }[] = []) {
  const roles = [...existing];
  const has = new Map<string, Set<string>>();
  const made: string[] = [];
  const ok = (): RegularsResult => ({ ok: true, state: {} as RegularsState });
  const fake: SupporterRoles = {
    roles: () => roles,
    saveRole({ name }) {
      const role = { id: `role-${roles.length + 1}`, name, colour: "orange" as const };
      roles.push(role);
      made.push(name);
      return Promise.resolve({ ...ok(), role });
    },
    giveRole(who, role, on) {
      const mine = has.get(who.id) ?? new Set<string>();
      if (on) mine.add(role);
      else mine.delete(role);
      has.set(who.id, mine);
      return Promise.resolve(ok());
    },
  };
  return { fake, made, rolesOf: (who: RegularWho) => [...(has.get(who.id) ?? [])] };
}

async function boot(existing?: { id: string; name: string }[]) {
  const { clock } = createFakeTime(AT);
  const settings = createSettings({ root: "/data", clock, logger: silentLogger, areas: [supportersArea], fs: createMemoryFileSystem() });
  await settings.open();
  const roles = fakeRoles(existing);
  let n = 0;
  const supporters = createSupporters({ settings, roles: roles.fake, logger: silentLogger, newId: () => `id-${++n}` });
  const heard = (id: string, change: Partial<HeardSupporter> = {}) =>
    supporters.heard("patreon", { id, name: id.toUpperCase(), tier: "Gold", paying: true, at: AT, ...change });
  return { supporters, settings, roles, heard };
}

describe("linking supporters to viewers (D-09)", () => {
  it("gives the Patron role while they pay, making it once, and takes it when they stop, keeping the link", async () => {
    const { supporters, roles, heard } = await boot();
    await heard("m1");
    await heard("m2");
    expect(await supporters.link("patreon", "m1", ada)).toEqual({ ok: true });
    expect(await supporters.link("patreon", "m2", bea)).toEqual({ ok: true });
    expect(roles.made).toEqual(["Patron"]);
    expect(roles.rolesOf(ada)).toEqual(["role-1"]);
    expect(supporters.linked("patreon")).toBe(2);

    await heard("m1", { paying: false });
    expect(roles.rolesOf(ada)).toEqual([]);
    expect(supporters.get("patreon", "m1")?.viewer).toEqual(ada);
    await heard("m1");
    expect(roles.rolesOf(ada)).toEqual(["role-1"]);

    // Their membership ends: the link goes too.
    await heard("m1", { ended: true });
    expect(roles.rolesOf(ada)).toEqual([]);
    expect(supporters.get("patreon", "m1")).toMatchObject({ viewer: null, paying: false });
    expect(await supporters.link("patreon", "nobody", ada)).toMatchObject({ ok: false });
  });

  it("uses the streamer's own role of that name, and moves a viewer from one supporter to another", async () => {
    const { supporters, roles, heard } = await boot([{ id: "mine", name: "patron" }]);
    await heard("m1");
    await heard("m2", { paying: false });
    await supporters.link("patreon", "m1", ada);
    expect(roles.made).toEqual([]);
    expect(roles.rolesOf(ada)).toEqual(["mine"]);
    // To one who doesn't pay: the role goes, and the first supporter is left unlinked.
    await supporters.link("patreon", "m2", ada);
    expect(roles.rolesOf(ada)).toEqual([]);
    expect(supporters.list().map((s) => [s.id, s.viewer?.id ?? null])).toEqual([
      ["m2", "u1"],
      ["m1", null],
    ]);
    await supporters.link("patreon", "m2", null);
    expect(supporters.linked("patreon")).toBe(0);
  });

  it("forgets a service's supporters, notes and connection when it is disconnected, and takes the roles off", async () => {
    const { supporters, roles, heard } = await boot();
    await heard("m1");
    await supporters.link("patreon", "m1", ada);
    await supporters.note("patreon", { at: AT, icon: "up", text: "M1 moved\nup to Gold" });
    await supporters.setConnection("patreon", { account: { id: "a", name: "Me" }, pageId: "c", page: "Camp", webhookId: "w", currency: "GBP" });
    expect(supporters.notes("patreon")).toEqual([{ id: "id-1", at: AT, icon: "up", text: "M1 moved up to Gold" }]);
    await supporters.forget("patreon");
    expect(roles.rolesOf(ada)).toEqual([]);
    expect(supporters.list()).toEqual([]);
    expect(supporters.notes("patreon")).toEqual([]);
    expect(supporters.connection("patreon")).toBeNull();
  });

  it("reads back what it kept, leaving out what can't be read", () => {
    const parsed = supportersArea.parse({
      patreon: { people: [{ id: "m1", name: "A", paying: true, viewer: ada }, { id: "" }, 7], roleId: "Not An Id", connection: { account: {} } },
    });
    expect(parsed.patreon).toEqual({
      people: [{ id: "m1", name: "A", tier: "", paying: true, lastAt: 0, charge: "", cents: 0, viewer: ada }],
      notes: [],
      roleId: null,
      connection: null,
    });
    expect(parsed.fourthwall.people).toEqual([]);
  });
});
