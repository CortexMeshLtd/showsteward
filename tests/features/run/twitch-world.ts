/**
 * My Twitch, as a scenario has it: who I am signed in as and what I have allowed, the people in my chat, what is on there, and
 * Twitch being away, not answering or refusing. Everything is pretend (packages/core/src/twitch-fake): what ShowSteward sends comes
 * here first, and "Twitch is sent" is about that.
 */
import { expect } from "vitest";
import { FEATURE_GROUP, PERMISSION_ROWS, permissionRows } from "../../../apps/desktop/src/renderer/connections/connections-format.js";
import { describeDrop } from "../../../packages/core/src/chat/twitch.js";
import type { HttpClient, HttpRequest, HttpResponse } from "../../../packages/core/src/ports/index.js";
import { FEATURE_SCOPES, scopesFor, SLOT_FEATURES } from "../../../packages/core/src/twitch-auth/scopes.js";
import type { FakeRedemption, FakeTokenOwner } from "../../../packages/core/src/twitch-fake/index.js";
import type { TwitchFeature } from "../../../packages/protocol/src/index.js";
import { BOT, everybody, ME, myBotIs, personCalled, type Person } from "./people.js";
import { asSaid } from "./not-written.js";
import { BADGES, CHEERMOTES, EMOTE_NUMBERS, TwitchPictures } from "./twitch-pictures.js";
import { lasting, rowsOf, type Sent } from "./twitch-sent.js";
import type { Client, World } from "./world.js";

const EVERYTHING = SLOT_FEATURES.broadcaster;
/** What a scenario calls a permission when that isn't the name it has on the Twitch page. */
const ALSO: Record<string, readonly string[]> = {
  "Hype trains": ["channel:read:hype_train"],
  "Manage your channel point rewards": FEATURE_SCOPES.rewards,
  "Change chat modes": FEATURE_SCOPES.moderation,
  "Turn shield mode on and off": FEATURE_SCOPES["shield-mode"],
  "See who is in my chat": FEATURE_SCOPES.chatters,
  "read my mods": FEATURE_SCOPES["mod-view"],
  "read the channels I mod for": FEATURE_SCOPES["moderated-channels"],
  "Read my blocked words": FEATURE_SCOPES["blocked-terms"],
};
/** What the Twitch page calls the permission that this is a part of. */
export const permissionCalled = (feature: TwitchFeature): string => PERMISSION_ROWS.find(({ key }) => key === FEATURE_GROUP[feature])!.title;
/** Or in the words it is asked for with, somewhere else: "Change chat modes". */
export const permissionAsAsked = (feature: TwitchFeature): string =>
  Object.keys(ALSO).find((words) => ALSO[words] === FEATURE_SCOPES[feature]) ?? permissionCalled(feature);
function featuresOf(permission: string): TwitchFeature[] {
  const row = PERMISSION_ROWS.find(({ title }) => title === permission);
  if (row) return EVERYTHING.filter((feature) => FEATURE_GROUP[feature] === row.key);
  const scopes = ALSO[permission];
  if (!scopes) throw new Error(`Twitch has no permission "${permission}". There are: ${PERMISSION_ROWS.map(({ title }) => title).join(" · ")}`);
  return EVERYTHING.filter((feature) => FEATURE_SCOPES[feature].some((scope) => scopes.includes(scope)));
}
/** What Twitch holds back when I haven't allowed this. "Moderation" has shouting out in it, which is a permission of its own as well. */
const scopesOf = (permission: string): readonly string[] => ALSO[permission] ?? scopesFor(featuresOf(permission));

/** Why Twitch posts no message, by its own codes (chat/twitch.ts has the words). */
const DROPS = [
  "msg_duplicate", "user_banned", "user_warned", "user_timed_out", "emote_only_mode", "slow_mode", "followers_only_mode", "subs_only_mode", "unique_mode",
  "verified_account", "channel_settings", "automod_held", "msg_rejected", "msg_bad_characters", "verified_phone_number", "channel_suspended",
]; // prettier-ignore
/** As long as ShowSteward waits for an answer (twitch-auth/http.ts). */
const GIVEN_UP_MS = 15_000;

/** A refusal a part has other words for than Twitch's own: "The points can't go back now". */
const refusals = new Map<string, { status: number; message: string }>();
export const refusedAs = (words: string, status: number, message: string): void => void refusals.set(words, { status, message });

export interface Line {
  id: string;
  who: Person;
  text: string;
  at: number;
}
/** What Twitch knows of somebody, besides their name. */
interface Shoutout {
  who: Person;
  at: number;
  byShowSteward: boolean;
}
export interface Standing {
  badges: Set<string>;
  follows: boolean;
  /** Since when, where a scenario says; it is long ago otherwise. */
  followedAt?: number;
  /** When they made their Twitch account, where a scenario says. */
  joinedAt?: number;
  here: boolean;
  /** Until when; Infinity for a ban. */
  outUntil: number;
  /** How long that was for, as it was given. */
  outForMs: number;
  /** The tier they subscribe at. */
  tier?: number;
  /** The colour they picked for their name. */
  colour?: string;
}
export interface Room {
  slow: number | null;
  /** In minutes. */
  followers: number | null;
  subscribers: boolean;
  emotes: boolean;
  unique: boolean;
}
const json = (status: number, body?: unknown): HttpResponse => ({
  status,
  // With every answer Twitch says how many requests I have left: a limit of its own (429) is not all of them gone.
  headers: { "content-type": "application/json", "ratelimit-remaining": "700" },
  body: body === undefined ? "" : JSON.stringify(body),
});
const refuse = (status: number, message: string): HttpResponse => json(status, { error: "Error", status, message });

const EMOTE = new RegExp(`(\\b(?:${[...EMOTE_NUMBERS.keys()].join("|")}|Cheer\\d+)\\b)`);
const bitsIn = (part: string): number => Number(/^Cheer(\d+)$/.exec(part)?.[1] ?? 0);
/** What is said, cut where Twitch cuts it: words, and each emote or cheer by itself. */
const fragments = (text: string): Record<string, unknown>[] =>
  text
    .split(EMOTE)
    .filter(Boolean)
    .map((part) => {
      const id = EMOTE_NUMBERS.get(part);
      const bits = bitsIn(part);
      return {
        type: id ? "emote" : bits > 0 ? "cheermote" : "text",
        text: part,
        cheermote: bits > 0 ? { prefix: "cheer", bits, tier: bits < 100 ? 1 : 100 } : null,
        emote: id ? { id, emote_set_id: "0", owner_id: "0", format: ["static"] } : null,
        mention: null,
      };
    });

/** What AutoMod looks for. */
/** The modes my chat can be in. */
export const MODES = ["Shield mode", "Slow mode", "Followers only", "Subscribers only", "Emotes only", "Unique chat"];
const KINDS = ["aggression", "bullying", "disability", "misogyny", "race_ethnicity_or_religion", "sex_based_terms", "sexuality_sex_or_gender", "swearing"];

export class TwitchWorld {
  /** The account I use. */
  me: Person = ME;
  /** What my channel is to Twitch, which gives channel points, polls and predictions to these only. */
  type: "" | "affiliate" | "partner" = "affiliate";
  /** The account ShowSteward talks from by itself, once I have connected one. */
  bot: Person | null = null;
  isIn = true;
  /** What I have not allowed, by Twitch's own names. */
  private readonly notAllowed = new Set<string>();
  /** Everything ShowSteward has asked Twitch to change since the story began. */
  readonly sent: Sent[] = [];
  /** The clips ShowSteward has made of my stream, by their ids. */
  readonly clips: string[] = [];
  /** The next one's id, while Twitch is still at work on it. */
  clipAtWork: string | null = null;
  private marked = 0;
  private how: "as usual" | "never answers" | "does it and never answers" = "as usual";
  private refusing: { status: number; message: string } | null = null;

  /** Whom Twitch gives no answer about, when it is asked whether they follow me. */
  readonly unsaid = new Set<string>();
  /** Twitch gives no answer to who is in my chat. */
  chattersUnsaid = false;
  /** Nor to who has a name. */
  namesUnsaid = false;

