/**
 * The assistants' tools for a widget's own HTML and CSS (decisions 72 and 76; S-O36, S-O37), behind the permission "Suggest
 * HTML for widgets and alerts". They name a theme of the streamer's own and a place in it (protocol look-places.ts), and
 * reach the looks through `AssistantLooks` alone, which can read, check and suggest: nothing in it puts HTML on stream,
 * changes a theme, answers a suggestion, deletes, or touches the streamer's draft. The app's own methods for those are
 * refused to every tool as well (./rule-guard.ts).
 *
 * What an assistant is told never holds a viewer's name: a look is HTML with `{name}` in it, and the examples are made up.
 * It is told that the streamer has a draft, and nothing of what is in it.
 *
 * tools.ts looks these up by name; nothing here uses tools.ts while it loads, as the two import each other.
 */
import type { LOOK_KINDS, LookKind } from "@showsteward/protocol";
import {
  ALERT_LOOK_BOX,
  ALERT_LOOK_KINDS,
  LOOK_OWN_WAY,
  LOOK_LIMITS,
  LOOK_STYLE_VARS,
  LOOK_TYPES,
  NAME_TAG_BOX,
  SOUND_ALERT_BOX,
  lookKindOf,
  lookPlaceKey,
  lookPlaceOf,
  type AssistantToolInput,
  type LookFields,
  type LookHome,
  type LookPlace,
  type LookProblem,
  type LookSummary,
  type LookToolName,
  type LookType,
} from "@showsteward/protocol";
import {
  builtInLook,
  lookKindName,
  whatFor,
  type AnsweredSuggestion,
  type LookSuggestions,
  type SuggestedLook,
  type WidgetLooks,
} from "../widget-looks/index.js";
import { ToolFailure, type ToolDeps, type ToolOutput } from "./tools.js";

/** Where HTML can go: a widget on the overlay, an alert or one of its variations. */
export interface LookPlaceInfo {
  readonly place: LookPlace;
  readonly name: string;
}
/** All the tools can do with looks, whichever assistant calls. */
export type AssistantLooks = Pick<WidgetLooks, "state" | "open" | "named" | "version" | "check"> &
  Pick<LookSuggestions, "suggest" | "from" | "forget"> & {
    /** The streamer's own themes. */
    themes(): readonly { readonly id: string; readonly name: string }[];
    /** Every single widget and alert there is now that can have HTML. */
    places(): readonly LookPlaceInfo[];
  };
/** The same for the one assistant that is calling. */
export type CallersLooks = Omit<AssistantLooks, "suggest" | "from" | "forget"> & {
  suggest: (what: SuggestedLook) => ReturnType<LookSuggestions["suggest"]>;
  mine: () => ReturnType<LookSuggestions["from"]>;
};

/** `made`: the version the streamer's yes made, by its hash; `number`: the one before it, null where the place had none of its own. */
export interface LookUndo {
  kind: "look-undo";
  look: string;
  name: string;
  made: string;
  number: number | null;
}
export const isLookUndo = (step: { readonly kind: string }): step is LookUndo => step.kind === "look-undo";

