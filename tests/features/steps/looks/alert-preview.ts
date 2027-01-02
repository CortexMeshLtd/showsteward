/** The preview beside the HTML of alerts and widgets, where a scenario says more of it than its words: whose HTML, which alert, when in it. */
import { expect } from "vitest";
import { OWN_THEME_FONT_LABELS, OWN_THEME_FONTS } from "../../../../packages/protocol/src/index.js";
import { ALERT_LOOK_KINDS, ALERT_STAGE, OVERLAY_THEMES, type AnyAlertKey, type CardSample } from "../../../../packages/protocol/src/index.js";
import { ownFontStack } from "../../../../packages/protocol/src/theme-style.js";
import { COMPACT_SIZES } from "../../../../packages/protocol/src/overlay-themes.js";
import { previewed, sheetOf } from "../../run/look-previews.js";
import { sampleOf, type OnShow } from "../../run/overlay-page.js";
import { previews } from "../../run/previews.js";
import { plain } from "../../run/seeing.js";
import { at } from "../../run/steps.js";
import { aroundTheAlert } from "../../run/theme-screen.js";
import type { World } from "../../run/world.js";
import { themeCalled } from "../shared/themes.js";

const page = at("screen");
/** Drawn a moment after the last key or press. */
export const DRAWN_SOON = 5_000;
const SOON = DRAWN_SOON;

/** What the HTML of My Marquee's alerts begins as. */
const alertCardOf = async (world: World): Promise<{ html: string; css: string }> => {
  const theme = await themeCalled(world, "My Marquee");
  const { html, css } = (await (await world.client()).request("widgetLooks.open", { theme, place: { kind: "type", type: "alert" } })).builtIn;
  return { html, css };
};

type Alert = OnShow & { sample: CardSample; time: NonNullable<OnShow["time"]> };
export const alertsIn = (world: World): Alert[] =>
  previewed(world).flatMap((one) => {
    const sample = sampleOf(one.widget);
    return sample && one.time ? [{ ...one, sample, time: one.time }] : [];
  });
function theAlert(world: World): Alert {
  const [one] = alertsIn(world);
  if (!one)
    throw new Error(
      `No alert is in the preview. In it: ${
        previewed(world)
          .map(({ names, words }) => `${names[0]}: ${plain(words)}`)
          .join(" / ") || "nothing"
      }`,
    );
  return one;
}
export const alertCalled = (words: string): AnyAlertKey => {
  const [key] = Object.entries(ALERT_LOOK_KINDS).find(([, { label }]) => label.toLowerCase() === words.toLowerCase()) ?? [];
  if (!key) throw new Error(`No alert is called "${words}"`);
  return key as AnyAlertKey;
};

// ------------------------------------------------------------ what else "the preview shows …" says

