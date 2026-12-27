import { describe, expect, it } from "vitest";
import { createRedactor } from "./redact.js";

// All values are fake. A 30-character lowercase/digit string is shaped like a Twitch token.
const FAKE_TWITCH_TOKEN = "fake0token1abc2def3ghi4jkl5mno";
const FAKE_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.ZmFrZXNpZ25hdHVyZQ";

describe("redaction rules: strings", () => {
  const cases: [rule: string, input: string, expected: string][] = [
    ["twitch oauth", `PASS oauth:${FAKE_TWITCH_TOKEN}`, "PASS oauth:[redacted]"],
    ["bearer header", "Authorization: Bearer fakeBearerValue1234567890", "Authorization: Bearer [redacted]"],
    ["jwt", `id token ${FAKE_JWT} received`, "id token [redacted:jwt] received"],
    ["bare twitch-shaped token", `refreshed ${FAKE_TWITCH_TOKEN} ok`, "refreshed [redacted:token] ok"],
    ["hex digest", "sig 0123456789abcdef0123456789abcdef end", "sig [redacted:token] end"],
    ["base64 key", "key is Zm9vQmFy0123QUJDREVGR0hJSktMTU5PUFFS9x", "key is [redacted:token]"],
    ["key=value in text", "retry with client_secret=notARealSecretValue", "retry with client_secret=[redacted]"],
    ["json text in an error", 'body {"access_token":"notARealAccessToken","expires_in":3600}', 'body {"access_token":"[redacted]","expires_in":3600}'],
    ["email", "receipt sent to viewer.fake+tag@example.co.uk today", "receipt sent to [redacted:email] today"],
    ["overlay ?token=", "http://127.0.0.1:4800/overlay?scene=main&token=FAKEOVERLAY", "http://127.0.0.1:4800/overlay?scene=main&token=[redacted]"],
    ["oauth code in redirect", "http://localhost:3000/cb?code=fakeauthcode&state=fakestate", "http://localhost:3000/cb?code=[redacted]&state=[redacted]"],
    ["url userinfo", "wss://fakeuser:fakepass@example.com/ws", "wss://[redacted]@example.com/ws"],
    [
      "windows profile path",
      "open C:\\Users\\Fake Person\\AppData\\Roaming\\ShowSteward\\settings.json",
      "open C:\\Users\\<user>\\AppData\\Roaming\\ShowSteward\\settings.json",
    ],
    ["windows profile path, forward slashes", "d:/Users/fakeuser/Music", "d:/Users/<user>/Music"],
    ["home path", "read /home/fakeuser/.config/showsteward", "read /home/<user>/.config/showsteward"],
    // Must NOT be redacted: ordinary IDs, times, names, paths and words.
    ["keeps uuid", "message_id 00000000-1111-2222-3333-444444444444", "message_id 00000000-1111-2222-3333-444444444444"],
    ["keeps numeric twitch ids", "broadcaster 123456789012 raid from 987654321", "broadcaster 123456789012 raid from 987654321"],
    ["keeps timestamps", "at 2026-12-17T10:00:00.000Z took 1532ms", "at 2026-12-17T10:00:00.000Z took 1532ms"],
    ["keeps scene names", "switched to scene Intermission2024Background", "switched to scene Intermission2024Background"],
    ["keeps words about tokens", "Refreshing token: attempt 2 of 5", "Refreshing token: attempt 2 of 5"],
    ["keeps app paths", "loaded packages/core/src/diagnostics/index.ts", "loaded packages/core/src/diagnostics/index.ts"],
    ["keeps web url paths", "GET https://example.com/home/page", "GET https://example.com/home/page"],
  ];

  it.each(cases)("%s", (_rule, input, expected) => {
    const r = createRedactor();
    expect(r.string(input)).toBe(expected);
    expect(r.string(expected)).toBe(expected); // idempotent: a second pass changes nothing
  });
});

