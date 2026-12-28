// S-55 Mod view as drawn from one state (decision record 64): waiting, off, on, the relay down, and a mod gone.
import { MODVIEW_NEVER_WORDS, MODVIEW_WAITING_WORDS, ticksOfLevel, type ModEntry, type ModViewState } from "@showsteward/protocol";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RELAY_DOWN_TITLE } from "./modview-format.js";
import {
  AdjustTicks,
  afterTick,
  LevelsTable,
  ModViewPage,
  MODVIEW_GIVEAWAYS_KEPT_WORDS,
  MODVIEW_GIVEAWAYS_OFF_WORDS,
  MODVIEW_OFF_WORDS,
  type ModViewActions,
  type ModViewNotice,
} from "./modview-view.js";

const NOW = new Date(2026, 11, 22, 12).getTime();
const DAY = 86_400_000;
const nothing = (): void => undefined;
const actions: ModViewActions = {
  setOn: nothing,
  setMod: nothing,
  pickLevel: nothing,
  adjust: nothing,
  takeAway: nothing,
  readMods: nothing,
  retry: nothing,
  copyLink: nothing,
};

const mod = (userId: string, name: string, more: Partial<ModEntry> = {}): ModEntry => ({
  userId,
  login: name.toLowerCase(),
  name,
  on: true,
  level: "helper",
  ticks: [],
  panicAllowed: false,
  lastUsedAt: null,
  takenAwayAt: null,
  notAModSince: null,
  ...more,
});

const ON: ModViewState = {
  on: true,
  ready: true,
  relay: "connected",
  relayWords: null,
  link: "https://showsteward.com/mods/comedymonkey",
  twitch: "ok",
  mods: [
    mod("1001", "PixelWarden", { level: "trusted", lastUsedAt: NOW }),
    mod("1003", "tin_can_tom", { level: "custom", ticks: [...ticksOfLevel("helper"), "wheels.change"], lastUsedAt: NOW - 2 * DAY }),
    mod("1004", "BrickBot_Ali", { on: false }),
  ],
  modsReadAt: NOW,
  here: [{ userId: "1001", login: "pixelwarden", name: "PixelWarden", level: "trusted", device: "phone", since: NOW - 60_000 }],
  clashes: [],
  raidSuggestions: [],
  channels: { asked: false, channels: [], open: [] },
};

const draw = (state: ModViewState | null, more: { offline?: boolean; notice?: ModViewNotice | null } = {}): string =>
  renderToStaticMarkup(<ModViewPage state={state} offline={more.offline ?? false} notice={more.notice ?? null} actions={actions} now={NOW} />);
/** The text as a reader sees it, without tags. */
const text = (html: string): string =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ");

describe("S-55 before the relay is online", () => {
  it("greys the page, says why, and the switch can't be used", () => {
    const html = draw({ ...ON, on: false, ready: false, relay: "off", mods: [], here: [] });
    expect(html).toContain("mv-page mv-waiting");
    expect(text(html)).toContain(MODVIEW_WAITING_WORDS);
    expect(/<input[^>]*role="switch"[^>]*>/.exec(html)?.[0]).toContain('disabled=""');
    expect(html).toContain('title="Not available yet"');
    expect(text(html)).not.toContain("Read the list again");
  });
});

describe("S-55 switched off", () => {
  it("explains, shows the levels and what is never for mods, and no list", () => {
    const out = text(draw({ ...ON, on: false, relay: "off" }));
    expect(out).toContain(MODVIEW_OFF_WORDS);
    expect(out).toContain("The ready-made levels");
    expect(out).toContain(`Never for mods , whatever you tick: ${MODVIEW_NEVER_WORDS} ${MODVIEW_GIVEAWAYS_KEPT_WORDS}`);
    expect(out).toContain(`Giveaways while ShowSteward is off : ${MODVIEW_GIVEAWAYS_OFF_WORDS}`);
    expect(out).not.toContain("The page for your mods");
    expect(out).not.toContain("Read the list again");
  });
});

