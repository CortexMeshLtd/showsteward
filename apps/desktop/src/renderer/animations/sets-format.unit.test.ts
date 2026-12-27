import { DEFAULT_SET_LOOK, SET_PALETTES, type AnimationEntry, type AnimationSet } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  alertsUsing,
  deletedToast,
  deleteLead,
  deleteLines,
  keptForProfiles,
  lookWords,
  membersOf,
  ownAnimationsIn,
  setRoute,
  setRouteOf,
} from "./sets-format.js";

const entry = (id: string, extra: Partial<AnimationEntry> = {}): AnimationEntry => ({
  id,
  name: id,
  group: "mine",
  set: null,
  forAlert: null,
  durationMs: 6000,
  variables: [],
  sound: null,
  builtIn: false,
  usedBy: [],
  basedOn: null,
  madeBy: null,
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

const party: AnimationSet = {
  id: "pixel-party",
  name: "Pixel Party",
  look: { ...DEFAULT_SET_LOOK, colours: SET_PALETTES.find((p) => p.id === "neon")!.colours },
  members: { raid: "pp-raid", follow: "pp-follow", "big-cheer": "pp-big", cheer: "gone" },
  basedOn: null,
  createdAt: 1,
  updatedAt: 1,
};

describe("your own animations and sets (S-A01, S-A15, S-A16)", () => {
  it("lists a set's animations in alert order, says how many alerts use them, and routes to it", () => {
    const list = {
      animations: [
        entry("marquee-follow", { builtIn: true, set: "marquee", forAlert: "follow" }),
        entry("pp-follow", {
          usedBy: [
            { kind: "alert", name: "Follow alert" },
            { kind: "command", name: "!party" },
          ],
        }),
        entry("pp-raid"),
        entry("pp-big"),
      ],
      ownSets: [party],
    };
    const members = membersOf(list, "pixel-party");
    expect(members.map((m) => [m.id, m.forAlert, m.set])).toEqual([
      ["pp-follow", "follow", "pixel-party"],
      ["pp-raid", "raid", "pixel-party"],
      ["pp-big", null, "pixel-party"],
    ]);
    expect(membersOf(list, "marquee").map((m) => m.id)).toEqual(["marquee-follow"]);
    expect(membersOf(list, "no-such-set")).toEqual([]);
    expect(alertsUsing(members)).toBe(1);
    expect(ownAnimationsIn(party, list.animations)).toBe(3);
    expect(lookWords(party.look)).toBe("Neon colours, Bungee and Nunito.");
    expect(lookWords({ colours: null, headingFont: "nunito", textFont: "nunito" })).toBe("Your overlay theme's colours, Nunito.");
    expect(lookWords({ ...DEFAULT_SET_LOOK, colours: { accent: "#123456", "accent-2": "#123456", text: "#ffffff", card: "#000000" } })).toMatch(
      /^Colours of its own/,
    );
    expect(setRouteOf(setRoute("pixel-party"))).toBe("pixel-party");
    for (const hash of ["#animations", "#animations/set", "#animations/set/a/b", "#alerts/set/a"]) expect(setRouteOf(hash)).toBeNull();
  });

  it("says in the Delete dialog what plays it and what each will do instead, and sums it up after", () => {
    const used = entry("pp-follow", {
      usedBy: [
        { kind: "alert", name: "Follow alert" },
        { kind: "command", name: "party" },
        { kind: "reward", name: "Confetti" },
      ],
    });
    expect(deleteLines(used, [party])).toEqual([
      { icon: "bell", title: "Follow alert", text: "Goes back to the animation ShowSteward gave it" },
      { icon: "chat", title: "!party", text: "Stops playing an animation. Its chat reply still works" },
      { icon: "gift", title: "Confetti", text: "Stops playing an animation. Everything else it does stays" },
      { icon: "sparkle", title: 'Your set "Pixel Party"', text: "Its Follow animation is left empty" },
    ]);
    expect(deleteLead(used, 1)).toBe("It is used in 3 places and in one of your sets. Before it goes:");
    expect(deleteLead(entry("x"), 0)).toBe("Nothing uses it.");
    expect(deleteLead(entry("x"), 2)).toBe("It is used in 2 of your sets. Before it goes:");
    // A profile not in use is no line to move off: Delete says why it can't go instead, in the Core's words.
    expect(keptForProfiles(used)).toBeNull();
    const kept = entry("pp-follow", {
      usedBy: [
        { kind: "command", name: "party" },
        { kind: "profile", name: "Friday night" },
        { kind: "profile", name: "Chill" },
      ],
    });
    expect(deleteLines(kept, [])).toEqual([{ icon: "chat", title: "!party", text: "Stops playing an animation. Its chat reply still works" }]);
    expect(deleteLead(kept, 0)).toBe("It is used in one place. Before it goes:");
    expect(keptForProfiles(kept)).toBe(
      "This animation is used in 2 profiles not in use (Friday night and Chill), so it can't be deleted. Switch to each of them in General and change what plays it first, so nothing breaks on stream.",
    );
    expect(deletedToast("Party card", { changed: [] })).toBe("Party card deleted");
    expect(
      deletedToast("Party card", {
        changed: [
          { kind: "alert", name: "Follow alert", now: "Marquee · Follow" },
          { kind: "command", name: "!party", now: null },
        ],
      }),
    ).toBe("Party card deleted. 2 now play something else");
  });
});
