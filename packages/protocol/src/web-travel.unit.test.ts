/** Web request steps as they leave this PC or come to it (the fifth review, WEB5-1 and WEB5-4). */
import { describe, expect, it } from "vitest";
import { actionStepsOf, needsLook } from "./needs-look.js";
import { actionTreeSchema } from "./rules.js";
import { ADDRESS_KEY_LEFT_OUT, LEFT_OUT_SECRET_REF } from "./web-and-programs.js";
import { addressWithoutKeys, forAnotherComputerTree, needsWebKey, webStepsForBundle, withoutWebKeys } from "./web-travel.js";

const K = ADDRESS_KEY_LEFT_OUT;

describe("an address in a file", () => {
  it("loses the keys in it: a webhook's token, a key after /key/, a query value named like a key, and anything long and random", () => {
    const cases: [string, string][] = [
      [`https://discord.com/api/webhooks/123456789012345678/${"aB3-".repeat(16)}`, `https://discord.com/api/webhooks/123456789012345678/${K}`],
      ["https://discordapp.com/api/webhooks/1/abc", `https://discordapp.com/api/webhooks/1/${K}`],
      ["https://hooks.slack.com/services/T000/B000/XXXX", `https://hooks.slack.com/services/${K}/${K}/${K}`],
      ["https://maker.ifttt.com/trigger/follow/with/key/dXyZ12abQR", `https://maker.ifttt.com/trigger/follow/with/key/${K}`],
      ["https://board.example.com/api/donations?key=abc123&who={user}&page=2", `https://board.example.com/api/donations?key=${K}&who={user}&page=2`],
      ["https://hooks.zapier.com/hooks/catch/123456/a8Bc3dE9fG2hJ7kL1mN0pQ", `https://hooks.zapier.com/hooks/catch/123456/${K}`],
      ["http://127.0.0.1:8080/scene/Brb", "http://127.0.0.1:8080/scene/Brb"],
      ["https://board.example.com/api/{user}/total", "https://board.example.com/api/{user}/total"],
      ["https://board.example.com", "https://board.example.com"],
      // A user name and password typed before the site, one with an @ in it too.
      ["https://admin:hunter2pass@home.example.com/api/run", "https://home.example.com/api/run"],
      ["https://admin:p@ss@home.example.com", "https://home.example.com"],
      ["https://home.example.com/users/@sam", "https://home.example.com/users/@sam"],
    ];
    for (const [url, out] of cases) expect(addressWithoutKeys(url), url).toBe(out);
  });
});

describe("a tree in a set-up file or a rule file", () => {
  it("holds its web requests, makes a key header nobody locked one to type again, and takes the program out", () => {
    const tree = actionTreeSchema.parse({
      type: "sequence",
      stopOnError: false,
      steps: [
        {
          type: "action",
          action: "web.request",
          params: {
            url: "https://board.example.com/hook?token=t0k3n-abc-123",
            headers: [
              { name: "Content-Type", value: "application/json", secretRef: null, hint: null },
              { name: "Authorization", value: "Bearer sk-live-abcd", secretRef: null, hint: null },
              { name: "X-Plain", value: "Bearer looks-like-one", secretRef: null, hint: null },
              { name: "X-Kept", value: "", secretRef: "a1b2c3d4e5f6", hint: "4f2a" },
            ],
          },
        },
        { type: "action", action: "program.run", params: { program: "C:\\Tools\\lights.exe", args: "--go", startIn: "C:\\Tools" } },
        { type: "action", action: "chat.send", params: { text: "hi" } },
      ],
    });
    const [web, program, chat] = actionStepsOf(forAnotherComputerTree(tree));
    expect(needsLook(web!.params)).toBe(true);
    expect(needsLook(chat!.params)).toBe(false);
    expect(web!.params.url).toBe(`https://board.example.com/hook?token=${K}`);
    expect(web!.params.headers).toEqual([
      { name: "Content-Type", value: "application/json", secretRef: null, hint: null },
      { name: "Authorization", value: "", secretRef: LEFT_OUT_SECRET_REF, hint: null },
      { name: "X-Plain", value: "", secretRef: LEFT_OUT_SECRET_REF, hint: null },
      { name: "X-Kept", value: "", secretRef: "a1b2c3d4e5f6", hint: "4f2a" },
    ]);
    expect(program!.params).toMatchObject({ program: null, startIn: null, args: "--go" });
  });
});

describe("a whole backup", () => {
  const step = (params: object) => ({ type: "action", action: "web.request", params });
  const at = (url: string, headers: object[] = []) => step({ url, headers, body: "hi" });

  it("loses the keys of every web request, wherever it is, keeps everything else, and says afterwards which need theirs again", () => {
    const area = (url: string, headers: object[] = []) => ({
      stored: { "p-1": { rules: { schemaVersion: 1, data: { rules: [{ name: "Raid", actions: { type: "sequence", steps: [at(url, headers)] } }] } } } },
      note: "https://hooks.slack.com/services/T000/B000/XXXX",
    });
    const out = withoutWebKeys(area("https://hooks.slack.com/services/T000/B000/XXXX", [{ name: "Authorization", value: "Bearer abc", secretRef: null }]));
    expect(out).toEqual(
      area(`https://hooks.slack.com/services/${K}/${K}/${K}`, [{ name: "Authorization", value: "", secretRef: LEFT_OUT_SECRET_REF, hint: null }]),
    );
    expect(needsWebKey(out)).toBe(true);
    // A header kept secret on this PC stays with its reference, and an address with no key is as it was.
    const plain = area("https://board.example.com/scene/Brb", [{ name: "X-Key", value: "", secretRef: "a1b2c3", hint: "4f2a" }]);
    expect(withoutWebKeys(plain)).toEqual(plain);
    expect(needsWebKey(plain)).toBe(false);
    expect(needsWebKey(at("https://board.example.com", [{ name: "X-Key", value: "", secretRef: LEFT_OUT_SECRET_REF }]))).toBe(true);
  });
});

describe("a support bundle", () => {
  it("keeps only the site of every web request, wherever it is, and leaves out header values and the body", () => {
    const out = webStepsForBundle({
      rules: {
        data: {
          rules: [
            {
              actions: {
                type: "action",
                action: "web.request",
                params: { url: "https://a.example/x/secret?k=1", headers: [{ name: "A", value: "v" }], body: "b" },
              },
            },
          ],
        },
      },
      shows: { data: [{ type: "action", action: "chat.send", params: { text: "https://keep.example/visible" } }] },
    });
    expect(JSON.stringify(out)).toBe(
      JSON.stringify({
        rules: {
          data: {
            rules: [
              {
                actions: {
                  type: "action",
                  action: "web.request",
                  params: { url: "https://a.example/…", headers: [{ name: "A", value: "(left out)" }], body: "(left out)" },
                },
              },
            ],
          },
        },
        shows: { data: [{ type: "action", action: "chat.send", params: { text: "https://keep.example/visible" } }] },
      }),
    );
  });
});
