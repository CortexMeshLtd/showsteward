/**
 * What every dashboard panel's header shares (D-01): the grip before the title and the panel
 * options after everything else. Each panel puts <PanelGrip /> first and <PanelOptions /> last in
 * its `.panel-head`; the dashboard tells them which panel they are on through PanelFrameContext.
 * Outside the dashboard both draw nothing.
 *
 * The grip is decoration until the layout is being edited (D-24); then it is the panel's handle
 * for the keyboard: arrow keys move the panel, Shift with an arrow key makes it bigger or smaller.
 */
import {
  createContext,
  useContext,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { Icon, MenuButton, type MenuItem } from "@showsteward/ui";

/** Where a board is: the dashboard, or a window of the streamer's own (D-61). */
export type PanelsPlace = "dashboard" | "window";

export interface PanelFrame {
  title: string;
  place: PanelsPlace;
  /** Whose panel it is, for what a panel keeps in the window's own storage: "dashboard", or the extra window's id. */
  owner: string;
  editing: boolean;
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  onRemove: () => void;
  onEditLayout: () => void;
  /** The panel has nothing under its header now, or has again (useHeadOnly). Always the same function for one panel. */
  onHeadOnly: (headOnly: boolean) => void;
  /** An arrow key on the grip while editing. */
  onGripKey: (event: KeyboardEvent<HTMLButtonElement>) => void;
}

export const PanelFrameContext = createContext<PanelFrame | null>(null);

/**
 * A panel that can be just its header (OBS with Details closed) says when it is: in a column it then
 * takes only its header's height, whatever height it was given.
 */
export function useHeadOnly(headOnly: boolean): void {
  const tell = useContext(PanelFrameContext)?.onHeadOnly;
  useLayoutEffect(() => {
    if (!headOnly || !tell) return;
    tell(true);
    return () => tell(false);
  }, [headOnly, tell]);
}

/** The id of the line that tells keyboard users how the grip works (drawn once, by the board). */
export const GRIP_HINT_ID = "dash-grip-hint";

export function PanelGrip(): ReactElement | null {
  const frame = useContext(PanelFrameContext);
  if (!frame) return null;
  if (!frame.editing) return <Icon name="grip" size="sm" className="grip" />;
  return (
    <button type="button" className="dash-grip" aria-label={`Move ${frame.title}`} aria-describedby={GRIP_HINT_ID} onKeyDown={frame.onGripKey}>
      <Icon name="grip" size="sm" className="grip" />
    </button>
  );
}

const removesInSight = (frame: PanelFrame | null): boolean => frame?.place === "window" && frame.editing;

/**
 * `extra`: the panel's own entries, above the ones every panel has. Outside the dashboard a panel with entries of its
 * own still gets a More button for them (a head control that did not fit, UX-009); one without draws nothing.
 */
export function PanelOptions({ extra = [] }: { extra?: readonly MenuItem[] }): ReactElement | null {
  const frame = useContext(PanelFrameContext);
  if (!frame) {
    if (extra.length === 0) return null;
    return (
      <MenuButton
        label="More"
        trigger={
          <button type="button" className="btn ghost icon sm dash-options" title="More" aria-label="More">
            <Icon name="more" size="sm" />
          </button>
        }
        items={() => [...extra]}
      />
    );
  }
  // D-61: while an extra window is edited, Remove is in sight where the options are otherwise.
  if (removesInSight(frame))
    return (
      <button type="button" className="btn ghost sm dash-take" aria-label={`Remove ${frame.title}`} onClick={frame.onRemove}>
        <Icon name="x" size="sm" />
        <span>Remove</span>
      </button>
    );
  return (
    <MenuButton
      label={`${frame.title} panel options`}
      // A panel with a share of the room scrolls inside, which would cut the menu off; placed against the window it is
      // all there (a short Counters panel under Activity, UX-008). Folded, the panel is its header and lets it out.
      floating={!frame.collapsed}
      trigger={
        <button type="button" className="btn ghost icon sm dash-options" title="Panel options" aria-label={`${frame.title} panel options`}>
          <Icon name="more" size="sm" />
        </button>
      }
      items={() => [
        ...extra,
        {
          label: frame.collapsed ? "Expand" : "Collapse",
          icon: frame.collapsed ? "down" : "up",
          divider: extra.length > 0,
          onSelect: () => frame.onCollapse(!frame.collapsed),
        },
        { label: frame.place === "window" ? "Remove from this window" : "Remove from the dashboard", icon: "x", onSelect: frame.onRemove },
        ...(frame.editing
          ? []
          : [{ label: frame.place === "window" ? "Edit window" : "Edit layout", icon: "grid" as const, divider: true, onSelect: frame.onEditLayout }]),
      ]}
    />
  );
}

// ---------- UX-009: one head row for every panel ----------

/**
 * How many of a row's ways of getting narrower are in use: 0 when everything fits as it is, up to `steps`. Each time
 * the row is drawn it is measured, and while what it holds is wider than it is, the next step is taken (before the
 * screen is painted, so nothing flickers). When the row gets wider, or `again` changes (a label that grows or shrinks,
 * a control that comes or goes), it starts from 0 again. The top bar (UX-010) and the alerts strip use it too.
 */
export function useFitSteps(row: RefObject<HTMLElement | null>, steps: number, again: string): number {
  const [step, setStep] = useState(0);
  const width = useRef(0);
  /** The row's width when each step was found to spill: at that width or less it spills again, so it is not tried. */
  const spilledAt = useRef<number[]>([]);
  /**
   * The width that last took it back a step. Should that step spill again it counts as spilling at this width too: a
   * scroll bar that the wider row takes away and the narrower one brings back would otherwise have it go back and forth.
   */
  const triedAt = useRef(0);
  const watching = useRef<ResizeObserver | null>(null);
  // A size changed: draw again, so the step below looks once more (setting a step it already has would not).
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [seen, setSeen] = useState(again);
  if (seen !== again) {
    setSeen(again);
    setStep(0);
    spilledAt.current = [];
    triedAt.current = 0;
  }
  // After every drawing: one step more while it spills. What it holds can change width with any drawing (a count, a
  // label), so this runs after each one; it stops at the last step, so it cannot go on for ever. What it holds is
  // watched too (below), for the parts that draw themselves again without this row (a countdown, a menu button).
  // eslint-disable-next-line react-hooks/exhaustive-deps -- measured after every drawing on purpose (above)
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    for (const child of el.children) watching.current?.observe(child);
    if (step < steps && spills(el)) {
      spilledAt.current[step] = Math.max(spilledAt.current[step] ?? 0, el.clientWidth, triedAt.current);
      setStep(step + 1);
    } else triedAt.current = 0;
  });
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    width.current = el.clientWidth;
    const watch = new ResizeObserver(() => {
      const now = el.clientWidth;
      const grew = now > width.current + 0.5;
      width.current = now;
      // Wider: go back to the first step that did not spill at this width or more, and the step above takes it on
      // from there. Never further, or a scroll bar that comes and goes with it would have it go back and forth.
      if (grew) {
        const back = spilledAt.current.findIndex((at) => at < now);
        if (back !== -1) triedAt.current = now;
        setStep((s) => (back === -1 ? s : Math.min(s, back)));
      }
      redraw();
    });
    watch.observe(el);
    for (const child of el.children) watch.observe(child);
    watching.current = watch;
    return () => {
      watch.disconnect();
      watching.current = null;
    };
  }, [row, steps]);
  return Math.min(step, steps);
}