  readonly room: Room = { slow: null, followers: null, subscribers: false, emotes: false, unique: false };
  shield = false;
  private readonly lines = new Map<string, Line>();
  /** What AutoMod holds, by its id. */
  readonly held = new Map<string, Line>();
  /** The words blocked on Twitch, by their ids. */
  readonly blocked = new Map<string, string>();
  /** Those a moderator added, and since when each is there. */
  private readonly blockedBy = new Map<string, { who: Person; at: number; until?: number }>();
  /** No more VIPs can be made. */
  vipsAreFull = false;
  /** Whose accounts Twitch has not, or not any more. */
  private readonly gone = new Set<string>();
  pinned: string | null = null;
  raiding = "";
  /** More are in my chat than anybody has named. */
  crowd = 0;
  private readonly people = new Map<string, Standing>();
  private serial = 0;

  constructor(private readonly world: World) {
    myBotIs(null);
    this.setAutomod(0);
    this.answers();
    // Marked by ShowSteward or on Twitch's own page, Twitch tells of it.
    world.rewards.onMarked = (all) =>
      all.forEach((one) => setImmediate(() => this.tells("channel.channel_points_custom_reward_redemption.update", this.redemption(one))));
  }

  // ------------------------------------------------------------ who I am, and what I allowed

  /** In the form every event about my channel has it. */
  get channel(): { broadcaster_user_id: string; broadcaster_user_login: string; broadcaster_user_name: string } {
    return { broadcaster_user_id: this.me.id, broadcaster_user_login: this.me.login, broadcaster_user_name: this.me.name };
  }
  private get scopes(): string[] {
    return scopesFor(EVERYTHING).filter((scope) => !this.notAllowed.has(scope));
  }
  private account(name: string): Person {
    return { ...personCalled(name), name, badges: ["broadcaster"] };
  }

  /** ShowSteward has just started for the first time. */
  async starts(client: Client): Promise<void> {
    if (this.isIn) await this.approve(client);
    this.wantedBefore = this.wants.length;
  }
  /** I ask for it where nothing has yet, and say yes on Twitch's website. */
  private async approve(client: Client, features: readonly TwitchFeature[] = EVERYTHING, switchAccount = false): Promise<void> {
    const waiting = (await client.request("twitch.getAuth", {})).broadcaster.signIn;
    const { userCode } = waiting ?? (await client.request("twitch.signIn", { slot: "broadcaster", features: [...features], switchAccount }));
    this.world.twitch.approve(userCode, { id: this.me.id, login: this.me.login, displayName: this.me.name, broadcasterType: this.type }, this.scopes);
    this.isIn = true;
    await this.world.time.sees(async () => {
      const { signIn, status, account } = (await client.request("twitch.getAuth", {})).broadcaster;
      expect({ signIn, status, as: account?.displayName }).toEqual({ signIn: null, status: "signed-in", as: this.me.name });
    });
    // It asked whether I had said yes, and I have: from here on it has nothing to ask.
    this.polls = 0;
    await this.listens();
  }
  /** Twitch has everything ShowSteward asks to be told of. */
  async listens(): Promise<void> {
    // The sign-in is in the password store too.
    if (!this.isIn || this.isSilent || this.world.events.offline || this.world.passwords.failWith) return;
    const has = (scope: string): boolean => !this.notAllowed.has(scope);
    const wanted = [
      "stream.online",
      "stream.offline",
      ...(has("user:read:chat") ? ["channel.chat.message", "channel.chat_settings.update"] : []),
      ...(has("moderator:read:followers") ? ["channel.follow"] : []),
      ...(has("channel:read:subscriptions") ? ["channel.subscribe"] : []),
      ...(has("channel:manage:redemptions") ? ["channel.channel_points_custom_reward_redemption.add"] : []),
    ];
    await this.world.time.sees(() =>
      expect(
        this.world.events
          .subscriptions()
          .filter(({ userId }) => userId === this.me.id)
          .map(({ type }) => type),
      ).toEqual(expect.arrayContaining(wanted)),
    );
    await this.world.time.settle();
  }

  /** Before the story: this is how it is when it begins. */
  async isSignedIn(name?: string): Promise<void> {
    if (this.world.isRunning) return (await this.signedInAs()) === (name ?? this.me.name) ? undefined : this.signIn(name ?? this.me.name);
    if (name !== undefined) this.me = this.account(name);
    this.isIn = true;
  }
  async isSignedOut(): Promise<void> {
    if (this.world.isRunning) return this.signOut();
    this.isIn = false;
  }
  async signIn(name: string): Promise<void> {
    const client = await this.world.client();
    const { id } = this.me;
    this.me = this.account(name);
    await this.approve(client, EVERYTHING, this.isIn && this.me.id !== id);
  }
  async signOut(): Promise<void> {
    await this.world.does((client) => client.request("twitch.signOut", { slot: "broadcaster" }));
    this.isIn = false;
  }
  /** ShowSteward hears of it from what it listens to, or else when it next asks for something. */
  async endsSignIn(slot: "broadcaster" | "bot" = "broadcaster"): Promise<void> {
    const { world, me } = this;
    const client = await world.client();
    if (slot === "bot") {
      const { account } = (await client.request("twitch.getAuth", {})).bot;
      if (!account) throw new Error("Nobody is signed in there");
      world.twitch.revokeUser(account.userId);
      // It is looked at each hour.
      await world.time.leap(3_600_000);
      return world.time.sees(async () => expect((await client.request("twitch.getAuth", {})).bot.status).toBe("needs-sign-in"));
    }
    world.twitch.revokeUser(me.id);
    for (const { type, userId } of world.events.subscriptions()) if (userId === me.id) world.events.revoke(type, "authorization_revoked");
    this.isIn = false;
    await world.time.sees(async () => expect((await client.request("twitch.getAuth", {})).broadcaster.status).toBe("needs-sign-in"), 1_000, 60_000);
  }
  /** My name there, or null when I'm not signed in. */
  async signedInAs(): Promise<string | null> {
    const { status, account } = (await (await this.world.client()).request("twitch.getAuth", {})).broadcaster;
    return status === "signed-in" ? account!.displayName : null;
  }
  async hasNotLet(permission: string): Promise<void> {
    for (const scope of scopesOf(permission)) this.notAllowed.add(scope);
    if (this.world.isRunning && this.isIn) await this.approve(await this.world.client());
  }
  async lets(permission: string): Promise<void> {
    for (const scope of scopesOf(permission)) this.notAllowed.delete(scope);
    const client = await this.world.client();
    await this.approve(client, featuresOf(permission));
    // It listens to this only now, and says so once it does.
    if (permission === "Twitch charity")
      await this.world.time.sees(async () => {
        const { services } = await client.request("donations.get", {});
        expect(services.find(({ provider }) => provider === "twitch-charity")?.status).toBe("on");
      });
    if (this.world.windows.isOpen()) await this.world.moment();
  }

  // ------------------------------------------------------------ away, silent, refusing

  /** What the Core has for the internet. */
  readonly pictures = new TwitchPictures();
  readonly http: HttpClient = { request: (req) => this.request(req) };
  private async request(req: HttpRequest): Promise<HttpResponse> {
    const url = new URL(req.url);
    const { world } = this;
    if (url.pathname === "/oauth2/device") {
      this.wants.push((new URLSearchParams(String(req.body)).get("scopes") ?? "").split(" "));
      this.had.push(this.isIn ? this.scopes : []);
    }
    if (String(req.body).includes("device_code=")) this.polls++;
    this.key = /^(?:Bearer|OAuth) (.+)$/.exec(req.headers?.authorization ?? "")?.[1] ?? this.key;
    if (this.how === "never answers" && !world.twitch.offline) return this.silence();
    if (this.silentOnStream && url.pathname === "/helix/streams") return this.silence();
    if (this.refusesAll.has(`${req.method} ${url.pathname}`)) return refuse(400, "Twitch would not do that.");
    const once = this.saysOnce.get(url.pathname);
    if (once && req.method === "GET") {
      // Whoever asks in the same moment hears the same.
      world.time.schedule(() => this.saysOnce.delete(url.pathname), 1_000);
      return once;
    }
    const changes = url.host === "api.twitch.tv" && req.method !== "GET" && !url.pathname.endsWith("/eventsub/subscriptions");
    if (!changes || world.twitch.offline) {
      const answer = await world.twitch.request(req);
      return this.how === "as usual" ? answer : this.silence();
    }
    const what = `${req.method} ${url.pathname}`;
    const sent = { request: what, rows: rowsOf(world, what, url.searchParams, req.body) };
    this.sent.push(sent);
    const next = this.next.get(what);
    this.next.delete(what);
    if (next === "doesn't answer") return this.silence();
    if (next === "refuses") return refuse(400, "Twitch would not do that.");
    const isMessage = what === "POST /helix/chat/messages";
    if (this.slow && (this.slow.all || what === "DELETE /helix/moderation/chat")) await this.slow.until;
    if (this.refusing && !isMessage) return refuse(this.refusing.status, this.refusing.message);
    const answer = (isMessage && this.botIsRefused(req)) || (await world.twitch.request(req));
    if (isMessage) this.posted(answer);
    // A reply to what has gone is never posted: it goes again by itself, as no reply. Nor is what my bot can't say: I say it.
    if (isMessage && (answer.status === 400 || (this.isFromBot(req) && !this.isPosted(answer)))) this.sent.splice(this.sent.indexOf(sent), 1);
    return this.how === "as usual" ? answer : this.silence();
  }

