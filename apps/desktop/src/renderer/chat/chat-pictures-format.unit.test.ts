import type { ChatPanelEntry } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { cheerName, lineBadgeSlots, PictureCache, pictureKey } from "./chat-pictures-format.js";

const entry = (over: Partial<ChatPanelEntry> = {}): ChatPanelEntry => ({
  key: "m:1",
  messageIds: ["1"],
  user: { id: "42", login: "mossy_owl", displayName: "mossy_owl", roles: [] },
  text: "hello",
  at: 0,
  fromShowSteward: false,
  typedInApp: false,
  status: "delivered",
  failure: null,
  deleted: false,
  test: false,
  display: null,
  ...over,
});
const display = (badges: { setId: string; id: string }[], channelId = "1001"): ChatPanelEntry["display"] => ({
  color: "",
  isAction: false,
  fragments: [],
  reply: null,
  badges,
  channelId,
});

describe("chat pictures in the window", () => {
  it("keeps ShowSteward's marks as words and Twitch's badges in Twitch's order, a role's words standing in", () => {
    const slots = lineBadgeSlots(
      entry({
        firstTime: true,
        user: { id: "42", login: "mossy_owl", displayName: "mossy_owl", roles: ["moderator", "subscriber"] },
        display: display([
          { setId: "subscriber", id: "12" },
          { setId: "moderator", id: "1" },
          { setId: "bits", id: "100" },
        ]),
      }),
    );
    expect(
      slots.map((s) =>
        s.kind === "words" ? `words:${s.badge.label}` : `twitch:${s.request.setId}/${s.request.version}@${s.request.channel}:${s.standIn?.label ?? "-"}`,
      ),
    ).toEqual(["words:first message", "twitch:subscriber/12@1001:sub", "twitch:moderator/1@1001:mod", "twitch:bits/100@1001:-"]);
    // Founder and subscriber both say "subscriber": the words stand in once.
    const founder = lineBadgeSlots(
      entry({
        user: { id: "42", login: "a", displayName: "a", roles: ["subscriber"] },
        display: display([
          { setId: "founder", id: "0" },
          { setId: "subscriber", id: "3" },
        ]),
      }),
    );
    expect(founder.map((s) => (s.kind === "twitch" ? (s.standIn?.label ?? "-") : "words"))).toEqual(["sub", "-"]);
    // Lines without Twitch's badges (older lines, rehearsal's pretend viewers) keep the words.
    expect(lineBadgeSlots(entry({ user: { id: "42", login: "a", displayName: "a", roles: ["vip"] } })).map((s) => s.kind === "words" && s.badge.label)).toEqual(
      ["vip"],
    );
  });

  it("asks once per picture, keeps a bounded number, and asks for a missed one again after a while", () => {
    const cache = new PictureCache({ entries: 2, chars: 60, retryMs: 1000 });
    const a = pictureKey({ kind: "emote", id: "25", animated: false, theme: "dark" });
    const b = pictureKey({ kind: "badge", setId: "vip", version: "1", channel: "1001" });
    const c = pictureKey({ kind: "cheermote", prefix: "cheer", tier: 100, animated: true, theme: "light" });
    expect(new Set([a, b, c, pictureKey({ kind: "emote", id: "25", animated: true, theme: "dark" })]).size).toBe(4);

    expect(cache.shouldAsk(a, 0)).toBe(true);
    cache.put(a, { picture: "data:image/png;base64,AAAA" }, 0);
    cache.put(b, { picture: "data:image/png;base64,BBBB", title: "VIP" }, 0);
    expect(cache.shouldAsk(a, 0)).toBe(false);
    expect(cache.answer(a)?.picture).toBe("data:image/png;base64,AAAA");
    // a was used last, so b goes when c comes in.
    cache.put(c, { picture: "data:image/png;base64,CCCC" }, 0);
    expect(cache.size().entries).toBe(2);
    expect(cache.answer(b)).toBeNull();
    // Too big for the size bound: older ones go until it fits.
    cache.put(b, { picture: `data:image/png;base64,${"B".repeat(18)}` }, 0);
    expect(cache.size()).toEqual({ entries: 1, chars: 40 });

    // A miss (with a cheer's colour) is remembered, and asked again after retryMs.
    cache.put(c, { picture: null, colour: "#9c3ee8" }, 10);
    cache.put(a, null, 10);
    expect(cache.answer(c)).toEqual({ picture: null, colour: "#9c3ee8" });
    expect(cache.shouldAsk(a, 500)).toBe(false);
    expect(cache.shouldAsk(a, 1010)).toBe(true);
  });

  it("names a cheer by its words without the amount", () => {
    expect(cheerName({ text: "Cheer100", prefix: "cheer", bits: 100 })).toBe("Cheer");
    expect(cheerName({ text: "100", prefix: "cheer", bits: 100 })).toBe("cheer");
  });
});
