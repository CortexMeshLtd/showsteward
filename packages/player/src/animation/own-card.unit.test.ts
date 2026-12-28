import { ALERT_CARD_LAYERS, type AnimationDocument, type GroupLayer, type TextLayer } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { builtInLibrary } from "../index.js";
import { OWN_CARD_LAYER, parseOwnCard, restyleAlertCard } from "./own-card.js";

const style = { text: "#ffffff", accent: "#b6f36a", font: "own" as const, size: 110, ownFont: { asset: "f1.ttf", family: "BlockyCraft" } };

const ALERTS = ["follow", "subscriber", "resub", "gift", "cheer", "raid", "donation", "reward", "hype-train"];

/** Every built-in themed alert set's nine alerts. */
function themedDocs(): AnimationDocument[] {
  const lib = builtInLibrary();
  const out: AnimationDocument[] = [];
  for (const set of ["marquee", "clean", "neon", "cosy"]) {
    for (const id of ALERTS) {
      const doc = lib.get(`${set}-${id}`);
      if (!doc) throw new Error(`there is no ${set}-${id}`);
      out.push(doc);
    }
  }
  return out;
}

const cardOf = (doc: AnimationDocument): GroupLayer | undefined =>
  doc.layers.find((l): l is GroupLayer => l.type === "group" && l.children.some((c) => c.id === ALERT_CARD_LAYERS.title));

describe("an alert drawn on a theme of the streamer's own", () => {
  it("keeps the movement of each themed set's alerts and draws its words on the theme's card", () => {
    const docs = themedDocs();
    expect(docs).toHaveLength(4 * 9);
    for (const doc of docs) {
      const out = restyleAlertCard(doc, style);
      const card = cardOf(out);
      expect(card, doc.id).toBeDefined();
      const ids = card!.children.map((c) => c.id);
      // The set's own decorations give way to the one card player.css paints.
      expect(ids.filter((id) => id === OWN_CARD_LAYER)).toHaveLength(1);
      expect(card!.children.filter((c) => c.type !== "text" && "attach" in c && c.attach !== null && c.id !== OWN_CARD_LAYER)).toEqual([]);
      const title = card!.children.find((c): c is TextLayer => c.id === ALERT_CARD_LAYERS.title && c.type === "text")!;
      const before = cardOf(doc)!.children.find((c): c is TextLayer => c.id === ALERT_CARD_LAYERS.title && c.type === "text")!;
      expect(title).toMatchObject({ colour: "#ffffff", shadow: null, font: { face: { kind: "asset", asset: "f1.ttf" }, italic: false } });
      expect(title.font.size).toBeCloseTo(before.font.size * 1.1, 1);
      const label = card!.children.find((c): c is TextLayer => c.id === ALERT_CARD_LAYERS.main && c.type === "text");
      if (label) expect(label.colour).toBe("#b6f36a");
      // Timing and movement are the set's own.
      expect(out.durationMs).toBe(doc.durationMs);
      expect(card!.tracks).toEqual(cardOf(doc)!.tracks);
    }
  });

  it("leaves the streamer's own animations alone and refuses a prop that isn't right", () => {
    const doc = themedDocs()[0]!;
    const { set: _set, ...own } = doc;
    void _set;
    expect(restyleAlertCard(own, style)).toBe(own);
    expect(parseOwnCard(style)).toEqual(style);
    expect(parseOwnCard({ ...style, text: "red" })).toBeNull();
    expect(parseOwnCard({ ...style, size: 900 })).toBeNull();
    expect(parseOwnCard({ ...style, ownFont: { asset: "../x.ttf", family: "X" } })).toBeNull();
  });
});
