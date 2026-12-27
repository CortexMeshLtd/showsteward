/** The words of a game as a file (decision 78): S-O82 Export and S-O83 Import. Pure, so they are tested alone. */
import {
  isEffects,
  widgetLabel,
  type ArrivedLookInfo,
  type GameExportCheck,
  type GameFileInspection,
  type OwnTheme,
  type PlayerWidget,
} from "@showsteward/protocol";
import { whoseHtml } from "../widget-looks/arriving-format.js";
import { andWords, count, some } from "./layouts-format.js";

type Good = Extract<GameFileInspection, { ok: true }>;

const files = (media: number): string => (media === 1 ? "picture or sound" : "pictures and sounds");

/** "2 counters and a goal"; null when there are none. */
export function countersAndGoals(counters: number, goals: number): string | null {
  const both = [counters > 0 && (counters === 1 ? "a counter" : `${counters} counters`), goals > 0 && (goals === 1 ? "a goal" : `${goals} goals`)];
  return both.filter(Boolean).join(" and ") || null;
}
const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

// ---------------------------------------------------------------- S-O82 export

/** Under the theme's tick: what of a theme goes, "Its colours, picture, font and widget HTML", and what leaving it out means. */
export function themeTickWords(theme: Pick<OwnTheme, "picture" | "font"> | null, html: boolean): string {
  const parts = ["colours", theme?.picture && "picture", theme?.font && "font", html && "widget HTML"].filter((p): p is string => typeof p === "string");
  return `Its ${andWords(parts)}. Without it, your friend picks a theme of their own.`;
}

/** "In it: 3 layouts with their widgets, places and settings, and the 4 pictures and sounds they use." */
export const inTheFile = ({ layouts, media }: Pick<GameExportCheck, "layouts" | "media">): string =>
  `In it: ${count(layouts, "layout")} with ${layouts === 1 ? "its" : "their"} widgets, places and settings${
    media > 0 ? `, and the ${media === 1 ? "" : `${media} `}${files(media)} ${layouts === 1 ? "it uses" : "they use"}` : ""
  }.`;

/** "2 counters and a goal go by name and target only. They start again from nothing." Null when there are none. */
export function nameOnlyWords({ counters, goals }: Pick<GameExportCheck, "counters" | "goals">): string | null {
  const what = countersAndGoals(counters, goals);
  if (!what) return null;
  // Only a goal has a target.
  const by = goals > 0 ? "name and target only" : "name only";
  return counters + goals === 1
    ? `${capital(what)} goes by ${by}. It starts again from nothing.`
    : `${capital(what)} go by ${by}. They start again from nothing.`;
}

export interface PictureBox {
  readonly id: string;
  readonly words: string;
  /** Percentages of the canvas. Null: as tall as its words. */
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number | null;
}

/** What a widget says in a drawing this small. */
function pictureWords(w: PlayerWidget): string {
  if (w.type === "animation-stage") return "mossy_owl followed";
  if (w.type === "countdown") return "Back in 4:12";
  const name = widgetLabel(w).replace(/^(?:Goal|Counter|Text): /, "");
  return w.type === "counter" ? `${name} 3` : name;
}

/** A layout as S-O82 draws it: a box for each widget, where it is. What covers the whole canvas is left out, but alerts are drawn as one. */
export function pictureBoxes({ canvas, widgets }: { canvas: { width: number; height: number }; widgets: readonly PlayerWidget[] }): PictureBox[] {
  const pct = (n: number, of: number): number => Math.round((n / of) * 1000) / 10;
  return [...widgets]
    .filter((w) => w.visible && !isEffects(w))
    .sort((a, b) => a.layer - b.layer)
    .flatMap((w): PictureBox[] => {
      const box = { id: w.id, words: pictureWords(w) };
      if (w.width >= canvas.width && w.height >= canvas.height)
        return w.type === "animation-stage" ? [{ ...box, left: 4, top: 6, width: 54, height: null }] : [];
      return [{ ...box, left: pct(w.x, canvas.width), top: pct(w.y, canvas.height), width: pct(w.width, canvas.width), height: pct(w.height, canvas.height) }];
    });
}

