import { describe, expect, it } from "vitest";
import type { PlayerWidget } from "@showsteward/protocol";
import { addsWords, gameFileLine, htmlCard, inTheFile, nameOnlyWords, pictureBoxes, sceneChoices, sceneHint, themeTickWords } from "./game-files-format.js";

const CANVAS = { width: 1920, height: 1080 };
const widget = (id: string, type: string, more: Partial<PlayerWidget> = {}): PlayerWidget => ({
  id,
  type,
  x: 192,
  y: 108,
  width: 960,
  height: 270,
  layer: 1,
  visible: true,
  props: {},
  ...more,
});

describe("S-O82, exporting a game", () => {
  it("says what goes in the file, one or several", () => {
    expect(inTheFile({ layouts: 3, media: 4 })).toBe("In it: 3 layouts with their widgets, places and settings, and the 4 pictures and sounds they use.");
    expect(inTheFile({ layouts: 1, media: 1 })).toBe("In it: 1 layout with its widgets, places and settings, and the picture or sound it uses.");
    expect(inTheFile({ layouts: 2, media: 0 })).toBe("In it: 2 layouts with their widgets, places and settings.");
    expect(nameOnlyWords({ counters: 2, goals: 1 })).toBe("2 counters and a goal go by name and target only. They start again from nothing.");
    expect(nameOnlyWords({ counters: 1, goals: 0 })).toBe("A counter goes by name only. It starts again from nothing.");
    expect(nameOnlyWords({ counters: 0, goals: 0 })).toBeNull();
  });

  it("names only what the theme has", () => {
    const file = { asset: "a", name: "a" } as never;
    expect(themeTickWords({ picture: file, font: file }, true)).toBe(
      "Its colours, picture, font and widget HTML. Without it, your friend picks a theme of their own.",
    );
    expect(themeTickWords({ picture: null, font: null }, false)).toMatch(/^Its colours\. /);
  });

  it("draws a box for each widget that shows, back to front, and alerts as one though they cover the canvas", () => {
    const whole = { x: 0, y: 0, ...CANVAS };
    const boxes = pictureBoxes({
      canvas: CANVAS,
      widgets: [
        widget("deaths", "counter", { layer: 5, props: { label: "Deaths" } }),
        widget("alerts", "animation-stage", { ...whole, layer: 4 }),
        widget("effects", "animation-stage", { ...whole, props: { lane: "effects" } }),
        widget("wall", "emote-wall", whole),
        widget("hidden", "chat", { visible: false }),
        widget("chat", "chat"),
      ],
    });
    expect(boxes.map((b) => b.id)).toEqual(["chat", "alerts", "deaths"]);
    expect(boxes[0]).toMatchObject({ left: 10, top: 10, width: 50, height: 25 });
    expect(boxes[1]!.height).toBeNull();
    expect(boxes[2]!.words).toBe("Deaths 3");
  });
});

describe("S-O83, importing a game", () => {
  it("says what is in the file, and what it adds", () => {
    expect(gameFileLine({ layouts: [{}, {}, {}], theme: { name: "Creeper Cosy" }, media: 4 } as never)).toBe(
      "3 layouts · the Creeper Cosy theme · 4 pictures and sounds",
    );
    expect(gameFileLine({ layouts: [{}], theme: null, media: 0 } as never)).toBe("1 layout");
    expect(addsWords({ counters: ["Deaths", "Diamonds"], goals: ["Nether fund"] })).toBe(
      "Adds 2 counters and a goal: Deaths, Diamonds and Nether fund. They start from nothing.",
    );
    expect(addsWords({ counters: [], goals: [] })).toBeNull();
  });

  it("says what a layout's scene was called, and why none is picked", () => {
    const live = { name: "Live Scene", uuid: "live" };
    expect(sceneHint({ scenes: ["Live Scene"], match: live }, [live])).toBe("Its scene was called Live Scene too");
    expect(sceneHint({ scenes: ["Building cam"], match: null }, [live])).toBe("Its scene was Building cam, which you don't have");
    expect(sceneHint({ scenes: ["Live Scene"], match: null }, [live])).toBe("Its scene was Live Scene, which another layout has");
    expect(sceneHint({ scenes: ["Live Scene", "BRB"], match: live }, [live])).toBe("It was on Live Scene and BRB. Add it to more in Overlay layouts");
    expect(sceneHint({ scenes: [], match: null }, [live])).toBe("It wasn't on a scene");
  });

  it("offers each scene to one layout only", () => {
    const scenes = [
      { name: "Live Scene", uuid: "live" },
      { name: "BRB", uuid: "brb" },
    ];
    expect(sceneChoices(scenes, [{ name: "Gameplay" }, { name: "Building" }], ["live", null], 1)).toEqual([
      { uuid: "live", label: "Live Scene (Gameplay has it)", taken: true },
      { uuid: "brb", label: "BRB", taken: false },
    ]);
    expect(sceneChoices(scenes, [{ name: "Gameplay" }], ["live"], 0)[0]).toMatchObject({ label: "Live Scene", taken: false });
  });

  it("says what is left to look at in the theme's HTML, then what was kept", () => {
    const two = [{ type: "goal" as const }, { type: "chat" as const }];
    expect(htmlCard(two, 2, 0)).toEqual({
      title: "Its theme has HTML for 2 widgets",
      text: "Look at each before it can be added, or add the game without them.",
    });
    expect(htmlCard(two, 1, 1).text).toBe("1 still to look at before it can be added.");
    expect(htmlCard(two, 0, 2).text).toBe("You kept both.");
    expect(htmlCard(two, 0, 1).text).toBe("You kept 1 of 2. The rest use the theme's own look.");
    expect(htmlCard(two, 0, 0).text).toBe("Added without them. Those widgets use the theme's own look.");
  });
});
