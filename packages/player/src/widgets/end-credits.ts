/**
 * End credits (O-26; S-O24; decision record 58): everybody who was part of the stream, by name, rolling
 * like a film's credits, then the last card ("See you on Wednesday", "19:00 UK time").
 *
 * - It rolls from when it comes on stream: when its layout comes on (the widget is mounted then), or
 *   when it is shown again after being hidden. It rolls once, then stays on the last card; with "Go
 *   round again" the last card stays for a while and it rolls again.
 * - The roll itself is a CSS animation (player.css), so it costs nothing per frame here; a timer says
 *   when it is over. New names during the roll join it where they belong.
 * - For people who switched off moving pictures in their system, nothing moves: the credits show a
 *   screenful at a time, one after the other, and then the last card.
 * - The Core fills `credits` (this stream's people) and `next` (the next stream on the schedule). The
 *   page works the last card's words out itself, so "tomorrow" turns over at midnight. Every name goes
 *   in as text.
 *
 * Props:
 *   credits     EndCreditsOnStream, from the Core; absent: nobody yet
 *   next        NextStreamOnStream or null, from the Core
 *   order       the eight groups in the order they roll
 *   groups      the groups switched on
 *   firstLine   the big line at the top, up to 80 characters, default "Thank you for watching"
 *   lastCard    up to 120 characters, default "See you on {next_stream}"
 *   speed       "auto" (default), 30, 60 or 120 seconds for the whole roll
 *   loop        "Go round again", default false
 *   run         any number: a new one starts it again from the top (the preview's "From the top")
 *   from        seconds: how far in it starts, for the preview of a look; "Go round again" is always from the top
 *   look        "marquee" (default), "clean", "neon" or "cosy"
 */
import {
  END_CREDITS_GROUP_WORDS,
  END_CREDITS_LOOP_PAUSE_MS,
  END_CREDITS_WIDGET,
  endCreditsLastCard,
  endCreditsOnStreamSchema,
  endCreditsSeconds,
  endCreditsSettings,
  endCreditsShown,
  fail,
  NO_CREDITS,
  nextStreamOnStreamSchema,
  ok,
  type EndCreditsOnStream,
  type EndCreditsSettings,
  type NextStreamOnStream,
  type Result,
} from "@showsteward/protocol";
import { endCreditsNow } from "../looks/kinds/end-credits.js";
import { applyLook, parseLook, type OverlayLook } from "./look.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface EndCreditsProps extends EndCreditsSettings {
  readonly credits: EndCreditsOnStream;
  readonly next: NextStreamOnStream | null;
  readonly run: number;
  readonly from: number;
  readonly look: OverlayLook;
}

const MINUTE = 60_000;
/** Without moving pictures, the shortest time a screenful stays. */
const STILL_PAGE_MS = 4_000;

export function parseEndCreditsProps(raw: RawProps): Result<EndCreditsProps> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  const credits = endCreditsOnStreamSchema.safeParse(raw.credits ?? NO_CREDITS);
  if (!credits.success) return fail("credits must be this stream's people");
  const next = nextStreamOnStreamSchema.nullable().safeParse(raw.next ?? null);
  if (!next.success) return fail("next must be a stream");
  const run = typeof raw.run === "number" && Number.isFinite(raw.run) ? raw.run : 0;
  const from = typeof raw.from === "number" && raw.from > 0 ? raw.from : 0;
  return ok({ ...endCreditsSettings(raw), credits: credits.data, next: next.data, run, from, look: look.value });
}

