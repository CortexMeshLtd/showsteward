/**
 * The swear words ShowSteward knows, for the swearing filter, "Cover swear words" and the family
 * friendly switch (S-34, S-35; decision records 35 and 54). Written for ShowSteward; no list of
 * somebody else's is in it.
 *
 * They are kept in rot13 so that they are not on show in an editor, a search or a diff, which may be
 * on stream. They are not a secret: S-35 "Show the words" lists them.
 *
 * - Each is looked for as match.ts does: whole words, however they are spelled. A \`*\` is the rest of a word.
 * - A level holds the levels before it. Slurs are in all three.
 * - Words that are ordinary in games, places, names or other languages are left out, listed under
 *   FINE with the phrase that makes them ordinary, or "unsure": those count only beside a sign of
 *   abuse, except at the strictest level. Nobody is timed out for being late in French.
 */
import type { SwearLevel } from "@showsteward/protocol";
import type { WordList } from "./match.js";

const plain = (coded: string): string[] =>
  coded
    .replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97))
    .split(",")
    .map((word) => word.trim())
    .filter((word) => word !== "");

/** In every level. */
const SLURS = plain(`
  avttre*, avttn*, avtyrg*, avtf, snttbg*, snttl, genaal, genaalf, genaavrf, furznyr*, lvq, lvqf, urro*, fcvp, fcvpf, fcvpxf, jrgonpx*,
  ornare*, puvaxl, puvaxvrf, tbbx, tbbxf, wnc, wncf, mvccreurnq*, fynag rlr*, fynagrlr*, puvanzna, cnxv, cnxvf, enturnq*, gbjryurnq*, pbba,
  pbbaf, jbt, jbtf, tbyyvjbt*, qnexvr*, qnexl, wvtnobb*, cbepu zbaxrl*, xnssve*, yvogneq*, fcnfgvp*, fcnm, fcnmm, fcnpxre*, zbat, zbatf,
  zbatbybvq*, tlcb*, tlccb*, cvxrl*, cbbsgre*, onggl obl*, ongglobl*, yrfob*, unys pnfgr*, xvxrf, ergneqrq
`);

/** The ones that are bleeped on television. */
const STRONG = plain(`
  *shpx*, shx, shxva, shxvat, shpvat, spx, spxva, spxvat, cuhpx*, shd, *phag*, pbpxfhpx*, fuvg, fuvgf, fuvggl, fuvggvat, fuvggre*, fuvgr,
  fuvgurnq*, fuvgubyr*, fuvgsnpr*, fuvgont*, fuvgfubj*, fuvgfgbez*, fuvgcbfg*, ohyyfuvg*, qvcfuvg*, ubefrfuvg, ncrfuvg, ongfuvg, qbtfuvg,
  puvpxrafuvg, gjng, gjngf, jnax, jnaxf, jnaxre*, jnaxvat, jnaxrq, chffl, chffvrf, phzzvat, phzfubg*, wvmm*, oybjwbo*, unaqwbo*, evzwbo*,
  tnatonat*, qrrcguebng*, ohxxnxr, qvyqb*, cbea*, uragnv, sh px*, s hpx*, shp x*, ph ag*, pha g*, p hag*, fuv g, avt tre*, avt tn*, snt tbg*
`);

/** The ones you would not say at school. */
const EVERYDAY = plain(`
  ovgpu*, ovngpu, fbabsnovgpu, onfgneq*, nffubyr*, nefrubyr*, wnpxnff*, qhzonff*, qvpxurnq*, pbpx, pbpxf, cevpx, cevpxf, cvff, cvffrq,
  cvffvat, cvffre*, cvffrf, obyybpx*, oryyraq*, xabournq*, gbffre*, gbffcbg*, gvgf, gvgvrf, gvggl, gvggvrf, obbo, obbof, obbovrf, obare*,
  cravf, cravfrf, intvan*, zvatr, fxnax*, juber*, zvys*, betnfz*, znfgheong*, ubeal, funttvat, funttrq, jrex bss, wrex bss, wrexvat bss,
  ohggubyr*, gubg, gubgf, fgsh, tgsb, encrq, encrf, encvat, encvfg*, fyhgf, fyhggl, fyhggvre, fyhggvrfg, fyhgfunzr*, fyhgfunzvat, qbhpuront*,
  qbhpurl, qbhpul, qbhpuroeb*, ov gpu*, ovg pu*
`);