/** Made up, so no viewer's name is ever an example. The types keep one for each value a widget gives. */
type Kinds = typeof LOOK_KINDS;
/** An example for every text of the kinds or lists in K. */
type Samples<K extends Readonly<Record<string, Pick<LookKind, "texts">>>> = { readonly [N in keyof K]: Readonly<Record<keyof K[N]["texts"], string>> };
const SAMPLES: Samples<Kinds> = {
  goal: { name: "New microphone", amount: "£64", target: "£100", left: "£36", reached: "Goal reached" },
  counter: { name: "Deaths", amount: "17" },
  "latest-follower": { label: "Latest follower", name: "mossy_owl" },
  "latest-donation": { label: "Latest donation", name: "mossy_owl", amount: "£5.00" },
  chat: {},
  poll: { label: "Poll", question: "What next?", votes: "126 votes", time: "1:12", status: "1:12 left", test: "" },
  prediction: { label: "Prediction", question: "Will we beat the boss?", points: "12,400 points in all", time: "0:48", status: "Locks in 0:48", test: "" },
  "hype-train": {
    level: "3",
    next: "4",
    time: "3:42",
    kind: "Golden Kappa",
    line: "62% of the way to level 4",
    more: "Top bits mossy_owl · top subs tin_can_tom",
    bits: "mossy_owl",
    subs: "tin_can_tom",
    test: "",
  },
  "chat-highlight": { name: "mossy_owl", message: "that creeper had a plan", test: "" },
  "giveaway-card": {
    label: "Giveaway",
    heading: "Drawing a winner",
    prize: "A signed poster",
    how: "",
    count: "214",
    who: "",
    time: "",
    name: "mossy_owl",
    before: "tin_can_tom",
    after: "alexplays",
    status: "Good luck!",
    test: "",
  },
  "heist-card": {
    label: "Heist",
    heading: "Gathering a crew",
    time: "0:42",
    crew: "3 in the crew · 1,700 Coins in",
    join: "Type !heist to join",
    amount: "",
    more: "and 14 more",
  },
  "event-list": { label: "Recent" },
  leaderboard: { label: "Top Coins", nobody: "Nobody has any Coins yet" },
  "stream-tops": { label: "Top of the stream" },
  "now-playing": { title: "Paper Lanterns", artist: "The Tea Towels", requested: "Requested by mossy_owl", cover: "a picture" },
  "next-stream": {
    label: "Next stream",
    when: "Friday 19:00",
    what: "Charity build night · Minecraft",
    title: "Charity build night",
    category: "Minecraft",
  },
  countdown: { label: "Starting in", time: "04:32" },
  "text-label": { label: "Tonight", text: "Building a hat shop" },
  "end-credits": { first: "Thank you for watching", last: "See you on Friday", time: "19:00 UK time" },
  // As a cheer has them; the ones a cheer hasn't, as the alert that has.
  alert: {
    title: "mossy_owl",
    main: "Cheered 500 bits",
    second: "that creeper had a plan",
    alert: "Cheer",
    number: "500 bits",
    user: "mossy_owl",
    amount: "500 bits",
    bits: "500",
    message: "that creeper had a plan",
    months: "14",
    tier: "Tier 1",
    count: "5",
    recipient: "alexplays",
    viewers: "42",
    currency: "GBP",
    service: "Ko-fi",
    charity: "A made-up charity",
    coffees: "3",
    items: "2 stickers",
    item: "Sticker pack",
    reward: "Hydrate",
    input: "Big glass, please",
    emote: "Kappa",
    power_up: "Gigantified emote",
    train: "The Hype Train reached level 3",
    train_big: "Level 3",
    train_note: "Hype Train",
    level: "3",
    top: "mossy_owl",
    streak: "7",
    kind: "gift",
    gifter: "alexplays",
    badge: "1,000",
    won: "2,000",
    bet: "50",
    crew: "6",
    winners: "4",
    summary: "3 follows and 1 sub",
    names: "mossy_owl and alexplays",
    total: "4",
    followers: "3",
    subs: "1",
    giftedSubs: "0",
    donations: "£5.00",
    wishlistGifts: "1",
    picture: "a picture",
  },
  image: { label: "The hat we want", picture: "a picture" },
  wheel: { label: "tin_can_tom spun", result: "Nether trip", test: "" },
  "emote-wall": {},
  sounds: { name: "#airhorn", by: "tin_can_tom", still: "", video: "a video" },
  "sound-alert": { name: "tin_can_tom", sound: "#airhorn", line: "tin_can_tom played #airhorn" },
  "name-tag": { name: "tin_can_tom", verb: "used", what: "!hype" },
  replay: { at: "0:12", length: "0:20", video: "a video" },
};
const LIST_SAMPLES: { readonly [T in LookType]: Samples<Kinds[T]["lists"]> } = {
  goal: {},
  counter: {},
  "latest-follower": {},
  "latest-donation": {},
  chat: { message: { name: "mossy_owl", message: "that creeper had a plan", source: "" } },
  poll: { choice: { name: "The castle", share: "46%" } },
  prediction: { outcome: { name: "Yes", share: "46%", points: "5,700 points", people: "41 people" } },
  "hype-train": { piece: { words: "Top bits mossy_owl ·" } },
  "chat-highlight": {},
  "giveaway-card": { entry: { name: "mossy_owl", ago: "4 s" }, piece: { words: "!join" } },
  "heist-card": { person: { name: "mossy_owl", amount: "500" } },
  "event-list": { event: { name: "mossy_owl", amount: "7 months" } },
  leaderboard: { viewer: { place: "1", name: "mossy_owl", amount: "12,400" } },
  "stream-tops": { row: { kind: "Top cheerer", name: "mossy_owl", amount: "1,500 bits" } },
  "now-playing": {},
  "next-stream": {},
  countdown: {},
  "text-label": {},
  "end-credits": { group: { label: "New followers", names: "mossy_owl, and everybody else on lines of their own" } },
  alert: { missed: { amount: "3", what: "followers" } },
  image: {},
  wheel: { slice: { choice: "Nether trip" } },
  "emote-wall": {
    emote: { emote: "a picture" },
    combo: { emote: "a picture", name: "creepHug", times: "×8", people: "8 people at once" },
  },
  sounds: {},
  "sound-alert": { piece: { words: "tin_can_tom" } },
  "name-tag": {},
  replay: {},
};

