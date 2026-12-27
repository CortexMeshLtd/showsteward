/** The app's contract, one subject: Viewer points, the games they are played with, and giveaways. Joined in app-contract.ts. */
import { defineMethod, defineTopic } from "../contract.js";
import { filePathParamsSchema } from "../app-pages.js";
import {
  gamesRaffleParamsSchema,
  gamesResultSchema,
  gamesSaveParamsSchema,
  gamesStateSchema,
  pointsAddCurrencyParamsSchema,
  pointsChangeParamsSchema,
  pointsCurrencyParamsSchema,
  pointsListParamsSchema,
  pointsListSchema,
  pointsResultSchema,
  pointsSaveCurrencyParamsSchema,
  pointsSaveParamsSchema,
  pointsStateSchema,
  pointsViewerParamsSchema,
  pointsViewerSchema,
} from "../points.js";
import {
  giveawayCsvResultSchema,
  giveawayDrawParamsSchema,
  giveawayEntrantsSchema,
  giveawayFindParamsSchema,
  giveawayFoundSchema,
  giveawayHistorySchema,
  giveawayIdParamsSchema,
  giveawayPickParamsSchema,
  giveawayPlaceParamsSchema,
  giveawayRunParamsSchema,
  giveawaySaveParamsSchema,
  giveawaySettingsParamsSchema,
  giveawaysResultSchema,
  giveawaysStateSchema,
  giveawayViewerParamsSchema,
  giveawayViewerSchema,
} from "../giveaways.js";
import { z } from "zod";

const noParams = z.object({});

