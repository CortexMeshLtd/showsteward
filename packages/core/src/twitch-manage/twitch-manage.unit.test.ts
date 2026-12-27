/**
 * Ads and raids with the real Helix client and sign-in against the
 * fake Twitch. Nothing reaches the network.
 */
import type { TwitchFeature, TwitchSlot } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createHelixClient, type HelixClient, type HelixRequest, type HelixResponse } from "../helix/index.js";
import { silentLogger, type HttpRequest, type HttpResponse } from "../ports/index.js";
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { createTwitchManageHandlers } from "./index.js";

const streamer: FakeUser = { id: "1001", login: "bonesy", displayName: "Bonesy" };
const viewer: FakeUser = { id: "2002", login: "pixelpal", displayName: "PixelPal" };
const ALL: TwitchFeature[] = ["ads", "raids"];

const answer = (status: number, body?: unknown): HttpResponse => ({
  status,
  // Twitch sends its points bucket with every answer; a 429 with points left is a limit of the endpoint itself.
  headers: { "ratelimit-remaining": "799" },
  body: body === undefined ? "" : JSON.stringify(body),
});
const refusal = (status: number, message: string): HttpResponse => answer(status, { error: "x", status, message });

interface Sent {
  query: Record<string, string>;
  body: unknown;
}
const record = (req: HttpRequest, url: URL): Sent => ({
  query: Object.fromEntries(url.searchParams),
  body: req.body ? (JSON.parse(String(req.body)) as unknown) : null,
});

async function setup(features: TwitchFeature[] = ALL) {
  const h = await createTwitchHarness();
  await h.signIn(streamer, features);
  const real = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  // The fake answers Get Users with the token's own account whatever login is asked, so look-ups come from here.
  const helix: Pick<HelixClient, "request"> = {
    async request<T>(slot: TwitchSlot, req: HelixRequest): Promise<HelixResponse<T>> {
      if (req.path !== "users") return real.request<T>(slot, req);
      const data = [streamer, viewer].filter((u) => u.login === req.query?.login).map((u) => ({ id: u.id, login: u.login, display_name: u.displayName }));
      return { status: 200, body: { data } as T };
    },
  };
  const manage = createTwitchManageHandlers({ helix, broadcasterId: () => streamer.id, logger: silentLogger });
  /** Routes a Helix path, records what was sent, and answers with `reply.current`. */
  const route = (key: string, first: HttpResponse) => {
    const sent: Sent[] = [];
    const reply = { current: first };
    h.twitch.route(key, (req, url) => {
      sent.push(record(req, url));
      return reply.current;
    });
    return { sent, reply };
  };
  return { ...h, manage, route };
}

describe("Ads and raids", () => {
  it("start and cancel, and put Twitch's limits into plain words", async () => {
    const { manage, route } = await setup();
    const ads = route("POST /helix/channels/commercial", answer(200, { data: [{ length: 60, message: "", retry_after: 480 }] }));
    expect(await manage["ads.start"]({ seconds: 60 })).toEqual({ lengthSeconds: 60, retryAfterSeconds: 480, message: "" });
    expect(ads.sent[0]?.body).toEqual({ broadcaster_id: "1001", length: 60 });
    ads.reply.current = refusal(429, "The broadcaster may not run another commercial until the cooldown period expires.");
    await expect(manage["ads.start"]({ seconds: 60 })).rejects.toThrow("The last ad's cooldown has not finished, so Twitch did not start another.");
    ads.reply.current = refusal(400, "The broadcaster is not streaming live.");
    await expect(manage["ads.start"]({ seconds: 60 })).rejects.toThrow("Twitch only runs ads while you are live.");

    const raids = route("POST /helix/raids", answer(200, { data: [{ created_at: "2026-12-17T12:00:00Z", is_mature: false }] }));
    expect(await manage["raids.start"]({ channel: "@pixelpal" })).toEqual({
      to: { id: "2002", login: "pixelpal", name: "PixelPal" },
      createdAt: Date.UTC(2026, 11, 17, 12),
    });
    expect(raids.sent[0]?.query).toEqual({ from_broadcaster_id: "1001", to_broadcaster_id: "2002" });
    raids.reply.current = refusal(429, "The broadcaster exceeded the number of raid requests that they may make.");
    await expect(manage["raids.start"]({ channel: "pixelpal" })).rejects.toThrow(
      "Twitch allows 10 raid requests every 10 minutes. Try again in a few minutes.",
    );
    raids.reply.current = refusal(409, "The broadcaster is already in the process of raiding another channel.");
    await expect(manage["raids.start"]({ channel: "pixelpal" })).rejects.toThrow("You are already raiding another channel. Cancel that raid first.");
    await expect(manage["raids.start"]({ channel: "bonesy" })).rejects.toThrow("You cannot raid your own channel.");

    const cancel = route("DELETE /helix/raids", answer(204));
    expect(await manage["raids.cancel"]()).toBeNull();
    expect(cancel.sent[0]?.query).toEqual({ broadcaster_id: "1001" });
    cancel.reply.current = refusal(404, "The broadcaster doesn't have a pending raid to cancel.");
    await expect(manage["raids.cancel"]()).rejects.toThrow(/^There is no raid waiting to be cancelled/);
  });

  it("fails before sending, with how to fix it, when the sign-in does not allow ads", async () => {
    const { manage, route } = await setup(["raids"]);
    const ads = route("POST /helix/channels/commercial", answer(200, { data: [] }));
    await expect(manage["ads.start"]({ seconds: 30 })).rejects.toThrow("ShowSteward does not have Twitch's permission to run ads yet.");
    expect(ads.sent).toEqual([]);
  });
});