/** Slurs and strong words that are everyday words or names too: "late" in French, "how" in Romanian, a school subject in Norwegian, a surname. */
const STRONG_UNSURE = plain(`
  snt, sntf, qlxr, qlxrf, xvxr, puvax, puvaxf, ergneq, ergneqf, ubzb, ubzbf, fcvpx, phz
`);

/** The same for the second level: a first name and "thick" in German, "end" in Swedish, "shower" in French, a yellow crop, what is left of molten metal. */
const EVERYDAY_UNSURE = plain(`
  qvpx, qvpxf, fyhg, qbhpur, qbhpurf, encr, fynt, fyntf
`);

/** What makes one of those a swear word when it is beside it (besides "you …", "what a …" and the like, which match.ts knows). */
const BESIDE = plain(`
  zl qvpx, lbhe qvpx, he qvpx, uvf qvpx, fhpx* qvpx*, yvpx* qvpx*, rng* qvpx*, rng n qvpx, ovt qvpx, gval qvpx, fznyy qvpx, uhtr qvpx,
  gur qvpx, ab qvpx, qvpx cvp*, qvpx fvmr, qvpx fhpx*, qvpx zbir*, qvpx evqvat, qvpx evq*, qvpx zrnfhevat, qvpxf bhg, ont bs qvpxf, bs qvpxf,
  orvat qvpxf, orvat n qvpx, yvxr n qvpx, zl phz, lbhe phz, he phz, uvf phz, ure phz, tbaan phz, jnaan phz, gb phz, zr phz, rng phz,
  qevax phz, fjnyybj* phz, shyy bs phz, ybnq* bs phz, gur phz, ubg phz, phz vafvqr, phz sbe, phz qhzc*, phz nyy bire, phz bire, phz fyhg*,
  phz ent*, phz thmmy*, encr lbh, encr h, encr zr, encr ure, encr uvz, encr gurz, encr he, encr lbhe, tbaan encr, jvyy encr, gb encr,
  tbg encr, vyy encr, v'yy encr, fubhyq encr, jbhyq encr, bs encr, encr wbxr*, encr guerng*, encr ivpgvz*, encr phygher, zl fyhg, uvf fyhg,
  gur fyhg, n fyhg, yvxr n fyhg, fyhg funzr*, fyhg funzvat, pnz fyhg, nggragvba fyhg, n fynt, ohapu bs fyntf, qbhpur pnabr*, qbhpur ont*,
  qbhpur oeb*, tvnag qbhpur, bs qbhpurf, ohyy qlxr*, ab ubzb, n ubzb, fb ubzb, n ergneq, gur ergneq, shyy ergneq, ergneq nyreg, ergneq zbzrag,
  bs ergneqf
`);

/** The mild ones. */
const MILD = plain(`
  qnza*, tbqqnza*, qnzzvg, penc, pencf, penccl, oybbql, ohttre*, fbq bss, fbqqvat, nefr, nefrf, nefrq, nff, nffrf,
  uryy, ohz, ohzf, ohgg, ohggf, sneg*, gheq*, cvyybpx*, jgs, ssf, bzst, yzsnb
`);

