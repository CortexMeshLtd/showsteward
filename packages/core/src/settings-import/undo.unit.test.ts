/** What an import noted of what it made, when ShowSteward itself changes that later. */
import { describe, expect, it } from "vitest";
import { mark, marksOfConverted } from "./undo.js";

describe("animations an import made of layers", () => {
  it("still count as untouched once they are HTML, and one the streamer changed still doesn't", () => {
    const layers: Record<string, unknown> = { a: { id: "a", layers: [1] }, b: { id: "b", layers: ["changed since"] } };
    const html: Record<string, unknown> = { a: { id: "a", html: "<p>1</p>" }, b: { id: "b", html: "<p>changed since</p>" }, c: { id: "c", html: "<p>3</p>" } };
    const marks = { "animation:a": mark(layers.a), "setAnimation:b": mark({ id: "b", layers: [2] }), "animation:c": "from-html", "layout:a": mark(layers.a) };
    const now = marksOfConverted(marks, { layersOf: (id) => layers[id] ?? null, get: (id) => html[id] });
    expect(now).toEqual({ ...marks, "animation:a": mark(html.a) });
    // Asked again with nothing made of layers left, it is the very same.
    expect(marksOfConverted(now, { layersOf: () => null, get: (id) => html[id] })).toBe(now);
  });
});
