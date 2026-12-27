/**
 * S-A01's "Use whole set" on a themed set: every alert plays the set's animation for its kind
 * (`alerts.useSet`, which also moves the words left as the old animation's own). Before anything is
 * replaced it says which alerts would change and from what, and asks.
 */
import { useCallback, type ReactNode } from "react";
import {
  ALERT_SET_BORROWS,
  borrowedVariant,
  builtInAnimation,
  isSetAlert,
  type AlertsList,
  type AnimationEntry,
  type MoreAlertKey,
} from "@showsteward/protocol";
import { useConfirm, useToaster, type ConfirmOptions } from "@showsteward/ui";
import { useBridge } from "../../../bridge.js";
import { alertTitle, joinNames } from "./triggers-format.js";

export interface SetChange {
  readonly title: string;
  /** What it plays now. */
  readonly from: string;
}

/** A set's member: an own set's say which slot they fill (membersOf); a built-in's id says it. */
type SetMember = Pick<AnimationEntry, "id" | "forAlert"> & { readonly slot?: string };

/**
 * The set animation an alert would play: its own kind's, or for decision records 38's, 51's and 60's
 * alerts, the one it borrows (another alert's, or the set's Milestone or Big win: the members made
 * for no alert).
 */
function memberFor<M extends SetMember>(type: string, members: readonly M[]): M | undefined {
  if (isSetAlert(type)) return members.find((m) => m.forAlert === type);
  const borrow = (ALERT_SET_BORROWS as Partial<typeof ALERT_SET_BORROWS>)[type as MoreAlertKey];
  if (borrow === undefined) return undefined;
  if ("alert" in borrow) return members.find((m) => m.forAlert === borrow.alert);
  const variant = borrowedVariant(borrow);
  return members.find((m) => m.forAlert === null && (m.slot ?? builtInAnimation(m.id)?.variant) === variant);
}

/** The alerts a set would change (each whose kind the set has an animation for, and which plays something else now), and how many it covers. */
export function setChanges(alerts: AlertsList["alerts"], members: readonly SetMember[]): { changes: SetChange[]; covered: number } {
  const changes: SetChange[] = [];
  let covered = 0;
  for (const row of alerts) {
    const mine = memberFor(row.type, members);
    if (!row.editable || !mine) continue;
    covered++;
    if (row.animation?.id === mine.id) continue;
    changes.push({ title: alertTitle(row), from: row.animation?.name ?? "nothing" });
  }
  return { changes, covered };
}

/** How many of S-01's "all six alerts" words: "all six alerts", "3 alerts", "1 alert". */
export function alertsWord(n: number): string {
  const words = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
  return n === 6 ? "all six alerts" : `${n < 10 ? (words[n] ?? n) : n} ${n === 1 ? "alert" : "alerts"}`;
}

/** What is asked before a set takes over alerts (here, and on the setup wizard's W-09). */
export const wholeSetQuestion = (name: string, changes: readonly SetChange[]): ConfirmOptions => ({
  title: `Use ${name} for every alert?`,
  body: `${joinNames(changes.map((c) => `${c.title} (now ${c.from})`))} will switch to ${name}. Words you changed stay as they are, and you can change any alert back in Alerts.`,
  confirmLabel: "Use whole set",
  tone: "primary",
});

/** [applySet(set, name, members), the confirmation dialog to render]. Resolves true when the set was used. */
export function useWholeSet(
  onDone: () => Promise<void> | void,
): [(set: string, name: string, members: readonly AnimationEntry[]) => Promise<boolean>, ReactNode] {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, dialog] = useConfirm();
  const applySet = useCallback(
    async (set: string, name: string, members: readonly AnimationEntry[]): Promise<boolean> => {
      try {
        const list = await bridge.request("alerts.list", {});
        const { changes } = setChanges(list.alerts, members);
        if (changes.length === 0) {
          toaster.show({ kind: "info", title: `Every alert already uses ${name}` });
          return false;
        }
        const ok = await confirm(wholeSetQuestion(name, changes));
        if (!ok) return false;
        const result = await bridge.request("alerts.useSet", { set });
        // Counted afterwards: the five decision-38 alerts borrow members, and some sets lack one.
        const after = await bridge.request("alerts.list", {});
        const using = after.alerts.filter((r) => r.animation !== null && members.some((m) => m.id === r.animation?.id)).length;
        await onDone();
        if (result.skipped.length > 0) {
          toaster.show({
            kind: "problem",
            title: `${name} is now used for ${alertsWord(using)}`,
            text: `${result.skipped.length} left as they were: ${result.skipped.map((s) => s.reason).join(" ")}`,
          });
        } else {
          toaster.show({ kind: "done", title: `${name} is now used for ${alertsWord(using)}` });
        }
        return true;
      } catch (err) {
        toaster.show({ kind: "problem", title: "The set was not used", text: err instanceof Error ? err.message : String(err) });
        return false;
      }
    },
    [bridge, toaster, confirm, onDone],
  );
  return [applySet, dialog];
}
