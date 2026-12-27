import { describe, expect, it } from "vitest";
import { widgetHarness } from "../testing/fake-dom.js";
import { countdown, formatTimeLeft } from "./countdown.js";
import { formatGoalAmount, goal } from "./goal.js";
import { image } from "./image.js";
import { latestDonation, latestFollower } from "./latest.js";
import { applyStageTheme } from "../browser.js";
import { FakeDocument } from "../testing/fake-dom.js";
import { textLabel } from "./text-label.js";

const widgets = () => widgetHarness([image, countdown, goal, latestFollower, latestDonation, textLabel]);

describe("O-07 card widgets", () => {
  it("image: the picture from the media library on the look's card, nothing when there is none or it will not load", () => {
    const h = widgets();
    h.place("logo", "image", { asset: "logo.png", label: "Image", look: "cosy" });
    const root = h.root("logo");
    const img = root.find("ss-image__img")[0]!;
    expect(img.src).toBe("/assets/logo.png");
    expect(root.dataset).toMatchObject({ look: "cosy", frame: "on", align: "center" });
    expect(root.one("ss-card__label")?.textContent).toBe("Image");
    expect(root.one("ss-card")?.hidden).toBe(false);
    img.dispatch("error");
    expect(root.one("ss-card")?.hidden).toBe(true);
    h.place("logo", "image", { asset: "other.webp", frame: false });
    expect(root.one("ss-card")?.hidden).toBe(false);
    expect(root.dataset.frame).toBe("off");
    expect(root.one("ss-card__label")?.hidden).toBe(true);
    h.place("logo", "image", { asset: "../secret" });
    expect(h.reports.at(-1)).toContain("asset must be a picture in the media library");
  });

  it("countdown: counts down once a second from the page's clock, without frames, and stops at zero", () => {
    const h = widgets();
    const start = h.timers.now();
    h.place("trip", "countdown", { label: "Nether trip in", endsAt: start + 272_500, look: "neon" });
    const time = () => h.root("trip").one("ss-card__value")?.textContent;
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
    expect(h.root("trip").one("ss-card")?.hidden).toBe(true);
    expect(formatTimeLeft(3_723_000)).toBe("1:02:03");
  });

  it("goal bar: the name, how far it has got as money or a number, and a bar that fills no further than full", () => {
    const h = widgets();
    h.place("fund", "goal", { label: "Nether fund", current: 35, target: 100, currency: "GBP", counts: "donations" });
    const root = h.root("fund");
    expect(root.one("ss-goal__title")?.textContent).toBe("Nether fund");
    expect(root.one("ss-goal__amount")?.textContent).toBe("£35 of £100");
    expect(root.one("ss-goal__fill")?.styles.get("width")).toBe("35%");
    // Nothing running on Twitch: its card goes, and a layout that hides the widget is never undone.
    h.place("fund", "goal", { label: "Nether fund", current: 35, target: 100, hidden: true });
    expect([root.hidden, root.one("ss-card")?.hidden]).toEqual([false, true]);
    const placement = { x: 0, y: 0, width: 800, height: 600, layer: 0, visible: false };
    h.host.apply([{ id: "fund", type: "goal", props: { label: "Nether fund", current: 36, target: 100 }, placement }]);
    expect([root.hidden, root.one("ss-card")?.hidden]).toEqual([true, false]);
    h.place("fund", "goal", { label: "Nether fund", current: 120.5, target: 100, currency: "GBP" });
    expect(root.one("ss-goal__amount")?.textContent).toBe("£120.50 of £100");
    expect(root.one("ss-goal__fill")?.styles.get("width")).toBe("100%");
    expect(root.dataset.reached).toBe("true");
    expect(formatGoalAmount(1200, "")).toBe("1,200");
    // A charity campaign without a goal: the total by itself.
    h.place("fund", "goal", { label: "Cats", current: 412, target: 1, currency: "GBP", noTarget: true });
    expect(root.one("ss-goal__amount")?.textContent).toBe("£412 raised");
    expect([root.one("ss-goal__bar")?.hidden, root.dataset.reached]).toEqual([true, "false"]);
    h.place("fund", "goal", { current: 1, target: 0 });
    expect(h.reports.at(-1)).toContain("target must be a number above 0");
  });

  it("latest follower and donation: shown from the Core's props as text, nothing before there is one, a highlight for a new one", () => {
    const h = widgets();
    h.place("lf", "latest-follower", {});
    expect(h.root("lf").one("ss-card")?.hidden).toBe(true);
    h.place("ld", "latest-donation", { name: '<img src=x onerror="alert(1)">', amount: "£5.00", look: "clean" });
    const donation = h.root("ld");
    expect(donation.one("ss-card__label")?.textContent).toBe("Latest donation");
    expect(donation.one("ss-card__body")?.textContent).toBe('<img src=x onerror="alert(1)"> · £5.00');
    expect(h.doc.created.map((e) => e.tagName)).not.toContain("img");
    expect(donation.one("ss-card")?.dataset.fresh).toBeUndefined(); // shown on load: no highlight

    h.place("lf", "latest-follower", { name: "mossy_owl", label: "Newest friend" });
    const follower = h.root("lf");
    expect(follower.one("ss-card")?.hidden).toBe(false);
    expect(follower.one("ss-card__label")?.textContent).toBe("Newest friend");
    expect(follower.one("ss-latest__sep")?.hidden).toBe(true);
    h.place("lf", "latest-follower", { name: "Rookwood" });
    expect(follower.one("ss-card")?.dataset.fresh).toBe("a");
    h.place("lf", "latest-follower", { name: "alexplays" });
    expect(follower.one("ss-card")?.dataset.fresh).toBe("b");
    expect(h.reports).toEqual([]);
  });

  it("text label: plain text, or O-07's themed card with a small label, and switching between the two starts the box again", () => {
    const h = widgets();
    h.place("tonight", "text-label", { text: "Building the workshop", label: "Tonight", card: true, look: "cosy" });
    const root = h.root("tonight");
    expect(root.dataset).toMatchObject({ look: "cosy" });
    expect(root.one("ss-card__label")?.textContent).toBe("Tonight");
    expect(root.one("ss-text-card__text")?.textContent).toBe("Building the workshop");
    expect(root.style.getPropertyValue("--ss-text-card-size")).toBe("35px");
    h.place("tonight", "text-label", { text: "Plain now", size: 60, color: "#ff0000" });
    expect(root.one("ss-card")).toBeUndefined();
    expect(root.textContent).toBe("Plain now");
    expect(root.style.getPropertyValue("color")).toBe("#ff0000");
    h.place("tonight", "text-label", { text: "x", card: "yes" });
    expect(h.reports.at(-1)).toContain("card must be true or false");
  });

  it("stage theme: the accent and font go on the stage, and come off again with no theme", () => {
    const stage = new FakeDocument().createElement("div") as unknown as HTMLElement;
    applyStageTheme(stage, { look: "neon", accent: "#ff4fd8", font: "typewriter" });
    expect(stage.style.getPropertyValue("--ss-theme-accent")).toBe("#ff4fd8");
    expect(stage.dataset).toMatchObject({ theme: "neon", font: "typewriter" });
    applyStageTheme(stage, { look: "clean", accent: null, font: "theme" });
    expect(stage.style.getPropertyValue("--ss-theme-accent")).toBe("");
    expect(stage.dataset).toEqual({ theme: "clean" });
    applyStageTheme(stage, null);
    expect(stage.dataset).toEqual({});
  });
});