/** All that may not be in one. The checker's words say the same line by line. */
const REFUSED = [
  "scripts, and attributes that start one (onclick)",
  "any address but its own files and #parts of its own drawings: links, @import, the internet, data:",
  "<form>, frames, objects, <video>, <audio>, <canvas>, <template>, <slot>, <style> (all CSS goes in css), <meta>, <link>, <base>",
  "a <use>, pattern or mask that comes to more than limits.drawn elements once it is repeated",
];

const GUIDE = [
  "It is drawn by itself in a closed frame the size of the widget, with a see-through background. Anything HTML, CSS and SVG can draw or move may be in it: filters, masks, <animate>, @property, container queries, scroll and view timelines, nesting. Only what is in refused may not.",
  "Write a value into the HTML as {name}. It is put in as plain text whatever it holds, and changes by itself; {name} may be long, so let it wrap or cut it off with an ellipsis.",
  "Numbers in cssValues are read in the CSS with var(--percent). The classes in classes are on the body while they are so: style them as .reached .card, for example.",
  'Where lists has something, put each="message" (or that list\'s own name) on one element: it is there once for every item, with that item\'s own values and CSS values in it and its classes on it. In a chat the newest is the last, or the first where the streamer has new ones at the top (the body then has data-newest="top"). Give the box a fixed place, as there may be 50 items or none.',
  "An item stays the same element while it is on show, so an animation on it plays as it comes in and not again when another arrives. .new is there for a second after a change.",
  "A card that comes and goes (a poll, a giveaway) has one HTML for all its stages, each a class on the body: hide with CSS what a stage doesn't have. A value with nothing to say is empty, and .part:empty can hide it. ShowSteward decides when it comes, changes and goes; .coming and .going are for how that looks, and .going lasts 0.4 seconds.",
  "{cover} in now playing is put in as a picture, an img with the class ss-cover, and there is none for a track without one: draw something behind it. {names} in the end credits is one element with the class ss-line for each name, with what is said of them in .ss-detail.",
  "The end credits roll as long as the streamer has chosen: animate over calc(var(--length) * 1s) with a delay of calc(var(--passed) * -1s), so one that comes on half way starts there, and show the last card on .over. Use the countdown's --percent for a bar that runs down.",
  "In a chat message, Twitch's emotes and badges are put in as pictures by themselves: badges at the start of {name}, emotes in {message}. They are img elements, so style their size with img; .ss-badge and .ss-emote tell them apart. An animation on the repeated element plays once, as its message comes in. --name-colour is the accent colour unless the streamer has names in each viewer's own.",
  "Read the streamer's own colours, font and size from styleVariables, so the easy settings go on working, and give your own custom properties other names than --ss-.",
  "Pictures and fonts come from the streamer's media library: give each in files with a plain file name and use that name in src or url(). add_assets adds new ones, an SVG you draw included.",
  "Its speed is measured on the streamer's PC, and one that slows the stream gives way to the theme's own. transform and opacity are quick to move; sizes, filters, wide blurs and big shadows that never stop moving are not. Never flash more than three times a second.",
];

