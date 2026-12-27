import { mkdtemp, readFile, rm } from "node:fs/promises";
import { isIP } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { ASSISTANT_FILE_LIMITS } from "@showsteward/protocol";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createDownload } from "./asset-download.js";

let dir: string;
beforeAll(async () => void (dir = await mkdtemp(path.join(tmpdir(), "showsteward-download-"))));
afterAll(() => rm(dir, { recursive: true, force: true }));

const HOSTS: Record<string, string[]> = {
  "fonts.example": ["93.184.216.34", "2606:2800:220:1::1"],
  "home.example": ["93.184.216.34", "192.168.1.1"],
  "zero.example": ["0.0.0.0"],
};
interface Answer {
  status?: number;
  location?: string;
  body?: Readable;
}
/** `asked`: every address requested. `reached`: the computers each request was tied to. */
function internet(answers: Record<string, () => Answer>) {
  const asked: string[] = [];
  const reached: string[][] = [];
  const get = createDownload({
    send: (url, addresses) => {
      asked.push(url);
      reached.push(addresses.map((each) => each.address));
      const { status = 200, location = null, body = Readable.from([]) } = answers[url]!();
      return Promise.resolve({ status, statusText: "", location, body });
    },
    addresses: (url) => {
      const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
      const found = isIP(host) ? [host] : HOSTS[host];
      return found ? Promise.resolve(found.map((address) => ({ address, family: isIP(address) }))) : Promise.reject(new Error("ENOTFOUND"));
    },
  });
  return { asked, reached, get: (url: string) => get(url, path.join(dir, "file")) };
}
const sentTo = (location: string) => (): Answer => ({ status: 302, location });

it("fetches a file, also where it is sent on to another address, only from the computers that were judged", async () => {
  const { asked, reached, get } = internet({
    "https://fonts.example/a": sentTo("/b.woff2"),
    "https://fonts.example/b.woff2": () => ({ body: Readable.from([Buffer.from("the font")]) }),
  });
  await get("https://fonts.example/a");
  expect(await readFile(path.join(dir, "file"), "utf8")).toBe("the font");
  expect(asked).toEqual(["https://fonts.example/a", "https://fonts.example/b.woff2"]);
  expect(reached).toEqual([HOSTS["fonts.example"], HOSTS["fonts.example"]]);
});

it("never asks this computer or the home network, by any name, nor anything that isn't https", async () => {
  const { asked, get } = internet({
    "https://fonts.example/away": sentTo("https://127.0.0.1/key"),
    "https://fonts.example/plain": sentTo("http://fonts.example/"),
  });
  for (const url of [
    "https://127.0.0.1/",
    "https://[::1]/",
    "https://[::ffff:10.0.0.1]/",
    "https://192.168.1.1/",
    "https://100.100.1.1/",
    "https://2130706433/",
    "https://[fd00::1]/",
    "https://[2002:7f00:1::]/",
    "https://[64:ff9b::a00:1]/",
    "https://home.example/",
    "https://zero.example/",
  ])
    await expect(get(url), url).rejects.toThrow("the home network");
  for (const url of ["http://fonts.example/", "file:///C:/key.txt", "https://me:secret@fonts.example/", "fonts"])
    await expect(get(url), url).rejects.toThrow("downloaded");
  await expect(get("https://nowhere.example/")).rejects.toThrow("couldn't find");
  expect(asked).toEqual([]);
  await expect(get("https://fonts.example/away")).rejects.toThrow("the home network");
  await expect(get("https://fonts.example/plain")).rejects.toThrow("sent on");
  expect(asked).toHaveLength(2);
});

it("stops at a file that is too big, one that isn't there and one sent round in circles", async () => {
  const piece = new Uint8Array(10 * 1024 * 1024);
  let given = 0;
  function* pieces() {
    for (;;) {
      given++;
      yield piece;
    }
  }
  const endless = (): Answer => ({ body: Readable.from(pieces()) });
  const { get } = internet({
    "https://fonts.example/big": endless,
    "https://fonts.example/gone": () => ({ status: 404 }),
    "https://fonts.example/round": sentTo("https://fonts.example/round"),
  });
  await expect(get("https://fonts.example/big")).rejects.toThrow("bigger than 50 MB");
  expect(given * piece.byteLength).toBeLessThan(ASSISTANT_FILE_LIMITS.downloadBytes * 2);
  await expect(get("https://fonts.example/gone")).rejects.toThrow("answered 404");
  await expect(get("https://fonts.example/round")).rejects.toThrow("too many times");
});
