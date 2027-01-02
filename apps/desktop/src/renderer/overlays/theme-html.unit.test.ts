import type { LookContent, LookDetail, LookPlace, LookSummary } from "@showsteward/protocol";
import { lookPlaceKey } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createThemeHtml, type HtmlEvents } from "./theme-html.js";

const content = (html: string): LookContent => ({ html, css: "", files: [] });
const GOAL: LookPlace = { kind: "type", type: "goal" };
const NETHER: LookPlace = { kind: "widget", type: "goal", widget: "nether" };
const BIG_CHEER: LookPlace = { kind: "alert", alert: "cheer", variation: 2 };

/** The Core's looks of one theme, by their place. */
function core(first: Record<string, { html: string; draft?: string; named?: boolean }>) {
  const looks = new Map<string, LookDetail>();
  const put = (key: string, revision: number, html: string, draft: string | null, named: boolean): LookDetail => {
    const look = {
      id: `look-${key}`,
      revision,
      named,
      held: false,
      current: content(html),
      draft: draft === null ? null : content(draft),
    } as unknown as LookDetail;
    looks.set(key, look);
    return look;
  };
  for (const [key, is] of Object.entries(first)) put(key, 1, is.html, is.draft ?? null, is.named ?? true);
  const asked: string[] = [];
  let answers = true;
  const by = (id: string): string => id.slice("look-".length);
  const request = (method: string, params: never): Promise<unknown> => {
    const { theme, place, id, content: made } = params as { theme: string; place: LookPlace; id: string; content: LookContent };
    const key = place ? lookPlaceKey(place) : by(id);
    asked.push(`${method.split(".")[1]!} ${key}`);
    if (!answers) return Promise.reject(new Error("no answer"));
    const look = looks.get(key) ?? null;
    switch (method) {
      case "widgetLooks.open":
        expect(theme).toBe("own-mine");
        return Promise.resolve({ look, builtIn: content("built-in"), builtInFrom: "built-in", check: {} });
      case "widgetLooks.start":
        return Promise.resolve({ ok: true, made: true, look: put(key, 1, "built-in", made.html, false) });
      case "widgetLooks.saveDraft":
        return Promise.resolve({ ok: true, look: put(key, look!.revision + 1, look!.current.html, made.html, look!.named) });
      case "widgetLooks.get":
        return look ? Promise.resolve(look) : Promise.reject(Object.assign(new Error("gone"), { code: "bad_request" }));
      default:
        throw new Error(method);
    }
  };
  return { asked, looks, put, bridge: { request } as never, answers: (on: boolean) => void (answers = on) };
}

