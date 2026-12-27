/**
 * The mod view inside the Core (decision record 64), in two halves that meet here:
 *
 * - **The link** (link.ts and its neighbours): the settings area "mod-view", Twitch's list of moderators, the relay
 *   (claiming the channel, the WebSocket, sessions and their live keys), presence (D-49), held changes and clashes
 *   (MV-09, D-51), the copies, raid suggestions' state (D-52), the channels this streamer mods for and MV-18's window
 *   sessions (D-53), the `modView.*` methods and the `modView.state` topic. It knows who is asking.
 * - **The desk** (desk.ts and its neighbours): what each action and question does, checked against the actor's ticks
 *   (MOD_ACTION_TICK, MOD_ASK_TICK) and the never-for-mods rules, done through the same Core functions the streamer's
 *   own windows use; each change's Activity line (D-50) with its Undo; what each view shows (MOD_VIEWS). It never
 *   trusts anything the page says about who it is: that comes from the link, as a ModActor.
 *
 * Neither half reads the other's files; they meet only through these types.
 */
import type {
  ModAction,
  ModAsk,
  ModChatLine,
  ModCopy,
  ModHeldInside,
  ModRaidSuggestion,
  ModLevel,
  ModRefusal,
  ModTick,
  ModUnmuteAsk,
  ModView,
  ModViewData,
  ModWho,
  ModViewClashParams,
  ModViewNoteParams,
  ModViewRaidParams,
  ModViewResult,
  ModViewSetModParams,
  ModViewState,
  ModViewUnmuteParams,
  ModViewWindowCallParams,
  ModViewWindowCallResult,
  ModViewWindowSession,
} from "@showsteward/protocol";

/** Who is acting, from the link's own list at the moment of acting (never from the page). */
export interface ModActor {
  who: ModWho;
  level: ModLevel;
  /** ticksOf(entry): Custom's own, or the level's. */
  ticks: ReadonlySet<ModTick>;
  /** S-55's "Let them" for the panic button, needed as well as the tick when the mod is Custom. */
  panicAllowed: boolean;
  device: "phone" | "computer" | "showsteward";
  /** The page's session; null for a held change made at the start. */
  session: string | null;
  /** For a held change: when the mod saved it, and the copy it was made from. */
  held: { heldAt: number; copyAt: number } | null;
}

export type ModOutcome = { ok: true; words: string } | { ok: false; refusal: ModRefusal; words: string };
export type ModAnswer = { ok: true; answer: unknown } | { ok: false; refusal: ModRefusal; words: string };

/** What a held change meets at the start (D-51). */
export type HeldCheck =
  /** Made at once. */
  | { kind: "apply" }
  /** Not made: asked at the start, Keep yours, Use theirs or Not now. */
  | { kind: "clash"; what: string; yours: { at: number; words: string }; theirs: { at: number; words: string } }
  /** Not made: dropped with a line ("for something since deleted", "not something that can be prepared"). */
  | { kind: "drop"; words: string };

export interface ModRaidSuggestionInput {
  by: ModWho;
  channel: { login: string; id?: string | undefined };
}