/** What else there is to know of HTML for alerts (S-O63 to S-O68). */
const ALERT_GUIDE = [
  "It is the card with the words, and nothing else of the alert: the animation round it, the sound, the length, the queue and reading aloud stay the alert's own. The same HTML can serve every alert, so write it with {title}, {main}, {second}, {alert} and {number}.",
  `It is drawn on a card of ${ALERT_LOOK_BOX.width} x ${ALERT_LOOK_BOX.height}, in the middle of it, which is made bigger or smaller for each animation.`,
  "It plays from the top for each alert. One of .coming-in, .on-show and .going-out is on the body at a time, so one class can start a whole animation. Each alert has its own length: write times as shares of var(--alert-length), var(--alert-in) and var(--alert-out), which are in seconds.",
  "It moves in and out with the alert's animation, unless it is given ownWay: then the animation leaves the card still, and the CSS under .coming-in and .going-out brings it in and takes it out in those times.",
  "Only the alerts named in valuesByAlert have each of the other values; it is empty for the rest, and :empty hides an element with nothing in it. An emote in a message is its name in words.",
  "ShowSteward's own card runs underneath and takes over in the same moment if this one fails or draws slowly, so nothing is lost by it, and nothing gained by making it last longer.",
];

/** And of the small alert a sound plays with (O-30). */
const SOUND_ALERT_GUIDE = [
  "It is the small alert that shows when a viewer plays a sound by typing its name, and nothing else of the sound: when it plays, how loud, its words and how long it shows stay the sound's own. It is no alert and shares no HTML with the alerts.",
  `It is drawn in a box of ${SOUND_ALERT_BOX.width} x ${SOUND_ALERT_BOX.height} in the corner of the stream the streamer chose. What you write is put against that corner by itself, with 46px left round it for a glow, so give it no place of its own. --ss-align is the side of the corner, or center, and .at-bottom is on for the bottom ones, for a shape that should face the right way.`,
  'The streamer words the line, and may put the sound first or leave the name out. {line} is all of it. To give the names a style of their own, repeat each="piece" and write {words} in it: the pieces come in order, with their spaces, so keep white-space: pre on them.',
  "It plays from the top for each sound, for 3 to 8 seconds. One of .coming-in, .on-show and .going-out is on the body at a time: 0.3 seconds, the middle, and the last 0.3 seconds. Another sound may take its place at any moment.",
  "ShowSteward's own runs underneath and takes over in the same moment if this one fails or draws slowly. The sound never waits for it.",
];
const VIDEO_GUIDE =
  "{video} is a video of ShowSteward's own, put in where you write it with the class ss-video. Put {video} in an element of its own, give that its shape, border or mask, and size the video with .ss-video { width: 100%; height: 100%; object-fit: contain }. ShowSteward plays it and its sound, and nothing in the HTML can stop it. Write {video} once: there is one of it.";
