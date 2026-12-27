import type { WebContents } from "electron";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The sound pages made, in order, and whether the next ones load. */
const { pages, loads } = vi.hoisted(() => ({ pages: [] as { closed: boolean; ran: string[] }[], loads: [] as boolean[] }));
// Unit test files share their workers: another may have loaded these modules with the real part, or its own stand-in.
vi.hoisted(() => vi.resetModules());
afterAll(() => vi.resetModules());
vi.mock("electron", () => ({
  session: {
    fromPartition: () => ({
      ...{ setPermissionRequestHandler: vi.fn(), setPermissionCheckHandler: vi.fn(), setDevicePermissionHandler: vi.fn() },
      ...{ setDisplayMediaRequestHandler: vi.fn(), on: vi.fn(), webRequest: { onBeforeRequest: vi.fn() } },
    }),
  },
  WebContentsView: class {
    readonly page = { closed: false, ran: [] as string[] };
    readonly webContents = {
      once: vi.fn(),
      isDestroyed: () => this.page.closed,
      close: () => void (this.page.closed = true),
      loadURL: () => (loads.shift() === false ? Promise.reject(new Error("ERR_FAILED (-2)")) : Promise.resolve()),
      executeJavaScript: (code: string): Promise<unknown> => {
        this.page.ran.push(code);
        // Nothing to tell of; the sound is taken at the first asking.
        return code.includes("next()") ? new Promise(() => undefined) : Promise.resolve("");
      },
    };
    constructor() {
      pages.push(this.page);
    }
  },
}));
vi.mock("../window/security.js", () => ({ serveAppFiles: vi.fn() }));
const { createSoundHost } = await import("./sound-host.js");

const panel = { isDestroyed: () => false } as unknown as WebContents;
function host() {
  const taking: boolean[] = [];
  const log = vi.fn();
  return { taking, log, host: createSoundHost({ roots: {} as never, onOffer: vi.fn(), onTaking: (on) => taking.push(on), log }) };
}

beforeEach(() => {
  vi.useFakeTimers();
  pages.length = 0;
  loads.length = 0;
});
afterEach(() => void vi.useRealTimers());

describe("the web player's sound page", () => {
  it("is made again until it loads, when its first load fails, and then takes the sound (REL-23)", async () => {
    const t = host();
    loads.push(false, false, true);
    await t.host.take(panel);
    expect(t.taking.at(-1)).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(pages).toHaveLength(2);
    expect(t.taking).not.toContain(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(t.taking.at(-1)).toBe(true);
    expect(pages.map((p) => p.closed)).toEqual([true, true, false]);
    // One try at a time, and none once it has the sound.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(pages).toHaveLength(3);
    expect(pages[2]!.ran.filter((code) => code.includes("capture()"))).toHaveLength(1);
  });

  it("isn't made again once the site has been closed", async () => {
    const t = host();
    loads.push(false);
    await t.host.take(panel);
    t.host.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(pages).toHaveLength(1);
    expect(t.taking).not.toContain(true);
  });
});
