/**
 * Test helper: one ShowSteward install against the fake Twitch, with real sign-in (twitch-auth)
 * on fake time, so Helix and EventSub tests start from a signed-in channel like the app does.
 */
import type { TwitchFeature } from "@showsteward/protocol";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createTwitchAuth, twitchArea, type SignInOutcome, type TwitchAuth } from "../twitch-auth/index.js";
import { createFakeEventSub, type FakeEventSub } from "./fake-eventsub.js";
import { createFakeTime, createFakeTwitch, type FakeTime, type FakeTwitch, type FakeUser } from "./fake-twitch.js";

export interface TwitchHarness {
  time: FakeTime;
  twitch: FakeTwitch;
  eventSub: FakeEventSub;
  auth: TwitchAuth;
  /** Signs the channel account in as `user`. `scopes`: what the user grants, when not everything asked for. `switchAccount`: in place of the one signed in. */
  signIn: (user: FakeUser, features?: TwitchFeature[], scopes?: string[], switchAccount?: boolean) => Promise<SignInOutcome>;
}

export async function createTwitchHarness(options: { clientId?: string | null } = {}): Promise<TwitchHarness> {
  const time = createFakeTime();
  const twitch = createFakeTwitch(time.clock);
  const eventSub = createFakeEventSub(twitch, time);
  const settings = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas: [twitchArea], fs: createMemoryFileSystem() });
  await settings.open();
  const auth = createTwitchAuth({
    clientId: options.clientId === undefined ? twitch.clientId : options.clientId,
    secrets: createMemorySecretStore(),
    settings,
    http: twitch,
    clock: time.clock,
    logger: silentLogger,
    registerSecret: () => undefined,
    schedule: time.schedule,
  });
  await auth.start();
  await time.settle();
  return {
    time,
    twitch,
    eventSub,
    auth,
    async signIn(user, features = [], scopes, switchAccount = false) {
      const started = await auth.signIn("broadcaster", features, { switchAccount });
      twitch.approve(started.userCode, user, scopes);
      await time.advance(5_000);
      return started.done;
    },
  };
}
