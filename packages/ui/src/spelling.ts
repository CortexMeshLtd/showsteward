/**
 * S-02's Language: the spelling of ShowSteward's own words. The app is written in British English;
 * with English (United States) chosen, the shared parts (setting rows, page titles, trails and lines,
 * chips, tooltips, buttons, banners, empty states, tabs, sidebar entries, field labels) show their words in American spelling: colour
 * becomes color, favourite favorite, centre center, licence license, organise organize, cancelled
 * canceled, grey gray, catalogue catalog, programme program, and the like.
 *
 * Only words ShowSteward wrote are changed: never somebody's own (a viewer's message or name, what the
 * streamer named or typed, a file, scene, track or reward). There are four ways to keep those as written:
 *
 *   - An element: the parts above spell a plain string and never an element, so a chip, title or row that
 *     is somebody's name is given `<>{name}</>`.
 *   - Quotation marks: words inside "…", “…” or ‘…’ are never changed.
 *   - `asWritten` on a part that takes only a string (Button, Banner, EmptyState, Tooltip, a crumb, a question's button): the
 *     words hold a name, or came from the Core, whose sentences can. The part then leaves them all.
 *   - spelt`${track.title} added to favourites`: spells the words written there and never the values put
 *     in. A value that is ShowSteward's own word goes through spell() first.
 *
 * Toasts, questions, menus, pop-overs, and aria-label, title and placeholder draw what they are given:
 * most carry a name or a sentence from the Core. Their words are spelt where they are written, with
 * spelt or spell; a toast is then heard as it is shown. apps/desktop's spelling-reach.unit.test.ts fails
 * when one of those, or a page's own markup, has a British word that isn't.
 *
 * Nothing spelt may be saved, compared or sent: never an input's value, and nothing for the overlay,
 * Twitch, OBS, Discord or the Core. It is only how a window draws its own words.
 *
 * The setting is the Core's (area "app", `language`); each window sets it here from its root
 * (apps/desktop/src/renderer/language.ts), and the root draws again when it changes, so every shared
 * part follows. British English unless a window sets otherwise, so tests read the words as written.
 */
import type { ReactNode } from "react";

export type Spelling = "en-GB" | "en-US";

let current: Spelling = "en-GB";

/** The spelling in use in this window. */
export const spelling = (): Spelling => current;

/** Changes this window's spelling (the window's root does it when the setting changes; tests call it directly). */
export function setSpelling(next: Spelling): void {
  current = next;
}

// ---------------------------------------------------------------- the word list

/** Words whose British -our is American -or, with the endings they take. */
const OUR = [
  "armour",
  "behaviour",
  "candour",
  "clamour",
  "colour",
  "endeavour",
  "favour",
  "flavour",
  "harbour",
  "honour",
  "humour",
  "labour",
  "neighbour",
  "odour",
  "parlour",
  "rumour",
  "savour",
  "splendour",
  "valour",
  "vapour",
  "vigour",
] as const;
const OUR_ENDINGS = ["", "s", "ed", "ing", "ful", "fully", "less", "able", "ably", "al", "ally", "ite", "ites", "hood", "hoods", "er", "ers", "y"] as const;

/** Verbs whose British -ise is American -ize (a list, not a rule: advise, exercise, surprise and the rest stay). */
const ISE = [
  "apologis",
  "authoris",
  "capitalis",
  "categoris",
  "centralis",
  "characteris",
  "criticis",
  "customis",
  "digitis",
  "emphasis",
  "familiaris",
  "finalis",
  "generalis",
  "harmonis",
  "initialis",
  "itemis",
  "legalis",
  "localis",
  "maximis",
  "memoris",
  "minimis",
  "mobilis",
  "neutralis",
  "normalis",
  "optimis",
  "organis",
  "personalis",
  "prioritis",
  "randomis",
  "realis",
  "recognis",
  "sanitis",
  "serialis",
  "specialis",
  "stabilis",
  "standardis",
  "summaris",
  "symbolis",
  "synchronis",
  "utilis",
  "visualis",
] as const;
/** No bare stem: "emphasis" the noun stays. */
const ISE_ENDINGS = ["e", "ed", "es", "ing", "er", "ers", "ation", "ations", "able"] as const;

