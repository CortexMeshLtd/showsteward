import { isTwitchActivationUrl, type TwitchAuthState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createDiagnostics } from "../diagnostics/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings, findCredentialKeys, type MemoryFileSystem } from "../settings/index.js";
import type { SecretStore } from "../ports/index.js";
import { twitchArea } from "./area.js";
import { createTwitchAuth, REASONS, VALIDATE_INTERVAL_MS, VALIDATE_RETRY_MS, type TwitchAuth } from "./auth.js";
import { NO_CLIENT_ID_REASON, resolveTwitchClientId } from "./client-id.js";
import { createFakeTime, createFakeTwitch, type FakeUser } from "../twitch-fake/index.js";

const streamer: FakeUser = { id: "1001", login: "bonesy", displayName: "Bonesy" };
const botUser: FakeUser = { id: "2002", login: "bonesybot", displayName: "BonesyBot" };
const stranger: FakeUser = { id: "3003", login: "someoneelse", displayName: "SomeoneElse" };

/** One ShowSteward install: its settings disk and password store survive restarts; the auth module does not. */
function setup(options: { clientId?: string | null } = {}) {
  const time = createFakeTime();
  const twitch = createFakeTwitch(time.clock);
  const fs = createMemoryFileSystem();
  const secrets = createMemorySecretStore();
  const diagnostics = createDiagnostics({ logDir: null, clock: time.clock, app: { version: "test" } });
  const clientId = options.clientId === undefined ? twitch.clientId : options.clientId;

  async function boot(): Promise<TwitchAuth> {
    const settings = createSettings({ root: "/data/settings", clock: time.clock, logger: diagnostics.logger, areas: [twitchArea], fs });
    await settings.open();
    const auth = createTwitchAuth({
      clientId,
      secrets,
      settings,
      http: twitch,
      clock: time.clock,
      logger: diagnostics.logger,
      registerSecret: (value) => diagnostics.registerSecret(value),
      schedule: time.schedule,
    });
    await auth.start();
    await time.settle();
    await settings.flush();
    return auth;
  }

  /** Starts a sign-in, approves it on the fake Twitch as `user`, and waits for the outcome. */
  async function signIn(auth: TwitchAuth, slot: "broadcaster" | "bot", user: FakeUser, features: Parameters<TwitchAuth["signIn"]>[1] = []) {
    const started = await auth.signIn(slot, features);
    twitch.approve(started.userCode, user);
    await time.advance(5_000);
    return started.done;
  }

  return { time, twitch, fs, secrets, diagnostics, boot, signIn };
}

const settingsText = (fs: MemoryFileSystem): string => [...fs.files.values()].join("\n");
const tokensIn = async (secrets: SecretStore, slot: string): Promise<{ accessToken: string; refreshToken: string } | null> => {
  const text = await secrets.get(`twitch.${slot}.session`);
  return text === null ? null : (JSON.parse(text) as { accessToken: string; refreshToken: string });
};
const slotOf = (auth: TwitchAuth, slot: "broadcaster" | "bot"): TwitchAuthState["broadcaster"] => auth.state()[slot];

describe("twitch-auth: no client ID", () => {
  it("reports sign-in as unavailable with a plain reason and never calls Twitch", async () => {
    const { boot, twitch } = setup({ clientId: null });
    const auth = await boot();
    expect(auth.state()).toMatchObject({
      available: false,
      unavailableReason: NO_CLIENT_ID_REASON,
      broadcaster: { status: "signed-out" },
      bot: { status: "signed-out" },
    });
    await expect(auth.signIn("broadcaster")).rejects.toMatchObject({ code: "unavailable", message: NO_CLIENT_ID_REASON });
    await expect(auth.getAccessToken("broadcaster")).rejects.toMatchObject({ code: "unavailable" });
    expect(auth.health()).toEqual({ state: "off", off: "not-set-up", reason: NO_CLIENT_ID_REASON });
    expect(twitch.calls).toEqual([]);

    // One place sets the ID; the env override wins, and a malformed value counts as none.
    expect(resolveTwitchClientId({}, "")).toBeNull();
    expect(resolveTwitchClientId({})).toMatch(/^[a-z0-9]{30}$/); // the registered ID ships
    expect(resolveTwitchClientId({ SHOWSTEWARD_TWITCH_CLIENT_ID: "none" })).toBeNull(); // tests switch Twitch off
    expect(resolveTwitchClientId({ SHOWSTEWARD_TWITCH_CLIENT_ID: " abcdefghij0123456789 " })).toBe("abcdefghij0123456789");
    expect(resolveTwitchClientId({ SHOWSTEWARD_TWITCH_CLIENT_ID: "not an id!" }, "")).toBeNull();
  });
});

