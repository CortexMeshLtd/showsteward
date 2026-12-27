import { describe, expect, it } from "vitest";
import { ANSWER_MOST_MS, ANSWER_MS, createPictures, round, shared, type Area, type Picture, type PicturePart } from "./pictures.js";

const WIDTH = 40;
const HEIGHT = 60;
/** Two previews, one under the other, with a strip between them that belongs to neither. */
const TOP: Area = { x: 0, y: 0, width: 40, height: 20 };
const LOW: Area = { x: 0, y: 40, width: 20, height: 20 };

/** A page that paints, a Studio that draws what it is sent, and a clock. */
function setUp(areas: readonly Area[] = [TOP, LOW]) {
  const page = Buffer.alloc(WIDTH * HEIGHT * 4);
  const studio = Buffer.alloc(WIDTH * HEIGHT * 4);
  const sent: { sheet: number; picture: number; parts: readonly PicturePart[] }[] = [];
  const timers: { run: () => void; at: number }[] = [];
  let now = 0;
  let repaints = 0;
  const picture = (): Picture => {
    const then = Buffer.from(page);
    return {
      crop: ({ x, y, width, height }) => ({
        toBitmap: () =>
          Buffer.concat(Array.from({ length: height }, (_, row) => then.subarray(((y + row) * WIDTH + x) * 4, ((y + row) * WIDTH + x + width) * 4))),
      }),
    };
  };
  const pictures = createPictures({
    send: (sheet, number, parts) => void sent.push({ sheet, picture: number, parts }),
    repaint: () => void repaints++,
    later(run, ms) {
      const timer = { run, at: now + ms };
      timers.push(timer);
      return () => void (timers.includes(timer) && timers.splice(timers.indexOf(timer), 1));
    },
  });
  const all = { x: 0, y: 0, width: WIDTH, height: HEIGHT };
  const it = {
    pictures,
    sent,
    timers,
    all,
    repaints: () => repaints,
    /** Fills a rectangle with one value and tells of it. `dirty`: Chromium gives one rectangle round all that changed. */
    paint(area: Area, value: number, dirty: Area = area) {
      for (let y = area.y; y < area.y + area.height; y++) page.fill(value, (y * WIDTH + area.x) * 4, (y * WIDTH + area.x + area.width) * 4);
      pictures.painted(dirty, picture());
    },
    repaint: () => pictures.painted(all, picture()),
    draw({ parts }: { parts: readonly PicturePart[] }) {
      for (const { x, y, width, height, pixels } of parts) {
        expect(pixels.length).toBe(width * height * 4);
        for (let row = 0; row < height; row++) studio.set(pixels.subarray(row * width * 4, (row + 1) * width * 4), ((y + row) * WIDTH + x) * 4);
      }
    },
    /** The Studio draws the newest it was sent, and says so. */
    answer() {
      const last = sent.at(-1)!;
      it.draw(last);
      pictures.answered(last.picture);
    },
    pass(ms: number) {
      now += ms;
      for (const timer of timers.filter((t) => t.at <= now)) {
        timers.splice(timers.indexOf(timer), 1);
        timer.run();
      }
    },
    upToDate: () =>
      areas.every((area) =>
        Array.from({ length: area.height }, (_, row) => ((area.y + row) * WIDTH + area.x) * 4).every((at) =>
          page.subarray(at, at + area.width * 4).equals(studio.subarray(at, at + area.width * 4)),
        ),
      ),
  };
  pictures.show({ number: 1, areas });
  return it;
}
const places = (parts: readonly PicturePart[]) => parts.map(({ x, y, width, height }) => ({ x, y, width, height }));

