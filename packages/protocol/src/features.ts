/**
 * Which pages are in the Studio's menu (decision 85; W-29, S-65, S-66). A feature is a page that can be left out of the
 * menu; every other page is always there. This is the menu only: a page left out keeps working, and a link still opens it.
 */
import { z } from "zod";
import type { SetupStep } from "./setup.js";

/** Each is its page's route in the Studio: "#counters". */
export const FEATURES = [
  "music",
  "mixer",
  "sounds",
  "read-aloud",
  "chat-filters",
  "mod-view",
  "warnings",
  "panic-button",
  "rewards",
  "counters",
  "quotes",
  "wheels",
  "games",
  "giveaways",
  "viewer-points",
  "regulars",
  "raid-welcome",
  "running-order",
  "schedule",
  "recaps",
  "integrations",
  "game-layouts",
  "decks",
  "hotkeys",
  "automation",
  "queues",
  "assistants",
] as const;
export const featureSchema = z.enum(FEATURES);
export type FeatureId = z.output<typeof featureSchema>;
export const isFeature = (id: string): id is FeatureId => (FEATURES as readonly string[]).includes(id);

/** S-65's line for each. Its name is the menu's own. */
export const FEATURE_LINES: Readonly<Record<FeatureId, string>> = {
  music: "Your songs, playlists and what's playing",
  mixer: "Every sound with its own volume",
  sounds: "Sounds viewers can play from chat",
  "read-aloud": "Reads messages out loud",
  "chat-filters": "Keeps links, spam and swearing out",
  "mod-view": "Lets your mods help from their own page",
  warnings: "Tells you when your mic is muted, and more",
  "panic-button": "Clears the stream in one press",
  rewards: "What viewers can spend channel points on",
  counters: "Deaths, wins or anything you count",
  quotes: "Save the funny things people say",
  wheels: "Spin to pick something",
  games: "Small games for chat",
  giveaways: "Pick a winner",
  "viewer-points": "Points of your own for viewers",
  regulars: "Who comes, and how often",
  "raid-welcome": "A warm hello when a raid arrives",
  "running-order": "What happens, and when",
  schedule: "Your Twitch schedule",
  recaps: "How each stream went",
  integrations: "Ko-fi, Discord, Hue and others",
  "game-layouts": "Layouts and a theme for each game",
  decks: "Stream Deck, Loupedeck or a phone",
  hotkeys: "Keys that work in any game",
  automation: "When this happens, do that",
  queues: "How alerts wait their turn",
  assistants: "Let an AI assistant set things up",
};

export interface FeatureGroup {
  id: string;
  /** W-29's card and S-65's heading. */
  name: string;
  /** W-29's line. */
  line: string;
  /** Ticked on W-29 to begin with. */
  toStart: boolean;
  features: readonly FeatureId[];
}

/** W-29's cards, in order. Every feature is in one. */
export const FEATURE_GROUPS: readonly FeatureGroup[] = [
  { id: "music", name: "Music", line: "Play songs and show what's on.", toStart: true, features: ["music"] },
  { id: "mixer", name: "Sound mixer", line: "Set your mic, game and music in one place.", toStart: true, features: ["mixer"] },
  { id: "sounds", name: "Sounds and voices", line: "Sounds from chat, and messages read out loud.", toStart: true, features: ["sounds", "read-aloud"] },
  {
    id: "safe",
    name: "Safe and in control",
    line: "Tidy chat, help from your mods, and a panic button.",
    toStart: true,
    features: ["chat-filters", "mod-view", "warnings", "panic-button"],
  },
  { id: "chat", name: "Chat extras", line: "Counters, quotes and channel point rewards.", toStart: false, features: ["rewards", "counters", "quotes"] },
  {
    id: "games",
    name: "Games and prizes",
    line: "Wheels, chat games, giveaways and points.",
    toStart: false,
    features: ["wheels", "games", "giveaways", "viewer-points"],
  },
  { id: "viewers", name: "Know your viewers", line: "Remember regulars and welcome raids.", toStart: false, features: ["regulars", "raid-welcome"] },
  { id: "show", name: "Plan your show", line: "A running order, your schedule and recaps.", toStart: false, features: ["running-order", "schedule", "recaps"] },
  { id: "services", name: "Donations, Discord and lights", line: "Connect the other services you use.", toStart: false, features: ["integrations"] },
  { id: "game-looks", name: "A look for each game", line: "Your overlay changes with the game.", toStart: false, features: ["game-layouts"] },
  { id: "buttons", name: "Buttons and hotkeys", line: "Stream Deck, Loupedeck, phone or keyboard.", toStart: false, features: ["decks", "hotkeys"] },
  { id: "automatic", name: "Automation and AI", line: "Things that happen by themselves.", toStart: false, features: ["automation", "queues", "assistants"] },
];

/** What a new copy has in its menu until it is asked. */
export const FEATURES_TO_START: readonly FeatureId[] = FEATURE_GROUPS.flatMap((g) => (g.toStart ? g.features : []));

/** The steps of setup that are left out while their page isn't in the menu. */
export const STEP_FEATURES: Partial<Readonly<Record<SetupStep, FeatureId>>> = { family: "chat-filters", music: "music", donations: "integrations" };

const featureList = z.array(featureSchema).max(FEATURES.length);

export const featuresStateSchema = z.object({
  /** In the menu. */
  shown: featureList,
  /** Something is set up on its page: S-65's "In use". */
  inUse: featureList,
});
export type FeaturesState = z.output<typeof featuresStateSchema>;

/** The rest stay as they are. One in both is shown. */
export const featuresSetParamsSchema = z.object({ show: featureList, hide: featureList });