/**
 * Whether what a row holds is wider than the row: its children side by side (the spacer left out, with the gaps
 * between) against its own width less its padding, or any of them past its inner right edge (margins included), so it
 * works whether or not the row cuts off what spills.
 */
export function spills(el: HTMLElement): boolean {
  const style = getComputedStyle(el);
  const room = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const gap = parseFloat(style.columnGap) || 0;
  const kids = [...el.children].filter(
    (c): c is HTMLElement => c instanceof HTMLElement && !c.classList.contains("spacer") && getComputedStyle(c).display !== "none",
  );
  const used = kids.reduce((sum, c) => sum + c.getBoundingClientRect().width, 0) + gap * Math.max(0, kids.length - 1);
  if (used > room + 1) return true;
  const edge = el.getBoundingClientRect().left + el.clientLeft + el.clientWidth - parseFloat(style.paddingRight);
  return kids.some((c) => c.getBoundingClientRect().right + (parseFloat(getComputedStyle(c).marginRight) || 0) > edge + 1);
}

/** One control in a panel's head (UX-009). */
export interface HeadAction {
  /** Unique in its head. */
  key: string;
  /** Which gives way first: lower ones shorten first, then move into the More menu first. */
  priority: number;
  /** The control as drawn in the head; `short`: its narrow form (an icon with its figure, no word). */
  render: (short: boolean) => ReactNode;
  /** Whether it has a narrow form, taken before anything moves. */
  shortens?: boolean;
  /**
   * Its entries in the panel's More menu once it does not fit, named as in the head (a pop-over's choices as a
   * second list). Leave it out for a control that always stays in the head.
   */
  menu?: () => MenuItem[];
  /**
   * When it moves, on the same scale as `priority`: set, its move is taken among the shortenings (Chat modes moves
   * before Chatters shortens); left out, it moves only once everything that shortens has.
   */
  movePriority?: number;
}

