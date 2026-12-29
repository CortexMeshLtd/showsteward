/**
 * A widget or an alert drawn from its HTML and CSS (decision 91). There is one way to do it, and everything that draws one
 * comes here: ShowSteward's own themes straight on the overlay page (../looks/page-look.ts), and a streamer's own HTML in
 * its closed frame (frame.ts). So whatever one can do the other can, and both mean the same by a value, a class or a list.
 *
 * A "page" is an <html> with a <body> in it. In a frame they are the frame's own; on the overlay page they are elements in a
 * shadow root, where the page's styles can't reach them, nor theirs the page.
 */
import { isLookStyleVar, type AlertMoment, type LookPlay, type LookState } from "@showsteward/protocol/widget-look-rules";
import { bindLook, classSetter, setColours, setVars, type BuiltLook } from "./build.js";
import { createFitter } from "./fit-box.js";
import { fitWords } from "./fit.js";
import { goOut, settleBars } from "./going.js";
import { createMoments, type Moments } from "./moments.js";
import type { FramePictures } from "./pictures.js";
import { createScrolls } from "./scroll-once.js";

/** How long `.new` and `.coming` stay on. */
export const PULSE_MS = 1_000;

export interface LookPage {
  readonly root: HTMLElement;
  readonly body: HTMLElement;
  /** Every animation on it now. */
  readonly animations: () => Animation[];
}

export interface LookView {
  readonly built: BuiltLook;
  readonly last: () => LookState | null;
  /** The moment an alert has got to; null between two, and for a widget. */
  readonly moment: () => AlertMoment | null;
  /** Null for a widget, which has none. */
  readonly moments: Moments | null;
  /** `quiet`: none of what is in it is new. */
  readonly show: (state: LookState, quiet?: boolean) => void;
  /** Only these numbers have changed. */
  vars(vars: LookState["vars"]): void;
  /** BuiltLook.place. */
  place(name: string, element: HTMLElement | null): boolean;
  /** Only the theme or the easy settings have changed. */
  style(style: LookState["style"]): void;
  readonly play: (play: LookPlay) => void;
  /** Words that shrink to fit are measured again: their font has come. */
  fit(): void;
  /** Nothing is on show, and nothing of what was there is left. */
  readonly rest: () => void;
  /** Something else is drawn on the page from now on. */
  end(): void;
}

/**
 * `content`: the look's HTML, read (build.ts readLook); it is put in the page's body. `played`: it is drawn moment by
 * moment, as an alert is. `busy`: round a change that comes by itself.
 */
export function createView(
  { root, body, animations }: LookPage,
  content: DocumentFragment,
  {
    played,
    win = window,
    pictures,
    busy,
  }: { readonly played: boolean; readonly win?: Window; readonly pictures?: FramePictures; readonly busy?: (on: boolean) => void },
): LookView {
  const built = bindLook(content, root.ownerDocument, win, PULSE_MS, pictures);
  body.replaceChildren(content);
  const classes = classSetter(body, win, PULSE_MS);
  const page = { root, body, animations };
  const scrolls = createScrolls(body, win);
  const fitter = createFitter(page, built.words, win);
  let last: LookState | null = null;
  let moment: AlertMoment | null = null;
  let run: number | null = null;
  let styled: LookState["style"] = {};

  const moments = played
    ? createMoments(
        { root, animations },
        win,
        (next) => {
          moment = next;
          classes([...(last?.classes ?? []), ...(next ? [next] : [])], []);
        },
        busy,
      )
    : null;

  const style = (now: LookState["style"]): void => {
    if (now === styled) return;
    for (const name of Object.keys(styled)) if (!Object.hasOwn(now, name)) root.style.removeProperty(name);
    for (const [name, value] of Object.entries(now)) if (isLookStyleVar(name)) root.style.setProperty(name, value);
    styled = now;
  };

  const show = (state: LookState, quiet = false): void => {
    // What is there as a look is first drawn has been on show for a while, so nothing comes in.
    const came = !quiet && last !== null && state.came === true;
    if (came && !last!.away) goOut(page, win);
    // Nothing is on show: nothing is drawn, whatever the look's own CSS says. An alert's moments see to that themselves.
    if (!moments) {
      if (state.away) root.style.setProperty("display", "none", "important");
      else root.style.removeProperty("display");
    }
    // A bar of the last card's doesn't slide from where it was.
    for (const name of Object.keys({ ...last?.vars, ...last?.colours }))
      if (!Object.hasOwn(state.vars, name) && !(state.colours && Object.hasOwn(state.colours, name))) root.style.removeProperty(name);
    if (!state.away) style(state.style);
    setVars(root, state.vars);
    setColours(root, state.colours ?? {});
    if (state.newest) body.dataset.newest = state.newest;
    // All that is in a card that has only just come is new, so none of it is said to be.
    built.set(state, quiet || !last || state.came);
    if (state.start && state.start.run !== run) {
      // Off and on again, so what its classes animate starts from the top.
      if (run !== null) classes([], []);
      run = state.start.run;
      setVars(root, state.start.vars);
      void body.offsetWidth;
    }
    classes(moment ? [...state.classes, moment] : state.classes, last ? state.pulse : []);
    if (came) settleBars(animations);
    if (state.away) scrolls.stop();
    else scrolls.said(!last || state.came === true, state.staysMs);
    fitter.fit(state.away ? undefined : state.fit);
    // What it starts with was said a while ago.
    if (!last) built.settle();
    last = state;
    fitWords(body);
  };

  return {
    built,
    last: () => last,
    moment: () => moment,
    moments,
    show,
    vars(vars) {
      if (!last || last.away) return;
      setVars(root, vars);
      last = { ...last, vars: { ...last.vars, ...vars } };
    },
    place: (name, element) => built.place(name, element),
    style(now) {
      style(now);
      fitter.fit(last?.away ? undefined : last?.fit);
      fitWords(body);
    },
    play(play) {
      show(play.state);
      moments?.play(play, play.at, play.held);
      // Between two alerts nothing is drawn, so nothing could be measured until now.
      fitWords(body);
    },
    fit() {
      fitter.fit(last?.away ? undefined : last?.fit);
      fitWords(body);
    },
    rest() {
      moments?.rest();
      if (last) show({ ...last, texts: {}, vars: {}, classes: [], pulse: [], lists: {} }, true);
    },
    end() {
      scrolls.stop();
      fitter.stop();
    },
  };
}
