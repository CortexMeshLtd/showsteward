/**
 * Pairing a phone (K-01, S-21): the code works once and runs out, wrong codes shut out the device that types them, the PC
 * must allow the request, the key is handed over once, and a key nobody collected is revoked.
 */
import { PAIRING_MAX_WRONG, PAIRING_MAX_WRONG_IN_ALL, PAIRING_MS, type RemoteDeviceForm } from "@showsteward/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPairing, deviceFormFrom, deviceNameFrom, uniqueName, type Pairing } from "./pairing.js";

let now = 1_000_000;
const revoked: string[] = [];
const made: Pairing[] = [];
afterEach(() => {
  for (const p of made.splice(0)) p.dispose();
  revoked.splice(0);
  vi.useRealTimers();
  now = 1_000_000;
});

function pairing(): Omit<Pairing, "open"> & { open(code: string, name: string, address?: string, form?: RemoteDeviceForm): ReturnType<Pairing["open"]> } {
  const p = createPairing({ now: () => now, pcName: () => "STREAM-PC", onChange: () => undefined, revoke: (id) => void revoked.push(id) });
  made.push(p);
  return { ...p, open: (code, name, address = "192.168.1.20", form) => p.open(code, name, address, form) };
}

const pairClient = (name: string) => Promise.resolve({ id: "c1", token: "ssr_key", name });

describe("pairing a phone", () => {
  it("opens with the QR secret or the six typed digits (spaces allowed), once; then asks, is allowed, and hands the key over once", async () => {
    const p = pairing();
    const code = p.start();
    expect(code.secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(code.typed).toMatch(/^\d{6}$/);
    expect(code.expiresAt).toBe(now + PAIRING_MS);

    const opened = p.open(`${code.typed.slice(0, 3)} ${code.typed.slice(3)}`, "Pixel 8 · Chrome");
    if (!opened.ok) throw new Error(opened.reason);
    expect(opened.result).toMatchObject({ check: expect.stringMatching(/^\d{4}$/) as unknown, pc: "STREAM-PC", name: "Pixel 8 · Chrome" });
    expect(opened.result.request).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // The code is used up: the QR's secret doesn't work after the typed digits did.
    expect(p.open(code.secret, "Another phone")).toMatchObject({ ok: false });
    expect(p.state()).toMatchObject({ codeUsed: true, codeExpiresAt: null, asking: [] });

    // Nothing to answer until the phone asks; the PC sees the request by its own id, never the phone's secret.
    expect(p.status(opened.result.request).status).toBe("ready");
    expect(p.ask(opened.result.request).status).toBe("waiting");
    const [asking] = p.state().asking;
    expect(asking).toMatchObject({ name: "Pixel 8 · Chrome", check: opened.result.check });
    expect(asking!.id).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(p.state())).not.toContain(opened.result.request);
    expect(await p.answer("0123456789abcdef", true, pairClient)).toBe(false);

    expect(await p.answer(asking!.id, true, pairClient)).toBe(true);
    expect(p.status(opened.result.request)).toMatchObject({ status: "allowed", token: "ssr_key", name: "Pixel 8 · Chrome" });
    // Once only: asking again finds nothing.
    expect(p.status(opened.result.request)).toMatchObject({ status: "expired" });
    expect(p.status(opened.result.request).token).toBeUndefined();
    expect(revoked).toEqual([]);
  });

  it("refuses a code that has run out, and one device's wrong codes shut out that device alone, until there are too many in all", () => {
    const p = pairing();
    const first = p.start();
    now += PAIRING_MS;
    expect(p.open(first.secret, "Phone")).toMatchObject({ ok: false, reason: expect.stringContaining("run out") as unknown });

    const second = p.start();
    const wrong = second.typed === "000000" ? "111111" : "000000";
    for (let i = 0; i < PAIRING_MAX_WRONG; i++) expect(p.open(wrong, "Phone")).toMatchObject({ ok: false });
    // However often it goes on, it guesses no more, and the code still works for the streamer's own phone.
    for (let i = 0; i < PAIRING_MAX_WRONG_IN_ALL; i++)
      expect(p.open(second.typed, "Phone")).toMatchObject({ ok: false, reason: expect.stringContaining("Press New code") as unknown });
    expect(p.open(second.typed, "My phone", "192.168.1.21")).toMatchObject({ ok: true });

    // The QR code's secret can't be guessed, so it still works from that address.
    const third = p.start();
    const wrongToo = third.typed === "000000" ? "111111" : "000000";
    for (let i = 0; i < PAIRING_MAX_WRONG; i++) p.open(wrongToo, "Phone");
    expect(p.open(third.secret, "Phone")).toMatchObject({ ok: true });

    // Many addresses together don't get more than thirty guesses.
    const fourth = p.start();
    const wrongAgain = fourth.typed === "000000" ? "111111" : "000000";
    for (let i = 0; i < PAIRING_MAX_WRONG_IN_ALL; i++) p.open(wrongAgain, "Phone", `192.168.1.${100 + Math.floor(i / PAIRING_MAX_WRONG)}`);
    expect(p.open(fourth.typed, "My phone", "192.168.1.21")).toMatchObject({ ok: false });
    expect(p.state().codeExpiresAt).toBeNull();
  });

  it("a code and a request go by themselves when their time is over, and S-21 is told", () => {
    vi.useFakeTimers({ now });
    const onChange = vi.fn();
    const p = createPairing({ now: () => Date.now(), pcName: () => "STREAM-PC", onChange, revoke: (id) => void revoked.push(id) });
    made.push(p);
    const { typed } = p.start();
    const opened = p.open(typed, "Phone", "192.168.1.20");
    if (!opened.ok) throw new Error(opened.reason);
    p.ask(opened.result.request);
    p.start();
    expect(p.state()).toMatchObject({ codeExpiresAt: now + PAIRING_MS, asking: [{ name: "Phone" }] });
    onChange.mockClear();

    vi.advanceTimersByTime(PAIRING_MS - 1);
    expect(onChange).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(onChange).toHaveBeenCalled();
    expect(p.state()).toMatchObject({ codeExpiresAt: null, asking: [] });
    expect(p.status(opened.result.request).status).toBe("expired");
  });

  it("revokes a key the phone never collected, and a refused phone gets nothing", async () => {
    const p = pairing();
    const a = p.open(p.start().secret, "Phone A");
    if (!a.ok) throw new Error(a.reason);
    p.ask(a.result.request);
    await p.answer(p.state().asking[0]!.id, true, pairClient);
    now += 31_000;
    expect(p.status(a.result.request).status).toBe("expired");
    expect(revoked).toEqual(["c1"]);

    const b = p.open(p.start().secret, "Phone B");
    if (!b.ok) throw new Error(b.reason);
    p.ask(b.result.request);
    await p.answer(p.state().asking[0]!.id, false, pairClient);
    expect(p.status(b.result.request)).toEqual({ status: "refused", expiresAt: expect.any(Number) as unknown });
    expect(p.status(b.result.request).status).toBe("expired");
  });

  it("leaves no key behind when the phone cancels while Allow is making one, and makes one key for two answers", async () => {
    const p = pairing();
    const ready = (name: string) => {
      const opened = p.open(p.start().secret, name);
      if (!opened.ok) throw new Error(opened.reason);
      p.ask(opened.result.request);
      return { request: opened.result.request, id: p.state().asking[0]!.id };
    };
    let finish!: () => void;
    let makes = 0;
    const slowly = (name: string) =>
      new Promise<{ id: string; token: string; name: string }>((resolve) => {
        makes++;
        finish = () => resolve({ id: `c${makes}`, token: "ssr_key", name });
      });

    const a = ready("Phone A");
    const answering = p.answer(a.id, true, slowly);
    p.cancel(a.request);
    finish();
    expect(await answering).toBe(false);
    expect(revoked).toEqual(["c1"]);

    const b = ready("Phone B");
    const first = p.answer(b.id, true, slowly);
    expect(await p.answer(b.id, true, slowly)).toBe(false);
    finish();
    expect(await first).toBe(true);
    expect(makes).toBe(2);
    // Cancelled once allowed but not collected: its key goes at once.
    p.cancel(b.request);
    expect(revoked).toEqual(["c1", "c2"]);
  });

  it("switching the web deck off drops the code and every request, revoking a key not yet collected", async () => {
    const p = pairing();
    const a = p.open(p.start().secret, "Phone");
    if (!a.ok) throw new Error(a.reason);
    p.ask(a.result.request);
    await p.answer(p.state().asking[0]!.id, true, pairClient);
    p.start();
    p.clear();
    expect(p.state()).toEqual({ codeExpiresAt: null, codeUsed: false, asking: [] });
    expect(revoked).toEqual(["c1"]);
    expect(p.status(a.result.request).status).toBe("expired");
  });
});