describe("twitch-auth: device code sign-in", () => {
  it("signs in, keeps tokens only in the password store, and never lets them reach settings or diagnostics", async () => {
    const { boot, twitch, time, fs, secrets, diagnostics } = setup();
    const auth = await boot();
    const seen: TwitchAuthState[] = [];
    auth.subscribe((state) => seen.push(state));

    const started = await auth.signIn("broadcaster");
    expect(isTwitchActivationUrl(started.verificationUri)).toBe(true);
    expect(slotOf(auth, "broadcaster")).toMatchObject({ status: "awaiting-approval", signIn: { userCode: started.userCode, adding: false } });
    expect(twitch.lastScopes()).toEqual([
      "bits:read",
      "channel:read:hype_train",
      "channel:read:redemptions",
      "channel:read:subscriptions",
      "moderator:read:chatters",
      "moderator:read:followers",
      "user:read:chat",
      "user:write:chat",
    ]);

    await time.advance(10_000); // two polls while the user has not approved: still waiting
    expect(twitch.count("/oauth2/token")).toBe(2);
    expect(slotOf(auth, "broadcaster").status).toBe("awaiting-approval");

    twitch.approve(started.userCode, streamer);
    await time.advance(5_000);
    await expect(started.done).resolves.toEqual({ ok: true, account: { userId: "1001", login: "bonesy", displayName: "Bonesy" } });
    expect(slotOf(auth, "broadcaster")).toMatchObject({
      status: "signed-in",
      account: { displayName: "Bonesy" },
      signIn: null,
      reason: null,
      granted: ["chat-read", "chat-send", "alerts", "chatters"],
      missing: [
        "moderation",
        "vips",
        "raids",
        "ads",
        "rewards",
        "shoutouts",
        "automod",
        "stream-info",
        "clips",
        "goals",
        "shield-mode",
        "polls",
        "blocked-terms",
        "blocked-terms-manage",
        "automod-settings",
        "charity",
        "schedule",
        "mod-view",
        "moderated-channels",
      ],
    });
    expect(auth.hasFeature("broadcaster", "alerts")).toBe(true);
    expect(auth.hasFeature("broadcaster", "ads")).toBe(false);
    expect(auth.health()).toEqual({ state: "ok", reason: "Signed in to Twitch as Bonesy." });
    expect(seen.at(-1)?.broadcaster.status).toBe("signed-in");

    // Tokens: in the password store, and nowhere else.
    const tokens = (await tokensIn(secrets, "broadcaster"))!;
    expect(await auth.getAccessToken("broadcaster")).toBe(tokens.accessToken);
    const onDisk = settingsText(fs);
    expect(onDisk).toContain('"login": "bonesy"');
    for (const secret of [tokens.accessToken, tokens.refreshToken]) {
      expect(onDisk).not.toContain(secret);
      expect(JSON.stringify(seen)).not.toContain(secret);
    }
    expect(findCredentialKeys(JSON.parse([...fs.files.values()][0]!))).toEqual([]);
    // Even a careless log line cannot leak them: every token is registered for redaction.
    diagnostics.logger.warn(`careless ${tokens.accessToken} and ${tokens.refreshToken}`);
    const bundle = await diagnostics.createSupportBundle({ save: false, extra: { twitch: auth.state() } });
    for (const secret of [tokens.accessToken, tokens.refreshToken]) expect(bundle.content).not.toContain(secret);
  });

  it("ends a sign-in plainly when it is declined, runs out or is cancelled, and slows down when asked", async () => {
    const { boot, twitch, time } = setup();
    const auth = await boot();

    const declined = await auth.signIn("broadcaster");
    twitch.deny(declined.userCode);
    await time.advance(5_000);
    await expect(declined.done).resolves.toMatchObject({ ok: false, failure: "denied" });
    expect(slotOf(auth, "broadcaster")).toMatchObject({ status: "signed-out", signIn: null, reason: REASONS.denied });

    const slow = await auth.signIn("broadcaster");
    expect(slotOf(auth, "broadcaster").reason).toBeNull(); // a new attempt clears the old note
    twitch.slowDown(slow.userCode, 1);
    const before = twitch.count("/oauth2/token");
    await time.advance(5_000); // "slow_down": the next poll waits 10 s, not 5
    await time.advance(9_000);
    expect(twitch.count("/oauth2/token") - before).toBe(1);
    await time.advance(1_000);
    expect(twitch.count("/oauth2/token") - before).toBe(2);

    await time.advance(30 * 60_000); // never approved: the code runs out
    await expect(slow.done).resolves.toMatchObject({ ok: false, failure: "expired", message: REASONS.codeExpired });
    expect(slotOf(auth, "broadcaster")).toMatchObject({ status: "signed-out", reason: REASONS.codeExpired });

    const cancelled = await auth.signIn("broadcaster");
    auth.cancelSignIn("broadcaster");
    await expect(cancelled.done).resolves.toMatchObject({ ok: false, failure: "cancelled" });
    const polls = twitch.count("/oauth2/token");
    await time.advance(60_000);
    expect(twitch.count("/oauth2/token")).toBe(polls); // polling stopped
    expect(slotOf(auth, "broadcaster")).toMatchObject({ status: "signed-out", signIn: null });

    twitch.offline = true;
    await expect(auth.signIn("broadcaster")).rejects.toMatchObject({ code: "network", message: REASONS.offline });
  });
});

