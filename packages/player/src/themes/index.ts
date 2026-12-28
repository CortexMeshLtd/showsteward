import type { OverlayThemeId } from "@showsteward/protocol";
import { classic } from "./classic/index.js";
import { AMMO_CRATE } from "./ammo-crate/index.js";
import { PAINTBALL } from "./paintball/index.js";
import { STANDING_STONE } from "./standing-stone/index.js";
import { STAINED_GLASS } from "./stained-glass/index.js";
import { PATCHWORK } from "./patchwork/index.js";
import { BLUEPRINT } from "./blueprint/index.js";
import { NIGHT_TAPE } from "./night-tape/index.js";
import { BRAMBLE } from "./bramble/index.js";
import { PIT_BOARD } from "./pit-board/index.js";
import { HERITAGE_STRIPES } from "./heritage-stripes/index.js";
import type { ThemeHtml, ThemeKind, ThemeKinds } from "./theme-html.js";

export const THEME_HTML: Readonly<Record<OverlayThemeId, ThemeKinds>> = {
  marquee: classic("marquee"),
  clean: classic("clean"),
  neon: classic("neon"),
  cosy: classic("cosy"),
  "ammo-crate": AMMO_CRATE,
  paintball: PAINTBALL,
  "standing-stone": STANDING_STONE,
  "stained-glass": STAINED_GLASS,
  patchwork: PATCHWORK,
  blueprint: BLUEPRINT,
  "night-tape": NIGHT_TAPE,
  bramble: BRAMBLE,
  "pit-board": PIT_BOARD,
  "heritage-stripes": HERITAGE_STRIPES,
};
export const themeHtml = (theme: OverlayThemeId, kind: ThemeKind): ThemeHtml => THEME_HTML[theme][kind];
export { partUses, type PartSetting, type PartUses } from "./uses.js";
export { PAGE_KINDS, partOfKind, type PageKind, type ThemeHtml, type ThemeKind, type ThemeKinds } from "./theme-html.js";
