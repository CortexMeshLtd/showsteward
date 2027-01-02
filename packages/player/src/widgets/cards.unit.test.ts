import { describe, expect, it } from "vitest";
import { applyStageTheme } from "../browser.js";
import { drawnHarness } from "../testing/drawn.js";
import { FakeDocument } from "../testing/fake-dom.js";
import { countdown, formatTimeLeft } from "./countdown.js";
import { formatGoalAmount, goal } from "./goal.js";
import { image } from "./image.js";
import { latestDonation, latestFollower } from "./latest.js";
import { textLabel } from "./text-label.js";

const widgets = () => drawnHarness([image, countdown, goal, latestFollower, latestDonation, textLabel]);

describe("O-07 card widgets", () => {
  it("image: nothing when its picture won't load, and never a picture from outside the media library", () => {
    const h = widgets();
    h.place("logo", "image", { asset: "logo.png", label: "Image" });
    // Tried apart from what draws it, so a broken one is nothing in any HTML.
    const tried = h.doc.created.filter((e) => e.tagName === "img");
    expect(tried.map((e) => e.src)).toEqual(["/assets/logo.png"]);
    tried[0]!.dispatch("error");
    expect(h.shows("logo")).toBeNull();
    h.place("logo", "image", { asset: "other.webp", frame: false });
    expect(h.says("logo")).toMatchObject({ pieces: { picture: [{ picture: "/assets/other.webp" }] }, classes: [] });
    h.place("logo", "image", { asset: "../secret" });
    expect(h.reports.at(-1)).toContain("asset must be a picture in the media library");
  });

  it("latest follower: under the label I gave it", () => {
    const h = widgets();
    h.place("lf", "latest-follower", { name: "mossy_owl", label: "Newest friend" });
    expect(h.says("lf").texts).toEqual({ label: "Newest friend", name: "mossy_owl", amount: "" });
  });

  it("text: in the size and the colour I chose, and its small label only on a card", () => {
    const h = widgets();
    const props = { text: "Building the workshop", label: "Tonight", size: 60, color: "#ff0000" };
    h.place("tonight", "text-label", props);
    expect(h.says("tonight")).toMatchObject({ texts: { label: "", text: "Building the workshop" }, size: 1.25, colour: "#ff0000" });
    h.place("tonight", "text-label", { ...props, card: true });
    expect(h.says("tonight").texts.label).toBe("Tonight");
  });

  it("countdown: says hours, minutes and seconds", () => {
    expect([formatTimeLeft(3_723_000), formatTimeLeft(272_500)]).toEqual(["1:02:03", "04:33"]);
  });

  it("goal bar: money and numbers, a bar no fuller than full, and no goal of nothing", () => {
    const h = widgets();
    h.place("fund", "goal", { label: "Nether fund", current: 120.5, target: 100, currency: "GBP" });
    expect(h.says("fund")).toMatchObject({ texts: { amount: "£120.50" }, vars: { "--percent": 100 }, classes: ["reached"] });
    h.place("fund", "goal", { current: 100, target: 100 });
    expect(h.says("fund").classes).toEqual(["reached"]);
    expect(formatGoalAmount(1200, "")).toBe("1,200");
    // A layout that hides the widget is never undone by an amount that changes.
    const placement = { x: 0, y: 0, width: 800, height: 600, layer: 0, visible: false };
    h.host.apply([{ id: "fund", type: "goal", props: { label: "Nether fund", current: 36, target: 100 }, placement }]);
    expect([h.root("fund").hidden, h.says("fund").texts.amount]).toEqual([true, "36"]);
    // A charity campaign without a goal: the total by itself.
    h.place("fund", "goal", { label: "Cats", current: 412, target: 1, currency: "GBP", noTarget: true });
    expect(h.says("fund")).toMatchObject({ texts: { amount: "£412", target: "" }, vars: { "--percent": 0 }, classes: ["no-goal"] });
    h.place("fund", "goal", { current: 1, target: 0 });
    expect(h.reports.at(-1)).toContain("target must be a number above 0");
  });

  it("stage theme: what isn't drawn by the theme's HTML has its accent on the stage, and Marquee's with no theme", () => {
    const stage = new FakeDocument().createElement("div") as unknown as HTMLElement;
    const accent = () => stage.style.getPropertyValue("--ss-accent-2");
    applyStageTheme(stage, null);
    const marquee = accent();
    applyStageTheme(stage, { look: "neon", accent: "#6fa88a", font: "theme" });
    expect(stage.style.getPropertyValue("--ss-accent")).toBe("#6fa88a");
    expect(accent()).not.toBe(marquee);
    applyStageTheme(stage, null);
    expect(accent()).toBe(marquee);
  });
});
