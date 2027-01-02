import type { ChatCaught, ChatPanelEntry } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { recentChatEvents } from "../overlays/stream-widgets-format.js";
import { chatPreview } from "../overlays/overlays-format.js";
import { chatRows, foldButtons, foldIsCut, foldWords, isCaught, siteAllowed, type CaughtEntry } from "./caught-format.js";
import { applyChatLog, emptyChatLines } from "./chat-format.js";
import { talkers } from "./chat-people.js";

const caught = (n: number, over: Partial<ChatCaught> = {}): ChatCaught => ({
  messageId: `c${n}`,
  at: n * 1000,
  userId: `u${n}`,
  name: `viewer${n}`,
  filter: "links",
  site: "imgur.com",
  status: "deleted",
  reason: null,
  feature: null,
  timeoutSeconds: 0,
  timeoutUndone: false,
  letThrough: false,
  ...over,
});
const line = (key: string, over: Partial<ChatPanelEntry> = {}): ChatPanelEntry => ({
  key,
  messageIds: [key],
  user: { id: "5", login: "ann", displayName: "ann", roles: [] },
  text: "hello",
  at: 0,
  fromShowSteward: false,
  typedInApp: false,
  status: "delivered",
  failure: null,
  deleted: false,
  test: false,
  display: null,
  ...over,
});
const taken = (n: number, over: Partial<ChatCaught> = {}): CaughtEntry => {
  const c = caught(n, over);
  return { ...line(c.messageId, { at: c.at }), caught: c };
};
const rows = (lines: ChatPanelEntry[]) => chatRows(lines).map((r) => (r.fold ? r.fold.length : r.key));

describe("one caught message", () => {
  it("knows an allowed site and what is under it, not one that only ends the same", () => {
    expect(siteAllowed("i.imgur.com", ["imgur.com"])).toBe(true);
    expect(siteAllowed("notimgur.com", ["imgur.com"])).toBe(false);
    expect(siteAllowed("twitch.tv", ["twitch.tv/comedymonkey"])).toBe(false);
    expect(siteAllowed(null, ["imgur.com"])).toBe(false);
  });
});

describe("many at once", () => {
  it("folds by the minute, each flood in its own first one's place", () => {
    const five = [1, 2, 3, 4, 5].map((n) => taken(n));
    expect(rows([line("a"), ...five, line("b"), taken(60), line("d")])).toEqual(["a", 6, "b", "d"]);
    // The sixth is a whole minute after the first: five of them only.
    expect(rows([...five, taken(61)])).toEqual(["c1", "c2", "c3", "c4", "c5", "c61"]);
    // Two floods are two lines.
    expect(rows([...five, taken(6), ...[80, 81, 82, 83, 84, 85].map((n) => taken(n))])).toEqual([6, 6]);
  });

  it("never counts one Twitch did not delete as deleted", () => {
    const some = [1, 2, 3, 4, 5, 6].map((n) => taken(n, { status: n > 4 ? "failed" : "deleted" }));
    expect(foldWords(some, { live: true })).toBe("Deleted 4 messages from 4 people in the last minute: 4 links. Twitch did not delete 2 more.");
    const none = some.map((e) => taken(e.at / 1000, { status: "failed" }));
    expect(foldWords(none, { live: true })).toBe("The filters caught 6 messages from 6 people in the last minute: 6 links. Twitch did not delete them.");
  });

  it("a flood never pushes chat itself out of the panel, and goes with the chat around it", () => {
    const lines = emptyChatLines();
    const add = (entries: ChatPanelEntry[]) => applyChatLog(lines, { replace: false, entries }, 3);
    add([line("a"), line("b")]);
    add(Array.from({ length: 250 }, (_, i) => taken(i)));
    expect([lines.order.length, lines.order.slice(0, 3)]).toEqual([202, ["a", "b", "c50"]]);
    const all = lines.order.map((k) => lines.byKey.get(k)!);
    expect(foldIsCut(all.filter(isCaught), all)).toBe(true);
    add([line("d"), line("e")]);
    expect(lines.order.slice(0, 2)).toEqual(["b", "c50"]);
    add([line("f")]);
    expect(lines.order).toEqual(["d", "e", "f"]);
  });
});

it("counts nobody as talking in the chatters or the overlay's previews", () => {
  const entries = [line("a", { at: 1 }), taken(1, { status: "failed" }), taken(2)];
  expect(talkers(entries).map((t) => [t.messages, t.lastAt])).toEqual([[1, 1]]);
  expect(chatPreview(entries, { hideCommands: false, hiddenNames: [], maxLines: 9 }).shown.map((e) => e.key)).toEqual(["a"]);
  expect(recentChatEvents(entries, 2000)).toHaveLength(1);
});

describe("UX-109 an opened wave's buttons, once on its summary line", () => {
  const wave = (n: number, over: Partial<ChatCaught> = {}): CaughtEntry =>
    ({ key: `c${n}`, messageIds: [`c${n}`], at: n * 1000, text: "free stuff", caught: caught(n, over) }) as CaughtEntry;
  const never = { timedOut: () => false, sites: [] as string[] };

  it("Let them post it for everyone, and Always allow once for each site, each answering the messages it is for", () => {
    const fold = [wave(1), wave(2), wave(3, { site: "example.com" }), wave(4, { userId: "u1" }), wave(5, { filter: "capitals", site: null })];
    expect(foldButtons(fold, never)).toEqual([
      { answer: "let-through", label: "Let them post it", messageIds: ["c1", "c2", "c3"] },
      { answer: "allow-site", label: "Always allow imgur.com", messageIds: ["c1"] },
      { answer: "allow-site", label: "Always allow example.com", messageIds: ["c3"] },
    ]);
    // A site already allowed, and links already let through, have nothing left to press.
    expect(foldButtons([wave(1, { letThrough: true })], { ...never, sites: ["imgur.com"] })).toEqual([]);
  });

  it("while time-outs run only they can be undone, once for each person; one Twitch did not delete has its own Try again", () => {
    const fold = [
      wave(1, { timeoutSeconds: 600 }),
      wave(2, { timeoutSeconds: 600 }),
      wave(3, { userId: "u1", timeoutSeconds: 600 }),
      wave(4, { status: "failed" }),
    ];
    expect(foldButtons(fold, { ...never, timedOut: () => true })).toEqual([{ answer: "undo-timeout", label: "Undo time-outs", messageIds: ["c1", "c2"] }]);
    expect(foldButtons([wave(1, { timeoutSeconds: 600 })], { ...never, timedOut: () => true })).toEqual([
      { answer: "undo-timeout", label: "Undo time-out", messageIds: ["c1"] },
    ]);
  });
});
