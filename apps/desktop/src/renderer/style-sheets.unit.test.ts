import path from "node:path";
import { describe, expect, it } from "vitest";
import { allSheets, classesUsed, cssOf, filesOf, leadingClasses, namedClasses, ownClasses, sheetsOf, STATIC, windowOf } from "./testing/style-sheets.js";

const WINDOWS = [
  ["index.html", "main.tsx"],
  ["studio.html", "studio.tsx"],
  ["extra-window.html", "extra-window.tsx"],
  ["modview-window.html", "modview-dash/window-top.tsx"],
] as const;

/** One name in two sheets on purpose. Only take names off this list: a new screen names its classes after itself. */
const SHARED_ON_PURPOSE: readonly string[] = [
  // The animation card's button goes under it in a narrow window: one rule for the alert's and the command's.
  "alerts-anim-actions",
  "alerts-anim-card",
  "cmd-anim-actions",
  "cmd-anim-card",
  // The design system's footer, which the app sticks to the foot of the window.
  "editor-foot",
];
/** Files the Studio's program holds for one piece of them; the rest is drawn only by setup, in the main window. */
const SETUP_ONLY: readonly string[] = ["setup-frame.tsx", "obs-step.tsx"];

describe("the windows' style sheets", () => {
  it.each(WINDOWS)("%s: no two sheets style one class name on its own (lesson 171)", (page) => {
    const where = new Map<string, string[]>();
    for (const { name, css } of windowOf(page).sheets) for (const cls of ownClasses(css)) where.set(cls, [...(where.get(cls) ?? []), name]);
    const shared = [...where]
      .filter(([cls, names]) => names.length > 1 && !SHARED_ON_PURPOSE.includes(cls))
      .map(([cls, names]) => `${cls}: ${names.join(" + ")}`);
    expect(shared.sort()).toEqual([]);
  });

  it.each(WINDOWS)("%s loads a sheet for every class its parts use that has one (lesson 225)", (page, entry) => {
    const here = new Set(windowOf(page).sheets.flatMap(({ css }) => [...namedClasses(css)]));
    const anywhere = new Set(allSheets().flatMap((name) => [...leadingClasses(cssOf(name))]));
    const missing = new Map<string, string>();
    // The gallery is a developer's page that loads its own sheet.
    const files = filesOf(entry).filter((f) => !f.includes("gallery") && !(page === "studio.html" && SETUP_ONLY.includes(path.basename(f))));
    for (const file of files) for (const cls of classesUsed(file)) if (anywhere.has(cls) && !here.has(cls)) missing.set(cls, path.basename(file));
    expect([...missing].map(([cls, file]) => `${cls} in ${file}`).sort()).toEqual([]);
  });
});

describe("app.css", () => {
  it("brings in every sheet of static/app, each once", () => {
    const brought = sheetsOf(path.join(STATIC, "app.css")).map((f) => path.relative(STATIC, f).replaceAll("\\", "/"));
    expect([...brought].sort()).toEqual(allSheets().filter((f) => f.startsWith("app/")));
  });
});
