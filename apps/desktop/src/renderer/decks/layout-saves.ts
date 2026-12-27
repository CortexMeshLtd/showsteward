/**
 * Saving the two deck layouts by themselves (S-22): each form has its own waiting save and its own
 * "not saved yet", so changing the tablet straight after the phone loses neither. A layout still
 * missing something isn't sent; it counts as unsaved until it is finished.
 */
import { deckLayoutProblem, type DeckForm, type DeckLayout } from "@showsteward/protocol";
import { failureText } from "../commands/commands-format.js";
import { createDelayedSave } from "../shell/delayed-save.js";

export type Saving = { kind: "saved" } | { kind: "saving" } | { kind: "problem"; text: string };

export interface LayoutSaves {
  /** A change to one form's layout: saved shortly, once it is complete. */
  change(form: DeckForm, layout: DeckLayout): void;
  /** What is not saved yet for `form`, or undefined when the Core has it all. */
  unsaved(form: DeckForm): DeckLayout | undefined;
  /** Sends everything unsaved now. `true` once the Core has it, otherwise why not. */
  save(): Promise<true | string>;
  /** Forgets one form's changes: something newer took their place. */
  forget(form: DeckForm): void;
  /** Sends what waits (the screen is going). */
  flush(): void;
}

const FORMS: readonly DeckForm[] = ["phone", "tablet"];

export function createLayoutSaves(
  delayMs: number,
  send: (form: DeckForm, layout: DeckLayout) => Promise<unknown>,
  say: (form: DeckForm, saving: Saving) => void,
): LayoutSaves {
  const unsaved = new Map<DeckForm, DeckLayout>();
  const sendNow = async (form: DeckForm, layout: DeckLayout): Promise<true | string> => {
    say(form, { kind: "saving" });
    try {
      await send(form, layout);
      // Changed again meanwhile: the newer layout has its own save.
      if (unsaved.get(form) === layout) {
        unsaved.delete(form);
        say(form, { kind: "saved" });
      }
      return true;
    } catch (err) {
      const text = failureText(err, "save");
      if (unsaved.get(form) === layout) say(form, { kind: "problem", text });
      return text;
    }
  };
  const waiting = createDelayedSave<DeckForm, DeckLayout>(delayMs, (form, layout) => void sendNow(form, layout));
  return {
    change(form, layout) {
      unsaved.set(form, layout);
      const problem = deckLayoutProblem(form, layout);
      if (problem) {
        waiting.drop(form);
        say(form, { kind: "problem", text: `Not saved yet. ${problem}` });
        return;
      }
      say(form, { kind: "saving" });
      waiting.later(form, layout);
    },
    unsaved: (form) => unsaved.get(form),
    async save() {
      for (const form of FORMS) {
        const layout = unsaved.get(form);
        if (!layout) continue;
        waiting.drop(form);
        const problem = deckLayoutProblem(form, layout);
        if (problem) return problem;
        const result = await sendNow(form, layout);
        if (result !== true) return result;
      }
      return true;
    },
    forget(form) {
      waiting.drop(form);
      unsaved.delete(form);
      say(form, { kind: "saved" });
    },
    flush: () => waiting.flush(),
  };
}
