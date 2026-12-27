/** Decision record 65: what Streamlabs' socket sends, read. Shapes from Streamlabs' Socket API page (research 20). */
import { describe, expect, it } from "vitest";
import { FOURTHWALL_MATCH_MS, matchesFourthwall, readStreamlabsEvent, type FourthwallSeen } from "./streamlabs-events.js";

const NOW = 1_766_000_000_000;
/** Streamlabs' own example donation, as its Socket API page shows it. */
const documented = {
  type: "donation",
  message: [
    {
      id: 96164121,
      name: "test_user",
      amount: "13.37",
      formatted_amount: "$13.37",
      formattedAmount: "$13.37",
      message: "I love your stream!",
      currency: "USD",
      emotes: null,
      iconClassName: "fab paypal",
      to: { name: "comedymonkey" },
      from: "test_user",
      from_user_id: null,
      _id: "8e3d7f7a3c1c3cb6b62c0c6c3cbb1b0f",
    },
  ],
  event_id: "evt_1",
};
const tip = (over: Record<string, unknown>) => ({ type: "donation", message: [{ ...documented.message[0], ...over }] });

describe("Streamlabs' socket events", () => {
  it("reads a documented donation: the amount as a number, its own id as the key, and the time it arrived", () => {
    expect(readStreamlabsEvent(documented, NOW)).toEqual([
      {
        key: "donation:96164121",
        kind: "donation",
        at: NOW,
        donorName: "test_user",
        amount: 13.37,
        currency: "USD",
        message: "I love your stream!",
        test: false,
      },
    ]);
    expect(readStreamlabsEvent({ ...documented, for: "streamlabs" }, NOW)).toHaveLength(1);
    // Every donation in the list, not only the first.
    const two = { type: "donation", message: [documented.message[0], { ...documented.message[0], id: 2, name: "Rookwood", amount: 5 }] };
    expect(readStreamlabsEvent(two, NOW).map((d) => [d.key, d.donorName, d.amount])).toEqual([
      ["donation:96164121", "test_user", 13.37],
      ["donation:2", "Rookwood", 5],
    ]);
  });

  it("always leaves out what Streamlabs passes on from Twitch and YouTube, and anything that is not a donation", () => {
    const twitchFollow = { type: "follow", for: "twitch_account", message: [{ name: "mossy_owl", id: "1", _id: "a" }] };
    const twitchBits = { type: "bits", for: "twitch_account", message: [{ name: "mossy_owl", amount: "100", id: "2", _id: "b" }] };
    const youtube = { type: "superchat", for: "youtube_account", message: [{ name: "Viewer", amount: "5000000", currency: "USD", id: "3" }] };
    // Even shaped like a donation: it is another platform's.
    const elsewhere = { ...documented, for: "twitch_account" };
    const youtubeDonation = { ...documented, for: "youtube_account" };
    for (const event of [twitchFollow, twitchBits, youtube, elsewhere, youtubeDonation, { type: "streamlabels", message: {} }, { type: "alertPlaying" }])
      expect(readStreamlabsEvent(event, NOW)).toEqual([]);
  });

  it("leaves out what is not as documented rather than mending it, and keeps names and messages within bounds", () => {
    for (const bad of [null, "donation", [], { type: "donation", message: documented.message[0] }, { type: "donation" }])
      expect(readStreamlabsEvent(bad, NOW)).toEqual([]);
    for (const amount of ["abc", "-5", "1e9", "", "12.345678", null, Number.NaN, -1, "9999999999"])
      expect(readStreamlabsEvent(tip({ amount }), NOW)).toEqual([]);
    expect(readStreamlabsEvent(tip({ id: undefined, _id: undefined }), NOW)).toEqual([]);
    expect(readStreamlabsEvent(tip({ id: "has spaces in it", _id: undefined }), NOW)).toEqual([]);
    // No id of its own: the alert's _id does.
    expect(readStreamlabsEvent(tip({ id: undefined }), NOW)[0]?.key).toBe("donation:8e3d7f7a3c1c3cb6b62c0c6c3cbb1b0f");
    expect(readStreamlabsEvent(tip({ amount: " 7 " }), NOW)[0]?.amount).toBe(7);
    // A currency that isn't one is left for the framework to fill in with the streamer's own.
    expect(readStreamlabsEvent(tip({ currency: "usd" }), NOW)[0]?.currency).toBeNull();
    expect(readStreamlabsEvent(tip({ currency: 5 }), NOW)[0]?.currency).toBeNull();
    // A name too long, or none: "from", then "" (the framework shows "Someone").
    expect(readStreamlabsEvent(tip({ name: "x".repeat(401) }), NOW)[0]?.donorName).toBe("test_user");
    expect(readStreamlabsEvent(tip({ name: undefined, from: undefined }), NOW)[0]?.donorName).toBe("");
    expect(readStreamlabsEvent(tip({ message: { html: "<b>" } }), NOW)[0]?.message).toBe("");
    // At most 100 from one event.
    const many = { type: "donation", message: Array.from({ length: 150 }, (_, i) => ({ ...documented.message[0], id: i })) };
    expect(readStreamlabsEvent(many, NOW)).toHaveLength(100);
  });
});

describe("a Streamlabs tip that is a Fourthwall event seen again", () => {
  const seen: FourthwallSeen = { donorName: "Marlow Finch", amount: 25, currency: "GBP", at: NOW };
  const sl = { donorName: "Marlow Finch", amount: 25, currency: "GBP" as string | null, at: NOW + 30_000 };

  it("matches by name and amount within 2 minutes either way, whatever the spacing and case of the name", () => {
    expect(matchesFourthwall(sl, [seen])).toBe(true);
    expect(matchesFourthwall({ ...sl, donorName: "  marlow   FINCH " }, [seen])).toBe(true);
    expect(matchesFourthwall({ ...sl, amount: 25.0000001 }, [seen])).toBe(true);
    expect(matchesFourthwall({ ...sl, at: NOW - FOURTHWALL_MATCH_MS }, [seen])).toBe(true);
    expect(matchesFourthwall({ ...sl, at: NOW + FOURTHWALL_MATCH_MS }, [seen])).toBe(true);
    // Either side may not say its currency.
    expect(matchesFourthwall({ ...sl, currency: null }, [seen])).toBe(true);
    expect(matchesFourthwall(sl, [{ ...seen, currency: null }])).toBe(true);
  });

  it("does not match another name, amount, currency or time, or a tip with no name", () => {
    expect(matchesFourthwall(sl, [])).toBe(false);
    expect(matchesFourthwall({ ...sl, donorName: "Rookwood" }, [seen])).toBe(false);
    expect(matchesFourthwall({ ...sl, amount: 25.01 }, [seen])).toBe(false);
    expect(matchesFourthwall({ ...sl, currency: "USD" }, [seen])).toBe(false);
    expect(matchesFourthwall({ ...sl, at: NOW + FOURTHWALL_MATCH_MS + 1 }, [seen])).toBe(false);
    expect(matchesFourthwall({ ...sl, donorName: "" }, [{ ...seen, donorName: "" }])).toBe(false);
    expect(matchesFourthwall({ ...sl, donorName: null }, [{ ...seen, donorName: "" }])).toBe(false);
  });
});
