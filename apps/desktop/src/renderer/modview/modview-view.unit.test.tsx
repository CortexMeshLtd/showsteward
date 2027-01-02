// S-55 Mod view as drawn from one state (decision record 64): waiting, off, on, the relay down, and a mod gone.
import { ticksOfLevel, type ModEntry, type ModViewState } from "@showsteward/protocol";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LevelsTable, ModViewPage, type ModViewActions, type ModViewNotice } from "./modview-view.js";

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

describe("S-55 switched on", () => {
  it("can't change anything while the background service is away", () => {
    // With the relay down there is Try now too. Copy link changes nothing, so it still works.
    const controls = [...draw({ ...ON, relay: "unreachable" }, { offline: true }).matchAll(/<(?:input|select)\b[^>]*>|<button\b[^>]*>.*?<\/button>/g)]
      .map(([control]) => control)
      .filter((control) => !text(control).includes("Copy link"));
    // The page's switch, three mods' switches and levels, Try now, Read the list again, and two mods' Adjust and Take away.
    expect(controls).toHaveLength(13);
    expect(controls.filter((control) => !/^<[^>]* disabled=""/.test(control))).toEqual([]);
  });
});

describe("S-55 levels and Adjust", () => {
  it("draws Yes and No from the protocol's table", () => {
    const out = text(renderToStaticMarkup(<LevelsTable />));
    expect(out).toMatch(/Watch chat, with viewer cards Yes Yes/);
    expect(out).toMatch(/See your notes on viewers No No/);
    expect(out).toMatch(/Make and change wheels No Yes/);
  });
});