  // ------------------------------------------------------------ the account ShowSteward talks from by itself

  /** I connect it, saying yes on Twitch's website to what is asked, or to nothing. */
  async connectBot(name: string, allowed = true): Promise<void> {
    const client = await this.world.client();
    const bot = personCalled(name);
    this.bot = bot;
    myBotIs(bot);
    this.botCant = null;
    this.world.chat.allow(bot.id);
    const { userCode } = await client.request("twitch.signIn", { slot: "bot", features: [] });
    this.world.twitch.approve(userCode, { id: bot.id, login: bot.login, displayName: bot.name }, allowed ? undefined : []);
    await this.world.time.sees(async () => {
      const { signIn, status, account } = (await client.request("twitch.getAuth", {})).bot;
      expect({ signIn, status, as: account?.displayName }).toEqual({ signIn: null, status: "signed-in", as: bot.name });
    });
    await this.world.time.settle();
  }
  /** Whoever speaks of my bot account has one. */
  async hasBot(): Promise<Person> {
    if (!this.bot) await this.connectBot("my bot account");
    return this.myBot;
  }
  get myBot(): Person {
    if (!this.bot) throw new Error("I have no bot account in this story");
    return this.bot;
  }
  private botCant: { why: "too fast"; messages: number } | null = null;
  /** Why it can't chat: for so many messages, or until something is done about it. */
  async botCannotChat(why: string, messages = Infinity): Promise<void> {
    const bot = this.myBot;
    this.botCant = null;
    if (why === "its Twitch sign-in has ended") {
      this.world.twitch.revokeUser(bot.id);
      // ShowSteward asks Twitch every hour whether its sign-ins are still good.
      if (this.world.windows.isOpen()) await this.world.time.leap(3_600_000);
    } else if (why === "it was never allowed to send chat") await this.connectBot(bot.name, false);
    else if (why === "it sent too much too fast") this.botCant = { why: "too fast", messages };
    else {
      const code = DROPS.find((one) => describeDrop(one, "").words === why);
      if (!code) throw new Error(`Twitch has no "${why}" for not posting a message`);
      this.world.chat.drop(bot.id, code);
    }
    await this.world.time.settle();
  }
  private isFromBot(req: HttpRequest): boolean {
    return this.bot !== null && (JSON.parse(req.body ?? "{}") as { sender_id?: string }).sender_id === this.bot.id;
  }
  private isPosted(answer: HttpResponse): boolean {
    return (JSON.parse(answer.body || "{}") as { data?: { is_sent?: boolean }[] }).data?.[0]?.is_sent === true;
  }
  /** What a mode my chat is in keeps out, unless who says it is a moderator or a VIP. */
  private keptOutBy(who: Person): string | null {
    const { badges, follows } = this.of(who);
    if (badges.has("moderator") || badges.has("vip")) return null;
    const { room } = this;
    if (room.followers !== null && !follows) return "followers_only_mode";
    if (room.subscribers && !badges.has("subscriber")) return "subs_only_mode";
    if (room.emotes) return "emote_only_mode";
    const last = [...this.lines.values()].findLast((line) => line.who.id === who.id);
    return room.slow !== null && last && this.world.time.now() - last.at < room.slow * 1_000 ? "slow_mode" : null;
  }
  private botIsRefused(req: HttpRequest): HttpResponse | null {
    if (!this.isFromBot(req)) {
      // The one it couldn't say has been said by me instead: that was one.
      if (this.botCant && --this.botCant.messages <= 0) this.botCant = null;
      return null;
    }
    // Longer than ShowSteward waits with a message.
    const reset = String(Math.ceil(this.world.time.now() / 1_000) + 20);
    if (this.botCant) return { ...refuse(429, "Too Many Requests"), headers: { "ratelimit-remaining": "0", "ratelimit-reset": reset } };
    const mode = this.keptOutBy(this.myBot);
    return mode ? json(200, { data: [{ message_id: "", is_sent: false, drop_reason: { code: mode, message: mode } }] }) : null;
  }
  /** Deleting a message, or all it is asked to do, takes Twitch a while: until something has happened first. */
  private slow: { ends: () => void; until: Promise<void>; all: boolean } | null = null;
  isSlow(all: boolean): void {
    if (this.slow) return;
    let ends = (): void => undefined;
    const until = new Promise<void>((resolve) => (ends = resolve));
    this.slow = { ends, until, all };
  }
  async catchesUp(): Promise<void> {
    this.slow?.ends();
    this.slow = null;
    await this.world.time.settle();
  }
  /** What ShowSteward has asked me to allow, each time, by Twitch's own names. */
  readonly wants: string[][] = [];
  /** What I had allowed by then, each time. */
  private readonly had: string[][] = [];
  private wantedBefore = 0;
  /** Each time it has asked since what I did last. */
  get wantedSince(): { scopes: string[]; had: string[] }[] {
    return this.wants.slice(this.wantedBefore).map((scopes, i) => ({ scopes, had: this.had[this.wantedBefore + i]! }));
  }
  /** How often ShowSteward has asked whether I have said yes to a code, since what I did last. */
  polls = 0;
  /** What ShowSteward shows Twitch to be let in, the last time it did. */
  private key = "";

