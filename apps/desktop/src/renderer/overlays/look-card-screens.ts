/**
 * What the Studio's screens say of the cards that come and go (look-kind-screens.ts): the poll, the prediction, the hype
 * train bar, the chat highlight, the giveaway and the heist. One test button for each stage of their made-up data that
 * matters (protocol's look-made-up/).
 */
import type { LookCardType } from "@showsteward/protocol";
import { lookNow } from "@showsteward/player";
import type { LookKindScreen } from "./look-kind-screens.js";

type Now = NonNullable<ReturnType<typeof lookNow>>;
type Button = LookKindScreen["buttons"][number];

const LONG = (label: string): Button => ({ id: "long", icon: "type", label });
const LAST_CALL: Button = { id: "last", icon: "clock", label: "Last call" };
const AWAY: Button = { id: "away", icon: "eyeoff", label: "It goes and comes back" };

/** The last button of each is the same, and so is what no preview can say. */
const card = (
  type: LookCardType,
  { buttons, words, ...screen }: Omit<LookKindScreen, "none" | "words" | "unknown"> & { readonly words: (now: Now) => readonly (string | undefined)[] },
): LookKindScreen => ({
  ...screen,
  buttons: [...buttons, AWAY],
  none: "nothing now",
  words(props) {
    const now = lookNow(type, props);
    return now ? words(now).filter(Boolean).join(", ") : "nothing on show just now";
  },
  unknown: { names: [".coming", ".going"], why: "Only as the card comes or goes" },
});
/** Never the time itself, which would be read out each second. */
const stageOf = ({ classes, texts }: Now): string | undefined => (classes.includes("open") ? "open" : texts.status);

export const LOOK_CARD_SCREENS: Readonly<Record<LookCardType, LookKindScreen>> = {
  poll: card("poll", {
    buttons: [{ id: "more", icon: "plus", label: "More votes" }, { id: "ended", icon: "flag", label: "Voting ends" }, LONG("Five long answers")],
    settings: { label: ["{label}"], share: ["{share}"], time: ["{time}", "{status}", "--seconds"], total: ["{votes}"], size: ["--ss-size"] },
    words: (now) => [now.texts.question, stageOf(now)],
    note: "This poll is made up: your real ones are never sent to this preview. On stream, it shows the poll that is running.",
  }),
  prediction: card("prediction", {
    buttons: [
      { id: "more", icon: "coin", label: "More points" },
      { id: "locked", icon: "lock", label: "It locks" },
      { id: "ended", icon: "flag", label: "The result" },
      { id: "cancelled", icon: "x", label: "It is cancelled" },
      LONG("Ten long answers"),
    ],
    settings: { label: ["{label}"], points: ["{points}"], people: ["{people}"], colours: ["--colour"], time: ["{time}", "{status}", "--seconds"] },
    words: (now) => [now.texts.question, stageOf(now)],
    note: "This prediction is made up: your real ones are never sent to this preview. On stream, it shows the one that is running.",
  }),
  "hype-train": card("hype-train", {
    buttons: [
      { id: "more", icon: "bolt", label: "A cheer" },
      { id: "level", icon: "award", label: "A new level" },
      { id: "golden", icon: "star", label: "Golden Kappa Train" },
      { id: "shared", icon: "users", label: "Shared with others" },
    ],
    settings: {
      time: ["{time}", "--seconds"],
      under: ["{line}", "{more}", "{bits}", "{subs}"],
      shared: [".shared", "{more}"],
      special: [".golden", "{kind}"],
      size: ["--ss-size"],
    },
    words: ({ texts }) => [`level ${texts.level}`, texts.kind, texts.line],
    note: "This train is made up. On stream, it shows the real one while it runs.",
  }),
  "chat-highlight": card("chat-highlight", {
    buttons: [{ id: "more", icon: "chat", label: "Another message" }, { id: "mod", icon: "shield", label: "A mod's message" }, LONG("A very long message")],
    settings: { badges: ["{name}"], emotes: ["{message}"], colours: ["--name-colour"], size: ["--ss-size"] },
    words: ({ texts }) => [`${texts.name}: ${texts.message}`],
    notes: { "{name}": 'Badges are part of it while "Show badges" is on', "--name-colour": 'The accent colour while "Name colour" is "Theme"' },
    note: "This message is made up: what your viewers say is never sent to this preview. On stream, it shows the message you pick.",
  }),
  "giveaway-card": card("giveaway-card", {
    // On its own page this is in the place of "Play a pretend giveaway".
    buttons: [
      { id: "draw", icon: "play", label: "The draw" },
      { id: "more", icon: "user", label: "Somebody enters" },
      LAST_CALL,
      { id: "wheel", icon: "repeat", label: "Names on the Wheel" },
      { id: "accepted", icon: "check", label: "The winner accepts" },
      LONG("A very long prize"),
    ],
    settings: { label: ["{label}"], names: ['each="entry"'], who: ["{who}"], claim: ["{time}", "{status}", "--seconds", ".timed"] },
    words: ({ texts }) => [texts.heading, texts.name, texts.status],
    note: "This giveaway is made up: a real one, and who won it, is never sent to this preview. Nothing is said in chat.",
  }),
  "heist-card": card("heist-card", {
    // And this in the place of "Play a pretend heist".
    buttons: [
      { id: "ended", icon: "flag", label: "The result" },
      { id: "more", icon: "user", label: "Somebody joins" },
      LAST_CALL,
      { id: "nobody", icon: "x", label: "Nobody gets away" },
    ],
    settings: { label: ["{label}"], names: ['each="person"'], amounts: ["{amount}"], join: ["{join}"] },
    words: ({ texts }) => [texts.heading, texts.amount || texts.crew],
    note: "This heist is made up: a real one is never sent to this preview. Nobody's points move.",
  }),
};
