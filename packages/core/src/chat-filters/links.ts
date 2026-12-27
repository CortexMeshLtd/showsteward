/**
 * Links in a chat message (S-35 "Links"): finding them, and whether they go to a site anyone can link to.
 *
 * - An address is read as a browser reads it, with `new URL()`: where the host ends, what "@" and "/../" do.
 * - Anything with https:// or www. is a link, and so is a name with a path ("bit.ly/abc"). A bare
 *   "example.com" is one when it ends in something that is in no language a word: "nice one.gg",
 *   "ok cool.live now", "bien.au revoir", "gracias.de nada" and "anche.io no" are people typing quickly.
 * - "Catch links written to get round this": "example dot com", "example(.)com", "example . com".
 *   A full stop and a space is how a sentence ends ("That was close. gg"), so there only com counts,
 *   with a path or at the very end.
 * - A site covers everything under it: "twitch.tv/somebody" covers "www.twitch.tv/Somebody/clips", and
 *   "youtube.com" covers "m.youtube.com" but not "youtube.com.example.net".
 */
import { CHAT_FILTER_LIMITS } from "@showsteward/protocol";
import { plainText, type WordPlace } from "../words/index.js";

export interface FoundLink {
  /** As it is in the message, for "because of". */
  text: string;
  /** As a browser reads it, without www.: "imgur.com"; "" when it can't be read. */
  host: string;
  /** Lower case, from the first "/"; "" when there is none. */
  path: string;
}

const setOf = (words: string): ReadonlySet<string> => new Set(words.split(/[\s|]+/).filter(Boolean));