describe("twitch-auth: refresh, lapse and validation", () => {
  it("refreshes once for many callers and keeps the rotated refresh token", async () => {
    const { boot, twitch, secrets, signIn } = setup();
    const auth = await boot();
    await signIn(auth, "broadcaster", streamer);
    const first = (await tokensIn(secrets, "broadcaster"))!;

    twitch.killAccess(first.accessToken);
    let open!: () => void;
    twitch.refreshGate = new Promise((resolve) => (open = resolve));
    const retries = [
      auth.reportUnauthorized("broadcaster", first.accessToken),
      auth.reportUnauthorized("broadcaster", first.accessToken),
      auth.getAccessToken("broadcaster"),
    ];
    open();
    const renewed = await Promise.all(retries);
    twitch.refreshGate = null;

    expect(twitch.count("/oauth2/token", "refresh_token")).toBe(1);
    expect(new Set(renewed).size).toBe(1);
    const second = (await tokensIn(secrets, "broadcaster"))!;
    expect(renewed[0]).toBe(second.accessToken);
    expect(second.refreshToken).not.toBe(first.refreshToken); // rotated and saved
    expect(twitch.isLive(second.accessToken)).toBe(true);
    // A late 401 for the old token gets the new one without another refresh.
    expect(await auth.reportUnauthorized("broadcaster", first.accessToken)).toBe(second.accessToken);
    expect(twitch.count("/oauth2/token", "refresh_token")).toBe(1);
  });

  it("treats a dead refresh token as a lapsed session with a plain reason, also after a restart", async () => {
    const { boot, twitch, secrets, signIn } = setup();
    let auth = await boot();
    await signIn(auth, "broadcaster", streamer);
    const { accessToken } = (await tokensIn(secrets, "broadcaster"))!;

    twitch.revokeUser(streamer.id); // password changed on Twitch
    await expect(auth.reportUnauthorized("broadcaster", accessToken)).rejects.toMatchObject({ code: "needs-sign-in", message: REASONS.ended });
    expect(slotOf(auth, "broadcaster")).toMatchObject({ status: "needs-sign-in", account: { displayName: "Bonesy" }, reason: REASONS.ended, granted: [] });
    expect(auth.health()).toMatchObject({ state: "degraded" });
    expect(auth.health().reason).toContain("Bonesy");
    expect(await tokensIn(secrets, "broadcaster")).toBeNull();
    await expect(auth.getAccessToken("broadcaster")).rejects.toMatchObject({ code: "needs-sign-in" });

    auth.stop();
    auth = await boot();
    expect(slotOf(auth, "broadcaster")).toMatchObject({ status: "needs-sign-in", reason: REASONS.ended });
  });

  it("validates at start and every hour, renews an expired token, and signs out a revoked session", async () => {
    const { boot, twitch, time, signIn } = setup();
    let auth = await boot();
    await signIn(auth, "broadcaster", streamer);
    auth.stop();

    const validations = (): number => twitch.count("/oauth2/validate");
    const atStart = validations();
    auth = await boot();
    expect(validations()).toBe(atStart + 1); // checked at start
    expect(slotOf(auth, "broadcaster").validatedAt).toBe(time.clock.now().getTime());

    await time.advance(VALIDATE_INTERVAL_MS);
    expect(validations()).toBe(atStart + 2); // and hourly

    // Four hours in, the access token has run out: validation renews it rather than signing out.
    await time.advance(3 * VALIDATE_INTERVAL_MS);
    expect(twitch.count("/oauth2/token", "refresh_token")).toBe(1);
    expect(slotOf(auth, "broadcaster").status).toBe("signed-in");

    // Twitch unreachable: degraded, and checked again sooner.
    twitch.offline = true;
    await time.advance(VALIDATE_INTERVAL_MS);
    expect(auth.health()).toMatchObject({ state: "degraded" });
    expect(slotOf(auth, "broadcaster").status).toBe("signed-in");
    twitch.offline = false;
    await time.advance(VALIDATE_RETRY_MS);
    expect(auth.health()).toMatchObject({ state: "ok" });

    // Disconnected on Twitch: the next hourly check signs the account out with a reason.
    twitch.revokeUser(streamer.id);
    await time.advance(VALIDATE_INTERVAL_MS);
    expect(slotOf(auth, "broadcaster")).toMatchObject({ status: "needs-sign-in", reason: REASONS.ended });
  });
});