/** Ordinary text that has one of them in it. */
const FINE = plain(`
  fphagubecr*, znvar pbba*, ina qlxr, ina qlxrf, bssnf qlxr, bssn'f qlxr, xnssve yvzr*, ergneqnag*, sver ergneqnag*, ubzb rerpghf, phz ynhqr,
  chffl png*, chffl jvyybj*, zbol qvpx, pbpx n qbbqyr qbb, pbpxgnvy*, pbpxcvg*, fcvp naq fcna, fcvp a fcna, fcvpx naq fcna, fcvpx a fcna,
  fcvpx bpu fcna, fcvpxf naq fcrpxf, ubzb fncvra*, ubzb arnaqreguny*, ubzb unovyvf, ubzb rpbabzvphf, zbat xbx, yrfobf, tbooyrql tbbx,
  puvax va gur nezbhe, puvax va gur nezbe, puvaxf va gur nezbhe, puvaxf va gur nezbe, nyna phzzvat, qvyqb arjsbhaqynaq, oyhr gvgf, pbny gvgf,
  jvyybj gvgf, znefu gvgf, perfgrq gvgf, ybat gnvyrq gvgf, orneqrq gvgf, terng gvgf naq oyhr gvgf, onfgneq fjbeq*, pbpx naq ohyy, pbpx hc,
  pbpx hcf, fuhggyr pbpx*, fgbc pbpx*, cva cevpx*, cevpx hc, chffl evbg, cbea fgne znegvav*, cbeafgne znegvav*, qvpx tenlfba, qvpx genpl,
  qvpx pynex, qvpx ghecva, qvpx juvggvatgba, qvpx purarl, qvpx qnfgneqyl, qvpx onegba, fcbggrq qvpx, qvpx ina qlxr, qvpx f fcbegvat tbbqf,
  qlxrf ubyq*, qlxr ubyqf, qlxrf oebxr, qlxr oebxr, qlxr jnyy*, frn qlxr*, qlxr ol gur pnany, qlxr ol gur evire, qlxr ol gur frn, avttneqyl,
  avttneqyvarff, encr svryq*, encr frrq*, encr bvy, encr cynag*, encr ubarl,
  gbz qvpx naq uneel, gunax lbh qvpx, gunaxf qvpx, ybir lbh qvpx, fynt urnc*, fynt cvyr*, fynt cvg*, fynt sheanpr*, fynt oevpx*, fynt oybpx*
`);

const LEVELS: Readonly<Record<SwearLevel, { words: readonly string[]; unsure: readonly string[] }>> = {
  strong: { words: [...SLURS, ...STRONG], unsure: STRONG_UNSURE },
  everyday: { words: [...SLURS, ...STRONG, ...EVERYDAY], unsure: [...STRONG_UNSURE, ...EVERYDAY_UNSURE] },
  everything: { words: [...SLURS, ...STRONG, ...EVERYDAY, ...MILD, ...STRONG_UNSURE, ...EVERYDAY_UNSURE], unsure: [] },
};

/** Words of four letters or more whose missing letter is plain from the rest. */
const STARRED = [...SLURS, ...STRONG].filter((word) => /^\*?[a-z]{4,}\*?$/.test(word));

/** The words of a level, and what is fine: our own list, and the streamer's "Never catch". */
export function swearWords(level: SwearLevel, never: readonly string[] = []): WordList {
  const { words, unsure } = LEVELS[level];
  return { words, except: [...FINE, ...never], ...(unsure.length > 0 ? { unsure: { words: unsure, beside: BESIDE } } : {}), starred: STARRED };
}

/** Every word of a level, for S-35 "Show the words". */
export const wordsOf = (level: SwearLevel): readonly string[] => [...LEVELS[level].words, ...LEVELS[level].unsure];

/**
 * The strongest words, which family friendly puts on Twitch's own blocked list (S-34, S-36). Twitch
 * takes a \`*\` at the start or the end of a word, so these have one at the end at most. Twitch holds
 * them back with no regard for what is round them, so none is an everyday word in another language.
 */
export const STRONGEST_WORDS: readonly string[] = plain(`
  avttre*, avttn*, avtyrg*, snttbg*, genaal, genaavrf, furznyr*, lvq, fcvpf, jrgonpx*, ornare*, puvaxl, tbbx, tbbxf, cnxv, cnxvf, enturnq*,
  gbjryurnq*, jbt, jbtf, tbyyvjbt*, wvtnobb*, ergneqrq, zbatbybvq*, tlccb*, cvxrl*, cbbsgre*, shpx*, zbgureshpx*, phag*, pbpxfhpx*, oybjwbo*,
  tnatonat*, xvxrf
`);

/**
 * Inside a name there are no spaces to tell words apart, so the strongest are looked for anywhere in
 * it ("xxBigWord99"). Scunthorpe is still a place.
 */
const IN_NAMES = plain(`*avttre*, *avttn*, *snttbg*, *shpx*, *phag*, *ergneq*, *ovgpu*`);

/** A name has one of the level's words in it, or one of the strongest anywhere inside it. Nobody is punished for one, and it has nothing round it to go by, so the unsure ones count. */
export function namesList(level: SwearLevel, never: readonly string[] = []): WordList {
  return { words: [...wordsOf(level), ...IN_NAMES], except: [...FINE, ...never] };
}