/** Endings that make a name a link by themselves. */
const CERTAIN = setOf("com net org edu gov xyz ru cfd sbs gq xxx");
/** Words and abbreviations as much as endings ("live", "gg", "de"): alone they are a full stop without its space. */
const WORDS = setOf(
  `info biz tv gg app dev site online website club shop store stream link click space tech pro vip win bet casino porn sex adult cam live fun top icu
   monster digital agency media social chat game games gift gifts promo cheap best buzz lol zip page bio lat fyi life world video videos news wiki blog art
   art music band team tips today work works zone run red blue pink rocks money cash cards codes network systems one plus page pics photos gallery gg quest
   events support help rest bar cafe ink lol mom moe ninja party vote finance trade trading exchange market bid loan download direct host hosting press`,
);
/** Every country's. */
const COUNTRIES = setOf(
  `ac ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bm bn bo br bs bt bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv
   cw cx cy cz de dj dk dm do dz ec ee eg er es et eu fi fj fk fm fo fr ga gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il
   im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mg mh mk ml mm mn mo mp mq mr ms mt mu
   mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sk sl sm sn
   so sr ss st su sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug uk us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw рф бел срб укр`,
);
/** "example.co.uk", "example.com.br". */
const SECOND = setOf("co com net org gov edu ac");
const isEnding = (label: string): boolean => CERTAIN.has(label) || WORDS.has(label) || COUNTRIES.has(label) || /^xn--/.test(label);
/** Games, sites and programs people talk about by a name that is an address. Only the bare name: with a path it is a link. */
const NAMES = setOf("battle.net chess.com asp.net vb.net ado.net ml.net paint.net");
/** Two words with a slash between them, after a full stop without its space: "close.gg/wp". */
const PAIRS =
  /^(?:gg\/(?:wp|ez|gl|no)|gl\/hf|win\/(?:win|loss|lose|draw)|in\/out|no\/(?:yes|cap)|(?:de|fr|es|it|nl|pt|pl)\/(?:de|fr|es|it|nl|pt|pl)|me\/(?:you|him|her|them)|us\/(?:them|eu|uk)|eu\/(?:na|us)|am\/pm|to\/from|it\/that|is\/(?:was|it)|so\/so|do\/don'?t|live\/(?:offline|dead)|top\/(?:mid|bot|jungle)|fun\/(?:funny|cool))$/u;

/** The full stop of "example(.)com" and "example dot com": nobody writes those by accident. */
const MEANT = "\uE000";
const LABEL = "[\\p{L}\\p{N}][\\p{L}\\p{N}-]{0,62}";
const IN_ADDRESS = "[^\\s<>\"'\\u201D\\u2019]";
const WITH_SCHEME = new RegExp(`(?<![\\p{L}\\p{N}])(?:https?|ftp):[/\\\\]+${IN_ADDRESS}+`, "giu");
const NAME = new RegExp(
  `(?<![\\p{L}\\p{N}])(?<host>${LABEL}(?:[.${MEANT}]{1,3}${LABEL})+)(?<![-])(?![\\p{L}\\p{N}])(?<rest>(?::\\d{2,5})?(?:[/?#\\\\]${IN_ADDRESS}*)?)`,
  "gu",
);
const TRAILING = /[.,;:!?)\]}]+$/;
const EMAIL_BEFORE = /[\p{L}\p{N}._%+-]@$/u;
const EMAIL_AFTER = new RegExp(`^@${LABEL}\\.${LABEL}`, "u");
/** Nothing more is said after it. */
const ENDS = /^[^\p{L}\p{N}]*$/u;
/** "Valeu.com certeza": "com" is "with" in Portuguese. "Ciao.com'è andata": "how" in Italian. */
const COM_IS_A_WORD =
  /^['’](?:[eè]|era(?:no)?|eri)(?![\p{L}\p{N}])|^\s+(?:n[oó]is|n[oó]s|deus|f[eé]|tudo|nada|mim|mais|menos|gente|galera|amor|carinho|calma|cuidado|respeito|vontade|medo|raiva|saudades?|sorte|jeito|aquel[ea]s?|est[ea]s?|certeza|ctz|voc[eê]s?|vcs?|el[ea]s?|uma?|iss[eo]|ess[ea]|meus?|minhas?|seus?|suas?|licen[cç]a|quem|for[cç]a|sono|fome|muit[oa]|tod[oa]s?)(?![\p{L}\p{N}])/iu;

interface Address {
  host: string;
  path: string;
}

/** What a browser would open; null for what is no address. */
function address(typed: string): Address | null {
  try {
    const { hostname, pathname } = new URL(/^[a-z]+:[/\\]/i.test(typed) ? typed : `http://${typed}`);
    const host = hostname.replace(/^www\.(?=.*\.)/, "").replace(/\.$/, "");
    return host === "" ? null : { host, path: pathname.toLowerCase().replace(/\/+$/, "") };
  } catch {
    return null;
  }
}

interface Place extends FoundLink {
  at: number;
}

/** Whether a name with full stops in it is a link, going by how it ends and what is round it. `own`: the streamer's own words, where every ending counts. */
function isLink(host: string, rest: string, after: string, own: boolean): boolean {
  const labels = host.toLowerCase().split(/[.\uE000]+/);
  const last = labels.at(-1) ?? "";
  const before = labels.at(-2) ?? "";
  // "Is it live.gg?": a question mark ends a question, unless "x=1" comes after it.
  const hasPath = /^(?::\d+)?(?:[/\\].|\?.*=)/.test(rest.replace(TRAILING, ""));
  // "evil..com". Three dots and a word are a pause.
  if (/[.\uE000]{2}/u.test(host)) return last === "com" && (hasPath || ENDS.test(after));
  if (labels[0] === "www" && labels.length > 2) return /^(?:\p{L}{2,24}|xn--.+)$/u.test(last);
  if (hasPath && isEnding(last)) return !PAIRS.test(`${last}${rest}`.toLowerCase().replace(TRAILING, ""));
  if (last === "com" && COM_IS_A_WORD.test(after)) return false;
  if (own || host.includes(MEANT)) return isEnding(last);
  if (SECOND.has(before) && labels.length > 2 && COUNTRIES.has(last)) return true;
  // "youtube.com.lol" is not youtube.com.
  if (labels.includes("com", 1) && last !== "com") return true;
  return CERTAIN.has(last) && !NAMES.has(labels.join("."));
}

function scan(text: string, own: boolean): Place[] {
  const found: Place[] = [];
  const add = (at: number, whole: string): void => {
    const shown = whole.replace(TRAILING, "").replaceAll(MEANT, ".");
    const read = address(shown.replace(/^[^/\\?#]+/, (host) => host.replace(/\.{2,}/g, ".")));
    found.push({ at, text: shown, host: read?.host ?? "", path: read?.path ?? "" });
  };
  // What has a scheme is done with, so its own pieces are not read again.
  const others = text.replace(WITH_SCHEME, (whole, at: number) => {
    add(at, whole);
    return " ".repeat(whole.length);
  });
  for (const m of others.matchAll(NAME)) {
    const { host = "", rest = "" } = m.groups ?? {};
    const after = others.slice(m.index + m[0].length);
    const mail = EMAIL_BEFORE.test(others.slice(Math.max(0, m.index - 2), m.index)) ? !/^[/\\]./.test(rest) : rest === "" && EMAIL_AFTER.test(after);
    if (!mail && isLink(host, rest, after, own)) add(m.index, m[0]);
  }
  return found.sort((a, b) => a.at - b.at);
}

/** Where each link is in the text as it is written, [start, end), in order. For the streamer's own words: every ending counts. */
export function linkPlaces(text: string): WordPlace[] {
  return scan(text, true).map(({ at, text: link }) => [at, at + link.length]);
}

// ---------- written to get round it ----------

/** Words that go before "dot com" without it being an address. */
const NOT_A_NAME = /^(?:the|a|an|dot|polka|echo|and|of|in|this|that|my|your|red|one|with|no|is|it)$/iu;
const BRACKETED = /\s*[([{<]\s*(?:dot|\.|,)\s*[)\]}>]\s*/giu;
const SPELLED =
  /(?<![\p{L}\p{N}-])([\p{L}\p{N}-]+)(\s+dot\s+|\s+\.\s*)(com|net|org|tv|gg|io|xyz|ru|co\.uk|info|biz|app|ly|site|online|club|shop|store)(?![\p{L}\p{N}-])/giu;
/** "evil. com/free", and "evil. com" with nothing after it. */
const AFTER_A_STOP = /(?<![\p{L}\p{N}-])([\p{L}\p{N}-]+)\.\s+com(?=[/\\]\S|[^\p{L}\p{N}]*$)/giu;

/** "example dot com", "example(.)com" and "example . com" as an address. */
function undisguised(text: string): string {
  return text
    .replace(BRACKETED, MEANT)
    .replace(SPELLED, (all: string, name: string, gap: string, end: string) => {
      if (NOT_A_NAME.test(name)) return all;
      // "Bien joué . gg": some put a space before their full stop.
      if (!/dot/i.test(gap) && !/^(?:com|net|org|xyz|co\.uk)$/i.test(end)) return all;
      return `${name}${MEANT}${end}`;
    })
    .replace(AFTER_A_STOP, (all: string, name: string) => (NOT_A_NAME.test(name) ? all : `${name}${MEANT}com`));
}

/** Signs that turn into letters when the text is made plain ("evil.com™" into "evil.comTM"), as gaps. */
const withoutSigns = (text: string): string => text.replace(/[^\0-\x7F]/gu, (sign) => (sign.normalize("NFKC") === sign ? sign : " "));

/** Every link in the text, in order. */
export function findLinks(text: string, disguised: boolean): FoundLink[] {
  const look = (written: string): FoundLink[] => {
    const plain = plainText(written)
      .replaceAll(MEANT, " ")
      .replace(/[\u3002\uFF61]/g, ".");
    return scan(disguised ? undisguised(plain) : plain, false).map(({ text: shown, host, path }) => ({ text: shown, host, path }));
  };
  const found = look(text);
  const bare = withoutSigns(text);
  return found.length > 0 || bare === text ? found : look(bare);
}

// ---------- allowed sites ----------

const SITE_HOST = new RegExp(`^(?:${LABEL}\\.)+(?:\\p{L}{2,24}|xn--[a-z0-9-]+)$`, "u");

/** A site as the streamer typed or pasted it ("https://www.example.com/just-this-page?x=1"), as it is kept; null when it is not one. */
export function siteFrom(typed: string): string | null {
  const bare = plainText(typed).trim();
  const read = /\s/.test(bare) ? null : address(bare);
  if (!read || !SITE_HOST.test(read.host)) return null;
  const site = `${read.host}${read.path}`;
  return site.length <= CHAT_FILTER_LIMITS.maxSiteLength ? site : null;
}

/** Whether a link goes to one of the sites, or to something under it. */
export function isAllowed(link: Pick<FoundLink, "host" | "path">, sites: readonly string[]): boolean {
  return sites.some((kept) => {
    const site = address(kept);
    if (!site || (link.host !== site.host && !link.host.endsWith(`.${site.host}`))) return false;
    return site.path === "" || link.path === site.path || link.path.startsWith(`${site.path}/`);
  });
}

/** The sites the texts link to, for what the streamer's own commands say: at most 20, each once. */
export function sitesIn(texts: readonly string[]): string[] {
  const sites = texts.flatMap((text) => scan(plainText(text), true)).flatMap((link) => siteFrom(`${link.host}${link.path}`) ?? []);
  return [...new Set(sites)].slice(0, 20);
}
