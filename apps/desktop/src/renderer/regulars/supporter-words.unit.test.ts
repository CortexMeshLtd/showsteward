/** D-09's Supporter part (decision record 65): linking a viewer to a patron or member by hand. */
import { describe, expect, it } from "vitest";
import type { Supporter } from "@showsteward/protocol";
import { linkedLine, linkedToast, supporterChoices, supporterOf, unlinkedToast } from "./supporter-words.js";

const who = { id: "v1", login: "mossy_owl", name: "mossy_owl" };
const supporter = (over: Partial<Supporter> = {}): Supporter => ({
  provider: "patreon",
  id: "p1",
  name: "Rookwood",
  tier: "Gold",
  paying: true,
  lastAt: 1,
  viewer: null,
  ...over,
});

describe("the Supporter part of a viewer's card", () => {
  it("offers only those paying now and linked to nobody, by name", () => {
    const list = [
      supporter({ id: "a", name: "zed", provider: "fourthwall", tier: "" }),
      supporter({ id: "b", name: "Amber" }),
      supporter({ id: "c", name: "Gone", paying: false }),
      supporter({ id: "d", name: "Taken", viewer: who }),
    ];
    expect(supporterChoices(list).map((c) => [c.supporter.name, c.line])).toEqual([
      ["Amber", "Patreon · Gold"],
      ["zed", "Fourthwall"],
    ]);
    expect(supporterOf(list, "v1")?.name).toBe("Taken");
    expect(supporterOf(list, "v2")).toBeNull();
  });

  it("says what the link gives, in the role's own name", () => {
    expect(linkedLine(supporter())).toBe("Patron on Patreon: Rookwood, Gold. Has the Patron role while they pay.");
    expect(linkedLine(supporter({ provider: "fourthwall", tier: "", paying: false }))).toBe(
      "Member on Fourthwall: Rookwood. Not paying now, so no Fourthwall member role.",
    );
    expect(linkedToast("mossy_owl", supporter())).toBe("Linked mossy_owl to Rookwood on Patreon");
    expect(unlinkedToast("mossy_owl", supporter())).toBe("Unlinked. mossy_owl no longer has the Patron role.");
  });
});