/** And of the kinds with something in them that only they have (decision 96). */
const MORE_GUIDE: Readonly<Partial<Record<LookType, readonly string[]>>> = {
  image: [
    "{picture} is the streamer's own picture, put in as an img with the class ss-picture. It may have any shape, so keep it inside with max-width, max-height or object-fit. {label} is often empty.",
  ],
  wheel: [
    'You draw the wheel yourself. each="slice" repeats an element for each choice, and there may be two of them: one for the slices and one for the words, which then lie over every slice. A slice goes from var(--start) to var(--end) degrees, clockwise from the top: a conic-gradient, a clip-path or a shape of its own, turned by var(--middle).',
    "Turn what should turn with rotate(calc(var(--turn) * 1deg)) and nothing else: --turn is told on every frame, so give it no transition or animation of its own. The choice at the top (0 degrees) is what it has landed on, so that is where the pointer goes. Keep what turns simple, with will-change: transform while .spinning is on.",
    "Until it has landed, nothing here says what it lands on. Then .landed is on the body, .won on its slice, and {result} has the words. With more than 16 choices {choice} is empty on every slice; with 8 or fewer .few is on the body.",
    "It covers the whole stream and shows only while there is a spin: 0.4 seconds in, 5 turning, 4 standing and 0.4 going.",
  ],
  "emote-wall": [
    'each="emote" is one emote on its way over the stream and each="combo" the burst when several people send the same one, which there is one or none of. ShowSteward decides which emotes, how many and for how long; how they move is all yours, up, down, across or on a path.',
    "An emote is there for var(--seconds) seconds. Animate it over calc(var(--seconds) * 1s) with a delay of calc(var(--passed) * -1s), so one already on its way goes on from there. --left, --drift and --chance differ from one to the next, so no two need move alike. There may be 60 at once: move them with transform and opacity.",
    "{emote} is put in as an img with the class ss-picture, of the size you give it (the streamer's is var(--size) px). An emoji, or the name of one whose picture can't be had, is an element with that class and .ss-emoji or .ss-tile: give .ss-picture a font-size too.",
  ],
  sounds: [
    VIDEO_GUIDE,
    "It is there only while a sound with a video plays. For a bar, animate over calc(var(--length) * 1s) with a delay of calc(var(--at) * -1s) under .playing.",
  ],
  "name-tag": [
    `It is the tag of who set an animation off, by a command or a channel point reward, over the stream for as long as the animation plays. It is drawn in a box of ${NAME_TAG_BOX.width} x ${NAME_TAG_BOX.height} at the bottom left of the stream, with 46px to spare on every side for a glow: put it against the bottom left corner of that box.`,
    "An animation on its elements plays as it comes in. It goes as the animation it belongs to ends, at once.",
  ],
  replay: [
    VIDEO_GUIDE,
    "It is the instant replay, over the whole stream: the last seconds of the stream again. .coming-in is on the body for the first var(--wipe) seconds and .going-out for the last, and between them .on-show: whatever covers the stream should be off it at both ends. Under it the stream goes on.",
  ],
};
const guideFor = (type: LookType): readonly string[] => {
  if (type === "alert") return [...GUIDE.filter((line) => !/each="message"|badges/.test(line)), ...ALERT_GUIDE];
  if (type === "sound-alert") return [...GUIDE.filter((line) => !/badges|comes and goes|end credits/.test(line)), ...SOUND_ALERT_GUIDE];
  const more = MORE_GUIDE[type];
  return more ? [...GUIDE.filter((line) => !/badges|comes and goes|end credits/.test(line)), ...more] : GUIDE;
};

function view(look: LookSummary) {
  return {
    place: lookPlaceKey(look.home.place),
    name: look.name,
    type: look.type,
    revision: look.revision,
    version: look.version,
    madeBy: look.by.who === "you" ? "the streamer" : (look.by.name ?? (look.by.who === "file" ? "a file" : "an assistant")),
    usedBy: look.usedBy.map((u) => ({ layout: u.layoutName, widget: u.widget })),
    ...(look.alerts ? { usedByAlerts: look.alerts } : {}),
    streamerHasDraft: look.draftAt !== null,
    ...(look.named ? {} : { notSavedYet: "The streamer has started HTML of their own here and not saved it. What you read is what is there until then." }),
    ...(look.held ? { waitsForTheStreamer: "It came from a file or a backup, and the streamer has to look at it first." } : {}),
    ...(look.fault ? { notShowing: look.fault.text } : {}),
  };
}

/** The checker's words are for S-O33; an assistant has a tool where the streamer has a tab. */
const problemView = ({ severity, where, line, text }: LookProblem) => ({
  severity,
  where,
  line,
  text: text.replace("The Values tab lists", "get_widget_look_format lists").replace("on the Values tab", "in get_widget_look_format"),
});
const problemsView = (problems: readonly LookProblem[]) => problems.map(problemView);

/** What a widget, or each item of one of its lists, gives. */
const valuesView = ({ texts, vars, classes }: LookFields, samples: Readonly<Record<string, string>>) => ({
  values: Object.fromEntries(Object.entries(texts).map(([name, is]) => [`{${name}}`, { is, example: samples[name] }])),
  cssValues: vars,
  classes: Object.fromEntries(Object.entries(classes).map(([name, when]) => [`.${name}`, when])),
});

