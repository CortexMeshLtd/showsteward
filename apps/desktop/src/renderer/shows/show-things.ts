/**
 * What a part does when it starts (S-38), as changes to a show. Each change says what the result is,
 * by id, and making it twice changes nothing more: it is made again on a newer copy of the show when
 * another window saved in between (shows-keeper.ts).
 */
import { sameRuleData, SHOW_LIMITS, STREAM_INFO_LIMITS, type ActionNode, type Show, type ShowPart, type ShowThing } from "@showsteward/protocol";
import { draftGaps, newDraft } from "../rules/rule-form.js";
import { putBack } from "../shell/put-back.js";

export type ShowChange = (show: Show) => Show;

// ---------- ids and names ----------

/** `rand` gives hexadecimal letters and digits (a UUID without its dashes). */
const newId = (prefix: string, rand: string): string => `${prefix}-${rand.slice(0, 12)}`;
export const newPartId = (rand = randomHex()): string => newId("pt", rand);
export const newThingId = (rand = randomHex()): string => newId("th", rand);
export const randomHex = (): string => crypto.randomUUID().replaceAll("-", "");

/** "Chat" becomes "Chat 2", or the next number not taken. */
export function copyName(name: string, taken: readonly string[]): string {
  const stem = name.trim().replace(/\s\d+$/, "") || "Part";
  for (let n = 2; ; n++) {
    const next = `${stem.slice(0, SHOW_LIMITS.name - String(n).length - 1)} ${n}`;
    if (!taken.includes(next)) return next;
  }
}

export const newPart = (parts: readonly ShowPart[], id = newPartId()): ShowPart => ({
  id,
  name: parts.some((p) => p.name === "New part")
    ? copyName(
        "New part",
        parts.map((p) => p.name),
      )
    : "New part",
  things: [],
  minutes: null,
  movesOn: false,
});

export const copyPart = (part: ShowPart, parts: readonly ShowPart[]): ShowPart => ({
  ...part,
  id: newPartId(),
  name: copyName(
    part.name,
    parts.map((p) => p.name),
  ),
  things: part.things.map((t) => ({ ...t, id: newThingId() })),
});

// ---------- moving by id ----------

/** Puts the item with `id` straight after the one with id `after` (null: first). The same list when either has gone. */
export function placeAfter<T extends { id: string }>(items: readonly T[], id: string, after: string | null): readonly T[] {
  const moved = items.find((x) => x.id === id);
  const rest = items.filter((x) => x.id !== id);
  const at = after === null ? -1 : rest.findIndex((x) => x.id === after);
  if (!moved || after === id || (after !== null && at < 0)) return items;
  return [...rest.slice(0, at + 1), moved, ...rest.slice(at + 1)];
}

/** Adds an item after `after`, or at the end when that one has gone. One that is there already stays as it is. */
function addAfter<T extends { id: string }>(items: readonly T[], item: T, after: string | null): T[] {
  if (items.some((x) => x.id === item.id)) return [...items];
  const at = after === null ? 0 : items.findIndex((x) => x.id === after) + 1 || items.length;
  return [...items.slice(0, at), item, ...items.slice(at)];
}

/** The id an item lands after when it is moved to `to`, counted with it taken out. */
export function afterFor(ids: readonly string[], id: string, to: number): string | null {
  const rest = ids.filter((x) => x !== id);
  return to <= 0 ? null : (rest[Math.min(to, rest.length) - 1] ?? null);
}

export const movedWords = (to: number, count: number): string => `Moved to ${to + 1} of ${count}`;

// ---------- changes to the show and its parts ----------

export const setShow =
  (patch: Partial<Pick<Show, "name" | "goLive" | "endStream">>): ShowChange =>
  (show) => ({ ...show, ...patch });

export const setPart =
  (id: string, patch: Partial<Pick<ShowPart, "name" | "minutes" | "movesOn">>): ShowChange =>
  (show) => ({ ...show, parts: show.parts.map((p) => (p.id === id ? { ...p, ...patch } : p)) });

export const addPart =
  (part: ShowPart, after: string | null): ShowChange =>
  (show) => ({ ...show, parts: addAfter(show.parts, part, after) });

/** Undo for a part taken out. `order`: the parts' order when it was (shell/put-back.ts). */
export const putPartBack =
  (part: ShowPart, order: readonly string[]): ShowChange =>
  (show) => ({ ...show, parts: putBack(show.parts, part, order) });

export const removePart =
  (id: string): ShowChange =>
  (show) => ({ ...show, parts: show.parts.filter((p) => p.id !== id) });

export const movePart =
  (id: string, after: string | null): ShowChange =>
  (show) => ({ ...show, parts: [...placeAfter(show.parts, id, after)] });

const inPart = (show: Show, part: string, next: (things: readonly ShowThing[]) => readonly ShowThing[]): Show => ({
  ...show,
  parts: show.parts.map((p) => (p.id === part ? { ...p, things: [...next(p.things)] } : p)),
});

/** A thing as it is now: changed where it is, or added after `after`. */
export const putThing =
  (part: string, thing: ShowThing, after: string | null): ShowChange =>
  (show) =>
    inPart(show, part, (things) =>
      things.some((t) => t.id === thing.id) ? things.map((t) => (t.id === thing.id ? thing : t)) : addAfter(things, thing, after),
    );