export const viewerGamesMethods = {
  // ---- Viewer points (S-50, D-09; decision record 60; points.ts). Every change also arrives on `points.state`. ----
  "points.get": defineMethod({ params: noParams, result: pointsStateSchema }),
  /** S-50 Balances: one currency's viewers that match, in the order asked for. */
  "points.list": defineMethod({ params: pointsListParamsSchema, result: pointsListSchema }),
  /** D-09: one viewer's balance in each currency. */
  "points.viewer": defineMethod({ params: pointsViewerParamsSchema, result: pointsViewerSchema }),
  /** S-50 Change and D-09 Add and Remove: listed in Activity as yours. */
  "points.change": defineMethod({ params: pointsChangeParamsSchema, result: pointsResultSchema }),
  /** S-50's switch, "Nobody earns" and what the commands say. */
  "points.save": defineMethod({ params: pointsSaveParamsSchema, result: pointsResultSchema }),
  /** One currency's name, earning and commands. */
  "points.saveCurrency": defineMethod({ params: pointsSaveCurrencyParamsSchema, result: pointsResultSchema }),
  "points.addCurrency": defineMethod({ params: pointsAddCurrencyParamsSchema, result: pointsResultSchema }),
  /** Not the first currency. Its balances go with it. */
  "points.removeCurrency": defineMethod({ params: pointsCurrencyParamsSchema, result: pointsResultSchema }),
  /** Reset everyone: a copy is kept first, so it can be undone until the next reset. */
  "points.reset": defineMethod({ params: pointsCurrencyParamsSchema, result: pointsResultSchema }),
  "points.undoReset": defineMethod({ params: noParams, result: pointsResultSchema }),
  // ---- Games (S-51; decision record 60; points.ts). Every change also arrives on `games.state`. ----
  "games.get": defineMethod({ params: noParams, result: gamesStateSchema }),
  /** All three games' switches, limits, chances and lines. */
  "games.save": defineMethod({ params: gamesSaveParamsSchema, result: gamesResultSchema }),
  /** Decision 68: start a Coins raffle now (S-51, the dashboard's Run menu); null is the raffle's own pot or time. */
  "games.raffle": defineMethod({ params: gamesRaffleParamsSchema, result: gamesResultSchema }),
  // ---- Giveaways (S-62, S-63, D-55 to D-57; decision 68; giveaways.ts). Every change also arrives on `giveaways.state`.
  // A refusal is an answer with `ok: false` and the Core's own words, never a failed call. ----
  "giveaways.get": defineMethod({ params: noParams, result: giveawaysStateSchema }),
  /** Make or change a saved giveaway (S-63). A save from an older `base` is refused with `changedElsewhere`. */
  "giveaways.save": defineMethod({ params: giveawaySaveParamsSchema, result: giveawaysResultSchema }),
  "giveaways.remove": defineMethod({ params: giveawayIdParamsSchema, result: giveawaysResultSchema }),
  "giveaways.duplicate": defineMethod({ params: giveawayIdParamsSchema, result: giveawaysResultSchema }),
  /** S-62 Settings: the mods' !giveaway commands, who never enters, shared chat. */
  "giveaways.saveSettings": defineMethod({ params: giveawaySettingsParamsSchema, result: giveawaysResultSchema }),
  /** Run a saved giveaway: entries open at once and the opening line is said. Checks first what can't work. */
  "giveaways.run": defineMethod({ params: giveawayIdParamsSchema, result: giveawaysResultSchema }),
  /** S-62 and S-63 "Try it": pretend entrants; nothing said in chat, no Coins move, Twitch not asked. */
  "giveaways.try": defineMethod({ params: giveawayIdParamsSchema, result: giveawaysResultSchema }),
  /** Pick someone in chat now (D-57). */
  "giveaways.pick": defineMethod({ params: giveawayPickParamsSchema, result: giveawaysResultSchema }),
  "giveaways.close": defineMethod({ params: noParams, result: giveawaysResultSchema }),
  /** Open again: entries reopen with the same list. */
  "giveaways.reopen": defineMethod({ params: noParams, result: giveawaysResultSchema }),
  /** Send a reminder now. */
  "giveaways.remind": defineMethod({ params: noParams, result: giveawaysResultSchema }),
  /** Add 5 minutes. */
  "giveaways.addTime": defineMethod({ params: noParams, result: giveawaysResultSchema }),
  /** Cancel and give everything back: Coins prices at once, redemptions refunded on Twitch (any refused are named). */
  "giveaways.cancel": defineMethod({ params: noParams, result: giveawaysResultSchema }),
  /** Draw a winner (closes entries first when open). With "all at once", draws every winner. */
  "giveaways.draw": defineMethod({ params: giveawayDrawParamsSchema, result: giveawaysResultSchema }),
  /** Accept one winner by place; null accepts the latest, or every one waiting ("Accept all"). */
  "giveaways.accept": defineMethod({ params: giveawayPlaceParamsSchema, result: giveawaysResultSchema }),
  /** Draw again for one winner by place (null: the latest): they are left out of this giveaway's next draws. */
  "giveaways.redraw": defineMethod({ params: giveawayPlaceParamsSchema, result: giveawaysResultSchema }),
  /** "End with 2": several winners, ended before all were drawn. */
  "giveaways.end": defineMethod({ params: noParams, result: giveawaysResultSchema }),
  /** Takes a done giveaway off the panel (Run another). */
  "giveaways.dismiss": defineMethod({ params: noParams, result: giveawaysResultSchema }),
  /** D-55 search: who entered the running giveaway. */
  "giveaways.find": defineMethod({ params: giveawayFindParamsSchema, result: giveawayFoundSchema }),
  /** S-62 History, newest first. */
  "giveaways.history": defineMethod({ params: noParams, result: giveawayHistorySchema }),
  /** S-62 "Who entered" for one giveaway in History. */
  "giveaways.entrants": defineMethod({ params: giveawayRunParamsSchema, result: giveawayEntrantsSchema }),
  /** S-62 "Clear history…": every giveaway in History, and who entered. */
  "giveaways.clearHistory": defineMethod({ params: noParams, result: giveawaysResultSchema }),
  /** S-62 "Export entrants and winners": one CSV file at the path the window process chose. */
  "giveaways.saveCsv": defineMethod({ params: filePathParamsSchema, result: giveawayCsvResultSchema }),
  /** D-09-won and S-46: one viewer's wins and how many giveaways they entered. */
  "giveaways.viewer": defineMethod({ params: giveawayViewerParamsSchema, result: giveawayViewerSchema }),
};

export const viewerGamesTopics = {
  /** S-50, D-09: the currencies, their settings and totals, and a number that goes up with every balance change; the current state arrives first on subscribe. */
  "points.state": defineTopic({ payload: pointsStateSchema }),
  /** S-51: the games' settings and the heist running now; the current state arrives first on subscribe. */
  "games.state": defineTopic({ payload: gamesStateSchema }),
  /** Decision 68 (S-62, D-55 to D-57): the saved giveaways, the one running now and History's newest; the current state arrives first on subscribe. */
  "giveaways.state": defineTopic({ payload: giveawaysStateSchema }),
};