/** What a place has now, whole: its own as it was last saved, or what it has without any. Never the draft. */
function placeNow(looks: Pick<CallersLooks, "open" | "named">, home: LookHome) {
  const opened = looks.open(home);
  const called = looks.named(home);
  if (!opened || !called) return null;
  const { look, builtIn, builtInFrom } = opened;
  const { html, css, files, ownWay } = look?.current ?? builtIn;
  const has = look
    ? view(look)
    : {
        place: lookPlaceKey(home.place),
        name: called.name,
        revision: null,
        noneOfItsOwn:
          builtInFrom === "built-in"
            ? "This is the built-in HTML."
            : `This is what ${builtInFrom === "alert" ? "its alert has" : "every other of its kind has"} in this theme.`,
      };
  return { look, has: { theme: called.themeName, ...has, html, css, files, ...(ownWay ? { ownWay } : {}) }, check: opened.check };
}

/** "line 9 of its CSS: an address on the internet, and 2 more", for the streamer. */
function firstProblem(problems: readonly LookProblem[]): string {
  const errors = problems.filter((p) => p.severity === "error");
  const first = errors[0];
  if (!first) return "it was told why";
  const more = errors.length > 1 ? `, and ${errors.length - 1} more` : "";
  return `line ${first.line} of its ${first.where.toUpperCase()}: ${first.short.charAt(0).toLowerCase()}${first.short.slice(1)}${more} · it was told`;
}

function looksOf(deps: ToolDeps): CallersLooks {
  if (!deps.looks) throw new ToolFailure("Widgets' own HTML is not running in ShowSteward right now. Try again in a moment.");
  return deps.looks;
}

/** The streamer's own theme it is about: the one named, or the one in use. */
function themeOf(looks: CallersLooks, id: string | undefined): { readonly id: string; readonly name: string } {
  const now = looks.state().theme;
  if (id === undefined && !now.own) throw new ToolFailure(builtInWords(looks));
  const theme = looks.themes().find((t) => t.id === (id ?? now.id));
  if (!theme) throw new ToolFailure("The streamer has no theme of their own with that id. Read list_widget_looks.");
  return theme;
}
function builtInWords(looks: CallersLooks): string {
  const mine = looks.themes().length > 0 ? " Or name one of their own themes, from list_widget_looks." : "";
  return `${looks.state().theme.name}, the theme in use, comes with ShowSteward and has no HTML of its own. Make a copy of it with create_overlay_theme and name that as theme, or the streamer has to press "Edit the HTML" in it first, in the Studio under Look, Themes.${mine}`;
}
const homeOf = (looks: CallersLooks, { theme, place }: { theme?: string | undefined; place: string }): LookHome => {
  const found = lookPlaceOf(place);
  if (!found) throw new ToolFailure("That isn't a place HTML can go. Read list_widget_looks.");
  return { theme: themeOf(looks, theme).id, place: found };
};

async function suggested(deps: ToolDeps, { theme, place, revision, ...what }: AssistantToolInput<"suggest_widget_look">): Promise<ToolOutput> {
  // Nothing is waited for before this, so an assistant removed a moment ago can't leave one behind.
  const looks = looksOf(deps);
  const home = homeOf(looks, { theme, place });
  const result = await looks.suggest({ ...what, home, revision: revision || null });
  if (!result.ok) {
    const { why, reason, problems } = result;
    const now = placeNow(looks, home);
    return {
      failed: true,
      untrusted: now !== null,
      title: why === "problems" ? "Suggested HTML that didn't pass" : now ? `Could not suggest HTML for ${now.has.name}` : "Could not suggest HTML",
      detail: why === "problems" ? firstProblem(problems) : why === "stale" ? "it had changed since it was read · it was told" : reason,
      note: reason,
      // As it is now, so the change can be made to that. For the streamer to look at first, it isn't theirs to change.
      data: { suggested: false, why, reason, problems: problemsView(problems), now: why === "stale" ? (now?.has ?? null) : null },
    };
  }
  return {
    title: `Suggested HTML for ${result.name}, in ${result.themeName}`,
    detail: null,
    suggestion: result.id,
    note: "It is waiting for the streamer, who sees it beside what is there now. Nothing on stream has changed. Tell them it is under AI assistants in ShowSteward; don't wait for the answer or send it again.",
    data: { suggested: true, id: result.id, tookTheEarlierOnesPlace: result.replaced, warnings: problemsView(result.check.problems) },
  };
}