/** The desk, made once by the Core and handed to the link. */
export interface ModDesk {
  /** Checks the tick (and panicAllowed, and never-for-mods), does it, writes the Activity line. Never throws. */
  act(actor: ModActor, action: ModAction): Promise<ModOutcome>;
  ask(actor: ModActor, ask: ModAsk): Promise<ModAnswer>;
  /** What a view shows this actor now; null when they may not see it (MOD_VIEW_TICKS). */
  view(actor: ModActor, view: ModView): Promise<ModViewData | null>;
  /** Something a view shows changed: the link sends it again to pages watching it. Returns an unsubscribe function. */
  subscribe(listener: (changed: ReadonlySet<ModView>) => void): () => void;
  /** New chat lines, with ShowSteward's extras (MV-04), for pages watching chat. */
  subscribeChat(listener: (lines: ModChatLine[]) => void): () => void;
  /** The newest chat lines, for a page that starts watching chat. */
  chat(): ModChatLine[];
  /** The parts of a mod's copy the desk knows (MV-09): wheels, games, rewards ShowSteward made, the points' currency, saved giveaways. */
  copyParts(actor: ModActor): Pick<ModCopy, "wheels" | "games" | "rewards" | "points" | "giveaways">;
  /** A version for what the copy holds, so the link reseals only when it changed (MODVIEW_LIMITS.copyEveryMs). */
  copyVersion(): number;
  /** Whether a held change can be made now, clashes, or is dropped (D-51). Points never clash. */
  checkHeld(actor: ModActor, inside: ModHeldInside): Promise<HeldCheck>;
  /**
   * D-51: the held changes one mod had that were made at the start, gathered in one Activity line with each its Undo,
   * and the ones dropped, in a line of their own. `made` are the outcomes of `act` for those.
   */
  noteHeld(mod: ModWho, made: { inside: ModHeldInside; outcome: ModOutcome }[], dropped: { inside: ModHeldInside; words: string }[]): void;
  /** D-50, D-51: Undo. Refused with why when the thing changed again since (lesson 98). */
  undo(undoId: string): Promise<{ ok: boolean; message: string | null }>;
  /** D-09-mods: a mod's note deleted by the streamer. */
  removeNote(viewerId: string, byUserId: string): Promise<{ ok: boolean; message: string | null }>;
  /** D-09-mods Undo: puts back a note removeNote deleted since ShowSteward started, unless that mod has written another since. */
  restoreNote(viewerId: string, byUserId: string): Promise<{ ok: boolean; message: string | null }>;
  /** D-52: raid suggestions made through `act`, newest first; the link publishes them in modView.state. */
  raidSuggestions(): ModRaidSuggestion[];
  answerRaid(suggestionId: string, answer: "not-now" | "raided"): { ok: boolean; message: string | null };
  /** Something in raidSuggestions() changed. */
  subscribeRaids(listener: () => void): () => void;
  /** MV-20: mods' questions to unmute a microphone, waiting for the streamer; the link publishes them in modView.state. */
  unmuteAsks(): ModUnmuteAsk[];
  answerUnmute(askId: string, answer: "unmute" | "not-now"): Promise<{ ok: boolean; message: string | null }>;
  /** Something in unmuteAsks() changed. */
  subscribeUnmutes(listener: () => void): () => void;
  /** D-53: a quiet line in Activity when a channel gives this account the mod view. */
  noteGiven(channel: { login: string; name: string }): void;
  /** D-49: a quiet line in Activity's Mod tab when a mod comes in or leaves. */
  notePresence(mod: ModWho, device: "phone" | "computer" | "showsteward", came: boolean): void;
  /** D-51: what was chosen for a clash, as a line. `lineId`: the line noteClashLater wrote, whose Choose goes. */
  noteClash(mod: ModWho, what: string, answer: "keep" | "theirs" | "dropped", lineId?: string): void;
  /** D-51: a clash left for later ("Not now"): a line with Choose until it is answered. Returns the line's id. */
  noteClashLater?(mod: ModWho, what: string, clashId: string): string;
}

/** The link as the `modView.*` methods see it (handlers.ts). */
export interface ModViewLinkApi {
  state(): ModViewState;
  subscribe(listener: (state: ModViewState) => void): () => void;
  setOn(on: boolean): Promise<ModViewResult>;
  setMod(params: ModViewSetModParams): Promise<ModViewResult>;
  takeAway(userId: string): Promise<ModViewResult>;
  readMods(): Promise<ModViewResult>;
  retry(): Promise<ModViewResult>;
  undo(undoId: string): Promise<ModViewResult>;
  answerClash(params: ModViewClashParams): Promise<ModViewResult>;
  answerRaid(params: ModViewRaidParams): Promise<ModViewResult>;
  answerUnmute(params: ModViewUnmuteParams): Promise<ModViewResult>;
  channels(): Promise<ModViewResult>;
  removeNote(params: ModViewNoteParams): Promise<ModViewResult>;
  restoreNote(params: ModViewNoteParams): Promise<ModViewResult>;
  /** MV-18. `publicKey`: the window page's own device key, which the session is bound to (ModViewChannelParams). */
  windowSession(channel: string, publicKey?: string): Promise<ModViewWindowSession>;
  windowCall(params: ModViewWindowCallParams): Promise<ModViewWindowCallResult>;
  reportWindows(open: string[]): void;
}
