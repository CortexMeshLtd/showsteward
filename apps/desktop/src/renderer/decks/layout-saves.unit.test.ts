import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deckDefaults, type DeckForm, type DeckLayout } from "@showsteward/protocol";
import { createLayoutSaves, type Saving } from "./layout-saves.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const layouts = deckDefaults();
/** The same layout with its first page renamed. */
const named = (form: DeckForm, name: string): DeckLayout => {
  const layout = layouts[form];
  return { ...layout, pages: layout.pages.map((p, i) => (i === 0 ? { ...p, name } : p)) };
};

function setup(send: (form: DeckForm, layout: DeckLayout) => Promise<unknown> = () => Promise.resolve()) {
  const sent = vi.fn(send);
  const said: Partial<Record<DeckForm, Saving>> = {};
  return { sent, said, saves: createLayoutSaves(400, sent, (form, saving) => void (said[form] = saving)) };
}

it("keeps a save for each form, and the newer change of one being sent", async () => {
  const answers: (() => void)[] = [];
  const { sent, said, saves } = setup(() => new Promise<void>((done) => answers.push(done)));
  saves.change("phone", named("phone", "One"));
  saves.change("tablet", named("tablet", "Two"));
  await vi.advanceTimersByTimeAsync(400);
  expect(sent.mock.calls.map((c) => [c[0], c[1].pages[0]!.name])).toEqual([
    ["phone", "One"],
    ["tablet", "Two"],
  ]);
  // Changed while the first is on its way: its answer doesn't call the newer one saved.
  saves.change("phone", named("phone", "Three"));
  answers[0]!();
  await vi.advanceTimersByTimeAsync(0);
  expect(saves.unsaved("phone")?.pages[0]!.name).toBe("Three");
  expect(said.phone).toEqual({ kind: "saving" });
  // The screen goes: what waits is sent.
  saves.flush();
  expect(sent).toHaveBeenCalledTimes(3);
});

it("saves on leaving, or says why it can't", async () => {
  const { sent, said, saves } = setup();
  saves.change("phone", named("phone", "One"));
  saves.change("tablet", { ...named("tablet", "Two"), columns: 99 });
  expect(said.tablet).toMatchObject({ kind: "problem" });
  expect(await saves.save()).toEqual(expect.any(String));
  expect(sent).toHaveBeenCalledTimes(1);
  expect(saves.unsaved("phone")).toBeUndefined();
  expect(saves.unsaved("tablet")).toBeDefined();
  saves.forget("tablet");
  expect(await saves.save()).toBe(true);
  expect(sent).toHaveBeenCalledTimes(1);
});