/** What the page says its HTML is now, or the theme's own where I have changed nothing. */
const typed = async (world: World): Promise<{ html: string; css: string }> => {
  const { page: open } = world.windows.front();
  const box = (name: string): Promise<string> => open.locator(`textarea[aria-label="${name}"]`).inputValue();
  return { html: await box("HTML"), css: await box("CSS") };
};
/** By what a scenario says: whether it is so, seen again until it is. */
type Shows = readonly [RegExp, (world: World, found: string[]) => void | Promise<void>];
const SHOWS: readonly Shows[] = [
  [
    /^the built-in card of (.+)$/,
    (world, [theme]) => {
      const { drawnWith, from } = theAlert(world);
      expect(drawnWith, "HTML of mine in the preview").toBeNull();
      expect(OVERLAY_THEMES.find(({ id }) => id === from)?.name, "the theme whose card it is").toBe(theme);
    },
  ],
  [
    /^a made-up (.+) in my HTML$/,
    async (world, [alert]) => {
      const { drawnWith, sample } = theAlert(world);
      expect(sample.alert, "the alert in the preview").toBe(alertCalled(alert!));
      const mine = await typed(world);
      // Not changed yet, the theme draws it itself.
      if (!drawnWith) return expect(mine, "the HTML it is drawn with").toEqual(await alertCardOf(world));
      expect({ html: drawnWith.html, css: drawnWith.css }, "the HTML it is drawn with").toEqual(mine);
    },
  ],
  [
    /^my card in a (big|small) animation$/,
    (world, [size]) => {
      const { sample } = theAlert(world);
      expect(sample.play.animation, "the animation of the preview").toMatch(new RegExp(`-${size}-`));
    },
  ],
  [/^my card on a whole stream$/, (world) => void expect(shown(world), "how much of the stream is in the preview").toBeGreaterThan(0.95)],
  [
    // Over the chat and the goal that are on a stream besides.
    /^(.+) on a whole stream$/,
    async (world, [alert]) => {
      expect(theAlert(world).sample.alert, "the alert in the preview").toBe(alertCalled(alert!));
      expect(shown(world), "how much of the stream is in the preview").toBeGreaterThan(0.95);
      expect(await aroundTheAlert(world.windows.front()), "what else is on the stream").toEqual(["chat", "goal"]);
    },
  ],
  [
    /^(\d+) made-up messages, the newest (\S+): (.+)$/,
    (world, [count, who, words]) => {
      const all = previewed(world).filter(({ type }) => type === "chat");
      expect(all.length, "chat boxes in the preview").toBe(1);
      const lines = all[0]!.lines.map(({ it }) => `${it.texts.name}: ${it.texts.message}`);
      const last = all[0]!.now?.newest === "top" ? lines[0] : lines.at(-1);
      expect(lines.length, "messages in the preview").toBe(Number(count));
      // Its first words, for a long one.
      expect(last?.startsWith(`${who}: ${words}`), `the newest is "${last}"`).toBe(true);
    },
  ],
  [
    /^text at (\d+)%$/,
    (world, [percent]) => {
      // A chat box has smaller words than a card at any size, so that it takes less of the stream.
      const usual = previewed(world).some(({ type }) => type === "chat") ? COMPACT_SIZES.chat.size / 100 : 1;
      expect(Number(styleOf(world)["--ss-size"]), "the size of its text").toBeCloseTo((usual * Number(percent)) / 100, 3);
    },
  ],
  [/^the colour (#[0-9a-f]{6})$/, (world, [colour]) => void expect(styleOf(world)["--ss-accent"], "its accent").toBe(colour)],
  [
    /^the font (.+)$/,
    (world, [font]) => {
      const key = OWN_THEME_FONTS.find((one) => OWN_THEME_FONT_LABELS[one] === font);
      if (!key) throw new Error(`There is no font "${font}"`);
      expect(styleOf(world)["--ss-font"], "its font").toBe(ownFontStack(key, null));
    },
  ],
];
/** How much of an alert's stage the preview has room for: the whole screen, or close up to the card. */
function shown(world: World): number {
  const { widget } = theAlert(world);
  const it = sheetOf(world).widgets.find(({ id }) => id === widget?.id);
  if (!it) throw new Error("The alert isn't in the picture of the previews");
  return it.width / ALERT_STAGE.width;
}
const styleOf = (world: World): NonNullable<OnShow["style"]> => {
  const one = previewed(world).find(({ style }) => style);
  if (!one?.style) throw new Error("The preview draws nothing");
  return one.style;
};
previews.push(async (world, words) => {
  if (previewed(world).length === 0) return false;
  for (const [said, isSo] of SHOWS) {
    const found = said.exec(words);
    if (!found) continue;
    await world.time.sees(() => isSo(world, found.slice(1)), 100, SOON);
    return true;
  }
  return false;
});

// ------------------------------------------------------------ its time line

const isAt = (world: World, seconds: number): void => {
  const { at: ms, held } = theAlert(world).time;
  expect({ seconds: ms / 1_000, held }, "where the alert in the preview is").toEqual({ seconds, held: true });
};
page.Then("the preview shows the alert at {float} seconds", (world: World, seconds: number) => world.time.sees(() => isAt(world, seconds), 100, SOON));
page.Then("the preview shows the card coming in, on show and going out", async (world: World) => {
  const seen: string[] = [];
  await world.time.sees(
    () => {
      const { play, at: ms, held } = theAlert(world).time;
      if (!held) {
        const now = ms < play.inMs ? "coming in" : ms < play.lengthMs - play.outMs ? "on show" : "going out";
        if (seen.at(-1) !== now) seen.push(now);
      }
      expect(seen).toEqual(["coming in", "on show", "going out"]);
    },
    100,
    10_000,
  );
});
page.Then("the preview plays the alert", async (world: World) => {
  let before: number | null = null;
  await world.time.sees(
    () => {
      const { at: ms, held } = theAlert(world).time;
      if (held) throw new Error(`The alert in the preview stands still, at ${ms / 1_000} seconds`);
      const was = before;
      before = ms;
      if (was === null || ms <= was) throw new Error("The alert in the preview doesn't go on");
    },
    100,
    SOON,
  );
});