  /** On Twitch's website, with the code ShowSteward gave me: "Authorise" lets it do what it asked for, as me or as somebody else. */
  async answersTheCode(button: string, as?: string): Promise<void> {
    const client = await this.world.client();
    const auth = await client.request("twitch.getAuth", {});
    const { slot, signIn } = [auth.broadcaster, auth.bot].find((one) => one.signIn) ?? {};
    if (!slot || !signIn) throw new Error("ShowSteward has given me no code");
    const who = as === undefined ? this.me : this.account(as);
    if (button === "Cancel") this.world.twitch.deny(signIn.userCode);
    else if (button === "Authorise")
      this.world.twitch.approve(signIn.userCode, { id: who.id, login: who.login, displayName: who.name, broadcasterType: this.type });
    else throw new Error(`There, I press "Authorise" or "Cancel", and never "${button}"`);
    // It asks Twitch every few seconds whether I have.
    await this.world.time.sees(async () => expect((await client.request("twitch.getAuth", {}))[slot].signIn).toBeNull(), 1_000, 10_000);
    const { status, account, granted } = (await client.request("twitch.getAuth", {})).broadcaster;
    this.isIn = status === "signed-in";
    if (slot === "bot" || button === "Cancel" || account?.displayName !== who.name) return;
    this.me = who;
    const allowed = scopesFor(granted);
    this.notAllowed.clear();
    for (const scope of scopesFor(EVERYTHING)) if (!allowed.includes(scope)) this.notAllowed.add(scope);
    await this.listens();
  }
  /** Its key has run out, and Twitch is slow to give it a new one. */
  async isRenewing(): Promise<void> {
    const { world } = this;
    const client = await world.client();
    await world.time.settle();
    world.twitch.refreshGate = new Promise((done) => world.time.schedule(done, 5_000));
    world.twitch.killAccess(this.key);
    const before = world.twitch.count("/oauth2/token", "refresh_token");
    void client.request("streamInfo.get", {}).catch(() => undefined);
    void client.request("chat.getChatters", {}).catch(() => undefined);
    await world.time.sees(() => expect(world.twitch.count("/oauth2/token", "refresh_token")).toBeGreaterThan(before), 100, 2_000);
  }
  /** I have been signed in since then. */
  signedInOn(at: number): Promise<void> {
    return this.world.keepInstead("twitch", (kept) => {
      const { broadcaster, bot } = kept.accounts as Record<"broadcaster" | "bot", object | null>;
      return { ...kept, accounts: { broadcaster: { ...broadcaster, signedInAt: at }, bot } };
    });
  }
  /** I ask for this one, from its row on the Twitch page. */
  asksFor(permission: string): Promise<void> {
    return this.world.does((client) => client.request("twitch.signIn", { slot: "broadcaster", features: featuresOf(permission) }));
  }
  /** What it asked for the last time that I hadn't allowed by then. */
  newlyAsked(): string[] {
    return (this.wants.at(-1) ?? []).filter((scope) => !this.scopes.includes(scope)).sort();
  }
  /** I said yes to all of it when this one was still a part of another: ShowSteward never asked for it by its own name. */
  async allowedAllBefore(permission: string): Promise<void> {
    const client = await this.world.client();
    await this.signOut();
    const own = featuresOf(permission);
    await this.approve(
      client,
      EVERYTHING.filter((feature) => !own.includes(feature)),
    );
  }
  /** The rows of the Twitch page that say Granted. */
  async granted(): Promise<string[]> {
    const { broadcaster } = await (await this.world.client()).request("twitch.getAuth", {});
    return permissionRows(broadcaster).flatMap(({ title, status }) => (status === "granted" ? [title] : []));
  }
  /** What Twitch makes of the next request like this ("POST /helix/chat/messages"), and of no other. */
  takesNext(request: string, how: "refuses" | "doesn't answer"): void {
    this.next.set(request, how);
  }
  private readonly next = new Map<string, "refuses" | "doesn't answer">();
  /** My goals there, as Twitch lists and tells of them. */
  readonly goals: {
    id: string;
    broadcaster_id: string;
    type: string;
    description: string;
    current_amount: number;
    target_amount: number;
    created_at: string;
  }[] = [];
  /** What it answers the next time it is asked for one of these ("/helix/streams"), and is wrong about or won't say. */
  readonly saysOnce = new Map<string, HttpResponse>();
  /** Requests it refuses from now on, however often. */
  readonly refusesAll = new Set<string>();
  private silentOnStream = false;
  /** ShowSteward starts, and Twitch doesn't say whether my stream is on. All the rest it answers. */
  async leavesOpenWhetherLive(): Promise<void> {
    this.silentOnStream = true;
    if (!this.world.isRunning) return;
    await this.world.closeShowSteward();
    await this.world.startShowSteward();
  }
  private silence(): Promise<never> {
    const limit = AbortSignal.timeout(GIVEN_UP_MS);
    return new Promise((_, reject) => limit.addEventListener("abort", () => reject(limit.reason as Error)));
  }
  async isAway(): Promise<void> {
    // Before ShowSteward starts, if I have closed it.
    if (this.world.isRunning || !this.world.wasClosed) await this.world.core();
    this.world.twitch.offline = true;
    this.world.events.offline = true;
    this.world.events.drop();
    await this.world.time.settle();
  }
  async answersNever(does: boolean): Promise<void> {
    await this.world.core();
    this.how = does ? "does it and never answers" : "never answers";
  }
  async refuses(why: string): Promise<void> {
    await this.world.core();
    const code = DROPS.find((one) => one === why || describeDrop(one, "").words === why);
    this.world.chat.drop(this.me.id, code ?? "refused", why);
    // One that is about a message is about nothing else.
    this.refusing = code ? null : (refusals.get(why) ?? { status: 400, message: why });
    await this.catchesUp();
  }
  /** Whatever is asked of it now is waited for until ShowSteward gives up. */
  get isSilent(): boolean {
    return this.how !== "as usual";
  }
  async answersAgain(): Promise<void> {
    const { world } = this;
    await this.catchesUp();
    this.how = "as usual";
    this.refusing = null;
    world.chat.allow(this.me.id);
    world.twitch.offline = false;
    world.events.offline = false;
    // It tries again by itself, a while later each time.
    await this.listens();
  }

  // ------------------------------------------------------------ what it was sent

  /** I begin to do something. */
  marks(): void {
    this.marked = this.sent.length;
    this.wantedBefore = this.wants.length;
    this.polls = 0;
    this.saidBefore = this.world.chat.posted.length;
    this.isAsItIs();
  }
  /** "Nothing changes on Twitch" is from here on. */
  isAsItIs(): void {
    this.before = this.asItIs();
  }
  private before: Record<string, string> = {};
  /** All of it that ShowSteward could change. */
  private asItIs(): Record<string, string> {
    const people = [...this.people].map(([id, { badges, outUntil }]): [string, string] => [
      `what ${this.nameOf(id)} may do`,
      `${[...badges].sort().join(", ")} ${outUntil}`,
    ]);
    const what = {
      "what is in chat": [...this.lines.keys()].join(),
      "what AutoMod holds": [...this.held.keys()].join(),
      "the blocked words": [...this.blocked.values()].join(),
      "the pinned message": this.pinned ?? "",
      AutoMod: this.automodSays,
    };
    return { ...Object.fromEntries(MODES.map((name): [string, string] => [name, this.mode(name)])), ...Object.fromEntries(people), ...what };
  }
  /** What there is on my channel that isn't as it was then. */
  get changedSince(): string[] {
    const now = this.asItIs();
    // Somebody who has done nothing yet is there with nothing.
    return Object.keys(now).filter((what) => what in this.before && now[what] !== this.before[what]);
  }
  private saidBefore = 0;
  get sentSince(): Sent[] {
    return this.sent.slice(this.marked);
  }
  /** The ids of what I typed in ShowSteward's chat box myself. */
  readonly typed = new Set<string>();
  /** What ShowSteward has said in chat by itself since then, or since the story began. */
  said(since: "then" | "the beginning"): string[] {
    return this.saidFrom(since === "then" ? this.saidBefore : 0);
  }
  saidFrom(first: number): string[] {
    return this.world.chat.posted.slice(first).flatMap(({ messageId, text }) => (this.typed.has(messageId) ? [] : [text]));
  }

  // ------------------------------------------------------------ shoutouts

  /** Every one Twitch has let go, mine by hand as well: it lets one go every 2 minutes, and one an hour to the same channel. */
  readonly shoutouts: Shoutout[] = [];
  private shoutoutEvent(who: Person, at: number): Record<string, unknown> {
    const iso = (ms: number): string => new Date(ms).toISOString();
    return {
      ...this.person(this.me, "moderator_"),
      to_broadcaster_user_id: who.id,
      to_broadcaster_user_login: who.login,
      to_broadcaster_user_name: who.name,
      started_at: iso(at),
      viewer_count: 42,
      cooldown_ends_at: iso(at + 2 * 60_000),
      target_cooldown_ends_at: iso(at + 60 * 60_000),
    };
  }
  /** By me, on Twitch itself, so long ago. */
  async shoutedOut(who: Person, ago: number): Promise<void> {
    const at = this.world.time.now() - ago;
    this.shoutouts.push({ who, at, byShowSteward: false });
    await this.world.happens("channel.shoutout.create", this.shoutoutEvent(who, at));
  }

  // ------------------------------------------------------------ people

