import { LOOK_PICTURE_LIMITS } from "@showsteward/protocol";
import { describe, expect, it, vi } from "vitest";
import { fakeTimers } from "../testing/fakes.js";
import { createLookPictures, PICTURES, pictureType } from "./pictures.js";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);

function setup(answer: (path: string, init?: RequestInit) => Promise<Response>) {
  const timers = fakeTimers();
  const asked: string[] = [];
  const pictures = createLookPictures({
    timers,
    fit: (picture) => Promise.resolve(picture),
    readOwn: (blob) => Promise.resolve({ blob, width: 1, height: 1 }),
    fetch: ((path: string, init?: RequestInit) => (asked.push(path), answer(path, init))) as typeof fetch,
  });
  const heard: [string, string | null][] = [];
  const get = (path: string) => pictures.get(path, (picture) => void heard.push([path, picture?.type ?? null]))?.type;
  /** This many answers have been heard: a picture is read over a few turns of the event loop. */
  const told = (count: number) => vi.waitFor(() => expect(heard).toHaveLength(count), { timeout: 5_000, interval: 1 });
  return { timers, asked, get, heard, told };
}

describe("Twitch's pictures for chat looks", () => {
  it("asks for each once, however many messages want it, and has it at once after that", async () => {
    const p = setup(() => Promise.resolve(new Response(PNG)));
    expect([p.get("a"), p.get("a")]).toEqual([undefined, undefined]);
    await p.told(2);
    expect(p.heard).toEqual([
      ["a", "image/png"],
      ["a", "image/png"],
    ]);
    expect([p.get("a"), p.asked]).toEqual(["image/png", ["a"]]);
  });

  it("gives up on one that is missing, too big, not a picture or too slow, and asks again only after a minute", async () => {
    const stopped = vi.fn();
    const p = setup((path, init) => {
      if (path === "slow") {
        init?.signal?.addEventListener("abort", stopped);
        return new Promise(() => undefined);
      }
      if (path === "huge") {
        // It never says how long it is, and would go on for ever.
        const body = new ReadableStream({ pull: (c) => void c.enqueue(new Uint8Array(256 * 1024)) });
        return Promise.resolve(new Response(body));
      }
      if (path === "page") return Promise.resolve(new Response("<svg onload=alert(1)>", { headers: { "Content-Type": "image/png" } }));
      return path === "gone" ? Promise.resolve(new Response(null, { status: 404 })) : Promise.reject(new Error("no"));
    });
    const all = ["gone", "huge", "page", "broken", "slow"];
    for (const path of all) p.get(path);
    await p.told(4);
    expect(p.heard.map(([path]) => path).sort()).toEqual(["broken", "gone", "huge", "page"]);
    p.timers.advance(PICTURES.timeMs);
    await p.told(5);
    expect(stopped).toHaveBeenCalledOnce();
    expect(p.heard).toHaveLength(5);
    expect(p.heard.every(([, type]) => type === null)).toBe(true);
    for (const path of all) p.get(path);
    expect(p.asked).toHaveLength(5);
    p.timers.advance(PICTURES.againMs);
    p.get("gone");
    expect(p.asked).toHaveLength(6);
  });

  it("lets go of an answer that isn't a picture's, which the browser would keep on its way", async () => {
    const letGo = vi.fn();
    const p = setup(() => Promise.resolve(new Response(new ReadableStream({ cancel: letGo }), { status: 404 })));
    p.get("gone");
    await p.told(1);
    expect(p.heard).toEqual([["gone", null]]);
    expect(letGo).toHaveBeenCalledOnce();
  });

  it("asks for a few at once, lets only so many wait, and keeps a bounded number", async () => {
    let open: (() => void)[] = [];
    const p = setup(() => new Promise((done) => open.push(() => done(new Response(PNG)))));
    for (let i = 0; i < PICTURES.atOnce + PICTURES.waiting + 5; i++) p.get(`p${i}`);
    expect(p.asked).toHaveLength(PICTURES.atOnce);
    expect(p.heard).toHaveLength(5);
    const answered = async () => {
      while (open.length > 0) {
        const now = open;
        open = [];
        const heard = p.heard.length + now.length;
        for (const go of now) go();
        await p.told(heard);
      }
    };
    await answered();
    const first = PICTURES.atOnce + PICTURES.waiting;
    expect(p.asked).toHaveLength(first);
    expect(p.get("p0")).toBe("image/png");

    // Ten more than are kept: the ten used longest ago go, and p0 was used just now.
    for (let i = 0; i < PICTURES.kept + 10 - first; i++) p.get(`q${i}`);
    await answered();
    const asked = p.asked.length;
    expect(["p0", "p11", "q0"].map(p.get)).toEqual(["image/png", "image/png", "image/png"]);
    expect(p.asked).toHaveLength(asked);
    expect(["p1", "p10"].map(p.get)).toEqual([undefined, undefined]);
    expect(p.asked.slice(asked)).toEqual(["p1", "p10"]);
    expect(LOOK_PICTURE_LIMITS.bytes).toBeLessThan(PICTURES.bytesKept);
  });

  it("knows a picture by its own bytes", () => {
    const of = (text: string) => pictureType(Uint8Array.from(text, (c) => c.charCodeAt(0)));
    expect([of("GIF89a.."), of("RIFF....WEBP"), of("\xff\xd8\xff"), of("<svg>"), of("RIFF....WAVE"), of("")]).toEqual([
      "image/gif",
      "image/webp",
      "image/jpeg",
      null,
      null,
      null,
    ]);
  });
});
