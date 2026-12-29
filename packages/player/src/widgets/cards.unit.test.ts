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
  it("image: the picture from the media library for the HTML to put where it likes, nothing when there is none or it will not load", () => {
    const h = widgets();
    h.place("logo", "image", { asset: "logo.png", label: "Image" });
    expect(h.says("logo")).toMatchObject({
      ...{ texts: { label: "Image" }, classes: ["framed"], align: "center" },
      pieces: { picture: [{ picture: "/assets/logo.png", own: true, alone: true }] },
    });
    // Tried apart from what draws it, so a broken one is nothing in any HTML.
    const tried = h.doc.created.filter((e) => e.tagName === "img");
    expect(tried.map((e) => e.src)).toEqual(["/assets/logo.png"]);
    tried[0]!.dispatch("error");
    expect(h.shows("logo")).toBeNull();
    h.place("logo", "image", { asset: "other.webp", frame: false });
    expect(h.says("logo")).toMatchObject({ texts: { label: "" }, classes: [] });
    h.place("logo", "image", {});
    expect(h.shows("logo")).toBeNull();
    // The Studio's previews have a made-up one where none is chosen.
    h.place("logo", "image", { sample: true });
    expect(h.says("logo").pieces?.picture).toHaveLength(1);
    h.place("logo", "image", { asset: "../secret" });
    expect(h.reports.at(-1)).toContain("asset must be a picture in the media library");
  });

  it("countdown: counts down once a second from the page's clock, without frames, and stops at zero", () => {
    const h = widgets();
    const start = h.timers.now();
    h.place("trip", "countdown", { label: "Nether trip in", endsAt: start + 272_500 });
    const time = () => h.says("trip").texts.time;
    expect(time()).toBe("04:33");
    h.timers.advance(500);
    expect(time()).toBe("04:32");
    h.timers.advance(272_000);
    expect(time()).toBe("00:00");
    expect(h.timers.pending()).toBe(0);
    expect(h.frames.running()).toBe(false);
    h.place("trip", "countdown", { endsAt: h.timers.now() - 1, doneText: "We're off!" });
    expect(time()).toBe("We're off!");
    h.place("trip", "countdown", {});
    expect(h.shows("trip")).toBeNull();
    expect(formatTimeLeft(3_723_000)).toBe("1:02:03");
  });

  it("goal bar: the name, how far it has got as money or a number, and a bar that fills no further than full", () => {
    const h = widgets();
    h.place("fund", "goal", { label: "Nether fund", current: 35, target: 100, currency: "GBP", counts: "donations" });
    expect(h.says("fund")).toMatchObject({
      texts: { name: "Nether fund", amount: "£35", target: "£100", left: "£65" },
      vars: { "--percent": 35 },
      classes: [],
    });
    // Nothing running on Twitch: its card goes, and a layout that hides the widget is never undone.
    h.place("fund", "goal", { label: "Nether fund", current: 35, target: 100, hidden: true });
    expect([h.root("fund").hidden, h.shows("fund")]).toEqual([false, null]);
    const placement = { x: 0, y: 0, width: 800, height: 600, layer: 0, visible: false };
    h.host.apply([{ id: "fund", type: "goal", props: { label: "Nether fund", current: 36, target: 100 }, placement }]);
    expect([h.root("fund").hidden, h.says("fund").texts.amount]).toEqual([true, "36"]);
    h.place("fund", "goal", { label: "Nether fund", current: 120.5, target: 100, currency: "GBP" });
    expect(h.says("fund")).toMatchObject({ texts: { amount: "£120.50" }, vars: { "--percent": 100 }, classes: ["reached"] });
    expect(formatGoalAmount(1200, "")).toBe("1,200");
    // A charity campaign without a goal: the total by itself.
    h.place("fund", "goal", { label: "Cats", current: 412, target: 1, currency: "GBP", noTarget: true });
    expect(h.says("fund")).toMatchObject({ texts: { amount: "£412", target: "" }, vars: { "--percent": 0 }, classes: ["no-goal"] });
    h.place("fund", "goal", { current: 1, target: 0 });
    expect(h.reports.at(-1)).toContain("target must be a number above 0");
  });

  it("latest follower and donation: the Core's words as they are, nothing before there is one, and new for another one", () => {
    const h = widgets();
    h.place("lf", "latest-follower", {});
    expect(h.shows("lf")).toBeNull();
    h.place("ld", "latest-donation", { name: '<img src=x onerror="alert(1)">', amount: "£5.00" });
    expect(h.says("ld").texts).toEqual({ label: "Latest donation", name: '<img src=x onerror="alert(1)">', amount: "£5.00" });
    h.place("lf", "latest-follower", { name: "mossy_owl", label: "Newest friend" });
    const first = h.says("lf");
    expect(first.texts).toEqual({ label: "Newest friend", name: "mossy_owl", amount: "" });
    h.place("lf", "latest-follower", { name: "mossy_owl", label: "Our newest friend" });
    expect(h.says("lf").newness).toBe(first.newness);
    h.place("lf", "latest-follower", { name: "Rookwood" });
    expect(h.says("lf").newness).not.toBe(first.newness);
    expect(h.reports).toEqual([]);
  });

  it("text label: plain text in its own size and colour, or on the theme's card with a small label", () => {
    const h = widgets();
    h.place("tonight", "text-label", { text: "Building the workshop", label: "Tonight", card: true });
    expect(h.says("tonight")).toMatchObject({ texts: { label: "Tonight", text: "Building the workshop" }, classes: ["on-card"], size: null });
    expect(h.says("tonight").colour).toBeUndefined();
    h.place("tonight", "text-label", { text: "Plain now", label: "Tonight", size: 60, color: "#ff0000" });
    expect(h.says("tonight")).toMatchObject({ texts: { label: "", text: "Plain now" }, classes: [], size: 1.25, colour: "#ff0000" });
    h.place("tonight", "text-label", { text: "" });
    expect(h.shows("tonight")).toBeNull();
    h.place("tonight", "text-label", { text: "x", card: "yes" });
    expect(h.reports.at(-1)).toContain("card must be true or false");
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