describe("S-55 switched on", () => {
  const html = draw(ON);
  const out = text(html);

  it("shows the link without https, Copy link and the relay's state", () => {
    expect(out).toContain("showsteward.com/mods/comedymonkey");
    expect(out).not.toContain("https://");
    expect(out).toContain("Copy link");
    expect(out).toContain("Relay connected");
    expect(out).not.toContain(RELAY_DOWN_TITLE);
  });

  it("lists each mod with its switch, level, line and last used", () => {
    expect(out).toContain("PixelWarden Here now, on a phone");
    expect(out).toContain("tin_can_tom Helper, plus changing wheels");
    expect(out).toContain("BrickBot_Ali Not chosen");
    expect(out).toContain("2 days ago");
    expect(out).toContain("Never");
    expect(html).toContain('aria-label="PixelWarden&#x27;s level"');
    // Adjust and Take away only for a mod switched on.
    expect(out.match(/Take away/g)).toHaveLength(2);
    expect(out).toContain("Read the list again");
  });

  it("can't change anything while the background service is away", () => {
    // With the relay down there is Try now too. Copy link changes nothing, so it still works.
    const controls = [...draw({ ...ON, relay: "unreachable" }, { offline: true }).matchAll(/<(?:input|select)\b[^>]*>|<button\b[^>]*>.*?<\/button>/g)]
      .map(([control]) => control)
      .filter((control) => !text(control).includes("Copy link"));
    // The page's switch, three mods' switches and levels, Try now, Read the list again, and two mods' Adjust and Take away.
    expect(controls).toHaveLength(13);
    expect(controls.filter((control) => !/^<[^>]* disabled=""/.test(control))).toEqual([]);
  });

  it("shows the notice after Take away", () => {
    const notice = { userId: "1004", title: "BrickBot_Ali's access taken away", text: "Their page closed at once." };
    expect(text(draw(ON, { notice }))).toContain("BrickBot_Ali's access taken away");
  });
});

describe("S-55 when things go wrong", () => {
  it("says the relay can't be reached, with Try now, in the Core's words when it sent some", () => {
    const out = text(draw({ ...ON, relay: "unreachable" }));
    expect(out).toContain(RELAY_DOWN_TITLE);
    expect(out).toContain("Try now");
    expect(out).toContain("Relay not reachable");
    expect(text(draw({ ...ON, relay: "refused", relayWords: "This channel isn't allowed yet." }))).toContain("This channel isn't allowed yet.");
  });

  it("greys a mod Twitch no longer lists, last, with a banner", () => {
    const out = text(draw({ ...ON, mods: [mod("1005", "kettle_kat", { notAModSince: NOW - DAY }), ...ON.mods] }));
    expect(out).toContain("kettle_kat isn't a mod on Twitch any more");
    expect(out).toMatch(/BrickBot_Ali .* kettle_kat Not a mod on Twitch any more Ended Helper .* Goes at the next start/);
  });

  it("says why there is no list when Twitch can't give one", () => {
    const out = text(draw({ ...ON, twitch: "signed-out", link: null, mods: [] }));
    expect(out).toContain("Sign in to Twitch on the Twitch page first");
    expect(out).toContain("Its address shows once you're signed in to Twitch");
  });
});

describe("S-55 levels and Adjust", () => {
  it("draws Yes and No from the protocol's table", () => {
    const out = text(renderToStaticMarkup(<LevelsTable />));
    expect(out).toMatch(/Watch chat, with viewer cards Yes Yes/);
    expect(out).toMatch(/See your notes on viewers No No/);
    expect(out).toMatch(/Make and change wheels No Yes/);
  });

  it("has the Giveaways rows (decision 68, S-55-giveaways)", () => {
    const out = text(renderToStaticMarkup(<LevelsTable />));
    expect(out).toMatch(/Giveaways See the giveaway and who entered Yes Yes/);
    expect(out).toMatch(/Open, close, draw, accept, draw again, cancel with refunds; start a Coins raffle No Yes/);
    expect(out).toMatch(/Make and change saved giveaways No Yes/);
    const html = renderToStaticMarkup(<AdjustTicks mod={ON.mods[1]!} disabled={false} titleId="adj" onLevel={nothing} onTick={nothing} />);
    expect(text(html)).toContain("Giveaways");
    expect(text(html)).toContain("Run giveaways and Coins raffles");
  });

  it("ticks what the mod has, with the hints", () => {
    const tom = ON.mods[1]!;
    const html = renderToStaticMarkup(<AdjustTicks mod={tom} disabled={false} titleId="adj" onLevel={nothing} onTick={nothing} />);
    expect(html.match(/ checked=""/g)).toHaveLength(tom.ticks.length);
    expect(text(html)).toContain("Panic button · asks you first");
    expect(text(html)).toContain("only you have seen them so far");
  });

  it("reads ticks back as a level", () => {
    const tom = ON.mods[1]!;
    expect(afterTick(tom, "wheels.change", false).level).toBe("helper");
    expect(afterTick(mod("1", "x"), "wheels.change", true)).toMatchObject({ level: "custom" });
  });
});
