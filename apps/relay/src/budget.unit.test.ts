import { describe, expect, it } from "vitest";
import { APP_BUCKET, counted, countOf, dayOf, endOfDay, PAGE_BUCKET, spend, type Bucket, type Today } from "./budget.js";
import { overHttp, withHsts } from "./http.js";

const DAY = 24 * 60 * 60 * 1000;

describe("what one connection may send", () => {
  it("runs out when it sends faster than the bucket fills, and fills again up to its most", () => {
    let bucket: Bucket | null = { left: 3, at: 0 };
    for (let i = 0; i < 3; i++) bucket = spend(bucket!, 0, 1, 5);
    expect(bucket).toEqual({ left: 0, at: 0 });
    expect(spend(bucket!, 999, 1, 5)).toBeNull();
    expect(spend(bucket!, 1000, 1, 5)).toEqual({ left: 0, at: 1000 });
    expect(spend(bucket!, 60 * 60_000, 1, 5)).toEqual({ left: 4, at: 60 * 60_000 });
    // A clock that went back gives nothing.
    expect(spend({ left: 1, at: 5000 }, 0, 1, 5)).toEqual({ left: 0, at: 0 });
  });

  it("never closes ShowSteward's own app or page at the most they send", () => {
    // sessions.ts: for each page once a second, the chat in one frame and up to three views; with every channel's most pages.
    for (const pages of [1, 5, 20]) {
      let bucket: Bucket | null = { left: APP_BUCKET.start, at: 0 };
      const perSecond = Math.min(APP_BUCKET.mostPerSecond, APP_BUCKET.perSecond + pages * APP_BUCKET.perPagePerSecond);
      for (let at = 1000; at <= 10 * 60_000 && bucket; at += 1000)
        for (let i = 0; i < pages * 4 && bucket; i++) bucket = spend(bucket, at, perSecond, APP_BUCKET.start);
      expect(bucket).not.toBeNull();
    }
    // Somebody pressing two buttons a second for a minute and a half.
    let bucket: Bucket | null = { left: PAGE_BUCKET.start, at: 0 };
    for (let at = 500; at <= 90_000 && bucket; at += 500) bucket = spend(bucket, at, PAGE_BUCKET.perSecond, PAGE_BUCKET.most);
    expect(bucket).not.toBeNull();
  });
});

describe("what an object counts for the day", () => {
  it("counts each kind apart up to its most, and starts again at midnight UTC", () => {
    const at = 20_000 * DAY + 5000;
    let today: Today | null = counted(undefined, at, "lists", 2);
    today = counted(today!, at, "claims", 1);
    today = counted(today!, at, "lists", 2);
    expect(today).toEqual({ day: 20_000, counts: { lists: 2, claims: 1 } });
    expect(counted(today!, at, "lists", 2)).toBeNull();
    expect(counted(today!, at, "chosen", 10, 11)).toBeNull();
    const next = endOfDay(dayOf(at));
    expect(next).toBe(20_001 * DAY);
    expect(countOf(today!, next, "lists")).toBe(0);
    expect(counted(today!, next, "lists", 2)).toEqual({ day: 20_001, counts: { lists: 1 } });
  });
});

describe("what comes over http", () => {
  it("is sent to https when it is a page, and refused when it carries a key or a message", () => {
    const page = overHttp(new Request("http://showsteward.com/sounds/comedymonkey?a=1"))!;
    expect([page.status, page.headers.get("location")]).toEqual([301, "https://showsteward.com/sounds/comedymonkey?a=1"]);
    for (const request of [
      new Request("http://showsteward.com/k/abc", { method: "POST", body: "data=x" }),
      new Request("http://showsteward.com/v1/mods/channels", { headers: { authorization: "Bearer abc" } }),
      new Request("http://showsteward.com/v1/sounds", { method: "PUT", body: "{}" }),
    ])
      expect(overHttp(request)!.status).toBe(403);
    expect(overHttp(new Request("https://showsteward.com/mods"))).toBeNull();
    // The tests' relay on this computer.
    expect(overHttp(new Request("http://127.0.0.1:1234/mods"))).toBeNull();
  });

  it("is told to use https for a year, whatever the answer", async () => {
    const answer = withHsts(new Response("no", { status: 404, headers: { "cache-control": "no-store" } }));
    expect([answer.status, answer.headers.get("cache-control"), answer.headers.get("strict-transport-security")]).toEqual([
      404,
      "no-store",
      "max-age=31536000",
    ]);
    expect(await answer.text()).toBe("no");
  });
});
