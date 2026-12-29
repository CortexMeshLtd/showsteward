/** "Themes", "Animations" and "Your files", the three pages Themes in the menu opens (S-O01, S-O85, S-A03; decision 99). */
import type { ReactElement } from "react";
import { ANIMATIONS_ROUTE, FILES_ROUTE } from "./animation-routes.js";

const PAGES = [
  { id: "themes", label: "Themes", href: "#overlay-themes" },
  { id: "animations", label: "Animations", href: ANIMATIONS_ROUTE },
  { id: "files", label: "Your files", href: FILES_ROUTE },
] as const;

export function ThemesTabs({ at }: { at: (typeof PAGES)[number]["id"] }): ReactElement {
  return (
    <nav className="tabs themes-tabs" aria-label="Themes, animations and your files">
      {PAGES.map(({ id, label, href }) => (
        <button
          key={id}
          type="button"
          className={id === at ? "on" : undefined}
          aria-current={id === at ? "page" : undefined}
          onClick={() => (location.hash = href)}
        >
          {label}
        </button>
      ))}
    </nav>
  );
}
