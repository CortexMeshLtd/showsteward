/** An alert's card as its theme's HTML draws it (decision 91): where it is, whose clock it goes by, and who moves it. */
import { ALERT_SETS, type AnimationDocument, type LookPlay, type LookState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { builtInLibrary } from "../animation-packs/index.js";
import type { FakeElement } from "../testing/fake-dom.js";
import { fakeTimers } from "../testing/fakes.js";
import { cardGroup } from "./card-look.js";
import { playAnimation } from "./player.js";
import { fakeAnimator, fakeContainer } from "./testing.js";
import { cardFromAnimation, cardPicture, cardThemeOf, type DrawCard, type ThemeCardOptions } from "./theme-card.js";

const docOf = (id: string): AnimationDocument => builtInLibrary().get(id)!;
/** Nine seconds long. Its card is first there after 350 ms, all in at 950, and starts to go at 8300. */
const BIG = docOf("marquee-big-cheer");

function played(card: ThemeCardOptions = {}, doc = BIG) {
  const plays: LookPlay[] = [];
  const said: LookState[] = [];
  const draw: DrawCard = (box) => {
    const element = box.ownerDocument.createElement("div");
    box.append(element);
    return {
      ...{ element, root: element, view: () => null, use: () => undefined, style: () => undefined },
      show: (state) => void said.push(state),
      play: (play) => void plays.push(play),
      ...{ seek: () => undefined, leave: () => undefined, rest: () => undefined, remove: () => element.remove() },
    };
  };
  const timers = fakeTimers(0);
  const animator = fakeAnimator();
  const playback = playAnimation(fakeContainer() as unknown as HTMLElement, doc, {
    ...{ timers, frames: () => () => undefined, animate: animator.animate, variables: { user: "Wren", bits: "5000" } },
    card: { ...card, draw },
  });
  const layer = (playback.element as unknown as FakeElement).find("ss-anim__layer").find((e) => e.dataset.layer === cardGroup(doc)!.id)!;
  return {
    ...{ timers, playback, plays, said },
    last: () => [plays.at(-1)!.at, plays.at(-1)!.held],
    /** What the document moves the card by. */
    moves: () => animator.all.filter(({ element }) => (element as unknown) === layer || (element as unknown) === layer.children[0]).map((a) => a.keyframes),
  };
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

describe("a set's card, drawn by its theme's HTML", () => {
  it("goes by the animation's clock from the moment the card is first there", () => {
    const p = played();
    p.timers.advance(340);
    expect(p.plays.every((play) => play.at === 0 && play.held)).toBe(true);
    p.timers.advance(20);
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

  it("goes on while a longer alert waits at its exit marker, and goes when the alert does", () => {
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

  it("is moved by the document, unless the theme's own CSS brings it in and takes it away (alertWay)", () => {
    expect(played().moves().length).toBeGreaterThan(1);
    const own = played({ way: { inMs: 800, outMs: 500 } });
    expect(own.plays[0]).toMatchObject({ lengthMs: 8_650, inMs: 800, outMs: 500 });
    // Only not there before its time, and there to its very end.
    expect(own.moves()).toEqual([
      [
        { offset: 0, opacity: "0" },
        { offset: 350 / 9_000, opacity: "0" },
        { offset: 350 / 9_000, opacity: "1" },
        { offset: 1, opacity: "1" },
      ],
    ]);
  });

  it("is only for an alert of a theme's set, and never for a copy in Mine", () => {
    expect([cardThemeOf(BIG), cardThemeOf(docOf("cosy-follow"))]).toEqual(["marquee", "cosy"]);
    expect([cardThemeOf({ ...BIG, group: "mine" }), cardThemeOf(docOf("confetti-burst"))]).toEqual([null, null]);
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
