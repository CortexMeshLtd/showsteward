import { LOOK_LIMITS, type AlertsTried, type ArrivedLookInfo, type LeavingLook } from "@showsteward/protocol";
import { setSpelling } from "@showsteward/ui";
import { afterEach, describe, expect, it } from "vitest";
import {
  drawnState,
  insideRows,
  leavingLine,
  leftOutText,
  looksInIt,
  notAllowed,
  notInIt,
  onesLeftOut,
  pageTooBig,
  restIsFine,
  saysWords,
  standing,
  standingLine,
  withoutWords,
  type LookAnswer,
} from "./arriving-format.js";

const look = (more: Partial<ArrivedLookInfo> = {}): ArrivedLookInfo =>
  ({ state: "ready", type: "goal", name: "Goal bar", hash: "a", errors: 0, ...more }) as ArrivedLookInfo;
const answers = (...given: [string, LookAnswer][]): Map<string, LookAnswer> => new Map(given);

afterEach(() => setSpelling("en-GB"));

describe("HTML on its way in (S-O38, S-O52 to S-O54)", () => {
  it("asks about each until it is kept or left out, and never offers one that failed or is too new", () => {
    expect([standing(look(), undefined), standingLine(look(), undefined)]).toEqual(["ask", "For goal bars · passed every check"]);
    expect(standing(look(), "kept")).toBe("kept");
    expect(standingLine(look(), "left")).toBe("Left out. The built-in one is used there");
    // "Replace mine" leaves what isn't in the file, or isn't kept, as it is.
    expect(standingLine(look(), "left", new Set(["goal"]))).toBe("Left out. The one you have stays");
    expect(standing(look(), "undrawn")).toBe("bad");
    const bad = look({ state: "problems", errors: 2 });
    expect([standing(bad, "kept"), standingLine(bad, undefined)]).toEqual(["bad", "For goal bars · 2 lines aren't allowed in a widget"]);
    const newer = look({ state: "newer", type: null, widget: "wheel" });
    expect([standing(newer, "kept"), standingLine(newer, undefined)]).toEqual(["newer", 'For "wheel" widgets · made by a newer ShowSteward']);
  });

  it("says what the widgets will have without the ones that can't come in", () => {
    const newer = look({ state: "newer", type: null, name: "Big wheel", hash: "d" });
    const chat = look({ state: "problems", type: "chat", hash: "c" });
    expect(restIsFine([look(), look({ state: "problems", hash: "b" }), newer], answers(["a", "kept"]))).toBe(
      "Goal bars will use the built-in HTML, in this theme's colours. After an update, import the file again to get Big wheel.",
    );
    expect(restIsFine([look({ state: "problems" }), chat], new Map(), new Set(["chat"]))).toBe(
      "Goal bars will use the built-in HTML, in this theme's colours. Chat boxes keep the HTML you have.",
    );
    expect([withoutWords(0, 2), withoutWords(1, 2), withoutWords(2, 2)]).toEqual(["", ", without some of its HTML", ", without its HTML"]);
    expect(leftOutText(["Tape measure", "Wanted poster"])).toBe("Left out: Tape measure and Wanted poster. Import the file again to get them.");
  });

  it("can be kept only once it has been drawn, and says so when it is slow", () => {
    expect(drawnState(null)).toMatchObject({ seen: false, cant: null });
    expect(drawnState({ state: "shown" })).toMatchObject({ seen: false, cant: null });
    expect(drawnState({ state: "shown", ms: 1 })).toMatchObject({ seen: true, cant: null, row: { title: "Quick to draw" } });
    expect(drawnState({ state: "shown", ms: LOOK_LIMITS.draw.mostMs + 1 })).toMatchObject({
      seen: true,
      cant: null,
      row: { tone: "warn", title: "Slow to draw" },
    });
    expect(drawnState({ state: "shown", ms: 1, moves: { fps: 12, still: 60 } })).toMatchObject({
      seen: true,
      row: { tone: "warn", title: "This drops frames while it moves" },
    });
    expect(drawnState({ state: "undrawn", why: "error" })).toMatchObject({ seen: false, cant: "undrawn" });
    expect(drawnState({ state: "stuck" })).toMatchObject({ seen: false, cant: "stuck", row: { tone: "bad", title: "It never finishes drawing" } });
    expect([standing(look(), "stuck"), standingLine(look(), "stuck")]).toEqual(["bad", "For goal bars · it never finishes drawing"]);
  });

  it("can be kept for alerts only once it has been drawn as every kind, and names those nobody would see (decision 72)", () => {
    const drawn = (more: Partial<AlertsTried>) => drawnState({ state: "shown", ms: 1, alerts: { done: true, stuck: null, blank: [], ...more } }, "alert");
    expect(drawnState({ state: "shown", ms: 1 }, "alert")).toMatchObject({ seen: false, cant: null, row: { title: "Drawing it as every kind of alert" } });
    expect(drawn({ done: false })).toMatchObject({ seen: false, cant: null });
    expect(drawn({})).toMatchObject({ seen: true, cant: null, unseen: null });
    expect(drawn({ stuck: "donation" })).toMatchObject({ seen: false, cant: "stuck", row: { title: "It never finishes drawing a donation" } });
    const hidden = drawn({ blank: ["donation"] });
    expect(hidden).toMatchObject({ seen: true, cant: null, unseen: { tone: "warn", title: "Its words can't be seen in one kind of alert" } });
    const rows = insideRows("alert", { bytes: 1, files: [], source: { html: "", css: "" } }, hidden.row, hidden.unseen);
    expect(rows.slice(-2).map((r) => r.title)).toEqual(["Quick to draw", "Its words can't be seen in one kind of alert"]);
  });

  it("says what is inside it", () => {
    const source = { html: "<b>{name}</b>", css: "b { font: 20px var(--ss-font); text-align: var(--ss-align) }" };
    const rows = insideRows("goal", { bytes: 2048, files: [{ name: "tape.png", kind: "picture" }], source }, drawnState(null).row);
    expect(rows.map((r) => r.title)).toEqual(["HTML and CSS, 2 KB", "One picture, tape.png", "Drawing it", "Uses your theme's font"]);
    setSpelling("en-US");
    expect(insideRows("goal", { bytes: 1, files: [], source }, drawnState(null).row).at(-1)?.text).toMatch(/^Its colors are its own/);
  });

  it("says of HTML for alerts what it can't do first, and never calls it a widget's (S-O70)", () => {
    const rows = insideRows("alert", { bytes: 2048, files: [], source: { html: "<b>{title}</b>", css: "" } }, drawnState(null).row);
    expect(rows.map((r) => r.title)).toEqual([
      ...["Nothing in it can run as a program", "It can't see your alerts", "It can't change when an alert plays", "Drawing it"],
    ]);
    expect([notAllowed(1, "alert"), notAllowed(2)]).toEqual(["One thing in it isn't allowed in an alert.", "Two things in it aren't allowed in a widget."]);
    expect([notAllowed(1, "name-tag"), notAllowed(1, "replay"), notAllowed(1, "wheel")].map((words) => words.split(" allowed in ")[1])).toEqual([
      "a name tag.",
      "an instant replay.",
      "a widget.",
    ]);
    expect(standingLine(look({ type: "alert", state: "problems", errors: 1 }), undefined)).toBe("For alerts · 1 line isn't allowed in an alert");
  });
});

