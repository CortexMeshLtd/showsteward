import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFormSaver, type FormSaverOptions } from "./form-saver.js";

interface Thing {
  id: string;
  text: string;
  stamp: number;
}

/** A form with one box, and a Core that keeps what it is sent and refuses a save made from an older version. */
function setUp(over: Partial<FormSaverOptions<Thing>> = {}, opened: Thing | null = { id: "a", text: "one", stamp: 1 }) {
  let core = opened;
  let stamp = 1;
  const form = { text: opened?.text ?? "" };
  const sends: { text: string; from: number | null }[] = [];
  const waiting: (() => void)[] = [];
  let atOnce = 0;
  let most = 0;
  let down = false;
  const ended: boolean[] = [];
  const saver = createFormSaver<Thing>(
    {
      delayMs: 700,
      opened,
      stamp: (v) => v.stamp,
      same: (a, b) => a.text === b.text,
      clash: "It was changed somewhere else.",
      send(from) {
        const { text } = form;
        sends.push({ text, from: from?.stamp ?? null });
        return (async () => {
          most = Math.max(most, ++atOnce);
          await new Promise<void>((resolve) => waiting.push(resolve));
          atOnce--;
          if (down) throw new Error("ShowSteward's background service isn't answering.");
          if (from && from.stamp !== core?.stamp) throw new Error("It was changed somewhere else.");
          return (core = { id: from?.id ?? `new-${sends.length}`, text, stamp: ++stamp });
        })();
      },
      saved: () => undefined,
      show: (v) => void (form.text = v.text),
      ...over,
    },
    undefined,
    (ok) => ended.push(ok),
  );
  return {
    saver,
    form,
    sends,
    ended,
    type(text: string, now = false) {
      form.text = text;
      saver.changed(now);
    },
    /** The Core answers the save that waits longest. */
    async answer() {
      waiting.shift()?.();
      await vi.advanceTimersByTimeAsync(0);
    },
    elsewhere: (text: string) => (core = { id: "a", text, stamp: ++stamp }),
    core: () => core,
    most: () => most,
    down: (now: boolean) => void (down = now),
  };
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("a form that saves by itself", () => {
  beforeEach(() => void vi.useFakeTimers());

  it("waits for a half-typed box to be left, and saves a switch or a choice meanwhile (decision 94)", async () => {
    let typing = true;
    const f = setUp({ typing: () => typing });
    f.type("tw");
    await wait(5_000);
    expect(f.sends).toEqual([]);
    expect(f.saver.state).toBe("pending");
    f.form.text = "two";
    f.saver.soon();
    await wait(0);
    expect(f.sends).toEqual([{ text: "two", from: 1 }]);
    await f.answer();
    typing = false;
    f.type("three");
    await wait(700);
    expect(f.sends.map((s) => s.text)).toEqual(["two", "three"]);
  });
  afterEach(() => void vi.useRealTimers());

  it("saves once, a moment after the last change", async () => {
    const t = setUp();
    t.type("two");
    await wait(600);
    t.type("three");
    await wait(600);
    expect(t.sends).toEqual([]);
    expect(t.saver.state).toBe("pending");
    await wait(100);
    expect(t.saver.state).toBe("saving");
    await t.answer();
    expect(t.sends).toEqual([{ text: "three", from: 1 }]);
    expect([t.saver.state, t.saver.dirty(), t.saver.version?.text]).toEqual(["saved", false, "three"]);
  });

  it("never has two saves on their way, however many wait for a slow one (DUP-01)", async () => {
    const t = setUp();
    t.type("two");
    await wait(700); // The first is on its way, and slow.
    t.type("three");
    await wait(700); // The timer's save waits for it,
    const done = t.saver.save(true); // and so does Done.
    await wait(0);
    expect(t.sends).toHaveLength(1);
    await t.answer();
    await t.answer();
    expect(await done).toBe(true);
    await wait(5_000);
    expect(t.sends).toEqual([
      { text: "two", from: 1 },
      { text: "three", from: 2 },
    ]);
    expect(t.most()).toBe(1);
    expect([t.saver.state, t.core()?.text]).toEqual(["saved", "three"]);
  });

  it("makes a new one once, when its first save fails while two wait", async () => {
    const t = setUp({}, null);
    t.down(true);
    t.type("two");
    await wait(700);
    t.type("three");
    await wait(700);
    const done = t.saver.save(true);
    await t.answer();
    t.down(false);
    await t.answer();
    await t.answer();
    expect(await done).toBe(true);
    await wait(5_000);
    expect(t.sends.map((s) => s.from)).toEqual([null, null]);
    expect(t.most()).toBe(1);
    expect(t.core()?.text).toBe("three");
  });

  it("saves what was typed while a save was on its way, and says saved only then", async () => {
    const t = setUp();
    t.type("two", true);
    await wait(0);
    t.type("three");
    await t.answer();
    expect(t.saver.state).toBe("pending");
    await wait(700);
    await t.answer();
    expect([t.core()?.text, t.saver.state]).toEqual(["three", "saved"]);
  });

  it("tries again when the background service is back, and says why it failed until then", async () => {
    const t = setUp();
    t.down(true);
    t.type("two", true);
    await wait(0);
    await t.answer();
    expect([t.saver.state, t.saver.problem, t.saver.dirty()]).toEqual([
      "failed",
      "Nothing was saved because ShowSteward's background service did not answer. Try again in a moment.",
      true,
    ]);
    expect(t.ended).toEqual([false]);
    t.down(false);
    t.saver.retry();
    await wait(0);
    await t.answer();
    expect([t.saver.state, t.saver.problem, t.core()?.text]).toEqual(["saved", null, "two"]);
    // Nothing waits now.
    t.saver.retry();
    await wait(0);
    expect(t.sends).toHaveLength(2);
  });

  it("does not send a form that can't be sent, and says why", async () => {
    const t = setUp({ send: () => ({ why: "Enter a number.", shown: true }) });
    t.type("x");
    expect(await t.saver.save(true)).toBe(false);
    expect([t.saver.state, t.saver.problem, t.saver.why]).toEqual(["failed", null, "Enter a number."]);
    t.saver.retry();
    await wait(0);
    expect(t.saver.state).toBe("failed");
  });

  it("follows a change made elsewhere when nothing waits here, and otherwise asks which to keep", async () => {
    const t = setUp();
    expect(t.saver.seen(t.elsewhere("theirs"))).toBe("take");
    expect([t.form.text, t.saver.state]).toEqual(["theirs", "saved"]);

    t.type("mine");
    expect(t.saver.seen(t.elsewhere("theirs again"))).toBe("clash");
    expect(t.saver.clash?.text).toBe("theirs again");
    await wait(5_000);
    expect(await t.saver.save(true)).toBe(false);
    expect(t.sends).toEqual([]);

    const kept = t.saver.keepMine();
    await t.answer();
    expect(await kept).toBe(true);
    expect([t.core()?.text, t.saver.clash, t.saver.state]).toEqual(["mine", null, "saved"]);

    t.type("mine again");
    const theirs = t.elsewhere("theirs last");
    t.saver.seen(theirs);
    t.saver.take(theirs);
    expect([t.form.text, t.saver.dirty(), t.saver.problem]).toEqual(["theirs last", false, null]);
  });

  it("takes a change that is in use and couldn't be saved for its own, not for one made elsewhere (decision 108)", async () => {
    const form = setUp({
      send: () => Promise.reject(Object.assign(new Error("Not saved: your disk is full. It is kept until you close ShowSteward."), { code: "internal" })),
    });
    form.type("two");
    await wait(700);
    await form.answer();
    expect(form.saver.problem).toBe("Not saved: your disk is full. It is kept until you close ShowSteward.");
    expect(form.saver.seen(form.elsewhere("two"))).toBe("restamp");
    expect(form.saver.clash).toBeNull();
    expect(form.saver.dirty()).toBe(false);
    expect(form.saver.problem).toContain("your disk is full");
    // One made elsewhere after that is.
    form.type("three");
    expect(form.saver.seen(form.elsewhere("four"))).toBe("clash");
    expect(form.sends).toHaveLength(0);
  });

  it("carries on from a version that only moved its stamp, with what waits", async () => {
    const t = setUp();
    t.type("mine");
    expect(t.saver.seen(t.elsewhere("one"))).toBe("restamp");
    await wait(0);
    await t.answer();
    expect(t.sends).toEqual([{ text: "mine", from: 2 }]);
    expect(t.core()?.text).toBe("mine");
  });

  it("waits for the person's own Save when changes to it are held", async () => {
    const t = setUp({ held: () => "Changes to it wait for Save." });
    t.type("mine");
    await wait(5_000);
    expect(t.saver.state).toBe("held");
    expect(await t.saver.save(true)).toBe(false);
    expect(t.saver.why).toBe("Changes to it wait for Save.");
    const saved = t.saver.save(true, true);
    await t.answer();
    expect(await saved).toBe(true);
    t.type("not this");
    t.saver.discard();
    expect([t.form.text, t.saver.dirty()]).toEqual(["mine", false]);
  });

  it("sends nothing more by itself once the editor has gone", async () => {
    const t = setUp();
    t.type("two");
    t.saver.close();
    await wait(5_000);
    expect([t.sends.length, t.saver.dirty()]).toEqual([0, false]);
  });
});