type Runner<N extends LookToolName> = (args: AssistantToolInput<N>, deps: ToolDeps) => ToolOutput | Promise<ToolOutput>;

export const LOOK_RUNNERS: { readonly [N in LookToolName]: Runner<N> } = {
  list_widget_looks({ theme: id }, deps) {
    const looks = looksOf(deps);
    const { waiting, answered } = looks.mine();
    const { looks: all, theme: now } = looks.state();
    // Asked about none in particular, it still says what there is.
    const theme = id === undefined && !now.own ? null : themeOf(looks, id);
    const having = all.filter((l) => l.home.theme === theme?.id);
    const taken = new Set(having.map((l) => lookPlaceKey(l.home.place)));
    const free = (places: readonly LookPlaceInfo[]) =>
      places.map(({ place, name }) => ({ place: lookPlaceKey(place), name })).filter(({ place }) => !taken.has(place));
    const about = ({ id, home, name, type }: { id: string; home: LookHome; name: string; type: LookType }) => ({
      id,
      theme: home.theme,
      place: lookPlaceKey(home.place),
      name,
      type,
    });
    return {
      title: "Looked at your widgets' own HTML",
      untrusted: true,
      ...(theme ? {} : { note: builtInWords(looks) }),
      data: {
        theme: theme && { ...theme, inUse: theme.id === now.id },
        hasHtml: having.map(view),
        ...(theme
          ? {
              // What each has without any of its own: for one widget or alert, that of its kind.
              canHaveHtml: free([...LOOK_TYPES.map((type) => ({ place: { kind: "type", type } as const, name: lookKindName(type) })), ...looks.places()]),
            }
          : {}),
        themes: looks.themes().map((t) => ({ ...t, inUse: t.id === now.id, placesWithHtml: all.filter((l) => l.named && l.home.theme === t.id).length })),
        yourSuggestions: {
          waiting: waiting.map(about),
          answered: answered.map((a) => ({
            ...about(a),
            answer: a.answer === "used" ? "the streamer used it" : a.answer === "kept" ? "the streamer kept it as a draft" : "the streamer didn't use it",
          })),
        },
      },
    };
  },

  get_widget_look({ theme, place, version: number }, deps) {
    const looks = looksOf(deps);
    const now = placeNow(looks, homeOf(looks, { theme, place }));
    if (!now) throw new ToolFailure("That widget or alert isn't there. Read list_widget_looks.");
    const { look, has, check } = now;
    const title = `Read the HTML for ${has.name}`;
    if (!look) {
      if (number !== undefined) throw new ToolFailure(`${has.name} has no HTML of its own in this theme, so there are no versions of it.`);
      return { title, untrusted: true, data: { ...has, problems: problemsView(check.problems) } };
    }
    const wanted = looks.version(look.id, number ?? look.version);
    if (!wanted) throw new ToolFailure(`Version ${number} of it isn't kept. Its versions: ${look.versions.map((v) => v.number).join(", ")}.`);
    const { html, css, files, ownWay } = wanted.version;
    const { ownWay: _now, ...rest } = has;
    return {
      title,
      untrusted: true,
      data: {
        ...rest,
        shown: wanted.version.number,
        html,
        css,
        files,
        ...(ownWay ? { ownWay } : {}),
        problems: problemsView(wanted.check.problems),
        versions: look.versions.map((v) => ({ number: v.number, inUse: v.number === look.version })),
      },
    };
  },

  get_widget_look_format({ type }) {
    const kind = lookKindOf(type);
    const samples: Readonly<Record<string, Readonly<Record<string, string>>>> = LIST_SAMPLES[type];
    const { html, css } = builtInLook(type);
    return {
      title: "Looked up what a widget's HTML may hold",
      detail: lookKindName(type),
      data: {
        type,
        kind: lookKindName(type),
        guide: guideFor(type),
        ...(type === "alert"
          ? {
              valuesByAlert: Object.fromEntries(Object.values(ALERT_LOOK_KINDS).map((k) => [k.label, k.values.map((name) => `{${name}}`)])),
              ownWay: { inMs: LOOK_OWN_WAY.startMs, outMs: LOOK_OWN_WAY.startMs, least: LOOK_OWN_WAY.minMs, most: LOOK_OWN_WAY.maxMs },
            }
          : {}),
        ...valuesView(kind, SAMPLES[type]),
        lists: Object.fromEntries(Object.entries(kind.lists).map(([name, list]) => [`each="${name}"`, valuesView(list, samples[name] ?? {})])),
        styleVariables: { ...LOOK_STYLE_VARS, "--ss-x-<key>": "One of the settings only its theme has: the extras get_overlay_theme lists" },
        refused: REFUSED,
        limits: {
          bytes: LOOK_LIMITS.bytes,
          elements: LOOK_LIMITS.parts,
          drawn: LOOK_LIMITS.drawn,
          depth: LOOK_LIMITS.depth,
          files: LOOK_LIMITS.files,
          slowBlurPx: LOOK_LIMITS.blurWarnPx,
        },
        builtInHtml: { html, css },
      },
    };
  },

  check_widget_look({ type, html, css, files, ownWay }, deps) {
    const check = looksOf(deps).check(type, { html, css, files: files ?? [], ...(ownWay ? { ownWay } : {}) });
    return {
      title: `Checked HTML for ${whatFor(type)}`,
      detail: check.ok ? null : firstProblem(check.problems).replace(" · it was told", ""),
      data: { passes: check.ok, problems: problemsView(check.problems), uses: { bytes: check.bytes, elements: check.parts } },
    };
  },

  suggest_widget_look: (args, deps) => suggested(deps, args),
};