describe("paths of ShowSteward's own code, in a folder with digits in its name (REDACT-LONG-PATH)", () => {
  const FOLDER = "E:\\Projects\\proof2\\copy-a1b2c3 of 4\\ShowSteward\\packages\\core\\src\\diagnostics";
  const PLAIN = "E:/Projects/proof2/copy-a1b2c3 of 4/ShowSteward/packages";
  const ADDRESS = "file:///E:/Projects/proof2/copy-a1b2c3%20of%204/ShowSteward/packages";
  const own = createRedactor({ codeFolder: FOLDER });
  const LONG = "E:/Streams/proof2/a1b2c3/ShowSteward/packages";
  const long = createRedactor({ codeFolder: `${LONG}/core/src/diagnostics` });

  it("keeps the file names in a stack", () => {
    // Taken for a token whole when it is not known to be the app's own folder: the fault.
    const line = `    at boot (${LONG}/core/src/app/main.ts:12:5)`;
    expect(createRedactor({ codeFolder: "D:/elsewhere" }).string(line)).toBe("    at boot (E:[redacted:token].ts:12:5)");
    for (const text of [
      line,
      `    at boot (file:///${LONG}/core/src/app/main.ts:12:5)`,
      `    at draw (${LONG.toLowerCase()}/player/src/looks/frames.ts:3:1)`, // another package, and Windows takes any case
    ])
      expect(long.string(text)).toBe(text);
    for (const text of [`at (${PLAIN}/core/src/app/main.ts:12:5)`, `at (${ADDRESS}/core/src/app/main.ts:12:5)`]) expect(own.string(text)).toBe(text);
    // On a Mac or Linux.
    const unix = "/opt/proof2/a1b2c3/ShowSteward/packages";
    expect(createRedactor({ codeFolder: `${unix}/core/src` }).string(`at (${unix}/core/src/app/main.ts:1:1)`)).toBe(`at (${unix}/core/src/app/main.ts:1:1)`);
  });

  const HEX = "0123456789abcdef0123456789abcdef";
  const BASE64 = "Zm9vQmFy0123QUJDREVGR0hJSktMTU5PUFFS9x";
  const SLASHED = "Zm9vQmFy/0123QUJD/REVGR0hJ/SktMTU5PUFFS9x";
  const DASHED = "ab1c-d2ef-3gh4-i5jk-6"; // too short to be caught alone, caught in a long path
  it.each([
    ["a folder in it", (s: string) => `${LONG}/core/${s}/main.ts`],
    ["a file name in it", (s: string) => `${LONG}/core/src/${s}.json`],
    ["a file name stuck to a word", (s: string) => `${LONG}/core/src/key-${s}.json`],
    ["a file: address of it", (s: string) => `file:///${LONG}/core/${s}`],
    ["a web address's path", (s: string) => `https://example.com/proof2/a1b2c3/ShowSteward/${s}/hook`],
    ["a query on a file address of it", (s: string) => `file:///${LONG}/index.html?x=/${LONG}/${s}`],
    ["text just after it", (s: string) => `${LONG}/ ${s}`],
    ["text just before it", (s: string) => `${s} ${LONG}/core`],
    ["another folder's path", (s: string) => `E:/Streams/proof3/a1b2c3/ShowSteward/${s}`],
  ])("still takes a token out of %s", (_where, at) => {
    for (const secret of [FAKE_TWITCH_TOKEN, HEX, BASE64, SLASHED]) {
      const out = long.string(at(secret));
      expect(out).toContain("[redacted:token]");
      for (const part of secret.split("/")) expect(out).not.toContain(part);
      expect(long.string(out)).toBe(out);
      // Never more than is taken out with the folder not known, and what is kept is only the folder.
      expect(createRedactor({ codeFolder: "D:/elsewhere" }).string(at(secret))).not.toContain(secret);
    }
  });

  it("still takes out a token only a long path gives away, a token in a query, and one that is the folder's own name", () => {
    expect(long.string(`${LONG}/core/${DASHED}`)).toBe("E:[redacted:token]");
    expect(long.string(`file:///${LONG}/index.html?token=abc&x=1`)).toBe(`file:///${LONG}/index.html?token=[redacted]&x=1`);
    const named = createRedactor({ codeFolder: `E:/${FAKE_TWITCH_TOKEN}/ShowSteward/core` });
    expect(named.string(`E:/${FAKE_TWITCH_TOKEN}/ShowSteward/core/main.ts`)).toBe("E:[redacted:token].ts");
    long.addSecret("hunter-two");
    expect(long.string(`${LONG}/core/hunter-two/main.ts`)).toBe(`${LONG}/core/[redacted:secret]/main.ts`);
  });

  it("counts whole folders of its own path only", () => {
    for (const other of ["E:/Streams/proof2/a1b2c3d4/ShowSteward/packages/core", "E:/Streams/proof22/a1b2c3/ShowSteward/packages/core"])
      expect(long.string(`${other}/src/main.ts`)).toBe("E:[redacted:token].ts");
  });

  it("takes the Windows user name out of its own path too, and keeps the rest", () => {
    const home = "C:/Users/bob2 b3/a1b2c3d4/ShowSteward/packages/core";
    const redactor = createRedactor({ codeFolder: `${home}/src/diagnostics`.replaceAll("/", "\\") });
    const kept = "C:/Users/<user>/a1b2c3d4/ShowSteward/packages/core/src/app/main.ts:1:1";
    expect(redactor.string(`${home}/src/app/main.ts:1:1`)).toBe(kept);
    expect(redactor.string(`file:///${home.replace(" ", "%20")}/src/app/main.ts:1:1`)).toBe(`file:///${kept}`);
    expect(redactor.string(`${home}/src/app/main.ts`.replaceAll("/", "\\"))).toBe(kept.slice(0, -4).replaceAll("/", "\\"));
    expect(redactor.string(`${home}/${FAKE_TWITCH_TOKEN}`)).toBe("C:/Users/<user>[redacted:token]");
  });
});