/**
 * The ways a head gets narrower, in the order they are taken: each action that shortens, lowest priority first, then
 * each that moves, lowest first. A move with its own `movePriority` is taken among the shortenings instead.
 */
export function headSteps(actions: readonly Pick<HeadAction, "key" | "priority" | "shortens" | "menu" | "movePriority">[]): { key: string; move: boolean }[] {
  const steps = [
    ...actions.filter((a) => a.shortens).map((a) => ({ key: a.key, move: false, late: 0, rank: a.priority })),
    ...actions.filter((a) => a.menu).map((a) => ({ key: a.key, move: true, late: a.movePriority === undefined ? 1 : 0, rank: a.movePriority ?? a.priority })),
  ];
  // Stable: actions of the same rank keep the head's order; a shortening before a move of the same rank.
  steps.sort((x, y) => x.late - y.late || x.rank - y.rank || Number(x.move) - Number(y.move));
  return steps.map(({ key, move }) => ({ key, move }));
}

export interface PanelHeadProps {
  /** The heading's id, for the panel's aria-labelledby. */
  titleId: string;
  title: ReactNode;
  /** The status chip after the title: never moved, cut short only when nothing else can give way. */
  chips?: ReactNode;
  actions: readonly HeadAction[];
  /** The panel's own More menu entries, above Collapse and Remove. */
  extra?: readonly MenuItem[];
  className?: string;
  /** Anything that changes how wide the head's contents are without changing its actions (a count, a label). */
  measure?: string;
}

/**
 * UX-009: a panel's head is one row, always the same height (44 px, 36 px when compact). Left: the grip, the title and
 * one status chip. Right: the panel's controls, then the More menu last. When they do not fit, the lowest priority
 * ones shorten their labels first, then move into the More menu, named as they were; only then is the chip cut short.
 */
export function PanelHead({ titleId, title, chips, actions, extra = [], className, measure = "" }: PanelHeadProps): ReactElement {
  const row = useRef<HTMLDivElement>(null);
  const plan = headSteps(actions);
  const steps = plan.length;
  const wide = removesInSight(useContext(PanelFrameContext));
  const step = useFitSteps(row, steps, `${actions.map((a) => a.key).join(",")}|${measure}|${wide}`);
  const taken = plan.slice(0, step);
  const short = new Set(taken.filter((s) => !s.move).map((s) => s.key));
  const moved = new Set(taken.filter((s) => s.move).map((s) => s.key));
  // In the More menu in the head's own order, so they read as they did along the head.
  const inMenu = actions.filter((a) => moved.has(a.key));
  // Lesson 168: a control that had the focus and moved into the More menu hands the focus to the More button.
  const focused = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const gone = focused.current !== null && !focused.current.isConnected;
    if (!gone) return;
    focused.current = null;
    const at = document.activeElement;
    if (at === null || at === document.body) row.current?.querySelector<HTMLElement>(".dash-options")?.focus({ preventScroll: true });
  });
  return (
    <div
      ref={row}
      className={["panel-head dash-head", className].filter(Boolean).join(" ")}
      data-fit-step={step}
      data-squeezed={step >= steps ? "true" : undefined}
      onFocus={(event) => {
        focused.current = event.target;
      }}
      // Moved on by the person: what goes later didn't have the focus. React says nothing of one it takes away itself.
      onBlur={(event) => {
        if (event.target.isConnected) focused.current = null;
      }}
    >
      <PanelGrip />
      <h2 id={titleId} className="dash-head-title">
        {title}
      </h2>
      {chips && <span className="dash-head-chips">{chips}</span>}
      <span className="spacer" />
      {actions
        .filter((a) => !moved.has(a.key))
        .map((a) => (
          <span key={a.key} className="dash-head-action" data-action={a.key} data-short={short.has(a.key) ? "true" : undefined}>
            {a.render(short.has(a.key))}
          </span>
        ))}
      <PanelOptions extra={[...inMenu.flatMap((a) => a.menu!()), ...extra]} />
    </div>
  );
}
