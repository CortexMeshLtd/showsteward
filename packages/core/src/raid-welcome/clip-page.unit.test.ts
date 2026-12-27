/**
 * The clip page on the website (site/clip/index.html): its script, run against a stand-in page. Twitch's player
 * is told the page's own host name as its parent (RAID4-12), and a page nobody takes off goes blank by itself
 * (RAID4-9). The real player on the real host is tried by hand before clips are switched on.
 */
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("../../../../site/clip/index.html", import.meta.url), "utf8");
const script = /<script>([\s\S]*?)<\/script>/.exec(page)?.[1] ?? "";

interface Element {
  hidden: boolean;
  textContent: string;
  src: string;
  title: string;
  allow: string;
  removed: boolean;
  listeners: Map<string, () => void>;
  classList: { add(name: string): void };
  style: { setProperty(): void };
  appendChild(child: Element): void;
  addEventListener(type: string, listener: () => void): void;
  remove(): void;
}

function element(): Element {
  const el: Element = {
    hidden: true,
    textContent: "",
    src: "",
    title: "",
    allow: "",
    removed: false,
    listeners: new Map(),
    classList: { add: () => undefined },
    style: { setProperty: () => undefined },
    appendChild: () => undefined,
    addEventListener: (type, listener) => void el.listeners.set(type, listener),
    remove: () => void (el.removed = true),
  };
  return el;
}

function open(hostname: string, hash: string) {
  const ids = new Map<string, Element>(["card", "player", "name", "title", "channel"].map((id) => [id, element()]));
  const frame = element();
  const timers: { ms: number; run: () => void }[] = [];
  runInNewContext(script, {
    location: { hostname, hash },
    URLSearchParams,
    document: { getElementById: (id: string) => ids.get(id), createElement: () => frame },
    setTimeout: (run: () => void, ms: number) => timers.push({ run, ms }),
  });
  return { card: ids.get("card")!, frame, timers };
}

describe("the clip page", () => {
  it("names its own host as the player's parent, on any name the site is served from", () => {
    expect(script).not.toBe("");
    for (const host of ["showsteward.com", "www.showsteward.com", "preview-1.pages.dev"]) {
      const { frame, card } = open(host, "#c=ChickenHeist&n=Kettle_Kat&l=kettle_kat&t=The+chicken+heist&s=24");
      expect(new URL(frame.src).searchParams.get("parent")).toBe(host);
      expect(new URL(frame.src).searchParams.get("clip")).toBe("ChickenHeist");
      expect(card.hidden).toBe(false);
    }
  });

  it("goes blank by itself a while after the clip's length, counted from the player loading", () => {
    const { frame, card, timers } = open("showsteward.com", "#c=ChickenHeist&s=24");
    expect(timers).toEqual([]);
    frame.listeners.get("load")?.();
    expect(timers.map((t) => t.ms)).toEqual([(24 + 15) * 1000]);
    timers[0]!.run();
    expect(card.hidden).toBe(true);
    expect(frame.removed).toBe(true);
  });

  it("draws nothing without a clip", () => {
    const { card, frame } = open("showsteward.com", "");
    expect(card.hidden).toBe(true);
    expect(frame.src).toBe("");
  });
});