/** Whether the viewer's system asks for no moving pictures. */
function stillWanted(element: HTMLElement): boolean {
  const view = (element.ownerDocument as Document | undefined)?.defaultView;
  return typeof view?.matchMedia === "function" && view.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function mountEndCredits(ctx: WidgetContext, first: EndCreditsProps) {
  const root = ctx.element;
  const doc = root.ownerDocument;
  root.classList.add("ss-credits");
  const shade = doc.createElement("div");
  shade.className = "ss-credits__shade";
  const roll = doc.createElement("div");
  roll.className = "ss-credits__roll";
  const end = doc.createElement("div");
  end.className = "ss-credits__end";
  const endBig = doc.createElement("p");
  endBig.className = "ss-credits__big";
  const endSmall = doc.createElement("p");
  endSmall.className = "ss-credits__small";
  end.append(endBig, endSmall);
  root.append(shade, roll, end);

  let props = first;
  let still = stillWanted(root);
  /** When the roll began (the steady clock), or null while the last card shows. */
  let rolledAt: number | null = null;
  let runs = 0;
  let cancelEnd: (() => void) | null = null;
  let cancelMidnight: (() => void) | null = null;
  let wasHidden = root.hidden;

  const fill = (): void => {
    const nodes: HTMLElement[] = [];
    if (props.firstLine.trim() !== "") {
      const big = doc.createElement("p");
      big.className = "ss-credits__big";
      big.textContent = props.firstLine;
      nodes.push(big);
    }
    for (const { group, entries } of endCreditsShown(props.credits, props)) {
      const heading = doc.createElement("h5");
      heading.className = "ss-credits__group";
      heading.textContent = END_CREDITS_GROUP_WORDS[group].title;
      nodes.push(heading);
      for (const entry of entries) {
        const line = doc.createElement("p");
        line.className = "ss-credits__name";
        line.textContent = entry.name;
        if (entry.detail !== "") {
          const small = doc.createElement("small");
          small.textContent = ` · ${entry.detail}`;
          line.append(small);
        }
        nodes.push(line);
      }
    }
    roll.replaceChildren(...nodes);
  };

  const lastCard = (): void => {
    cancelMidnight?.();
    cancelMidnight = null;
    const words = endCreditsLastCard(props.lastCard, props.next, ctx.now());
    endBig.textContent = words.big;
    endSmall.textContent = words.small;
    endSmall.hidden = words.small === "";
    // "Tomorrow" becomes "today" at midnight, which falls on a whole minute in every time zone.
    if (props.next) cancelMidnight = ctx.later(told(lastCard), MINUTE - (ctx.now() % MINUTE));
  };

  /** What the time does by itself, a look of the streamer's own is told of. */
  const told = (run: () => void) => (): void => {
    run();
    ctx.listsChanged();
  };

  const durationMs = (): number => endCreditsSeconds(props.credits, props) * 1000;

  /** The last card, after the roll; with "Go round again" it rolls again after a while. */
  const finish = (): void => {
    cancelEnd?.();
    rolledAt = null;
    root.dataset.phase = "end";
    roll.style.removeProperty("transform");
    cancelEnd = props.loop
      ? ctx.later(
          told(() => start()),
          END_CREDITS_LOOP_PAUSE_MS,
        )
      : null;
  };

  /** Without moving pictures: a screenful at a time, from the top, then the last card. */
  const page = (index: number): void => {
    const box = root.clientHeight || 0;
    const content = roll.scrollHeight || 0;
    const step = Math.max(1, Math.floor(box * 0.85));
    const pages = box > 0 ? Math.max(1, Math.ceil(content / step)) : 1;
    roll.style.setProperty("transform", `translateY(${-index * step}px)`);
    roll.dataset.page = String(index % 2);
    const each = Math.max(STILL_PAGE_MS, durationMs() / pages);
    cancelEnd = ctx.later(() => (index + 1 < pages ? page(index + 1) : told(finish)()), each);
  };

  /** From the top, or this many milliseconds in. */
  function start(from = 0): void {
    cancelEnd?.();
    cancelEnd = null;
    still = stillWanted(root);
    rolledAt = ctx.steady() - from;
    runs++;
    if (from >= durationMs()) return finish();
    root.dataset.phase = still ? "still" : "roll";
    // Two names for one animation, so starting again starts it from the top.
    roll.dataset.run = runs % 2 === 0 ? "b" : "a";
    roll.style.setProperty("--ss-credits-time", `${durationMs()}ms`);
    if (still) return page(0);
    if (from > 0) roll.style.setProperty("animation-delay", `-${from}ms`);
    else roll.style.removeProperty("animation-delay");
    cancelEnd = ctx.later(told(finish), durationMs() - from);
  }

  /** New settings or people during the roll: the roll goes on, and ends when its (new) time is up. */
  const keepRolling = (): void => {
    if (rolledAt === null || still) return;
    cancelEnd?.();
    roll.style.setProperty("--ss-credits-time", `${durationMs()}ms`);
    cancelEnd = ctx.later(told(finish), Math.max(0, durationMs() - (ctx.steady() - rolledAt)));
  };

  const show = (p: EndCreditsProps, restart: boolean): void => {
    const loopNow = p.loop && !props.loop && root.dataset.phase === "end";
    props = p;
    applyLook(root, p.look);
    fill();
    lastCard();
    if (restart) start(p.from * 1000);
    else if (loopNow) start();
    else keepRolling();
  };

  show(first, true);
  return {
    update(p: EndCreditsProps) {
      show(p, p.run !== props.run);
    },
    moved() {
      // Shown again after being hidden ("Show or hide a widget"): it comes on stream now.
      const comesOn = wasHidden && !root.hidden;
      wasHidden = root.hidden;
      if (comesOn) start();
    },
    shows: () => endCreditsNow(props, ctx.now(), { run: runs, rolled: rolledAt === null ? null : ctx.steady() - rolledAt, still }),
    unmount() {
      cancelEnd?.();
      cancelMidnight?.();
    },
  };
}

export const endCredits: WidgetDefinition<EndCreditsProps> = {
  type: END_CREDITS_WIDGET,
  props: parseEndCreditsProps,
  mount: mountEndCredits,
};