  /** The category of somebody else's channel, where a scenario says it: "" for none. */
  readonly playing = new Map<string, string>();
  nameOf(id: string): string {
    if (id === this.bot?.id) return this.bot.name;
    return id === this.me.id ? this.me.name : (everybody().find((one) => one.id === id)?.name ?? id);
  }
  line(id: string): Line | undefined {
    return this.lines.get(id) ?? this.held.get(id);
  }
  /** Every line there has been in my chat, gone since or not. */
  readonly spoken: Line[] = [];
  /** Somebody's line with these words, the last if there are more. */
  lineSaying(text: string): Line {
    const line = [...this.lines.values()].findLast((one) => one.text === text);
    if (!line) throw new Error(`Nobody said "${text}" in my chat, or it has gone`);
    return line;
  }
  /** The last thing they said, and whether it is still there. */
  lastLineOf(who: Person): Line & { there: boolean } {
    const line = this.spoken.filter((one) => one.who.id === who.id).at(-1);
    if (!line) throw new Error(`${who.name} has said nothing in my chat`);
    return { ...line, there: this.lines.has(line.id) };
  }
  of(who: Person): Standing {
    // My own accounts are whichever this story signed in with.
    if (who === BOT && this.bot) return this.standingOf(this.bot);
    return this.standingOf(who === ME ? this.me : who);
  }
  private standingOf(who: Person): Standing {
    let it = this.people.get(who.id);
    if (!it)
      this.people.set(
        who.id,
        (it = { badges: new Set(this.world.mods.isMadeLater(who) ? [] : who.badges), follows: false, here: false, outUntil: 0, outForMs: 0 }),
      );
    return it;
  }
  isBanned(who: Person): boolean {
    return this.of(who).outUntil === Infinity;
  }
  /** What they are timed out for now, in ms: 0 when they can chat. */
  outFor(who: Person): number {
    const { outUntil, outForMs } = this.of(who);
    return outUntil > this.world.time.now() ? outForMs : 0;
  }
  private person(who: Pick<Person, "id" | "login" | "name">, prefix = ""): Record<string, string> {
    return { [`${prefix}user_id`]: who.id, [`${prefix}user_login`]: who.login, [`${prefix}user_name`]: who.name };
  }
  /** Somebody's redemption, as Twitch tells of it. */
  redemption({ id, user, input, status, redeemedAt, rewardId }: FakeRedemption): Record<string, unknown> {
    const { title, cost, prompt } = this.world.rewards.rewards.get(rewardId)!;
    return {
      ...{ id, ...this.person({ ...user, name: user.displayName }), user_input: input, status: status.toLowerCase(), redeemed_at: redeemedAt },
      reward: { id: rewardId, title, cost, prompt },
    };
  }
  /** Tells ShowSteward, if it has asked to be told of this. */
  private tells(type: string, event: Record<string, unknown>): void {
    if (this.world.events.subscriptions().some((one) => one.type === type)) this.world.events.notify(type, { ...this.channel, ...event });
  }
  private badges(who: Person): { set_id: string; id: string; info: string }[] {
    const badges = who.id === this.me.id ? ["broadcaster"] : [...this.of(who).badges];
    return badges.map((set_id) => ({ set_id, id: "1", info: set_id === "subscriber" ? "3" : "" }));
  }

  /** A line in my chat, as Twitch tells of it. `from`: whose chat it was said in, when we share ours. */
  private message(line: Line, { from, replyTo, pointed }: { from?: Person; replyTo?: Line; pointed?: boolean } = {}): Record<string, unknown> {
    const { who, text, id } = line;
    return {
      ...this.person(who, "chatter_"),
      message_id: id,
      message: { text, fragments: fragments(text) },
      color: this.of(who).colour ?? "",
      badges: this.badges(who),
      message_type: pointed ? "channel_points_highlighted" : "text",
      cheer: /\bCheer\d+\b/.test(text) ? { bits: text.split(/\b/).reduce((sum, part) => sum + bitsIn(part), 0) } : null,
      reply: replyTo
        ? { parent_message_id: replyTo.id, parent_message_body: replyTo.text, ...this.person(replyTo.who, "parent_"), thread_message_id: replyTo.id }
        : null,
      channel_points_custom_reward_id: null,
      ...(from ? { ...this.person(from, "source_broadcaster_"), source_message_id: `there-${id}`, source_badges: this.badges(who) } : {}),
    };
  }
  /** My own accounts are whichever this story signed in with. */
  private async isWho(who: Person): Promise<Person> {
    if (who === BOT) return this.hasBot();
    return who === ME ? this.me : who;
  }
  /** Somebody says this in my chat, or in the chat of a channel I share mine with. `pointed`: highlighted with channel points. */
  async says(said: Person, text: string, from?: Person, pointed = false): Promise<void> {
    await this.world.core();
    const line = this.spokenBy(await this.isWho(said), text, from);
    // What has a word I have blocked is held for me, and never gets into chat. A moderator may say anything.
    const word = [...this.blocked].find(([, blocked]) => new RegExp(`\\b${blocked}\\b`, "i").test(text));
    if (word && !from && line.who !== this.me && !this.of(line.who).badges.has("moderator"))
      return this.holds(line.who, text, { reason: "blocked_term", automod: null, blocked_term: { terms_found: [this.foundIn(text, ...word)] } });
    this.world.events.notify("channel.chat.message", { ...this.channel, ...this.message(line, { from, pointed }) });
    await this.world.time.settle();
  }
  private foundIn(text: string, term_id: string, term: string): Record<string, unknown> {
    const { id, login, name } = this.me;
    const start_pos = text.toLowerCase().indexOf(term.toLowerCase());
    const owner = { owner_broadcaster_user_id: id, owner_broadcaster_user_login: login, owner_broadcaster_user_name: name };
    return { term_id, ...owner, boundary: { start_pos, end_pos: start_pos + term.length - 1 } };
  }
  /** While time passes. ShowSteward may be closed, and hears nothing of it then. */
  isSaying(who: Person, text: string): void {
    this.tells("channel.chat.message", this.message(this.spokenBy(who, text), {}));
  }
  private spokenBy(who: Person, text: string, from?: Person): Line {
    const line: Line = { id: `line-${++this.serial}`, who, text: asSaid(text), at: this.world.time.now() };
    if (!from) {
      this.spoken.push(line);
      this.lines.set(line.id, line);
      this.world.chat.said.add(line.id);
      this.of(who).here = true;
    }
    return line;
  }
  /** What ShowSteward posted comes back to it like anybody's line. */
  private posted(answer: HttpResponse): void {
    const id = (JSON.parse(answer.body || "{}") as { data?: { message_id?: string }[] }).data?.[0]?.message_id;
    const message = this.world.chat.posted.find((one) => one.messageId === id);
    if (!message) return;
    const who = message.senderId === this.bot?.id ? this.bot : this.me;
    const line: Line = { id: message.messageId, who, text: message.text, at: message.at };
    this.lines.set(line.id, line);
    setImmediate(() => this.tells("channel.chat.message", this.message(line, { replyTo: this.line(message.replyTo ?? "") })));
  }
  /** Said just before something else that Twitch has told of already, and gone from chat with that. */
  async isHeardLate(who: Person, text: string, from?: Person): Promise<void> {
    const line: Line = { id: `line-${++this.serial}`, who, text: asSaid(text), at: this.world.time.now() };
    if (!from) this.spoken.push(line);
    this.world.events.notify("channel.chat.message", { ...this.channel, ...this.message(line, { from }) });
    await this.world.time.settle();
  }
  /** It leaves chat, and with it what is pinned of it. */
  private goes(id: string): boolean {
    if (this.pinned === id) this.pinned = null;
    // Nobody can reply to it any more either.
    this.world.chat.said.delete(id);
    return this.lines.delete(id);
  }
  /** Somebody takes it out on Twitch itself. */
  async isDeleted(line: Line): Promise<void> {
    this.goes(line.id);
    this.tells("channel.chat.message_delete", { ...this.person(line.who, "target_"), message_id: line.id });
    await this.world.time.settle();
  }
  /** Everything anybody said goes. */
  clears(): void {
    for (const id of [...this.lines.keys()]) this.goes(id);
    this.tells("channel.chat.clear", {});
  }
  /** Timed out for so many seconds, or banned: what they said goes with them. */
  outs(who: Person, seconds: number | null, by: Person, reason = ""): { ends_at: string | null; at: string } {
    const now = this.world.time.now();
    const iso = (at: number): string => new Date(at).toISOString();
    const standing = this.of(who);
    standing.outForMs = seconds === null ? Infinity : seconds * 1_000;
    standing.outUntil = now + standing.outForMs;
    for (const line of [...this.lines.values()]) if (line.who.id === who.id) this.goes(line.id);
    const ends_at = seconds === null ? null : iso(standing.outUntil);
    this.tells("channel.chat.clear_user_messages", this.person(who, "target_"));
    this.tells("channel.ban", {
      ...this.person(who),
      ...this.person(by, "moderator_"),
      reason,
      banned_at: iso(now),
      ends_at,
      is_permanent: ends_at === null,
    });
    return { ends_at, at: iso(now) };
  }
  /** A name they have chosen since: ShowSteward hears it with everything they do. Theirs again when the story ends. */
  isCalled(who: Person, name: string): void {
    const { name: usual, login } = who;
    // One that can't be an address of their own is only how their name is shown.
    Object.assign(who, { name, ...(/^\w+$/.test(name) ? { login: name.toLowerCase() } : {}) });
    this.world.after(() => Object.assign(who, { name: usual, login }));
  }
  async isMadeModerator(who: Person): Promise<void> {
    this.of(who).badges.add("moderator");
    this.tells("channel.moderator.add", this.person(who));
    await this.world.time.settle();
  }
  hasNoAccount(name: string): void {
    this.gone.add(personCalled(name).id);
  }
  /** So many more words, and no other: ShowSteward is closed in the middle of them. */
  blocksOnly: number | null = null;
  /** A word is blocked there, by me or by a moderator. */
  blocks(text: string, by: Person = this.me, at = this.world.time.now(), until?: number): [string, string] {
    const made: [string, string] = [`term-${++this.serial}`, asSaid(text)];
    this.blocked.set(...made);
    this.blockedBy.set(made[0], { who: by, at, ...(until === undefined ? {} : { until }) });
    return made;
  }
  /** AutoMod holds what they said back, for me or a moderator to look at. */
  async holds(
    who: Person,
    text: string,
    reason: Record<string, unknown> = { reason: "automod", automod: { category: "bullying", level: 2, boundaries: [] }, blocked_term: null },
  ): Promise<void> {
    await this.world.core();
    const line: Line = { id: `held-${++this.serial}`, who, text: asSaid(text), at: this.world.time.now() };
    this.held.set(line.id, line);
    this.world.events.notify("automod.message.hold", { ...this.channel, ...this.heldEvent(line), ...reason });
    await this.world.time.settle();
  }
  /** I, or a moderator, let it into chat or keep it out. */
  answersHeld(line: Line, allowed: boolean, by: Person): void {
    this.held.delete(line.id);
    this.tells("automod.message.update", { ...this.heldEvent(line), ...this.person(by, "moderator_"), status: allowed ? "Approved" : "Denied" });
    if (!allowed) return;
    this.spoken.push(line);
    this.lines.set(line.id, line);
    this.world.chat.said.add(line.id);
    this.tells("channel.chat.message", this.message(line));
  }
  /** Nobody answered in time: Twitch lets go of whatever is held, and forgets it. ShowSteward isn't told in this story. */
  letsHeldGo(): void {
    if (this.held.size === 0) throw new Error("AutoMod holds nothing");
    this.held.clear();
  }
  private heldEvent({ id, who, text, at }: Line): Record<string, unknown> {
    return { ...this.person(who), message_id: id, message: { text, fragments: fragments(text) }, held_at: new Date(at).toISOString() };
  }

