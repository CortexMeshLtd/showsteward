/** Patreon (decision record 65) against the fake relay: what its page is told when the sign-in ends. */
import { afterEach, expect, it } from "vitest";
import { createSettings } from "../settings/index.js";
import { silentLogger } from "../ports/index.js";
import { networkAtRest } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { donationLogArea, donationsArea } from "./area.js";
import { createFakeRelay } from "./fake-relay.js";
import { newDisk } from "./harness.js";
import { createPatreon } from "./patreon.js";
import { createRelayApi } from "./relay-client.js";
import { newPrivateKey, publicKeyOf } from "./sealed.js";
import { createSupporters, supportersArea } from "./supporters.js";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

it("says what arrives still does when Patreon ends the sign-in, but not while the relay can't be reached or once it has given up the link", async () => {
  const time = createFakeTime(Date.UTC(2026, 11, 17, 12), networkAtRest);
  const relay = await createFakeRelay({ now: () => time.clock.now().getTime() });
  cleanup.push(() => relay.close());
  const settings = createSettings({
    root: "/data",
    clock: time.clock,
    logger: silentLogger,
    areas: [donationsArea, donationLogArea, supportersArea],
    fs: newDisk(),
  });
  await settings.open();
  let ids = 0;
  const newId = (): string => `id-${++ids}`;
  const nobody = {
    list: () => [],
    create: () => Promise.resolve({ ok: false }),
    give: () => Promise.resolve({ ok: true }),
    take: () => Promise.resolve({ ok: true }),
  };
  const supporters = createSupporters({ settings, roles: nobody as never, logger: silentLogger, newId });
  await supporters.setConnection("patreon", { account: { id: "a", name: "Me" }, pageId: "c", page: "Camp", webhookId: "w", currency: "GBP" });

  // Set up before, and the sign-in has gone since: the relay's link is there, and no tokens.
  const privateKey = newPrivateKey();
  const install = await createRelayApi({ fake: relay.url }).register(publicKeyOf(privateKey), "the-streamers-twitch-token");
  const secrets = createMemorySecretStore();
  await secrets.set("donations.patreon", JSON.stringify({ v: 1, install: { ...install, privateKey }, leaving: [] }));
  const patreon = createPatreon({
    settings,
    secrets,
    registerSecret: () => undefined,
    supporters,
    publish: () => undefined,
    relayReady: true,
    mode: { fake: "http://127.0.0.1:9" },
    relay: { fake: relay.url },
    relayUrl: relay.url,
    twitchToken: () => Promise.resolve("the-streamers-twitch-token"),
    currency: () => "GBP",
    clock: time.clock,
    logger: silentLogger,
    newId,
    schedule: time.schedule,
  });
  // What the page was told last.
  let told = patreon.state();
  await patreon.start({ receive: () => Promise.resolve(), changed: () => void (told = patreon.state()) });
  cleanup.push(() => patreon.stop());
  await time.advance(1_000);
  const stillDoes = expect.stringContaining("What already arrives still does.") as string;
  expect(told).toMatchObject({ status: "needs-you", relay: "online", needs: "sign-in", problem: stillDoes, arriving: "yes" });

  // Nothing arrives now, and what is held comes later: the relay's own words.
  await relay.goAway();
  await time.advance(3 * 60_000);
  expect(told).toMatchObject({ status: "trouble", relay: "offline", problem: expect.stringContaining("can't reach its relay") as string });
  expect(told.arriving).toBeUndefined();
  await relay.comeBack();
  await time.advance(3 * 60_000);
  expect(told).toMatchObject({ status: "needs-you", relay: "online", problem: stillDoes, arriving: "yes" });

  relay.removeInstall(relay.installs()[0]!);
  await time.advance(60_000);
  expect(told).toMatchObject({ status: "needs-you", needs: "sign-in", problem: expect.stringContaining("nothing more arrives") as string });
  expect(told.arriving).toBeUndefined();
});