// ---------------------------------------------------------------- S-O83 import

/** "3 layouts · the Creeper Cosy theme · 4 pictures and sounds". */
export const gameFileLine = ({ layouts, theme, media }: Pick<Good, "layouts" | "theme" | "media">): string =>
  [count(layouts.length, "layout"), theme && `the ${theme.name} theme`, media > 0 && `${media} ${files(media)}`].filter(Boolean).join(" · ");

/** The same game with the same layouts, so what was typed and chosen for it still holds. */
export const sameGame = (a: GameFileInspection, b: GameFileInspection): boolean =>
  a.ok && b.ok && a.name === b.name && JSON.stringify(a.layouts) === JSON.stringify(b.layouts);

/** Under the name, when the file's own is taken. */
export const takenWords = (taken: string): string => `You have a ${taken} already, so this one is added beside it.`;

/**
 * Under a layout's scene: what it was called where the file was made, and whether there is one here. A game's layout starts
 * on one scene, so one that was on several says where the others are added.
 */
export function sceneHint({ scenes, match }: Pick<Good["layouts"][number], "scenes" | "match">, mine: Good["scenes"]): string {
  if (scenes.length === 0) return "It wasn't on a scene";
  const names = andWords(some(scenes, 4));
  if (match) return scenes.length === 1 ? `Its scene was called ${match.name} too` : `It was on ${names}. Add it to more in Overlay layouts`;
  const were = `${scenes.length === 1 ? "Its scene was" : "Its scenes were"} ${names}`;
  return mine.some((s) => scenes.includes(s.name)) ? `${were}, which another layout has` : `${were}, which you don't have`;
}

/** One of the streamer's scenes in a layout's list. A scene shows one of the game's layouts, so one that is taken says by which. */
export interface SceneChoice {
  readonly uuid: string;
  readonly label: string;
  readonly taken: boolean;
}
/** `picked`: each layout's scene by its uuid, in the file's order; null for "Choose later". */
export const sceneChoices = (scenes: Good["scenes"], layouts: readonly { name: string }[], picked: readonly (string | null)[], at: number): SceneChoice[] =>
  scenes.map(({ name, uuid }) => {
    const by = picked.findIndex((p, i) => i !== at && p === uuid);
    return { uuid, label: by < 0 ? name : `${name} (${layouts[by]!.name} has it)`, taken: by >= 0 };
  });

/** "Adds 2 counters and a goal: Deaths, Diamonds and Nether fund. They start from nothing." Null when there are none to add. */
export function addsWords({ counters, goals }: Good["adds"]): string | null {
  const what = countersAndGoals(counters.length, goals.length);
  const names = [...counters, ...goals];
  return what && `Adds ${what}: ${andWords(names)}. ${names.length === 1 ? "It starts" : "They start"} from nothing.`;
}

/** The card about the HTML in it: whose it is, and what has been said of it. */
export function htmlCard(looks: readonly Pick<ArrivedLookInfo, "type">[], waiting: number, kept: number): { title: string; text: string } {
  const title = `Its theme has HTML for ${whoseHtml(looks.map((l) => l.type))}`;
  const one = looks.length === 1;
  if (waiting === looks.length)
    return {
      title,
      text: one ? "Look at it before it can be added, or add the game without it." : "Look at each before it can be added, or add the game without them.",
    };
  if (waiting > 0) return { title, text: `${waiting} still to look at before ${waiting === 1 ? "it" : "they"} can be added.` };
  if (kept === 0) return { title, text: `Added without ${one ? "it. That widget uses" : "them. Those widgets use"} the theme's own look.` };
  return {
    title,
    text:
      kept === looks.length
        ? `You kept ${one ? "it" : kept === 2 ? "both" : `all ${kept}`}.`
        : `You kept ${kept} of ${looks.length}. The rest use the theme's own look.`,
  };
}
