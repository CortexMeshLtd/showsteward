/** An alert's card as its theme's HTML draws it (decisions 91 and 92): where it is, whose clock it goes by, and who moves it. */
import { ALERT_SETS, OVERLAY_THEME_IDS, overlayTheme, type AnimationDocument } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { builtInLibrary } from "../animation-packs/index.js";
import { fakeTimers } from "../testing/fakes.js";
import { cardFromAnimation, cardPicture, type HtmlPageOptions } from "./html-page.js";
import { playAnimation } from "./player.js";
import { fakeContainer, fakePages, type FakeAnimElement } from "./testing.js";

const docOf = (id: string): AnimationDocument => builtInLibrary().get(id)!;
/** Nine seconds long. Its card is first there after 350 ms, all in at 950, and starts to go at 8300. */
const BIG = docOf("marquee-big-cheer");

function played(page: HtmlPageOptions = {}, doc = BIG) {
  const timers = fakeTimers(0);
  const pages = fakePages();
  const playback = playAnimation(fakeContainer() as unknown as HTMLElement, doc, {
    ...{ timers, frames: () => () => undefined, variables: { user: "Wren", bits: "5000" } },
    page: { ...page, draw: pages.draw },
  });
  const [layer] = (playback.element as unknown as FakeAnimElement).find("ss-anim__layer");
  const { plays, said, box } = pages.last();
  return { timers, playback, plays, said, box, last: () => [plays.at(-1)!.at, plays.at(-1)!.held], there: () => layer!.styles.get("visibility") };
}

describe("a small picture of an animation", () => {
  it("says something for every animation of every theme's set, and nothing for the others", () => {
    const all = builtInLibrary().ids().map(docOf);
    const sets = all.filter((d) => ALERT_SETS.some((s) => s.id === d.set));
    expect(new Set(sets.map((d) => d.set)).size).toBe(ALERT_SETS.length);
    // The Catch-up's has numbers in place of a big line.
    const says = (d: AnimationDocument): boolean => Boolean(cardPicture(d)?.texts.title?.trim()) || (cardPicture(d)?.lists?.missed?.length ?? 0) > 0;
    expect(sets.filter((d) => !says(d)).map((d) => d.id)).toEqual([]);
    expect(all.filter((d) => !d.set && cardPicture(d)).map((d) => d.id)).toEqual([]);
    expect(cardPicture(BIG)?.classes).toEqual(["cheer", "has-message", "big"]);
  });
});

describe("an alert's card, drawn by its theme's HTML", () => {
  it("goes by the animation's clock from the moment the card is first there", () => {
    const p = played();
    p.timers.advance(340);
    expect([p.there(), p.plays.every((play) => play.at === 0 && play.held)]).toEqual(["hidden", true]);
    p.timers.advance(20);
    expect(p.there()).toBe("inherit");
    expect(p.plays.at(-1)).toMatchObject({
      at: 0,
      held: false,
      lengthMs: 8_650,
      inMs: 600,
      outMs: 700,
      state: { texts: { title: "Wren" }, classes: ["cheer", "big"] },
    });
    p.timers.advance(990);
    p.playback.pause();
    expect(p.last()).toEqual([1_000, true]);
    p.playback.seek(5_350);
    expect(p.last()).toEqual([5_000, true]);
    p.playback.play();
    expect(p.last()).toEqual([5_000, false]);
    p.playback.setVariables({ user: "Bea" });
    expect(p.said.at(-1)!.texts.title).toBe("Bea");
  });

  it("goes on while a longer alert waits where it leaves, and goes when the alert does", () => {
    const p = played({ lengthMs: 12_000 });
    p.playback.holdAt(8_300);
    p.timers.advance(11_300);
    const told = p.plays.length;
    expect([p.playback.state(), p.last()]).toEqual(["paused", [0, false]]);
    // It is where it should be already, so it isn't started again.
    p.playback.play();
    expect(p.plays).toHaveLength(told);

    const hidden = played({ lengthMs: 12_000 });
    hidden.playback.holdAt(8_300);
    hidden.timers.advance(9_000);
    hidden.playback.play();
    expect(hidden.last()).toEqual([10_950, false]);
  });

  it("is as big as its document says and held where it says, in the times its theme's own CSS has", () => {
    const { box } = played();
    expect([box.styles.get("width"), box.styles.get("left"), box.styles.get("--ss-look-scale")]).toEqual(["1392px", "-696px", "1.45"]);
    // One whose theme brings its card in and out by itself (alertWay) is told that theme's times.
    const { id, alertWay } = OVERLAY_THEME_IDS.map(overlayTheme).find((t) => t.alertWay)!;
    expect(played({}, docOf(`${id}-follow`)).plays[0]).toMatchObject({ lengthMs: 6_000, ...alertWay });
  });

  it("says what the animation is for when nobody has said what the alert is", () => {
    expect(cardFromAnimation(BIG, { user: "Wren", bits: "5000" })).toEqual({
      alert: "cheer",
      values: expect.objectContaining({ user: "Wren", bits: "5000" }) as unknown,
      variation: null,
    });
    // The Catch-up's samples have only its columns.
    const missed = docOf("clean-catch-up");
    expect(cardFromAnimation(missed, missed.samples).values).toMatchObject({ followers: "3", subs: "2", bits: "500" });
  });
});