export const isLookTool = (name: string): name is LookToolName => Object.hasOwn(LOOK_RUNNERS, name);
export const runLookTool = async <N extends LookToolName>(name: N, args: AssistantToolInput<N>, deps: ToolDeps): Promise<ToolOutput> =>
  await (LOOK_RUNNERS[name] as Runner<N>)(args, deps);

/** What S-26's list says once the streamer has answered: beside the suggestion, and for one used an entry of its own with its Undo. */
export function answerWords({ answer, look, before }: AnsweredSuggestion): {
  detail: string;
  entry: { title: string; detail: string | null; undo: LookUndo | null } | null;
} {
  if (answer === "turned-down") return { detail: "you didn't use it", entry: null };
  if (answer === "kept") return { detail: "you kept it as a draft", entry: null };
  if (!look) return { detail: "you used it", entry: null };
  const { id, name, themeName, hash } = look;
  const onStream = look.usedBy.length > 0 || Boolean(look.alerts);
  return {
    detail: onStream ? "you put it on stream" : "you used it",
    entry: {
      title: `You ${onStream ? "put" : "used"} its HTML for ${name}, in ${themeName}${onStream ? ", on stream" : ""}`,
      detail: before === null ? "it had none of its own before" : `was version ${before}`,
      undo: before === look.version ? null : { kind: "look-undo", look: id, name, made: hash, number: before },
    },
  };
}

/** Undo from S-26, the streamer's own: only while the HTML is as their yes left it. */
export async function runLookUndo({ look, name, made, number }: LookUndo, undo: WidgetLooks["undoSuggested"] | undefined): Promise<string> {
  if (!undo) throw new ToolFailure("Widgets' own HTML is not running in ShowSteward right now. Try again in a moment.");
  const done = await undo(look, made, number);
  if (!done.ok)
    throw new ToolFailure(
      done.why === "stale"
        ? `The HTML for ${name} has changed since then, so undoing this would lose that change. Its versions are kept with it.`
        : done.reason,
    );
  return number === null ? `${name} has none of its own again.` : `The HTML for ${name} is back as version ${number} was.`;
}