/** -yse to -yze; "analyses" stays, as the plural of analysis is the same in both. */
const YSE = ["analys", "paralys", "catalys"] as const;
const YSE_ENDINGS = ["e", "ed", "ing", "er", "ers"] as const;

/** One word for another, as written in lower case. */
const ONE_FOR_ONE: Readonly<Record<string, string>> = {
  // -re to -er
  centre: "center",
  centres: "centers",
  centred: "centered",
  centring: "centering",
  metre: "meter",
  metres: "meters",
  kilometre: "kilometer",
  kilometres: "kilometers",
  centimetre: "centimeter",
  centimetres: "centimeters",
  millimetre: "millimeter",
  millimetres: "millimeters",
  litre: "liter",
  litres: "liters",
  fibre: "fiber",
  fibres: "fibers",
  theatre: "theater",
  theatres: "theaters",
  calibre: "caliber",
  lustre: "luster",
  sombre: "somber",
  spectre: "specter",
  meagre: "meager",
  manoeuvre: "maneuver",
  manoeuvres: "maneuvers",
  manoeuvred: "maneuvered",
  manoeuvring: "maneuvering",
  // a doubled l before an ending
  cancelled: "canceled",
  cancelling: "canceling",
  labelled: "labeled",
  labelling: "labeling",
  modelled: "modeled",
  modelling: "modeling",
  travelled: "traveled",
  travelling: "traveling",
  traveller: "traveler",
  travellers: "travelers",
  levelled: "leveled",
  levelling: "leveling",
  signalled: "signaled",
  signalling: "signaling",
  fuelled: "fueled",
  fuelling: "fueling",
  totalled: "totaled",
  totalling: "totaling",
  dialled: "dialed",
  dialling: "dialing",
  channelled: "channeled",
  channelling: "channeling",
  tunnelled: "tunneled",
  tunnelling: "tunneling",
  equalled: "equaled",
  equalling: "equaling",
  funnelled: "funneled",
  panelled: "paneled",
  quarrelled: "quarreled",
  rivalled: "rivaled",
  shovelled: "shoveled",
  swivelled: "swiveled",
  unravelled: "unraveled",
  marvellous: "marvelous",
  counsellor: "counselor",
  counsellors: "counselors",
  jewellery: "jewelry",
  // and the other way: a single l, and a doubled one
  enrol: "enroll",
  enrols: "enrolls",
  enrolment: "enrollment",
  enrolments: "enrollments",
  fulfil: "fulfill",
  fulfils: "fulfills",
  fulfilment: "fulfillment",
  instalment: "installment",
  instalments: "installments",
  skilful: "skillful",
  skilfully: "skillfully",
  wilful: "willful",
  // -ence to -ense
  licence: "license",
  licences: "licenses",
  defence: "defense",
  defences: "defenses",
  offence: "offense",
  offences: "offenses",
  pretence: "pretense",
  // the verb practise
  practise: "practice",
  practised: "practiced",
  practises: "practices",
  practising: "practicing",
  // -ogue to -og
  catalogue: "catalog",
  catalogues: "catalogs",
  catalogued: "cataloged",
  cataloguing: "cataloging",
  analogue: "analog",
  // grey
  grey: "gray",
  greys: "grays",
  greyed: "grayed",
  greying: "graying",
  greyish: "grayish",
  greyscale: "grayscale",
  greyness: "grayness",
  // one-offs
  programme: "program",
  programmes: "programs",
  judgement: "judgment",
  judgements: "judgments",
  acknowledgement: "acknowledgment",
  acknowledgements: "acknowledgments",
  ageing: "aging",
  sceptic: "skeptic",
  sceptical: "skeptical",
  mould: "mold",
  moulds: "molds",
  aluminium: "aluminum",
  learnt: "learned",
  spelt: "spelled",
  maths: "math",
};