describe("twitch-auth: permissions and slots", () => {
  it("lists a feature as missing when a sign-in predates a scope it gained, and asks for the whole set again", async () => {
    const { time, twitch, boot } = setup();
    const auth = await boot();
    // The alerts scopes of the time, before Hype Trains and redemptions were read.
    const before = ["bits:read", "channel:read:subscriptions", "moderator:read:chatters", "moderator:read:followers", "user:read:chat", "user:write:chat"];
    const started = await auth.signIn("broadcaster");
    twitch.approve(started.userCode, streamer, before);
    await time.advance(5_000);
    expect(slotOf(auth, "broadcaster")).toMatchObject({ status: "signed-in", missing: expect.arrayContaining(["alerts"]) as unknown });
    expect(auth.hasFeature("broadcaster", "alerts")).toBe(false);
    expect(auth.hasAnyScope("broadcaster", ["bits:read"])).toBe(true); // what it covers keeps working
    expect(auth.hasAnyScope("broadcaster", ["channel:read:hype_train"])).toBe(false);

    await auth.signIn("broadcaster", ["alerts"]);
    expect(twitch.lastScopes()).toEqual(expect.arrayContaining([...before, "channel:read:hype_train", "channel:read:redemptions"]));
  });

  it("adds permissions while the old session keeps working, and refuses a different account", async () => {
    const { boot, twitch, time, secrets, signIn } = setup();
    const auth = await boot();
    await signIn(auth, "broadcaster", streamer);
    const old = (await tokensIn(secrets, "broadcaster"))!;

    const adding = await auth.signIn("broadcaster", ["ads"]);
    expect(adding.adding).toBe(true);
    expect(twitch.lastScopes()).toEqual(expect.arrayContaining(["user:read:chat", "channel:read:ads", "channel:edit:commercial", "channel:manage:ads"]));
    expect(slotOf(auth, "broadcaster")).toMatchObject({ status: "signed-in", signIn: { adding: true } });
    expect(await auth.getAccessToken("broadcaster")).toBe(old.accessToken); // still usable meanwhile

    twitch.approve(adding.userCode, stranger);
    await time.advance(5_000);
    await expect(adding.done).resolves.toMatchObject({ ok: false, failure: "wrong-account" });
    // Both accounts by the names Twitch shows, never one by its sign-in name.
    expect(slotOf(auth, "broadcaster").reason).toBe(
      "That was approved as SomeoneElse, not Bonesy. To add permissions, approve as Bonesy, or sign out first to switch accounts.",
    );
    expect(slotOf(auth, "broadcaster")).toMatchObject({ status: "signed-in", account: { login: "bonesy" } });
    expect(await auth.getAccessToken("broadcaster")).toBe(old.accessToken);

    await expect(signIn(auth, "broadcaster", streamer, ["ads"])).resolves.toMatchObject({ ok: true });
    expect(slotOf(auth, "broadcaster").granted).toEqual(["chat-read", "chat-send", "alerts", "chatters", "ads"]);
    expect(await auth.getAccessToken("broadcaster")).not.toBe(old.accessToken);
    expect(twitch.isLive(old.accessToken)).toBe(false); // the replaced token is revoked
  });

  it("switches to a different account on request (S-03), keeping the old one until it is approved, with its own sign-in date and type", async () => {
    const { boot, twitch, time, secrets, signIn } = setup();
    const auth = await boot();
    await signIn(auth, "broadcaster", { ...streamer, broadcasterType: "affiliate" });
    const first = slotOf(auth, "broadcaster");
    expect(first).toMatchObject({ broadcasterType: "affiliate", signedInAt: time.clock.now().getTime() });
    const old = (await tokensIn(secrets, "broadcaster"))!;

    // Adding a permission keeps the first sign-in's date.
    await time.advance(60_000);
    await signIn(auth, "broadcaster", streamer, ["ads"]);
    expect(slotOf(auth, "broadcaster").signedInAt).toBe(first.signedInAt);

    const switching = await auth.signIn("broadcaster", [], { switchAccount: true });
    expect(switching.adding).toBe(false);
    expect(slotOf(auth, "broadcaster")).toMatchObject({ status: "signed-in", account: { login: "bonesy" } });
    twitch.approve(switching.userCode, stranger);
    await time.advance(5_000);
    await expect(switching.done).resolves.toMatchObject({ ok: true, account: { login: "someoneelse" } });
    const now = slotOf(auth, "broadcaster");
    expect(now).toMatchObject({ status: "signed-in", account: { login: "someoneelse" }, broadcasterType: "" });
    expect(now.signedInAt).toBeGreaterThan(first.signedInAt!);
    expect(twitch.isLive(old.accessToken)).toBe(false);

    // Kept across a restart.
    const again = await boot();
    expect(slotOf(again, "broadcaster")).toMatchObject({ account: { login: "someoneelse" }, broadcasterType: "", signedInAt: now.signedInAt });
  });

  it("stays signed out when a renewal or a new sign-in is being saved as the streamer signs out", async () => {
    const { boot, twitch, time, secrets, signIn } = setup();
    let auth = await boot();
    await signIn(auth, "broadcaster", streamer);

    // The password store answers the delete late; the renewal's answer lands in between.
    const remove = secrets.delete.bind(secrets);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    secrets.delete = async (name) => {
      await remove(name);
      await held;
    };
    const renewal = auth.reportUnauthorized("broadcaster", await auth.getAccessToken("broadcaster")).catch((err: unknown) => err);
    const signingOut = auth.signOut("broadcaster");
    await time.settle();
    release();
    await signingOut;
    expect(await renewal).toMatchObject({ code: "signed-out" });
    expect(await tokensIn(secrets, "broadcaster")).toBeNull();
    auth = await boot();
    expect(slotOf(auth, "broadcaster").status).toBe("signed-out");

    // The same for a sign-in Twitch has approved, whose tokens are being saved.
    secrets.delete = remove;
    const set = secrets.set.bind(secrets);
    let finishSave!: () => void;
    const saving = new Promise<void>((resolve) => (finishSave = resolve));
    secrets.set = async (name, value) => {
      await saving;
      await set(name, value);
    };
    const started = await auth.signIn("broadcaster");
    twitch.approve(started.userCode, streamer);
    await time.advance(5_000);
    const out = auth.signOut("broadcaster");
    finishSave();
    await out;
    await time.settle();
    expect(slotOf(auth, "broadcaster").status).toBe("signed-out");
    expect(await tokensIn(secrets, "broadcaster")).toBeNull();

    // A delete the password store refuses leaves them signed in, and says so.
    secrets.set = set;
    await signIn(auth, "broadcaster", streamer);
    secrets.delete = () => Promise.reject(new Error("locked"));
    await expect(auth.signOut("broadcaster")).rejects.toMatchObject({ code: "storage" });
    expect(slotOf(auth, "broadcaster").status).toBe("signed-in");
    expect(await auth.getAccessToken("broadcaster")).toBeTruthy();
  });

  it("keeps the streamer and bot accounts separate, and gives the bot only chat sending", async () => {
    const { boot, twitch, secrets, signIn } = setup();
    const auth = await boot();
    await signIn(auth, "broadcaster", streamer);

    await expect(signIn(auth, "bot", streamer)).resolves.toMatchObject({ ok: false, failure: "same-account" });
    expect(slotOf(auth, "bot").reason).toBe("Bonesy is your channel account. Sign in with the separate Twitch account you use as your bot.");
    await expect(signIn(auth, "bot", botUser, ["moderation", "ads"])).resolves.toMatchObject({ ok: true });
    expect(twitch.lastScopes()).toEqual(["user:write:chat"]);
    expect(slotOf(auth, "bot")).toMatchObject({ status: "signed-in", account: { displayName: "BonesyBot" }, granted: ["chat-send"], missing: [] });
    expect(auth.hasFeature("bot", "alerts")).toBe(false);
    expect(auth.health().reason).toBe("Signed in to Twitch as Bonesy. Bot account: BonesyBot.");

    const streamerToken = await auth.getAccessToken("broadcaster");
    const botToken = await auth.getAccessToken("bot");
    expect(botToken).not.toBe(streamerToken);

    // The bot's session lapses: the streamer is untouched, and health says messages fall back.
    twitch.revokeUser(botUser.id);
    await expect(auth.reportUnauthorized("bot", botToken)).rejects.toMatchObject({ code: "needs-sign-in" });
    expect(slotOf(auth, "bot").status).toBe("needs-sign-in");
    expect(slotOf(auth, "broadcaster").status).toBe("signed-in");
    expect(auth.health()).toMatchObject({ state: "degraded" });
    expect(auth.health().reason).toContain("automatic chat messages come from your own account");

    await auth.signOut("bot");
    expect(slotOf(auth, "bot")).toMatchObject({ status: "signed-out", account: null, reason: null });
    await auth.signOut("broadcaster");
    expect(await tokensIn(secrets, "broadcaster")).toBeNull();
    expect(twitch.isLive(streamerToken)).toBe(false);
    expect(auth.state()).toMatchObject({ broadcaster: { status: "signed-out" }, bot: { status: "signed-out" } });
  });
});
