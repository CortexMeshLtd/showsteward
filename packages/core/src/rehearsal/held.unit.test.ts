import { eventCatalogue } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createChat } from "../chat/index.js";
import { createEventBus } from "../engine/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger } from "../ports/index.js";
import { createTwitchHarness } from "../twitch-fake/index.js";
import { createRehearsal } from "./rehearsal.js";
import { rehearsalHold, REHEARSAL_REFUSAL } from "./twitch-writes.js";

async function setup() {
  const h = await createTwitchHarness();
  await h.signIn({ id: "1001", login: "bonesy", displayName: "Bonesy" });
  const rehearsal = createRehearsal();
  const common = { clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule };
  const helix = createHelixClient({ ...common, tokens: h.auth, http: h.twitch, holdWrite: rehearsalHold(rehearsal) });
  const bus = createEventBus({ ...common, catalogue: eventCatalogue });
  const chat = createChat({ ...common, auth: h.auth, helix, bus, rehearsal });
  chat.start();
  return { ...h, rehearsal, helix, chat };
}

describe("while rehearsing, nothing goes to Twitch", () => {
  it("holds every change at the Helix client, whoever asks for it", async () => {
    const t = await setup();
    t.rehearsal.set(true);
    const calls = t.twitch.calls.length;
    for (const change of [
      { path: "chat/shoutouts", method: "POST" },
      { path: "channels", method: "PATCH", body: { title: "x" } },
    ] as const)
      await expect(t.helix.request("broadcaster", change)).rejects.toMatchObject({ message: REHEARSAL_REFUSAL });
    expect(t.twitch.calls.length).toBe(calls);
    // EventSub's subscriptions still go: they are how ShowSteward hears that the stream went live.
    expect(rehearsalHold(t.rehearsal)("POST", "eventsub/subscriptions")).toBeNull();
  });

  it("keeps a pretend run's chat message pretend after the rehearsal ends (REH4-1)", async () => {
    const t = await setup();
    expect(await t.chat.send({ text: "Thanks madeup_max!", kind: "automatic", rehearsal: true })).toMatchObject({ ok: true });
    await t.time.settle();
    expect(t.twitch.calls.some((c) => JSON.stringify(c).includes("chat/messages"))).toBe(false);
  });
});