describe("HTML on its way out (S-O51)", () => {
  const leaving = (id: string, pageBytes: number, says: LeavingLook["says"] = []): LeavingLook =>
    ({ id, name: id, type: "goal", pageBytes, says, why: null }) as unknown as LeavingLook;

  it("warns of the channel's name, and doesn't promise it stays behind", () => {
    expect(saysWords(leaving("a", 1))).toBeNull();
    const says = [
      { part: "html" as const, line: 8, word: "rookwood" },
      { part: "css" as const, line: 2, word: "rookwood" },
    ];
    expect(saysWords(leaving("a", 1, says), "the page")).toBe(
      'It says "rookwood" on line 8 of its HTML, and in one more place. Anyone you send the page to can read it.',
    );
    expect([notInIt(false).includes("your channel"), notInIt(true).includes("channel")]).toEqual([true, false]);
  });

  it("says what goes, and that HTML for one widget or alert doesn't (decision 76)", () => {
    expect([looksInIt([]), looksInIt(["goal"]), looksInIt(["goal", "chat"]), looksInIt(["goal", "alert"]), looksInIt(["alert"])]).toEqual([
      null,
      "the HTML and CSS of 1 widget",
      "the HTML and CSS of 2 widgets",
      "the HTML and CSS of the alerts and 1 widget",
      "the HTML and CSS of the alerts",
    ]);
    expect([looksInIt(["sound-alert"]), looksInIt(["goal", "sound-alert", "alert"])]).toEqual([
      "the HTML and CSS of the sound alert",
      "the HTML and CSS of the alerts, the sound alert and 1 widget",
    ]);
    expect([leavingLine({ bytes: 2048, files: [] }), leavingLine({ bytes: 2048, files: ["a.png", "b.png"] })]).toEqual([
      "HTML and CSS, 2 KB",
      "HTML, CSS and 2 files, 2 KB",
    ]);
    expect([onesLeftOut(0), onesLeftOut(1), onesLeftOut(3)]).toEqual([
      null,
      "Left out: the HTML that 1 widget or alert has for itself.",
      "Left out: the HTML that 3 widgets or alerts have for themselves.",
    ]);
  });

  it("counts only the ticked ones against the room in a page", () => {
    const check = { looks: [leaving("a", 60), leaving("b", 60)], lookRoomBytes: 100 };
    expect(pageTooBig(check, new Set(["a"]))).toBeNull();
    expect(pageTooBig(check, new Set(["a", "b"]))).toContain("too big for a page");
  });
});