describe("redaction rules: structured values", () => {
  it("redacts by key name at any depth and in arrays, keeping presence flags and ordinary fields", () => {
    const r = createRedactor();
    const out = r.value({
      user: { login: "fake_streamer", id: "123456" },
      Access_Token: "plainwords",
      nested: { deeper: [{ refreshToken: "x1", clientSecret: { v: 1 } }] },
      headers: { Authorization: "whatever", "Set-Cookie": "a=b" },
      kofi: {
        verification_token: "00000000-aaaa-bbbb-cccc-000000000000",
        from_name: "Fake Donor",
        email: "fake@example.com",
        shipping: { street_address: "1 Fake Street", telephone: "+44 0000 000000" },
        discord_userid: "000000000000000000",
      },
      hasToken: true,
      password: "",
      tokenExpiresAt: "2026-12-17T10:00:00.000Z",
      key: 42,
    });
    expect(out).toEqual({
      user: { login: "fake_streamer", id: "123456" },
      Access_Token: "[redacted:secret]",
      nested: { deeper: [{ refreshToken: "[redacted:secret]", clientSecret: "[redacted:secret]" }] },
      headers: { Authorization: "[redacted:secret]", "Set-Cookie": "[redacted:secret]" },
      kofi: {
        verification_token: "[redacted:secret]",
        from_name: "Fake Donor",
        email: "[redacted:personal]",
        shipping: "[redacted:personal]",
        discord_userid: "[redacted:personal]",
      },
      hasToken: true,
      password: "",
      tokenExpiresAt: "2026-12-17T10:00:00.000Z",
      key: "[redacted:secret]",
    });
  });

  it("scrubs runtime-registered secrets everywhere, including error messages, stacks and causes", () => {
    const r = createRedactor();
    r.addSecret("fake-obs pw"); // short, word-like: no pattern would catch it
    r.addSecret("abc"); // too short to register: ignored
    const err = new Error("auth failed for fake-obs pw", { cause: new Error("socket said fake-obs pw") });
    err.stack = `Error: auth failed for fake-obs pw\n    at connect (C:\\Users\\fakeuser\\showsteward\\obs.js:1:1)`;
    const out = r.value({ err, url: "ws://127.0.0.1:4455/?p=fake-obs%20pw", note: "abc stays" }) as Record<string, Record<string, unknown>>;

    expect(out.err).toEqual({
      name: "Error",
      message: "auth failed for [redacted:secret]",
      stack: "Error: auth failed for [redacted:secret]\n    at connect (C:\\Users\\<user>\\showsteward\\obs.js:1:1)",
      cause: expect.objectContaining({ name: "Error", message: "socket said [redacted:secret]" }) as unknown,
    });
    expect(JSON.stringify(out)).not.toContain("fake-obs pw");
    expect(out.url).toBe("ws://127.0.0.1:4455/?p=[redacted:secret]"); // URL-encoded form too
    expect(out.note).toBe("abc stays");
    expect(r.secretCount()).toBe(1);
  });

  it("returns JSON-safe copies: cycles, dates, bigints and binary data", () => {
    const r = createRedactor();
    const loop: Record<string, unknown> = { name: "loop" };
    loop.self = loop;
    const out = r.value({ loop, when: new Date("2026-12-17T00:00:00.000Z"), big: 10n, buf: new Uint8Array(4) });
    expect(out).toEqual({ loop: { name: "loop", self: "[circular]" }, when: "2026-12-17T00:00:00.000Z", big: "10", buf: "[binary 4 bytes]" });
  });
});
