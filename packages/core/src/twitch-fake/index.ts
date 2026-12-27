/**
 * Test support only: a fake Twitch (sign-in, Helix, EventSub WebSocket) and fake time, shared by
 * the Twitch modules' unit tests. Not exported from @showsteward/core and never used by the app.
 */
export { createFakeTime, createFakeTwitch, endingEarly, type FakeTime, type FakeTokenOwner, type FakeTwitch, type FakeUser } from "./fake-twitch.js";
export { createFakeEventSub, FAKE_EVENTSUB_URL, type FakeEventSub, type FakeSocketView, type FakeSubscription } from "./fake-eventsub.js";
export { createTwitchHarness, type TwitchHarness } from "./harness.js";
export { createFakeRewards, type FakeRedemption, type FakeReward, type FakeRewards } from "./fake-rewards.js";
export { createFakeStreamStats, type FakeAdSchedule, type FakeStreamStats, type FakeStreamStatsState } from "./fake-stream-stats.js";
export { createFakeSchedule, type FakeSchedule, type FakeStream, type ScheduleFault } from "./fake-schedule.js";
export { createFakeRaids, type FakeRaidChannel, type FakeRaids, type FakeRaidsState } from "./fake-raids.js";
