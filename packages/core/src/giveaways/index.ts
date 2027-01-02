/** Giveaways (decision 68): the module, its settings areas, the fair draw and the methods windows call. */
export { createGiveaways, PRETEND_NAMES, RESTORE_OPEN_MS } from "./giveaways.js";
export type { GiveawayNote, GiveawayPointsPort, GiveawayRewardsPort, GiveawaysDeps, GiveawaysTwitch } from "./giveaways.js";
export { giveawayHistoryArea, giveawayNowArea, giveawaysArea } from "./area.js";
export type { GiveawayHistoryData, GiveawayNowData, GiveawaysData, KeptEntry, KeptNow, KeptRun } from "./area.js";
export { CRYPTO_DRAW, drawPlaces, shuffled, type PickedFor, type Random } from "./draw.js";
export type { FairDraw } from "./draw.js";
export { csvCell, giveawaysCsv } from "./csv.js";
export { byWords, giveawayActorWords, listWords, whoWords } from "./lines.js";
export { createGiveawaysHandlers, type GiveawaysMethod } from "./handlers.js";
export { giveawayRuleActions, registerGiveawayActions } from "./actions.js";
export { YOU, type GiveawayActor, type Giveaways } from "./types.js";
