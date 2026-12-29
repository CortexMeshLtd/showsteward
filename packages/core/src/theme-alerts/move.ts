/**
 * Decision 92: a set-up from before a theme owned its alerts, as it is kept now.
 *
 * Until then an alert's rule named the animation it played, using a theme moved the alerts only when they were all on one
 * ready-made set, and the streamer could have alert sets of their own (`animation-sets.json`), which a theme of theirs could
 * bring. What played on stream before plays after:
 *
 * - For the theme in use, everything an alert or variation played that isn't the theme's own becomes a pick in it.
 * - For the theme of each game, and the one used without a game, the same with what would have played there.
 * - Any other theme of the streamer's that brought a set gets the set's animations as picks. Other themes get none.
 * - The rules then have the slot in place of the id. Their ids, words, amounts, sounds and variation numbers stay.
 *
 * Pure: `moveSetUp` is given a whole set-up, the one in use or a stored profile's, and it is the same for one that arrives
 * later from an old backup, set-up file or command pack. Doing it again changes nothing.
 */
import {
  builtInAnimation,
  isBuiltInOverlayTheme,
  isSetAlert,
  slotAnimation,
  type AlertSetSlot,
  type OverlayThemeSettings,
  type OwnThemesSettings,
  type ThemePicks,
} from "@showsteward/protocol";
import { alertTypeOf, readAlert, settleAlert, type AlertPlayStep } from "../alerts/index.js";
import type { ActionNode, Rule } from "../engine/index.js";
import { themeAnimations, withPicks, type SavedOverlay } from "../overlay/index.js";

/** An alert set of the streamer's own, from before. */
export interface OldSet {
  readonly id: string;
  readonly members: Readonly<Record<string, string>>;
}

export interface SetUp {
  readonly rules: readonly Rule[];
  readonly theme: OverlayThemeSettings;
  readonly own: OwnThemesSettings;
  readonly overlay: Pick<SavedOverlay, "games" | "themeWithoutGame">;
}

/** Null parts didn't change. `rules`: the actions of those that did. */
export interface MovedSetUp {
  readonly rules: readonly { readonly id: string; readonly actions: ActionNode }[];
  readonly theme: OverlayThemeSettings | null;
  readonly own: OwnThemesSettings | null;
}

/** One step, and whether using a theme could move it: only an alert's own, of a rule its form can show. */
interface Step extends AlertPlayStep {
  readonly moves: boolean;
  /** One of the alerts a set is told by; the others borrow. */
  readonly tells: boolean;
}

/** Whether anything in a set-up is as it was before decision 92. */
export const isFromBefore = (setUp: SetUp): boolean =>
  setUp.own.cameWith !== undefined || setUp.theme.moving === true || setUp.rules.some((rule) => settleAlert(rule).steps.some((s) => s.named !== null));

/** `first`: at the first start after the update, when every alert named what it plays; one that doesn't was edited since the start. */
export function moveSetUp(setUp: SetUp, sets: readonly OldSet[], first = false): MovedSetUp {
  const steps: Step[] = [];
  const rules: { id: string; actions: ActionNode }[] = [];
  for (const rule of setUp.rules) {
    const settled = settleAlert(rule);
    const type = alertTypeOf(rule);
    if (settled.actions !== rule.actions) rules.push({ id: rule.id, actions: settled.actions });
    const editable = settled.steps.some((s) => s.named !== null) && readAlert(rule)?.editable === true;
    for (const step of settled.steps) {
      const main = step.variation === null;
      steps.push({ ...step, moves: main && editable, tells: main && type !== null && isSetAlert(type) });
    }
  }
  // Cut off after the picks were saved: they are right, and only the rest is still to do.
  const theme = setUp.theme.moving ? setUp.theme : picksFor(setUp, steps, sets, first);
  const { cameWith: _cameWith, ...own } = setUp.own;
  return { rules, theme: theme === setUp.theme ? null : theme, own: setUp.own.cameWith === undefined ? null : own };
}

function picksFor(setUp: SetUp, steps: readonly Step[], sets: readonly OldSet[], first: boolean): OverlayThemeSettings {
  const { own, overlay } = setUp;
  const cameWith = own.cameWith ?? {};
  const themes = own.themes;
  const setOf = (theme: string): OldSet | undefined => sets.find((s) => s.id === cameWith[theme]);
  const ownOf = (theme: string, slot: AlertSetSlot): string | undefined => slotAnimation(themeAnimations(theme, themes), slot)?.id;
  let next = setUp.theme;
  /** What these steps play in this theme from now on: a pick where it isn't the theme's own. */
  const give = (theme: string, plays: (step: Step) => string | null | undefined): void => {
    const picks: ThemePicks = { ...next.picks[theme] };
    for (const step of steps) {
      const animation = plays(step);
      if (!animation) continue;
      if (animation === ownOf(theme, step.slot)) delete picks[step.key];
      else picks[step.key] = animation;
    }
    if (JSON.stringify(picks) !== JSON.stringify(next.picks[theme] ?? {})) next = withPicks(next, theme, picks);
  };

  const inUse = setUp.theme.theme;
  give(inUse, (step) => step.named);
  // One alert that names its animation among others that don't was typed by hand: it plays that on stream now, and no more is meant.
  const whole = first || own.cameWith !== undefined || (steps.length > 0 && steps.every((s) => s.named !== null));
  if (!whole) return next;

  const told = new Set(
    steps
      .filter((s) => s.tells && s.named !== null)
      .map((s) => builtInAnimation(s.named!)?.set ?? sets.find((o) => Object.values(o.members).includes(s.named!))?.id ?? null),
  );
  /** The one set every alert was on, or null for a mix. */
  const now = told.size === 1 ? ([...told][0] ?? null) : null;
  const withGames = new Set([...(overlay.games ?? []).map((g) => g.theme), ...(overlay.themeWithoutGame ? [overlay.themeWithoutGame] : [])]);
  withGames.delete(inUse);
  for (const theme of withGames) {
    if (!isBuiltInOverlayTheme(theme) && !themes.some((t) => t.id === theme)) continue;
    const set = setOf(theme);
    const moved = (slot: AlertSetSlot): string | undefined => (set ? set.members[slot] : ownOf(theme, slot));
    const moves = set ? now !== null && now !== set.id : now !== null && isBuiltInOverlayTheme(now) && now !== themeAnimations(theme, themes);
    give(theme, (step) => (moves && step.moves ? (moved(step.slot) ?? step.named) : step.named));
  }
  for (const { id } of themes) {
    const set = setOf(id);
    if (set && id !== inUse && !withGames.has(id)) give(id, (step) => set.members[step.slot]);
  }
  return next;
}