  // ------------------------------------------------------------ what is on in my chat

  /** "on", "off" or "10 minutes", by any of the names it goes by. */
  mode(name: string): string {
    const { room } = this;
    const onOff = (on: boolean): string => (on ? "on" : "off");
    if (/^shield/i.test(name)) return onOff(this.shield);
    if (/^slow/i.test(name)) return room.slow === null ? "off" : lasting(room.slow);
    if (/^follow/i.test(name)) return room.followers === null ? "off" : lasting(room.followers * 60);
    if (/^sub/i.test(name)) return onOff(room.subscribers);
    if (/^emote/i.test(name)) return onOff(room.emotes);
    if (/^unique/i.test(name)) return onOff(room.unique);
    throw new Error(`My chat has no "${name}"`);
  }
  /** Set on Twitch, by me there or by a moderator. */
  async setMode(name: string, to: string, by: Person = this.me): Promise<void> {
    const on = to !== "off";
    const [count = 0, unit = ""] = to.split(" ").map((part, i) => (i === 0 ? Number(part) : part)) as [number, string];
    const seconds = Number.isNaN(count)
      ? null
      : count * (unit.startsWith("hour") ? 3_600 : unit.startsWith("minute") ? 60 : unit.startsWith("day") ? 86_400 : 1);
    if (/^shield/i.test(name)) this.turnShield(on, by);
    else {
      const { room } = this;
      if (/^slow/i.test(name)) room.slow = on ? (seconds ?? room.slow ?? 30) : null;
      else if (/^follow/i.test(name)) room.followers = on ? (seconds === null ? 10 : seconds / 60) : null;
      else if (/^sub/i.test(name)) room.subscribers = on;
      else if (/^emote/i.test(name)) room.emotes = on;
      else if (/^unique/i.test(name)) room.unique = on;
      else throw new Error(`My chat has no "${name}"`);
      if (this.world.isRunning) this.tells("channel.chat_settings.update", this.settings());
    }
    if (this.world.isRunning) await this.world.time.settle();
  }
  private settings(): Record<string, unknown> {
    const { slow, followers, subscribers, emotes, unique } = this.room;
    return {
      slow_mode: slow !== null,
      slow_mode_wait_time: slow,
      slow_mode_wait_time_seconds: slow,
      follower_mode: followers !== null,
      follower_mode_duration: followers,
      follower_mode_duration_minutes: followers,
      subscriber_mode: subscribers,
      emote_mode: emotes,
      unique_chat_mode: unique,
    };
  }
  // ------------------------------------------------------------ chat I share with other channels

  /** The others in it, whoever's it is; none when my chat is just mine. */
  private sharing: Person[] = [];
  private host: Person | null = null;
  /** The chat I share is with these from now on; with nobody, it ends. `host`: whose shared chat I joined. */
  async shares(others: Person[], host: Person | null = this.host): Promise<void> {
    const what = others.length === 0 ? "end" : this.sharing.length === 0 ? "begin" : "update";
    this.sharing = others;
    this.host = what === "end" ? null : host;
    if (this.world.isRunning) {
      this.tells(`channel.shared_chat.${what}`, {
        session_id: "the-session",
        ...this.person(host ?? this.me, "host_broadcaster_"),
        ...(what === "end" ? {} : { participants: [this.me, ...others].map((who) => this.person(who, "broadcaster_")) }),
      });
      await this.world.time.settle();
    }
  }
  get sharedWith(): readonly Person[] {
    return this.sharing;
  }
  private session(): Record<string, unknown>[] {
    if (this.sharing.length === 0) return [];
    const participants = [this.me, ...this.sharing].map(({ id }) => ({ broadcaster_id: id }));
    return [{ session_id: "the-session", host_broadcaster_id: (this.host ?? this.me).id, participants, created_at: "", updated_at: "" }];
  }

  private shieldBy: { who: Person; at: number } | null = null;
  private turnShield(on: boolean, by: Person): void {
    if (this.shield === on) return;
    this.shield = on;
    const at = this.world.time.now();
    if (on) this.shieldBy = { who: by, at };
    if (this.world.isRunning)
      this.tells(`channel.shield_mode.${on ? "begin" : "end"}`, {
        ...this.person(by, "moderator_"),
        [on ? "started_at" : "ended_at"]: new Date(at).toISOString(),
      });
  }
  private shieldRow(): Record<string, unknown> {
    const by = this.shieldBy;
    return {
      is_active: this.shield,
      moderator_id: by?.who.id ?? "",
      moderator_login: by?.who.login ?? "",
      moderator_name: by?.who.name ?? "",
      last_activated_at: by ? new Date(by.at).toISOString() : "",
    };
  }

  // ------------------------------------------------------------ how Twitch answers (https://dev.twitch.tv/docs/api/reference)

