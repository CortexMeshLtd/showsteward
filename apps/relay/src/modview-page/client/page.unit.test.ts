import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MODVIEW_CLIENT, MODVIEW_CLIENT_DIGEST, MODVIEW_CLIENT_INPUTS } from "../client.generated.js";
import { renderModViewPage } from "../page.js";
import { readOptions } from "./options.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..", "..", "..", "..");

describe("the page's script (client.generated.ts)", () => {
  // The same hash as scripts/modview-page.mjs's digestOf.
  it("was made from the files as they are now: run pnpm --filter @showsteward/relay modview-page if not", () => {
    const hash = createHash("sha256");
    for (const input of [...MODVIEW_CLIENT_INPUTS].sort()) {
      hash.update(input);
      hash.update("\0");
      hash.update(readFileSync(path.join(REPO, input)));
      hash.update("\0");
    }
    expect(hash.digest("base64url")).toBe(MODVIEW_CLIENT_DIGEST);
  });

  it("was made from every file of the page's script", () => {
    const sources = (folder: string): string[] =>
      readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? sources(path.join(folder, entry.name))
          : entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")
            ? [path.relative(REPO, path.join(folder, entry.name)).replaceAll("\\", "/")]
            : [],
      );
    const inputs = new Set(MODVIEW_CLIENT_INPUTS);
    // screen.ts and types.ts are types only, which esbuild doesn't list, and fake-dom.ts is for the tests.
    const missing = sources(HERE).filter((file) => !inputs.has(file) && !/\/(types|screen|fake-dom)\.ts$/.test(file));
    expect(missing).toEqual([]);
    expect(MODVIEW_CLIENT_INPUTS).toContain("packages/protocol/src/modview.ts");
  });
});

describe("the page's shell", () => {
  const options = {
    nonce: "abc123nonce",
    channel: "streamer",
    clientId: "abcdefghijklmnopqrstuvwxyz0123",
    twitchAuthBase: "https://id.twitch.tv",
    twitchApiBase: "https://api.twitch.tv",
    redirectUri: "https://relay.example/mods/",
  };

  it("has one style and one script, both with the nonce, and the options as data", () => {
    const html = renderModViewPage(options);
    expect(html.match(/<style nonce="abc123nonce">/g)).toHaveLength(1);
    expect(html.match(/<script nonce="abc123nonce">/g)).toHaveLength(1);
    expect(html).toContain("<title>Mod view for streamer · ShowSteward</title>");
    expect(html).toContain(MODVIEW_CLIENT);
    const data = /<script type="application\/json" id="mv-options">(.*?)<\/script>/s.exec(html)?.[1];
    expect(readOptions(data)).toEqual({
      channel: "streamer",
      clientId: options.clientId,
      twitchAuthBase: options.twitchAuthBase,
      twitchApiBase: options.twitchApiBase,
      redirectUri: options.redirectUri,
    });
    // Nothing in the shell itself loads from anywhere (the script's own strings are zod's and links for people).
    expect(html.replace(MODVIEW_CLIENT, "")).not.toMatch(/https?:\/\/(?!id\.twitch\.tv|api\.twitch\.tv|relay\.example)/);
  });

  it("can't be broken out of by what it is given", () => {
    const html = renderModViewPage({ ...options, nonce: '"><script>x', redirectUri: "https://relay.example/</script><script>alert(1)</script>" });
    expect(html).not.toContain('"><script>x');
    expect(html).not.toContain("</script><script>alert(1)");
    expect(html.match(/<\/script>/g)).toHaveLength(2);
    expect(html).toContain("\\u003c/script\\u003e");
  });

  it("has nothing in its script that would end the script element", () => {
    expect(MODVIEW_CLIENT).not.toMatch(/<\/script/i);
    expect(MODVIEW_CLIENT).not.toContain("<!--");
  });
});