describe("the pictures of the preview on their way to the Studio", () => {
  it("sends every preview whole at first, and nothing that lies between them", () => {
    const s = setUp();
    s.paint(s.all, 1);
    expect(s.sent).toHaveLength(1);
    expect(places(s.sent[0]!.parts)).toEqual([TOP, LOW]);
    s.answer();
    expect(s.upToDate()).toBe(true);
  });

  it("has one on its way at a time: while the Studio is busy only the newest is kept, and everything that changed meanwhile is in it", () => {
    const s = setUp();
    s.paint(s.all, 1);
    for (let i = 0; i < 100; i++) s.paint({ x: i % 30, y: i % 2 ? 5 : 45, width: 4, height: 3 }, 10 + i);
    expect(s.sent).toHaveLength(1);
    s.answer();
    expect(s.sent).toHaveLength(2);
    s.answer();
    expect(s.upToDate()).toBe(true);
    expect(s.sent).toHaveLength(2);
  });

  it("sends only the rows that differ when two previews move at once, and not a preview between them that stands still", () => {
    const middle = { x: 0, y: 24, width: 40, height: 10 };
    const s = setUp([TOP, middle, LOW]);
    s.paint(s.all, 1);
    s.answer();
    s.paint({ x: 2, y: 3, width: 5, height: 2 }, 7, { x: 0, y: 0, width: 0, height: 0 });
    s.paint({ x: 4, y: 50, width: 3, height: 4 }, 8, s.all);
    expect(places(s.sent[1]!.parts)).toEqual([
      { x: 0, y: 3, width: 40, height: 2 },
      { x: 0, y: 50, width: 20, height: 4 },
    ]);
    // What goes over the bridge is all of its memory, whatever part of it is looked at.
    for (const { pixels } of s.sent[1]!.parts) expect(pixels.buffer.byteLength).toBe(pixels.length);
    s.answer();
    expect(s.upToDate()).toBe(true);
  });

  it("sends nothing for a paint that changes nothing, or that is outside every preview", () => {
    const s = setUp();
    s.paint(s.all, 1);
    s.answer();
    s.repaint();
    s.paint({ x: 0, y: 25, width: 40, height: 10 }, 9);
    expect(s.sent).toHaveLength(1);
    expect(s.timers).toHaveLength(0);
  });

  it("goes on by itself when an answer is lost: it has the page painted again and sends all of it, whatever was lost", () => {
    const s = setUp();
    s.paint(s.all, 1);
    s.answer();
    // This one never gets there.
    s.paint(TOP, 5);
    s.pass(ANSWER_MS - 1);
    expect(s.repaints()).toBe(0);
    s.pass(1);
    expect(s.repaints()).toBe(1);
    s.repaint();
    expect(places(s.sent.at(-1)!.parts)).toEqual([TOP, LOW]);
    s.answer();
    expect(s.upToDate()).toBe(true);
    // And from there as before: small parts, and the first wait.
    s.paint({ x: 0, y: 1, width: 4, height: 1 }, 6);
    expect(places(s.sent.at(-1)!.parts)).toEqual([{ x: 0, y: 1, width: 4, height: 1 }]);
    expect(s.timers).toHaveLength(1);
    s.pass(ANSWER_MS);
    expect(s.repaints()).toBe(2);
  });

  it("sends a Studio that has stopped less and less, and is not taken in by a late answer to an old picture", () => {
    const s = setUp();
    s.paint(s.all, 1);
    // Ten minutes of a preview that moves all the time.
    for (let i = 0; i < 10 * 60 * 30; i++) {
      s.pass(1_000 / 30);
      s.paint(TOP, i % 250);
    }
    expect(s.sent.length).toBeLessThan((10 * 60_000) / ANSWER_MOST_MS + 6);
    const before = s.sent.length;
    s.pictures.answered(s.sent[0]!.picture);
    expect(s.sent).toHaveLength(before);
    s.answer();
    if (s.sent.length > before) s.answer();
    expect(s.upToDate()).toBe(true);
  });

  it("shows what changed during a rest, though the page paints the old picture first and then says too little has changed", () => {
    const s = setUp();
    s.paint(s.all, 1);
    s.answer();
    s.pictures.awake();
    s.repaint();
    s.answer();
    // All of it is new, and only a line that moves is said to be.
    s.paint(s.all, 9, { x: 0, y: 2, width: 40, height: 1 });
    s.answer();
    expect(s.upToDate()).toBe(true);
    // Later on the page is taken at its word again, or every paint would mean reading all of it.
    for (let i = 0; i < 10; i++) s.paint({ x: 0, y: 2, width: 4, height: 1 }, 20 + i);
    s.answer();
    const sent = s.sent.length;
    s.paint({ x: 0, y: 10, width: 4, height: 1 }, 40, { x: 0, y: 2, width: 4, height: 1 });
    expect(s.sent).toHaveLength(sent);
  });

  it("starts afresh with another sheet, though a picture of the one before is still on its way", () => {
    const s = setUp();
    s.paint(s.all, 1);
    s.pictures.show(null);
    s.paint(s.all, 2);
    s.pictures.show({ number: 2, areas: [LOW] });
    s.paint(s.all, 3);
    expect(s.sent).toHaveLength(1);
    s.answer();
    expect(s.sent[1]).toMatchObject({ sheet: 2 });
    expect(places(s.sent[1]!.parts)).toEqual([LOW]);
    s.pictures.stop();
    expect(s.timers).toHaveLength(0);
  });

  it("ends with the newest of every preview in the Studio, whatever is painted, lost or late in between", () => {
    let seed = 7;
    const random = (most: number): number => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) % most;
    const s = setUp();
    s.paint(s.all, 1);
    for (let i = 0; i < 3_000; i++) {
      const [x, y] = [random(WIDTH - 1), random(HEIGHT - 1)];
      const area = { x, y, width: 1 + random(WIDTH - x), height: 1 + random(HEIGHT - y) };
      const what = random(10);
      if (what < 6) s.paint(area, random(256), random(3) === 0 ? s.all : area);
      else if (what < 9 && s.timers.length > 0) s.answer();
      else {
        const asked = s.repaints();
        s.pass(ANSWER_MOST_MS);
        if (s.repaints() > asked) s.repaint();
      }
    }
    s.repaint();
    for (let i = 0; i < 3 && s.timers.length > 0; i++) s.answer();
    expect(s.timers).toHaveLength(0);
    expect(s.upToDate()).toBe(true);
  });
});

describe("rectangles", () => {
  it("are what two share, and what goes round both", () => {
    expect(shared(TOP, { x: 30, y: 10, width: 30, height: 30 })).toEqual({ x: 30, y: 10, width: 10, height: 10 });
    expect(shared(TOP, LOW)).toBeNull();
    expect(round(null, LOW)).toEqual(LOW);
    expect(round(TOP, LOW)).toEqual({ x: 0, y: 0, width: 40, height: 60 });
  });
});
