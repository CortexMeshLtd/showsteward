/**
 * The giveaways module as the rest of the Core sees it (decision 68). Written first, so the module, the Core's wiring
 * (app/core.ts), the mod view's desk, decks, hotkeys, rules and assistants build against one shape (lesson 239).
 * The methods mirror the app contract's `giveaways.*` methods (packages/protocol/src/giveaways.ts) one for one; each
 * that changes something takes who did it, for Activity ("Rookwood drew mossy_owl") and History's "Run by".
 */
import type {
  GiveawayCsvResult,
  GiveawayDrawParams,
  GiveawayEntrants,
  GiveawayFound,
  GiveawayHistory,
  GiveawayPickParams,
  GiveawayPlaceParams,
  GiveawaySaveParams,
  GiveawaySettings,
  GiveawaysResult,
  GiveawaysState,
  GiveawayViewer,
  PlayerState,
  StreamEvent,
} from "@showsteward/protocol";
import type { DeliveryMeta } from "../engine/index.js";

/**
 * Who did something to a giveaway. "you": the streamer in a ShowSteward window. "mod": a mod, from the mod view or
 * `!giveaway` in chat (`via`), with their Twitch login and name. "rule", "deck" (a deck button or the Stream Deck),
 * "hotkey", "assistant": as named. Words for Activity and History come from this (`giveawayActorWords`).
 */
export type GiveawayActor =
  | { kind: "you" }
  | { kind: "mod"; login: string; name: string; via: "modview" | "chat" }
  | { kind: "rule" }
  | { kind: "deck" }
  | { kind: "hotkey" }
  | { kind: "assistant" };

export const YOU: GiveawayActor = { kind: "you" };

export interface Giveaways {
  state(): GiveawaysState;
  subscribe(listener: (state: GiveawaysState) => void): () => void;

  // ---- saved giveaways and settings (S-62, S-63)
  save(params: GiveawaySaveParams, by?: GiveawayActor): Promise<GiveawaysResult>;
  remove(id: string, by?: GiveawayActor): Promise<GiveawaysResult>;
  duplicate(id: string, by?: GiveawayActor): Promise<GiveawaysResult>;
  saveSettings(settings: GiveawaySettings): Promise<GiveawaysResult>;

  // ---- running one (D-55 to D-57, MV-19, decks, hotkeys, rules, !giveaway)
  run(id: string, by?: GiveawayActor): Promise<GiveawaysResult>;
  /** Try it: pretend entrants; nothing said in chat, no Coins move, Twitch not asked. */
  tryIt(id: string): Promise<GiveawaysResult>;
  pick(params: GiveawayPickParams, by?: GiveawayActor): Promise<GiveawaysResult>;
  close(by?: GiveawayActor): Promise<GiveawaysResult>;
  reopen(by?: GiveawayActor): Promise<GiveawaysResult>;
  remind(by?: GiveawayActor): Promise<GiveawaysResult>;
  addTime(by?: GiveawayActor): Promise<GiveawaysResult>;
  cancel(by?: GiveawayActor): Promise<GiveawaysResult>;
  draw(params: GiveawayDrawParams, by?: GiveawayActor): Promise<GiveawaysResult>;
  accept(params: GiveawayPlaceParams, by?: GiveawayActor): Promise<GiveawaysResult>;
  redraw(params: GiveawayPlaceParams, by?: GiveawayActor): Promise<GiveawaysResult>;
  end(by?: GiveawayActor): Promise<GiveawaysResult>;
  dismiss(): Promise<GiveawaysResult>;
  /** A rehearsal ended (lesson 139): a giveaway it ran is cancelled, so a pretend one never outlives it. */
  endRehearsal(): Promise<void>;

  // ---- reading
  find(find: string): GiveawayFound;
  history(): GiveawayHistory;
  entrants(run: string): GiveawayEntrants;
  clearHistory(): Promise<GiveawaysResult>;
  saveCsv(path: string): Promise<GiveawayCsvResult>;
  viewer(userId: string): GiveawayViewer;
  /** S-46's "Won a giveaway" filter: the Twitch user ids of everyone who won one (accepted), kept in History. */
  winnerIds(): ReadonlySet<string>;
  /** Deleting someone in Viewers takes them out of giveaway history too (decision 68). */
  forgetViewer(userId: string): Promise<void>;

  /** A giveaway is open (entries open or closed, not yet done): a Coins raffle can't start, and `!join` is the giveaway's. */
  isOpen(): boolean;
  /** Never enters a giveaway nor joins a Coins raffle: the channel, its bot account, GIVEAWAY_KNOWN_BOTS and S-62's list. */
  neverEnters(person: { id: string; login: string }): boolean;

  /** Chat messages (the command, the word anywhere, a winner's answer), `!giveaway` and reward redemptions. */
  heard(event: StreamEvent, meta: DeliveryMeta): void;
  /**
   * A chat message from another channel in Twitch's shared chat (never on the bus, D-35): it enters only with S-62's
   * "Let viewers from the other channels enter" on; otherwise D-55 lists it as "from another channel".
   */
  heardOther(message: { messageId: string; user: { id: string; login: string; name: string }; text: string }): void;
  /** The overlay state with each Giveaway card widget's `giveaway` prop filled (O-32). */
  withGiveaway(state: PlayerState): PlayerState;
  /** The card changed: the overlay is sent again. */
  onCard(listener: () => void): () => void;
  /** Something the state reads changed elsewhere (a Coins raffle, the overlay's layouts, viewer points): publish again. */
  refresh(): void;

  /** Reads what was kept: a giveaway left open is open again (its time left starts again from now). */
  start(): Promise<void>;
  /** Stops the timers. A giveaway that is open stays kept on disk for the next start. */
  stop(): Promise<void>;
}