  /** Whose sign-in it is asked with: mine, or a moderator's own on the mod view's page. */
  private asks({ user }: FakeTokenOwner): Person {
    return (user.id === this.me.id ? null : everybody().find(({ id }) => id === user.id)) ?? this.me;
  }
  private answers(): void {
    const { twitch, stats, time } = this.world;
    const iso = (at = time.now()): string => new Date(at).toISOString();
    const all = (): Person[] => everybody().filter(({ id }) => !this.gone.has(id));
    const known = (id: string | null): Person | undefined => (id === this.me.id ? this.me : all().find((one) => one.id === id));
    const row = (who: Person): Record<string, string> => this.person(who);
    /** With this permission, and for my own channel. */
    const route = (
      key: string,
      scopes: string[],
      handler: (query: URLSearchParams, body: Record<string, unknown>, owner: FakeTokenOwner) => HttpResponse,
    ): void =>
      twitch.route(key, (req, url, owner) => {
        if (scopes.length > 0 && !scopes.some((scope) => owner.scopes.includes(scope))) return refuse(401, `Missing scope: ${scopes.join(" or ")}`);
        return handler(url.searchParams, req.body ? (JSON.parse(req.body) as Record<string, unknown>) : {}, owner);
      });
    const page = <T>(all: T[], query: URLSearchParams): { data: T[]; pagination: { cursor?: string } } => {
      const [first, from] = [Number(query.get("first") ?? 20), Number(query.get("after") ?? 0)];
      return { data: all.slice(from, from + first), pagination: from + first < all.length ? { cursor: String(from + first) } : {} };
    };
    const standings = (): [Person, Standing][] => everybody().map((who) => [who, this.standingOf(who)]);

    route("GET /helix/users", [], (query) => {
      if (this.namesUnsaid) return refuse(503, "Service Unavailable");
      const people = [this.me, ...all().filter(({ id }) => id !== this.me.id)];
      const asked = people.filter(({ id, login }) => query.getAll("id").includes(id) || query.getAll("login").includes(login));
      return json(200, {
        data: asked.map(({ id, login, name }) => ({
          id,
          login,
          display_name: name,
          broadcaster_type: id === this.me.id ? this.type : "",
          created_at: iso(this.of({ id, login, name, badges: [] }).joinedAt ?? Date.parse("2020-03-14T12:00:00Z")),
          profile_image_url: `https://static-cdn.jtvnw.net/jtv_user_pictures/${login}.png`,
        })),
      });
    });
    route("GET /helix/channels", [], (query) =>
      json(200, {
        data: query.getAll("broadcaster_id").flatMap((id) => {
          const who = known(id);
          const category = this.playing.get(id) ?? stats.state.category;
          return who
            ? [
                {
                  broadcaster_id: id,
                  broadcaster_login: who.login,
                  broadcaster_name: who.name,
                  // Mine is as I set it last.
                  title: id === this.me.id ? stats.state.title : "Cosy survival",
                  game_id: stats.categoryId(category),
                  game_name: category,
                },
              ]
            : [];
        }),
      }),
    );
    route("GET /helix/channels/followers", [], (query, _, owner) => {
      const id = query.get("user_id");
      if (!owner.scopes.includes("moderator:read:followers")) return json(200, { total: stats.state.followers, data: [], pagination: {} });
      if (id !== null && this.unsaid.has(id)) return refuse(503, "Service Unavailable");
      const all = standings().filter(([who, { follows }]) => follows && (id === null || who.id === id));
      return json(200, {
        total: stats.state.followers,
        ...page(
          all.map(([who, { followedAt }]) => ({ ...row(who), followed_at: iso(followedAt ?? Date.parse("2025-06-01T18:00:00Z")) })),
          query,
        ),
      });
    });
    route("GET /helix/subscriptions", ["channel:read:subscriptions"], (query) => {
      const ids = query.getAll("user_id");
      const all = standings().filter(([who, { badges }]) => badges.has("subscriber") && (ids.length === 0 || ids.includes(who.id)));
      return json(200, {
        ...page(
          all.map(([who, { tier = 1 }]) => ({ ...row(who), tier: String(tier * 1_000), is_gift: false })),
          query,
        ),
        ...stats.state.subs,
      });
    });

    const chat = ["moderator:manage:chat_settings"];
    route("GET /helix/chat/settings", [], () => json(200, { data: [{ broadcaster_id: this.me.id, ...this.settings() }] }));
    route("PATCH /helix/chat/settings", chat, (_, body) => {
      const { room } = this;
      if (body.slow_mode !== undefined) room.slow = body.slow_mode ? Number(body.slow_mode_wait_time ?? 30) : null;
      if (body.follower_mode !== undefined) room.followers = body.follower_mode ? Number(body.follower_mode_duration ?? 0) : null;
      if (body.subscriber_mode !== undefined) room.subscribers = body.subscriber_mode === true;
      if (body.emote_mode !== undefined) room.emotes = body.emote_mode === true;
      if (body.unique_chat_mode !== undefined) room.unique = body.unique_chat_mode === true;
      this.tells("channel.chat_settings.update", this.settings());
      return json(200, { data: [{ broadcaster_id: this.me.id, ...this.settings() }] });
    });
    route("GET /helix/chat/chatters", ["moderator:read:chatters"], (query) => {
      if (this.chattersUnsaid) return refuse(503, "Service Unavailable");
      const here = [
        this.me,
        ...standings().flatMap(([who, standing]) => (standing.here && who.id !== this.me.id ? [who] : [])),
        ...Array.from({ length: this.crowd }, (_, i) => ({ id: String(500_001 + i), login: `viewer${i + 1}`, name: `viewer${i + 1}`, badges: [] })),
      ];
      return json(200, { total: here.length, ...page(here.map(row), query) });
    });
    route("POST /helix/clips", ["clips:edit"], () => {
      if (!stats.state.stream) return refuse(404, "Clipping is not possible for an offline channel.");
      const id = this.clipAtWork ?? `CosyCreeperFalls${this.clips.length + 1}`;
      this.clips.push(id);
      return json(202, { data: [{ id, edit_url: `https://clips.twitch.tv/${id}/edit` }] });
    });
    // By its id: the ones a channel is known for are in none of its stories yet.
    route("GET /helix/clips", [], (query) =>
      json(200, { data: this.clips.filter((id) => id === query.get("id") && id !== this.clipAtWork).map((id) => ({ id })), pagination: {} }),
    );
    route("POST /helix/chat/announcements", ["moderator:manage:announcements"], () => json(204));
    route("POST /helix/chat/shoutouts", ["moderator:manage:shoutouts"], (query, _, owner) => {
      if (!stats.state.stream) return refuse(400, "The broadcaster is not streaming live or does not have one or more viewers.");
      const to = known(query.get("to_broadcaster_id"));
      if (!to) return refuse(400, "The ID in to_broadcaster_id was not found.");
      const since = (minutes: number): Shoutout[] => this.shoutouts.filter(({ at }) => time.now() - at < minutes * 60_000);
      if (since(60).some(({ who }) => who.id === to.id)) return refuse(429, "The same broadcaster may be shouted out only once an hour.");
      if (since(2).length > 0) return refuse(429, "The broadcaster may send a Shoutout only once every 2 minutes.");
      this.shoutouts.push({ who: to, at: time.now(), byShowSteward: this.asks(owner) === this.me });
      this.tells("channel.shoutout.create", this.shoutoutEvent(to, time.now()));
      return json(204);
    });
    route("PUT /helix/chat/pins", ["moderator:manage:chat_messages"], (query) => {
      if (!this.lines.has(query.get("message_id") ?? "")) return refuse(404, "The message was not found.");
      if (this.pinned !== null) return refuse(409, "There is already a pinned message.");
      this.pinned = query.get("message_id");
      return json(204);
    });
    route("DELETE /helix/chat/pins", ["moderator:manage:chat_messages"], () => {
      if (this.pinned === null) return refuse(404, "There is no pinned message.");
      this.pinned = null;
      return json(204);
    });
    route("GET /helix/shared_chat/session", [], () => json(200, { data: this.session() }));
    // Nothing there until a scenario, or a part's own stand-in, puts something there.
    const nothing = (path: string, ...scopes: string[]): void => route(`GET /helix/${path}`, scopes, () => json(200, { data: [], pagination: {} }));
    nothing("videos");
    route("GET /helix/chat/badges", [], () => json(200, { data: BADGES.mine }));
    route("GET /helix/chat/badges/global", [], () => json(200, { data: BADGES.global }));
    route("GET /helix/bits/cheermotes", [], () => json(200, { data: CHEERMOTES }));
    route("GET /helix/goals", ["channel:read:goals"], (query) =>
      json(200, { data: this.goals.filter(({ broadcaster_id }) => broadcaster_id === query.get("broadcaster_id")), pagination: {} }),
    );
    nothing("charity/campaigns", "channel:read:charity");
    route("GET /helix/moderation/channels", ["user:read:moderated_channels"], (query, _, owner) => {
      const theirs = this.world.mods.alsoMods.get(owner.user.id) ?? [];
      const rows = theirs.map(({ id, login, name }) => ({ broadcaster_id: id, broadcaster_login: login, broadcaster_name: name }));
      return json(200, page(rows, query));
    });

    route("DELETE /helix/moderation/chat", ["moderator:manage:chat_messages"], (query) => {
      const id = query.get("message_id");
      if (id === null) {
        this.clears();
        return json(204);
      }
      const line = this.lines.get(id);
      if (!line || time.now() - line.at > 6 * 3_600_000) return refuse(404, "The message was not found.");
      if (line.who.id === this.me.id) return refuse(400, "You may not delete the broadcaster's messages.");
      if (this.of(line.who).badges.has("moderator")) return refuse(400, "You may not delete another moderator's messages.");
      this.goes(id);
      this.tells("channel.chat.message_delete", { ...this.person(line.who, "target_"), message_id: id });
      return json(204);
    });
    const bans = ["moderator:manage:banned_users"];
    route("POST /helix/moderation/bans", bans, (_, body, owner) => {
      const { user_id, duration, reason = "" } = body.data as { user_id: string; duration?: number; reason?: string };
      const who = known(user_id);
      if (!who) return refuse(400, "The user specified in the user_id field was not found.");
      const standing = this.of(who);
      if (who.id === this.me.id) return refuse(400, "The user specified in the user_id field may not be banned.");
      if (standing.outUntil === Infinity) return refuse(400, "The user specified in the user_id field is already banned.");
      const { ends_at, at } = this.outs(who, duration ?? null, this.asks(owner), reason);
      return json(200, { data: [{ broadcaster_id: this.me.id, moderator_id: this.me.id, user_id, created_at: at, end_time: ends_at }] });
    });
    route("DELETE /helix/moderation/bans", bans, (query) => {
      const who = known(query.get("user_id"));
      if (!who || this.of(who).outUntil <= time.now()) return refuse(400, "The user specified in the user_id query parameter is not banned.");
      this.of(who).outUntil = 0;
      return json(204);
    });
    route("GET /helix/moderation/banned", ["moderation:read", ...bans], (query) => {
      const ids = query.getAll("user_id");
      const out = standings().filter(([who, { outUntil }]) => outUntil > time.now() && (ids.length === 0 || ids.includes(who.id)));
      return json(
        200,
        page(
          out.map(([who, { outUntil }]) => ({ ...row(who), expires_at: outUntil === Infinity ? "" : iso(outUntil), reason: "" })),
          query,
        ),
      );
    });
    route("POST /helix/moderation/warnings", ["moderator:manage:warnings"], (_, body) => json(200, { data: [body.data] }));
    for (const [path, badge, scopes, other] of [
      ["channels/vips", "vip", ["channel:manage:vips"], "moderator"],
      ["moderation/moderators", "moderator", ["channel:manage:moderators"], "vip"],
    ] as const) {
      route(`GET /helix/${path}`, badge === "moderator" ? ["moderation:read", ...scopes] : [...scopes], (query) => {
        const ids = query.getAll("user_id");
        return json(
          200,
          page(
            standings().flatMap(([who, { badges }]) => (badges.has(badge) && (ids.length === 0 || ids.includes(who.id)) ? [row(who)] : [])),
            query,
          ),
        );
      });
      route(`POST /helix/${path}`, [...scopes], (query) => {
        const who = known(query.get("user_id"));
        if (!who) return refuse(400, "The ID in user_id was not found.");
        const { badges } = this.of(who);
        if (badges.has(other)) return refuse(422, `The user in the user_id query parameter is a ${other === "vip" ? "VIP" : other}.`);
        if (badge === "vip" && this.vipsAreFull) return refuse(409, "The broadcaster doesn't have available VIP slots.");
        if (badges.has(badge)) return refuse(badge === "vip" ? 422 : 400, `The user is already a ${badge === "vip" ? "VIP" : badge}.`);
        badges.add(badge);
        if (badge === "moderator") this.tells("channel.moderator.add", this.person(who));
        return json(204);
      });
      route(`DELETE /helix/${path}`, [...scopes], (query) => {
        const who = known(query.get("user_id"));
        if (!who || !this.of(who).badges.delete(badge)) return refuse(badge === "vip" ? 422 : 400, `The user is not a ${badge === "vip" ? "VIP" : badge}.`);
        if (badge === "moderator") this.tells("channel.moderator.remove", this.person(who));
        return json(204);
      });
    }

    const shield = ["moderator:manage:shield_mode"];
    route("GET /helix/moderation/shield_mode", shield, () => json(200, { data: [this.shieldRow()] }));
    route("PUT /helix/moderation/shield_mode", shield, (_, body, owner) => {
      this.turnShield(body.is_active === true, this.asks(owner));
      return json(200, { data: [this.shieldRow()] });
    });
    route("POST /helix/moderation/automod/message", ["moderator:manage:automod"], (_, body) => {
      const line = this.held.get(String(body.msg_id));
      if (!line) return refuse(404, "The message was not found.");
      this.answersHeld(line, body.action === "ALLOW", this.me);
      return json(204);
    });
    const automod = ["moderator:manage:automod_settings"];
    route("GET /helix/moderation/automod/settings", automod, () =>
      json(200, { data: [{ broadcaster_id: this.me.id, moderator_id: this.me.id, ...this.automod }] }),
    );
    route("PUT /helix/moderation/automod/settings", automod, (_, body) => {
      if (body.overall_level !== undefined) this.setAutomod(Number(body.overall_level));
      else this.automod = { overall_level: null, ...(body as Record<string, number>) };
      return json(200, { data: [{ broadcaster_id: this.me.id, moderator_id: this.me.id, ...this.automod }] });
    });
    const terms = ["moderator:manage:blocked_terms"];
    const term = ([id, text]: [string, string]): Record<string, unknown> => {
      const { who = this.me, at, until } = this.blockedBy.get(id) ?? {};
      return {
        broadcaster_id: this.me.id,
        moderator_id: who.id,
        id,
        text,
        created_at: iso(at),
        updated_at: iso(at),
        expires_at: until === undefined ? null : iso(until),
      };
    };
    route("GET /helix/moderation/blocked_terms", ["moderator:read:blocked_terms", ...terms], (query) => json(200, page([...this.blocked].map(term), query)));
    route("POST /helix/moderation/blocked_terms", terms, (_, body) => {
      if (this.blocksOnly !== null && this.blocksOnly-- <= 0) return refuse(503, "Service Unavailable");
      return json(200, { data: [term(this.blocks(String(body.text)))] });
    });
    route("DELETE /helix/moderation/blocked_terms", terms, (query) =>
      this.blocked.delete(query.get("id") ?? "") ? json(204) : refuse(404, "The blocked term was not found."),
    );
  }
  /** "off", "level 3", or "my own mix: bullying 4, swearing 1". */
  get automodSays(): string {
    const { overall_level: level, ...kinds } = this.automod;
    if (level !== null) return level === 0 ? "off" : `level ${level}`;
    const strict = Object.entries(kinds).filter(([kind, at]) => KINDS.includes(kind) && at);
    return `my own mix: ${strict.map(([kind, at]) => `${kind} ${at}`).join(", ")}`;
  }
  automodIsAt(words: string): void {
    const [, level] = /^level (\d)$/.exec(words) ?? [];
    const [, mix] = /^my own mix: (.+)$/.exec(words) ?? [];
    if (words === "off" || level) return this.setAutomod(Number(level ?? 0));
    if (!mix) throw new Error(`AutoMod can't be at "${words}"`);
    this.setAutomod(0);
    this.automod.overall_level = null;
    for (const one of mix.split(", ")) {
      const [kind = "", at] = one.split(" ");
      if (!KINDS.includes(kind)) throw new Error(`AutoMod has no "${kind}"`);
      this.automod[kind] = Number(at);
    }
  }
  /** How strict AutoMod is: one level for all, or each kind by itself. */
  automod: Record<string, number | null> = {};
  setAutomod(level: number): void {
    this.automod = { overall_level: level, ...Object.fromEntries(KINDS.map((kind) => [kind, level])) };
  }
}