function buildWords(): Map<string, string> {
  const words = new Map<string, string>(Object.entries(ONE_FOR_ONE));
  for (const stem of OUR) for (const end of OUR_ENDINGS) words.set(stem + end, stem.slice(0, -3) + "or" + end);
  for (const stem of ISE) for (const end of ISE_ENDINGS) words.set(stem + end, stem.slice(0, -1) + "z" + end);
  for (const stem of YSE) for (const end of YSE_ENDINGS) words.set(stem + end, stem.slice(0, -1) + "z" + end);
  return words;
}

let built: Map<string, string> | null = null;

function table(): Map<string, string> {
  built ??= buildWords();
  return built;
}

/** Ways of saying that differ, not only their spelling: "at weekends" is "on weekends". */
const PHRASES: readonly (readonly [RegExp, string])[] = [
  [/\bat weekends\b/gi, "on weekends"],
  [/\bat the weekend\b/gi, "on the weekend"],
];

/**
 * Each whole word: a run of letters, digits and underscores, so a name run together with a word
 * ("colourfulgamer", "Grey_Wolf") is not that word. One pass, looked up in the table: the time grows
 * only with the text's length.
 */
const WORD = /\w+/g;

/** Keeps the shape of the word it replaces: "Colour" to "Color", "COLOUR" to "COLOR". */
function sameCase(original: string, american: string): string {
  if (original.length > 1 && original === original.toUpperCase()) return american.toUpperCase();
  const first = original.charAt(0);
  if (first !== first.toLowerCase()) return american.charAt(0).toUpperCase() + american.slice(1);
  return american;
}

/** Quotation marks that open somebody's name or words, and what closes each: straight, curly double and curly single (an apostrophe is only ’). */
const CLOSES: Readonly<Record<string, string>> = { '"': '"', "“": "”", "‘": "’" };

/** American spelling of one stretch of text outside quotation marks. */
function respell(text: string): string {
  const words = table();
  let out = text;
  for (const [phrase, american] of PHRASES) out = out.replace(phrase, (found) => sameCase(found, american));
  return out.replace(WORD, (found) => {
    const american = words.get(found.toLowerCase());
    return american === undefined ? found : sameCase(found, american);
  });
}

/**
 * ShowSteward's own words in this window's spelling. British English is given back as it is. Words
 * inside quotation marks are left as they are.
 */
export function spell(text: string, language: Spelling = current): string {
  if (language === "en-GB" || text === "") return text;
  let out = "";
  let from = 0;
  /** Up to where each closing mark has been looked for and isn't there, so no stretch is searched twice. */
  const missing = new Map<string, number>();
  for (const { 0: mark, index } of text.matchAll(/["“‘]/g)) {
    const closing = CLOSES[mark]!;
    if (index < from || index < (missing.get(closing) ?? 0)) continue;
    let end = index + 1;
    while (end < text.length && text[end] !== closing && text[end] !== "\n") end++;
    if (text[end] !== closing) {
      missing.set(closing, end);
      continue;
    }
    out += respell(text.slice(from, index)) + text.slice(index, end + 1);
    from = end + 1;
  }
  return out + respell(text.slice(from));
}

/** spell() for something a shared part draws: a plain string is spelt, anything else (an element, somebody's words) is left. */
export function spellNode<T extends ReactNode>(node: T): T | string {
  return typeof node === "string" ? spell(node) : node;
}

/**
 * Words with somebody's own put in: spelt`Deleted ${name}, and its colours`. The words written there
 * are spelt; the values never are, whatever they hold. Whole, so quotation marks around a value count.
 */
export function spelt(words: TemplateStringsArray, ...values: readonly (string | number)[]): string {
  const at = (i: number): string => `\uE000${i}\uE001`;
  const whole = words.reduce((text, part, i) => text + part + (i < values.length ? at(i) : ""), "");
  return spell(whole).replace(/\uE000(\d+)\uE001/g, (_, i: string) => String(values[Number(i)]));
}

/** What a part that takes only a string draws: spelt, unless it was told the words are to stay as written. */
export const ownWords = (text: string, asWritten: boolean | undefined): string => (asWritten ? text : spell(text));
