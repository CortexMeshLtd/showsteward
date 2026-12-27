import { isLookCardType, LOOK_MADE_UP, LOOK_TYPES, lookTestSchema, type LookCardType, type LookTest } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { SAMPLES_FOR } from "../widget-looks/suggestion-format.js";
import { LOOK_CARD_SCREENS } from "./look-card-screens.js";
import { afterTest, previewWords, testButtons, unusedSettings, valueRows } from "./looks-format.js";

const now = Date.now();
const CARDS = LOOK_TYPES.filter(isLookCardType);
const madeUp = (type: LookCardType, steps: NonNullable<LookTest["steps"]> = []): Record<string, unknown> => {
  return LOOK_MADE_UP[type]!.live({ props: {}, steps, since: now, now, card: { artwork: true, artist: true, requestText: "" } })!;
};

describe.each(CARDS)("the editor of a %s", (type) => {
  it("has a button for each stage, which another press plays again, and which can only name it", () => {
    const buttons = testButtons(type, {});
    expect(buttons.at(-1)!.label).toBe("It goes and comes back");
    let test: LookTest | null = null;
    for (const { id } of [...buttons, ...buttons.slice(-1)]) {
      const before: NonNullable<LookTest["steps"]> = test?.steps ?? [];
      test = afterTest(type, id, { question: "a viewer's words" }, test);
      expect(test).toEqual({ steps: [...before, { id, n: before.length + 1 }] });
      expect(lookTestSchema.safeParse(test).success).toBe(true);
    }
    // Each shows something the others don't.
    const shown = buttons.map(({ id }) => JSON.stringify(madeUp(type, [{ n: 1, id: id as "more" }])));
    expect(new Set(shown).size).toBe(buttons.length);
    // An assistant's suggestion is tried on with the same ones (S-O36).
    expect(SAMPLES_FOR[type].map((s) => s.sample)).toEqual(buttons.map((b) => b.id));
  });

  it("says what is on show, but not its clock, and lists every value in plain words", () => {
    expect(previewWords(type, {})).toBe("nothing on show just now");
    for (const { id } of testButtons(type, {})) {
      const words = previewWords(type, madeUp(type, [{ n: 1, id: id as "more" }]));
      expect(words).toMatch(/\w{3}/);
      expect(words).not.toMatch(/\d:\d\d|undefined/);
    }
    const rows = valueRows(type, madeUp(type), false);
    expect(rows.length).toBeGreaterThan(3);
    for (const row of rows) expect(row.text, row.written).toMatch(/^[A-Z"0-9]/);
    // A list's own value may share a name with the card's, as the draw's {name} and each entry's do, and says which it is.
    expect(new Set(rows.map((r) => `${r.written} ${r.text}`)).size).toBe(rows.length);
    // Only the overlay's page knows when a card comes or goes, and only a chat message has badges and a colour of its own.
    const notes = type === "chat-highlight" ? ["{name}", "--name-colour", ".coming", ".going"] : [".coming", ".going"];
    expect(rows.filter((r) => r.note).map((r) => r.written)).toEqual(notes);
    expect(rows.filter((r) => r.written === ".coming" || r.written === ".going").every((r) => r.now === undefined)).toBe(true);
  });

  it("says a setting isn't used only when nothing in the look takes notice of it", () => {
    const settings = Object.entries(LOOK_CARD_SCREENS[type].settings);
    expect(settings.length).toBeGreaterThan(2);
    expect(Object.values(unusedSettings(type, { html: "<p>x</p>", css: "" }))).toEqual(settings.map(() => true));
    const written = settings.map(([, by]) => by[0]!);
    const html = written.map((w) => (w.startsWith("each") ? `<p ${w}>x</p>` : w.startsWith("{") ? w : "")).join("");
    const css = written.map((w) => (w.startsWith("--") ? `p { width: var(${w}) }` : w.startsWith(".") ? `${w} p { top: 0 }` : "")).join("");
    expect(Object.values(unusedSettings(type, { html, css }))).toEqual(settings.map(() => false));
  });
});