describe("a device's name", () => {
  it("and whether it is a phone, a tablet or a computer, which goes with it into the list", async () => {
    const chrome = (inside: string, mobile = ""): string =>
      `Mozilla/5.0 (${inside}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 ${mobile}Safari/537.36`;
    expect([
      deviceFormFrom("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1"),
      // An iPad asks for pages as a Mac does.
      deviceFormFrom("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"),
      deviceFormFrom(chrome("Linux; Android 14; Pixel 8", "Mobile ")),
      deviceFormFrom(chrome("Linux; Android 14; SM-X710")),
      deviceFormFrom(chrome("Windows NT 10.0; Win64; x64")),
      deviceFormFrom(undefined),
    ]).toEqual(["phone", "tablet", "phone", "tablet", "computer", undefined]);

    const p = pairing();
    const opened = p.open(p.start().secret, "SM-X710 · Chrome", undefined, "tablet");
    if (!opened.ok) throw new Error(opened.reason);
    p.ask(opened.result.request);
    const given: unknown[] = [];
    await p.answer(p.state().asking[0]!.id, true, (name, form) => (given.push(name, form), pairClient(name)));
    expect(given).toEqual(["SM-X710 · Chrome", "tablet"]);
  });

  it("comes from its browser, and a second one with the same name gets a number", () => {
    expect(
      deviceNameFrom("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"),
    ).toBe("iPhone · Safari");
    expect(deviceNameFrom("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36")).toBe(
      "Pixel 8 · Chrome",
    );
    expect(deviceNameFrom("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36")).toBe(
      "Android tablet · Chrome",
    );
    expect(deviceNameFrom(undefined)).toBe("Phone or tablet");
    expect(uniqueName("iPhone · Safari", ["iPhone · Safari", "iPhone · Safari 2"])).toBe("iPhone · Safari 3");
  });
});
