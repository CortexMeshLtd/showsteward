/**
 * The fonts that came with the themes (decision 91): which files hold them is THEME_FONTS (the protocol), and what each
 * file weighs and whose it is stands here. built-in.ts spreads them into BUILT_IN_ASSETS. They belong to the themes, so the
 * media library doesn't list them.
 */
import { THEME_FONTS } from "@showsteward/protocol";
import type { BuiltInAssetEntry } from "./built-in.js";

interface FontCredit {
  readonly author: string;
  readonly copyright: string;
  /** The Fontsource package it came from: `@fontsource/<id>`. */
  readonly version: string;
  /** In THEME_FONTS' order: each weight's latin file, then its latin-ext. */
  readonly bytes: readonly number[];
}

export const THEME_FONT_CREDITS: Readonly<Record<string, FontCredit>> = {
  "alegreya-sans": {
    author: "Juan Pablo del Peral, Huerta Tipográfica",
    copyright: "Copyright 2013 The Alegreya Sans Project Authors (https://github.com/huertatipografica/Alegreya-Sans)",
    version: "6.0.1",
    bytes: [24_348, 20_360, 24_560, 20_296],
  },
  "alegreya-sans-sc": {
    author: "Juan Pablo del Peral, Huerta Tipográfica",
    copyright: "Copyright 2013 The Alegreya Sans Project Authors (https://github.com/huertatipografica/Alegreya-Sans)",
    version: "6.0.1",
    bytes: [25_228, 23_292],
  },
  almendra: {
    author: "Ana Sanfelippo",
    copyright: "Copyright (c) 2011-2012, Ana Sanfelippo (anasanfe@gmail.com), with Reserved Font Name 'Almendra'",
    version: "6.0.0",
    bytes: [11_256, 1_904],
  },
  "baloo-2": {
    author: "Ek Type",
    copyright: "Copyright 2019 The Baloo 2 Project Authors (https://github.com/EkType/Baloo2)",
    version: "6.0.1",
    bytes: [21_292, 14_632, 21_156, 14_704, 19_856, 13_720],
  },
  "barlow-condensed": {
    author: "Jeremy Tribby",
    copyright: "Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow)",
    version: "6.0.1",
    bytes: [22_264, 13_556, 22_388, 13_768, 22_408, 13_652],
  },
  "fugaz-one": {
    author: "LatinoType",
    copyright: 'Copyright (c) 2011 by LatinoType Limitada (luciano@latinotype.com), with Reserved Font Names "Fugaz One"',
    version: "6.0.0",
    bytes: [10_752, 1_272],
  },
  "jolly-lodger": {
    author: "Font Diner",
    copyright: 'Copyright (c) 2012, Font Diner (www.fontdiner.com), with Reserved Font Name "Jolly Lodger"',
    version: "6.0.0",
    bytes: [17_472, 1_936],
  },
  kanit: {
    author: "Cadson Demak",
    copyright: "Copyright 2020 The Kanit Project Authors (https://github.com/cadsondemak/kanit)",
    version: "6.0.1",
    bytes: [21_332, 18_904, 21_776, 19_128, 21_868, 19_020],
  },
  "lilita-one": {
    author: "Juan Montoreano",
    copyright: "Copyright (c) 2011 Juan Montoreano (juan@remolacha.biz), with Reserved Font Name Lilita",
    version: "6.0.0",
    bytes: [10_388, 1_328],
  },
  metamorphous: {
    author: "James Grieshaber, Sorkin Type",
    copyright: 'Copyright (c) 2011-2012 by Sorkin Type Co (www.sorkintype.com), with Reserved Font Name "Metamorphous"',
    version: "6.0.0",
    bytes: [22_628, 17_472],
  },
  "patrick-hand": {
    author: "Patrick Wagesreiter",
    copyright: "Copyright (c) 2010-2012 Patrick Wagesreiter (mail@patrickwagesreiter.at)",
    version: "6.0.1",
    bytes: [26_660, 19_284],
  },
  "saira-semi-condensed": {
    author: "Omnibus-Type",
    copyright: 'Copyright 2016 The Saira Project Authors (omnibus.type@gmail.com), with reserved font name "Saira"',
    version: "6.0.1",
    bytes: [18_684, 13_424, 18_556, 13_484],
  },
  "saira-stencil-one": {
    author: "Omnibus-Type",
    copyright: "Copyright 2019 The Saira Stencil Project Authors (https://github.com/Omnibus-Type/Saira/SairaStencil)",
    version: "6.0.1",
    bytes: [21_680, 15_848],
  },
  sniglet: {
    author: "Haley Fiege, Brenda Gallo and Pablo Impallari",
    copyright:
      "Copyright (c) 2008, Haley Fiege (haley@kingdomofawesome.com), Copyright (c) 2012, Brenda Gallo (gbrenda1987@gmail.com), Copyright (c) 2013, Pablo Impallari (www.impallari.com|impallari@gmail.com)",
    version: "6.0.0",
    bytes: [24_460, 4_060],
  },
  vt323: {
    author: "Peter Hull",
    copyright: "Copyright 2011, The VT323 Project Authors (peter.hull@oikoi.com)",
    version: "6.0.1",
    bytes: [19_580, 15_308],
  },
};

export const themeFontAssets = (): BuiltInAssetEntry[] =>
  THEME_FONTS.flatMap(({ id, name, files }) => {
    const credit = THEME_FONT_CREDITS[id];
    if (!credit) return [];
    return files.map(({ asset, weight, style }, i): BuiltInAssetEntry => {
      const letters = asset.endsWith("-latin-ext.woff2") ? "more Latin letters" : "Latin letters";
      const title = `${name} ${weight}${style === "italic" ? " italic" : ""}, ${letters}`;
      return {
        id: asset,
        name: title,
        kind: "font",
        format: "woff2",
        bytes: credit.bytes[i] ?? 0,
        durationMs: null,
        credits: {
          title,
          author: credit.author,
          source: `https://fontsource.org/fonts/${id}`,
          licence: "OFL-1.1",
          licenceUrl: "https://openfontlicense.org",
          notes: `${credit.copyright}. From the npm package @fontsource/${id} ${credit.version}, not modified; only the file is renamed. Its licence ships beside it as ${id}-OFL.txt.`,
        },
        onlyWhenUsed: true,
      };
    });
  });
