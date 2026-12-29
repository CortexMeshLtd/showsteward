import { describe, expect, it } from "vitest";
import { builtInAnimations, templateDocument } from "./index.js";
import { tidyCss, tidyHtml } from "./tidy.js";

describe("a built-in's HTML and CSS, as a copy shows them", () => {
  it("has the indents of what it says, not of the file it was put together in", () => {
    expect(tidyHtml('<i\n        class="a"\n      ></i>\n    <div>\n          <p>{user}</p>\n    <br>\n      </div> ')).toBe(
      '<i\n  class="a"\n  ></i>\n<div>\n  <p>{user}</p>\n  <br>\n</div>\n',
    );
    expect(tidyCss("\n      .a {\n font:\n 800 20px\n sans-serif;\n\n\n\n /* Why. */\n color: red;\n }\n@keyframes b {\n from { opacity: 0; }\n }")).toBe(
      ".a {\n  font:\n    800 20px\n    sans-serif;\n\n  /* Why. */\n  color: red;\n}\n@keyframes b {\n  from { opacity: 0; }\n}\n",
    );
    expect([tidyHtml("\n"), tidyCss("  ")]).toEqual(["", ""]);
  });

  it("comes out even, in every one of them", () => {
    const documents = [
      ...builtInAnimations(),
      ...(["text-pop", "lower-third", "full-screen-celebration"] as const).map((key) =>
        templateDocument(key, { id: "a-copy", name: "A copy", stage: { width: 1920, height: 1080 } }),
      ),
    ];
    for (const doc of documents) {
      if (doc.kind !== "html") continue;
      // Every rule that starts at the left ends there, and nothing starts further in.
      expect(doc.css.match(/^\}/gm)?.length ?? 0, doc.id).toBe(doc.css.match(/^\S.*\{$/gm)?.length ?? 0);
      expect([/^\s/.test(doc.css), /^\s/.test(doc.html)], doc.id).toEqual([false, false]);
    }
  });
});