function editor(c: ReturnType<typeof core>) {
  const told: string[] = [];
  const say = (what: string) => (key: string, now: LookContent | null) => void told.push(`${what} ${key} ${now?.html ?? "none"}`);
  const events: HtmlEvents = {
    opened: (key, now, saved) => void told.push(`opened ${key} ${now?.html ?? "none"} over ${saved?.html ?? "none"}`),
    savedNow: say("saved"),
    arrived: say("arrived"),
  };
  return { html: createThemeHtml("own-mine", c.bridge, events), told };
}
const summary = (key: string, place: LookPlace, more: Partial<LookSummary>): LookSummary =>
  ({ id: `look-${key}`, home: { theme: "own-mine", place }, revision: 1, named: true, draftAt: null, ...more }) as LookSummary;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("the HTML of the theme that is open", () => {
  it("is read once for a place and for what it follows", async () => {
    const c = core({ goal: { html: "bar" } });
    const { html, told } = editor(c);
    await Promise.all([html.open(NETHER), html.open(NETHER), html.open(GOAL)]);
    expect(c.asked.sort()).toEqual(["open goal", "open goal/widget/nether"]);
    expect(told.sort()).toEqual(["opened goal bar over bar", "opened goal/widget/nether none over none"]);
    expect(html.at("goal")).toMatchObject({ place: GOAL, look: { id: "look-goal" }, saved: true });
  });

  it("goes to the Core as the editor's draft changes, each place its own", async () => {
    const c = core({ goal: { html: "bar" } });
    const { html, told } = editor(c);
    await html.open(NETHER);
    html.follow({ goal: content("bar"), "goal/widget/nether": content("mine") });
    expect(html.at("goal/widget/nether")!.saved).toBe(false);
    expect(await html.flush(["goal", "goal/widget/nether"])).toBeNull();
    expect(c.asked.filter((a) => !a.startsWith("open"))).toEqual(["start goal/widget/nether"]);
    expect([c.looks.get("goal")!.draft, html.leftOver()]).toEqual([null, true]);
    // Started, not saved: what counts as saved is still none.
    expect(told.filter((t) => t.startsWith("saved"))).toEqual([]);
  });

  it("never puts what is typed before a size's HTML has opened into every alert's", async () => {
    const c = core({ alert: { html: "card" }, "alert/cheer": { html: "cheer" } });
    const { html } = editor(c);
    await html.open({ kind: "type", type: "alert" });
    const size = lookPlaceKey(BIG_CHEER);
    const opening = html.open(BIG_CHEER);
    html.follow({ alert: content("card"), [size]: content("typed too soon") });
    await opening;
    expect(await html.flush(["alert", "alert/cheer", size])).toBeNull();
    expect([...c.looks].map(([key, { current, draft }]) => [key, current.html, draft])).toEqual([
      ["alert", "card", null],
      ["alert/cheer", "cheer", null],
    ]);
    expect(c.asked.filter((a) => !a.startsWith("open"))).toEqual([]);
  });

  it("says which place the Core hasn't got, so nothing is saved without it", async () => {
    const c = core({ goal: { html: "bar" } });
    const { html } = editor(c);
    await html.open(GOAL);
    c.answers(false);
    html.follow({ goal: content("new") });
    expect(await html.flush(["goal"])).toMatchObject({ key: "goal", reason: expect.any(String) as string });
    c.answers(true);
    expect(await html.flush(["goal"])).toBeNull();
    expect(c.looks.get("goal")!.draft).toEqual(content("new"));
  });

  it("brings back what was typed before ShowSteward stopped, of this theme only", async () => {
    const c = core({ goal: { html: "bar", draft: "typed" }, poll: { html: "built-in", draft: "begun", named: false }, chat: { html: "chat" } });
    const { html, told } = editor(c);
    html.heard({
      theme: null as never,
      looks: [
        summary("goal", GOAL, { draftAt: 5 }),
        summary("poll", { kind: "type", type: "poll" }, { named: false }),
        summary("chat", { kind: "type", type: "chat" }, {}),
        { ...summary("counter", { kind: "type", type: "counter" }, { draftAt: 5 }), home: { theme: "own-other", place: { kind: "type", type: "counter" } } },
      ],
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(told.sort()).toEqual(["opened goal typed over bar", "opened poll begun over none"]);
  });

  it("tells of a newer one from elsewhere, and of what counts as saved after a Save", async () => {
    const c = core({ goal: { html: "bar" } });
    const { html, told } = editor(c);
    await html.open(GOAL);
    c.put("goal", 2, "newer", null, true);
    html.heard({ theme: null as never, looks: [summary("goal", GOAL, { revision: 2 })] });
    await vi.advanceTimersByTimeAsync(0);
    expect(told.slice(1).sort()).toEqual(["arrived goal newer", "saved goal newer"]);
    // Taken out of the theme by a Save.
    html.follow({ goal: null });
    c.looks.delete("goal");
    await html.reread(["goal"]);
    expect([html.at("goal")!.look, told.at(-1)]).toEqual([null, "saved goal none"]);
  });

  it("can be asked for again when it couldn't be read", async () => {
    const c = core({ goal: { html: "bar" } });
    const { html } = editor(c);
    c.answers(false);
    await html.open(GOAL);
    expect([html.at("goal"), typeof html.failed("goal")]).toEqual([null, "string"]);
    c.answers(true);
    await html.open(GOAL);
    expect([html.at("goal")!.look!.id, html.failed("goal")]).toEqual(["look-goal", null]);
  });
});
