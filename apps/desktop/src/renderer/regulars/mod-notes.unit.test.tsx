// S-46-mods and D-09-mods (decision record 64): a mod's note is always marked with the mod's name, never as the streamer's.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ModNoteLines, modNoteBy, modNoteWhen } from "./mod-notes.js";

const at = (y: number, m: number, d: number, h = 12): number => new Date(y, m - 1, d, h).getTime();
const note = { byUserId: "1001", byLogin: "pixelwarden", byName: "PixelWarden", text: "Doesn't want <b>Zelda</b> spoilers.", at: at(2026, 12, 20) };

describe("a note from a mod", () => {
  it("says whose it is, with (mod view), by login when Twitch gave no name", () => {
    expect(modNoteBy(note)).toBe("PixelWarden (mod view)");
    expect(modNoteBy({ byName: "", byLogin: "rookwood" })).toBe("rookwood (mod view)");
  });

  it("says when it was written", () => {
    const now = at(2026, 12, 22);
    expect(modNoteWhen(at(2026, 12, 22, 1), now)).toBe("today");
    expect(modNoteWhen(at(2026, 12, 21, 23), now)).toBe("yesterday");
    expect(modNoteWhen(at(2026, 12, 20), now)).toBe("20 Dec");
    expect(modNoteWhen(at(2025, 12, 20), now)).toBe("20 Dec 2025");
  });

  it("shows in the list as the mod's, its words only ever as text", () => {
    const html = renderToStaticMarkup(<ModNoteLines notes={[note]} />);
    expect(html).toContain("PixelWarden (mod view)");
    expect(html).toContain("&lt;b&gt;Zelda&lt;/b&gt;");
    expect(html).not.toContain("<b>Zelda");
    expect(renderToStaticMarkup(<ModNoteLines notes={[]} />)).toBe("");
    expect(renderToStaticMarkup(<ModNoteLines notes={undefined} />)).toBe("");
  });
});
