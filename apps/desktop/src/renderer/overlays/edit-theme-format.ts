/** S-O76: what the copy made by "Edit" on a built-in theme is called. Pure, so it is tested alone. */
import type { OwnTheme } from "@showsteward/protocol";
import { nameProblem } from "./own-themes-format.js";

/** "My Marquee", or "My Marquee 2" when there is one. */
export function ownCopyName(theme: string, own: readonly Pick<OwnTheme, "id" | "name">[]): string {
  for (let n = 1; ; n++) {
    const name = n === 1 ? `My ${theme}` : `My ${theme} ${n}`;
    if (nameProblem(name, own) === null) return name;
  }
}
