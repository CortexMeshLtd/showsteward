# @showsteward/ui

Design system (tokens, components, icons) shared by the Dashboard and Studio windows and the web deck. Browser code only; no business logic. Plain CSS plus React components.

## Using it in a page

- Styles: link `showsteward-ui.css`. It `@import`s the rest (tokens, base, icons, components), all from the page's own origin, so a CSP of `style-src 'self'` is enough.
- Script: import the components from `@showsteward/ui` and bundle the page. A browser cannot resolve `@showsteward/ui` (or React) without an import map, and the windows' CSP forbids an inline one, so each page is bundled with Vite from source: the desktop window by `apps/desktop/scripts/build-window.mjs` (run by `pnpm build` and `pnpm dev`), which also copies these CSS files to `dist/renderer/ui/`.
- Theme and density: `data-theme="dark" | "light"` and `data-density="comfortable" | "compact"` on `<html>` or on any box inside it. Dark is the default.
- No inline style attributes: React's `style` prop sets values through CSSOM, which the CSP allows; never render markup with a `style="…"` string.
- Spelling (General's Language): the window's root calls `setSpelling("en-GB" | "en-US")`, and the shared parts (setting rows, a page's title, trail and line, chips, tooltips, buttons, banners, empty states, tabs, the sidebar, field labels, an editor's status and a question's buttons) spell a plain string they are given with `spell` (`src/spelling.ts`). They never change an element or words in quotation marks: pass somebody's own words (a viewer's message, the streamer's names, a file's name) as an element (`<>{name}</>`), or quoted, or mark a part that takes only a string `asWritten`. Toasts, questions' titles and bodies, menus, pop-overs, `aria-label`, `title`, `placeholder` and a page's own markup draw what they are given: write their words with `` spelt`${name} added to favourites` ``, which spells the words and never the values, or with `spell`. `apps/desktop/src/renderer/spelling-reach.unit.test.ts` names any that aren't.

## Where things come from

- Tokens and component looks: the approved mock-ups, `docs/v2/mockups/assets/ds.css`, with the same class and token names. Values changed for WCAG 2.2 AA are marked `AA:` in `src/tokens/tokens.css`; `tokens.unit.test.ts` checks every pair in `CONTRAST_PAIRS`.
- Fonts: none bundled. The system UI face (Segoe UI Variable on Windows, San Francisco on macOS), as the design brief says.
- Icons: drawn for ShowSteward in the mock-ups (`docs/v2/mockups/assets/ds.js`), not taken from an icon set. Only the icons in use are in `src/icons/icons.tsx`; add more from the same file or draw them on the same 24 px grid.

## Review

The desktop app has a gallery of every component in every state, in both themes: in a development run, press Ctrl+Shift+G in the dashboard window.