/** The same for a thing taken out of a part. */
export const putThingBack =
  (part: string, thing: ShowThing, order: readonly string[]): ShowChange =>
  (show) =>
    inPart(show, part, (things) => putBack(things, thing, order));

export const removeThing =
  (part: string, id: string): ShowChange =>
  (show) =>
    inPart(show, part, (things) => things.filter((t) => t.id !== id));

export const moveThing =
  (part: string, id: string, after: string | null): ShowChange =>
  (show) =>
    inPart(show, part, (things) => placeAfter(things, id, after));

export const sameShow = (a: Show, b: Show): boolean => sameRuleData(a, b);

// ---------- "Title and category", one row ----------

const TITLE = "twitch.set-title";
const CATEGORY = "twitch.set-category";

const textOf = (node: ActionNode, action: string, key: string): string | null =>
  node.type === "action" && node.action === action && typeof node.params[key] === "string" ? node.params[key] : null;

/** The title and the category one thing sets: one of them, or both in a row. Null when it is anything else. */
export function readTitleThing(action: ActionNode): { title: string; category: string } | null {
  const nodes = action.type === "sequence" ? action.steps : [action];
  if (nodes.length === 0 || nodes.length > 2) return null;
  const titles = nodes.map((n) => textOf(n, TITLE, "title")).filter((t) => t !== null);
  const categories = nodes.map((n) => textOf(n, CATEGORY, "category")).filter((t) => t !== null);
  if (titles.length > 1 || categories.length > 1 || titles.length + categories.length !== nodes.length) return null;
  return { title: titles[0] ?? "", category: categories[0] ?? "" };
}

/** Only what is filled in: the other stays as it is on Twitch. */
export function titleThing({ title, category }: { title: string; category: string }): ActionNode {
  const set: ActionNode[] = [
    ...(title.trim() ? [{ type: "action" as const, action: TITLE, params: { title } }] : []),
    ...(category.trim() ? [{ type: "action" as const, action: CATEGORY, params: { category } }] : []),
  ];
  if (set.length === 1) return set[0]!;
  // Both empty is kept as it was typed, so it still reads as "Title and category".
  return {
    type: "sequence",
    stopOnError: false,
    steps:
      set.length === 2
        ? set
        : [
            { type: "action", action: TITLE, params: { title: "" } },
            { type: "action", action: CATEGORY, params: { category: "" } },
          ],
  };
}

// ---------- not finished yet ----------

const blank = (v: unknown): boolean => (typeof v !== "string" ? v === undefined || v === null : !v.trim());

/** What the Core wants filled in, over what the rule editor can tell (rule-form.ts leaves these for the Core to say). */
const NEEDS: Readonly<Record<string, readonly [param: string, text: string]>> = {
  "chat.send": ["text", "Type the message to send."],
  "overlay.animation": ["animation", "Choose the animation to play."],
  "overlay.animation.hide": ["animation", "Choose the animation to hide."],
  "rule.run": ["rule", "Choose what to run."],
  "obs.set-source-visible": ["source", "Choose the source in OBS."],
  "obs.set-muted": ["input", "Choose what to mute in OBS."],
  "counter.add": ["counter", "Choose the counter."],
  "counter.subtract": ["counter", "Choose the counter."],
  "counter.set": ["counter", "Choose the counter."],
  "counter.reset": ["counter", "Choose the counter."],
  "counter.show": ["counter", "Choose the counter."],
  "overlay.countdown.start": ["countdown", "Type the countdown's name."],
};

function nodeGap(node: ActionNode): string | null {
  switch (node.type) {
    case "action": {
      const need = NEEDS[node.action];
      if (need && blank(node.params[need[0]])) return need[1];
      if (node.action === TITLE && typeof node.params.title === "string") return longTitle(node.params.title);
      if (node.action === "chat.next-message") {
        const messages = node.params.messages;
        if (!Array.isArray(messages) || messages.length === 0 || messages.some(blank)) return "Type a message, or take the empty one out.";
      }
      return null;
    }
    case "sequence":
      return firstOf(node.steps);
    case "parallel":
      return firstOf(node.branches);
    case "random":
      return firstOf(node.choices.map((c) => c.action));
    case "first":
      return firstOf([...node.cases.map((c) => c.action), ...(node.otherwise ? [node.otherwise] : [])]);
    default:
      return null;
  }
}
const firstOf = (nodes: readonly ActionNode[]): string | null => {
  for (const node of nodes) {
    const gap = nodeGap(node);
    if (gap) return gap;
  }
  return null;
};

/** Twitch would refuse it. One with {words} to fill in can end up shorter, so only Twitch can say. */
function longTitle(title: string): string | null {
  const { length } = [...title.replace(/\s+/g, " ").trim()];
  return length > STREAM_INFO_LIMITS.maxTitle && !/\{[^{}]+\}/.test(title)
    ? `Twitch takes titles of up to ${STREAM_INFO_LIMITS.maxTitle} characters. This one has ${length}.`
    : null;
}

/** What is still to be put right before a thing can be kept, or null. */
export function thingGap(action: ActionNode): string | null {
  const titled = readTitleThing(action);
  if (titled && !titled.title.trim() && !titled.category.trim()) return "Type a title or a category, or take this out.";
  if (titled) return longTitle(titled.title);
  return nodeGap(action) ?? draftGaps({ ...newDraft(), actions: action }).find((g) => g.where === "actions")?.text ?? null;
}
