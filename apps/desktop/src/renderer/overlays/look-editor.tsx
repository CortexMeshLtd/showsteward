/**
 * The parts of the HTML editor (S-O75, decision 72): HTML and CSS with what the checks found, and the tabs with what a widget
 * is given, the theme's style and the checks. A theme's HTML page puts them together, for a widget (theme-html-tab.tsx) and for
 * an alert (alert-looks/alert-look-editor.tsx), and an animation's page for an animation (animations/html-editor.tsx). It fills
 * the room it has, in three layouts by CSS (widget-looks.css).
 *
 * In a theme, what is typed is a change to the open theme like any other, so Undo and Redo are the theme's (use-theme-draft.ts).
 */
import { Fragment, memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import {
  isLookCardType,
  LOOK_LIMITS,
  type Asset,
  type LookCheck,
  type LookContent,
  type LookProblem,
  type LookTrial,
  type LookType,
  type PlayerWidget,
} from "@showsteward/protocol";
import { Button, Icon, MenuButton, Segmented, Slider, useToaster } from "@showsteward/ui";
import { AssetPicker } from "../assets/asset-picker.js";
import {
  changeEnd,
  codeLines,
  fileNameFor,
  indented,
  insertion,
  isError,
  lineAt,
  lineSpan,
  nextProblem,
  problemPlace,
  problemsHead,
  tryColours,
  usesStyle,
  valueRows,
  type CheckRow,
  type CodeKind,
} from "./looks-format.js";
import { FONT_CHOICES } from "./overlays-format.js";

const LINE_PX = 21;
/** Under this much height, HTML and CSS take turns (S-O79). */
const LOW_PX = 740;

type View = CodeKind | "both";
const VIEWS: readonly View[] = ["html", "css", "both"];
/** What was pressed last, so the next widget opens the same way. Null: as the room allows. */
let lastPressed: View | null = null;
const VIEW_WORDS = { html: "HTML", css: "CSS", both: "Both" } as const;

/** The HTML that is open, as the parts here need it. */
export interface CodeOn {
  readonly content: LookContent;
  readonly check: LookCheck;
  /** It can be read and not changed: from a file or a backup, and nobody has looked at it yet. */
  readonly locked: boolean;
  readonly type: (change: Partial<LookContent>) => void;
}

/** The two boxes of code, and what puts something in them. `shown`: whether a box can be seen; `show` makes it so. */
export function useCode(problems: readonly LookProblem[], shown: (where: CodeKind) => boolean, show: (where: CodeKind) => void) {
  const html = useRef<HTMLTextAreaElement>(null);
  const css = useRef<HTMLTextAreaElement>(null);
  return codeIn({ html, css }, problems, shown, show, flushSync);
}
type Areas = Readonly<Record<CodeKind, { readonly current: HTMLTextAreaElement | null }>>;
/** `now`: does a change of what is shown, and has it drawn before it returns. */
export function codeIn(
  areas: Areas,
  problems: readonly LookProblem[],
  shown: (where: CodeKind) => boolean,
  show: (where: CodeKind) => void,
  now: (change: () => void) => void,
) {
  const { html, css } = areas;
  const area = (where: CodeKind): HTMLTextAreaElement => areas[where].current!;

  /** Puts the keyboard in one of the panes, showing it first if the other has the room. */
  const enter = (where: CodeKind, then: (box: HTMLTextAreaElement) => void): void => {
    // At once: a hidden pane takes no focus and no text, and on a busy computer the next frame can come before React has shown it.
    if (!shown(where)) now(() => show(where));
    requestAnimationFrame(() => {
      const box = area(where);
      box.focus({ preventScroll: true });
      then(box);
    });
  };
  /** Types it where the cursor is in one of them. */
  const put = (where: CodeKind, text: string): void =>
    enter(where, (box) => {
      typeText(text);
      showLine(box, lineAt(box.value, box.selectionStart));
    });
  const insert = (written: string): void => {
    const { where, text } = insertion(written);
    put(where, text);
  };
  const goToLine = (where: CodeKind, line: number): void =>
    enter(where, (box) => {
      box.setSelectionRange(...lineSpan(box.value, line));
      showLine(box, line);
    });
  const goTo = (p: LookProblem): void => goToLine(p.where, p.line);
  /** F8. */
  const goToNext = (): void => {
    const on = document.activeElement;
    const where: CodeKind | null = on === html.current ? "html" : on === css.current ? "css" : null;
    const next = nextProblem(problems, where && { where, line: lineAt(area(where).value, area(where).selectionStart) });
    if (next) goTo(next);
  };
  return { areas, enter, put, insert, goTo, goToLine, goToNext };
}

/** The two panes of a widget's or an alert's HTML. */
export function useLookCode(root: { readonly current: HTMLElement | null }, { content, check, type }: CodeOn) {
  const toaster = useToaster();
  const [chosenView, setView] = useState<View | null>(lastPressed);
  const low = useLow(root);
  const view = chosenView ?? (low ? "html" : "both");
  const { enter, ...code } = useCode(check.problems, (where) => view === "both" || view === where, setView);
  const addFile = (asset: Asset): void => {
    const there = content.files.find((f) => f.asset === asset.id);
    const name = there?.name ?? fileNameFor(asset, new Set(content.files.map((f) => f.name.toLowerCase())));
    if (!there) {
      if (content.files.length >= LOOK_LIMITS.files)
        return void toaster.show({
          kind: "problem",
          title: "No room for another file",
          text: `The HTML of one widget can use up to ${LOOK_LIMITS.files} pictures and fonts.`,
        });
      type({ files: [...content.files, { name, asset: asset.id }] });
    }
    // The picker gives the focus back as it closes; the code gets it after that.
    setTimeout(() => {
      const where = asset.kind === "font" ? "css" : "html";
      enter(where, () => typeText(fileCode(asset.kind, name, name.replace(/\.\w+$/, ""))));
    }, 0);
  };
  return { ...code, view, setView, addFile };
}
export type LookCode = ReturnType<typeof useLookCode>;

/** HTML and CSS, with "Picture or font…" over them and what the checks found under them. */
export function CodeColumn({ on, code, offline }: { on: CodeOn; code: LookCode; offline: boolean }): ReactElement {
  const { content, check, locked } = on;
  const { areas, view, setView, goTo, addFile } = code;
  const [picking, setPicking] = useState<"image" | "font" | null>(null);
  const picker = useRef<HTMLButtonElement>(null);
  return (
    <section className="wl-code-col" aria-label="The code">
      <div className="wl-code-bar">
        <Segmented
          label="Show"
          value={VIEWS.indexOf(view)}
          options={VIEWS.map((v) => ({ label: VIEW_WORDS[v] }))}
          onChange={(i) => {
            lastPressed = VIEWS[i] ?? "both";
            setView(lastPressed);
          }}
        />
        <span className="spacer" />
        <MenuButton
          label="Picture or font"
          trigger={<Button ref={picker} label="Picture or font…" icon="image" size="sm" variant="ghost" disabled={offline || locked} />}
          items={() => [
            { label: "A picture…", icon: "image", onSelect: () => setPicking("image") },
            { label: "A font…", icon: "type", onSelect: () => setPicking("font") },
          ]}
        />
      </div>
      <div className="wl-panes" data-view={view}>
        {(["html", "css"] as const).map((where) => (
          <CodePane
            key={where}
            where={where}
            box={areas[where]}
            source={content[where]}
            problems={check.problems}
            locked={locked}
            onChange={(text) => on.type({ [where]: text })}
          />
        ))}
      </div>
      <Problems problems={check.problems} onPick={goTo} />
      {picking && (
        <AssetPicker key={picking} kind={picking} current={null} onPick={addFile} onClose={() => setPicking(null)} fallbackFocus={() => picker.current} />
      )}
    </section>
  );
}

/** What puts a picture or a font of the media library in the code. */
export const fileCode = (kind: Asset["kind"], file: string, family: string): string =>
  kind === "font" ? `@font-face { font-family: "${family}"; src: url(${file}); }\n` : `<img src="${file}" alt="">`;

/** Types text where the cursor is, as the keyboard would. */
export function typeText(text: string): void {
  document.execCommand("insertText", false, text);
}

/** True while there isn't the room for HTML and CSS one over the other: too low beside the preview, or under it (S-O79). */
function useLow(root: { readonly current: HTMLElement | null }): boolean {
  const [low, setLow] = useState(false);
  useLayoutEffect(() => {
    const el = root.current!;
    const measure = (): void => setLow(el.clientWidth <= 900 || el.clientWidth < el.clientHeight || el.clientHeight < LOW_PX);
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [root]);
  return low;
}

// ---------------------------------------------------------------- a pane of code

const worst = (problems: readonly LookProblem[]): "" | "e" | "w" => (problems.some(isError) ? "e" : problems.length > 0 ? "w" : "");

const CodeLine = memo(
  function CodeLine({ pieces, mark, note }: { pieces: ReturnType<typeof codeLines>[number]; mark: string; note: string | null }): ReactElement {
    return (
      <span className={mark ? `wl-ln is-${mark}` : "wl-ln"}>
        {pieces.map((p, i) =>
          p.tone ? (
            <span key={i} className={`wl-tk-${p.tone}`}>
              {p.text}
            </span>
          ) : (
            p.text
          ),
        )}
        {pieces.length === 0 && " "}
        {note && <span className="wl-nt">{note}</span>}
      </span>
    );
  },
  (a, b) =>
    a.mark === b.mark &&
    a.note === b.note &&
    a.pieces.length === b.pieces.length &&
    a.pieces.every((p, i) => p.tone === b.pieces[i]!.tone && p.text === b.pieces[i]!.text),
);

/** Scrolls a pane so that a line is a little under its top. */
function showLine(box: HTMLTextAreaElement, line: number): void {
  const pane = box.closest<HTMLElement>(".wl-scroll");
  if (!pane) return;
  const top = (line - 1) * LINE_PX;
  if (top < pane.scrollTop || top > pane.scrollTop + pane.clientHeight - 3 * LINE_PX) pane.scrollTop = Math.max(0, top - 2 * LINE_PX);
}

/**
 * One pane: a see-through text box over the same text in colours, in one scrolling box with the line numbers. The box
 * itself never scrolls, so the two can't drift apart.
 */
export function CodePane({
  where,
  box,
  source,
  problems,
  locked,
  onChange,
}: {
  where: CodeKind;
  box: { current: HTMLTextAreaElement | null };
  source: string;
  problems: readonly LookProblem[];
  locked: boolean;
  onChange: (text: string) => void;
}): ReactElement {
  const help = useId();
  const lines = useMemo(() => codeLines(where, source), [where, source]);
  const byLine = useMemo(() => {
    const map = new Map<number, LookProblem[]>();
    for (const p of problems) if (p.where === where) map.set(p.line, [...(map.get(p.line) ?? []), p]);
    return map;
  }, [problems, where]);
  /** Esc, then Tab, leaves the code: the next Tab after Esc is the browser's own. */
  const leaving = useRef(false);
  /** What the box had when it was last typed in, or shown. */
  const has = useRef(source);
  // Changed by Undo or Redo while the keyboard is in the box: the cursor goes to what changed, where the browser would leave it at the end.
  useLayoutEffect(() => {
    if (has.current === source) return;
    const el = box.current;
    if (el && el === document.activeElement) {
      const at = changeEnd(has.current, source);
      el.setSelectionRange(at, at);
      showLine(el, lineAt(source, at));
    }
    has.current = source;
  }, [box, source]);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === "Escape") {
      // Not the way out of the theme, which Esc is everywhere else in the editor.
      event.preventDefault();
      leaving.current = true;
      return;
    }
    if (event.key !== "Tab" || event.ctrlKey || event.altKey || event.metaKey) {
      if (event.key !== "Shift") leaving.current = false;
      return;
    }
    if (leaving.current) {
      leaving.current = false;
      return;
    }
    event.preventDefault();
    const el = event.currentTarget;
    const { selectionStart: from, selectionEnd: to, value } = el;
    if (!event.shiftKey && !value.slice(from, to).includes("\n")) return typeText("  ");
    const { start, end, text } = indented(value, from, to, event.shiftKey);
    if (text === value.slice(start, end)) return;
    el.setSelectionRange(start, end);
    typeText(text);
    if (from === to) {
      const moved = Math.max(start, from + text.length - (end - start));
      el.setSelectionRange(moved, moved);
    } else el.setSelectionRange(start, start + text.length);
  };

  // The browser scrolls to the cursor inside the text box, which has no scrolling of its own: keep it in view here.
  const follow = (el: HTMLTextAreaElement): void => {
    if (el.selectionStart === el.selectionEnd) showLine(el, lineAt(el.value, el.selectionEnd));
  };

  return (
    <div className="wl-pane" data-k={where}>
      <div className="wl-pane-head" aria-hidden="true">
        {where.toUpperCase()}
      </div>
      <div className="wl-scroll">
        <div className="wl-code">
          <div className="wl-gut" aria-hidden="true">
            {lines.map((_, i) => {
              const mark = worst(byLine.get(i + 1) ?? []);
              return (
                <i key={i} className={mark ? `is-${mark}` : undefined}>
                  {i + 1}
                </i>
              );
            })}
          </div>
          <div className="wl-src">
            <pre aria-hidden="true">
              {lines.map((pieces, i) => {
                const mine = byLine.get(i + 1) ?? [];
                const first = mine.find(isError) ?? mine[0];
                return <CodeLine key={i} pieces={pieces} mark={worst(mine)} note={first?.short ?? null} />;
              })}
            </pre>
            <textarea
              ref={box}
              aria-label={where.toUpperCase()}
              aria-describedby={help}
              aria-invalid={worst([...byLine.values()].flat()) === "e" ? "true" : undefined}
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              wrap="off"
              readOnly={locked}
              value={source}
              onChange={(e) => {
                has.current = e.currentTarget.value;
                onChange(e.currentTarget.value);
                follow(e.currentTarget);
              }}
              onKeyDown={onKeyDown}
              onKeyUp={(e) => /^(Arrow|Page|Home|End)/.test(e.key) && follow(e.currentTarget)}
              onBlur={() => (leaving.current = false)}
            />
          </div>
        </div>
      </div>
      <span id={help} hidden>
        Tab indents. Press Escape, then Tab, to leave the code. F8 goes to the next problem.
      </span>
    </div>
  );
}

export function Problems({ problems, onPick }: { problems: readonly LookProblem[]; onPick: (p: LookProblem) => void }): ReactElement {
  const bad = problems.some(isError);
  const icon = bad
    ? { name: "alert" as const, tone: "wl-bad" }
    : problems.length > 0
      ? { name: "alert" as const, tone: "wl-warn" }
      : { name: "check" as const, tone: "wl-ok" };
  return (
    <div className="wl-probs">
      <div className="wl-probs-head" role="status">
        <Icon name={icon.name} size="sm" className={icon.tone} />
        <span className="grow">{problemsHead(problems)}</span>
      </div>
      {problems.length > 0 && (
        <ul aria-label="Problems">
          {problems.map((p, i) => (
            <li key={i}>
              <button type="button" className="wl-pr" onClick={() => onPick(p)}>
                <Icon name={isError(p) ? "x" : "alert"} size="sm" className={isError(p) ? "wl-bad" : "wl-warn"} />
                <span className="wl-wh">{problemPlace(p)}</span>
                <span>{p.text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the tabs

export function VarButton({ written, onInsert }: { written: string; onInsert: (written: string) => void }): ReactElement {
  return (
    <button type="button" className="wl-var" title="Put it in the code" onClick={() => onInsert(written)}>
      {written}
    </button>
  );
}

/** Draws it again each second, for values that change with the clock. */
function useSeconds(on: boolean): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setTick((n) => n + 1), 1_000);
    return () => clearInterval(timer);
  }, [on]);
}

export function ValuesTab({
  type,
  props,
  fresh,
  onInsert,
}: {
  type: LookType;
  props: PlayerWidget["props"];
  fresh: boolean;
  onInsert: (written: string) => void;
}): ReactElement {
  // Some have a clock, and a card or a draw goes on by itself.
  useSeconds(type === "countdown" || type === "leaderboard" || isLookCardType(type));
  return (
    <>
      <p className="small muted">All this widget is ever given. Press one to put it in your code.</p>
      <div className="wl-vals">
        {valueRows(type, props, fresh).map((row) => (
          <div key={`${row.written} ${row.text}`} className="wl-val">
            <VarButton written={row.written} onInsert={onInsert} />
            <span>
              {row.text}
              {row.now !== undefined && <span className="wl-now">Now: {row.now}</span>}
              {row.note && <span className="wl-now">{row.note}</span>}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

/** Told of where the CSS uses them: most HTML has edges of its own. */
const EDGES = [
  ["Border", "--ss-border"],
  ["Corners", "--ss-corners"],
  ["Shadow", "--ss-shadow"],
  ["Shadow on words", "--ss-text-shadow"],
] as const;

/** "This theme's style": what is set under Style, and whether the CSS uses it. Trying another here changes only the preview. */
export function StyleTab({
  alert = false,
  source,
  accent,
  trial,
  onTrial,
  onInsert,
}: {
  /** For an alert's card (S-O67): it has no text size of its own, and its words have a colour. */
  alert?: boolean;
  source: { html: string; css: string };
  /** The theme's own accent colour for it. */
  accent: string;
  trial: LookTrial;
  onTrial: (next: LookTrial) => void;
  onInsert: (written: string) => void;
}): ReactElement {
  const id = useId();
  const row = (title: string, name: string, control: ReactNode): ReactElement => (
    <div className="setting">
      <div className="grow">
        <b id={`${id}${name}`}>{title}</b>
        <span>
          <VarButton written={name} onInsert={onInsert} />
        </span>
        {!usesStyle(source, name) && (
          <span className="wl-unused">
            <Icon name="info" size="sm" /> This HTML doesn't use it
          </span>
        )}
      </div>
      {control}
    </div>
  );
  const percent = Math.round((trial.size ?? 1) * 100);
  return (
    <>
      <p className="small muted">What you set under Style. Your HTML follows it as long as the CSS uses these. Trying another here changes only the preview.</p>
      {row(
        "Accent colour",
        "--ss-accent",
        <div className="row wl-swatches" role="radiogroup" aria-labelledby={`${id}--ss-accent`}>
          {[undefined, ...tryColours(accent)].map((colour) => (
            <input
              key={colour ?? "theme"}
              type="radio"
              className="wl-swatch"
              name={`${id}-accent`}
              aria-label={colour ? `Try ${colour}` : "This theme's own"}
              title={colour ?? "This theme's own"}
              style={{ background: colour ?? accent }}
              checked={trial.accent === colour}
              onChange={() => onTrial({ ...trial, accent: colour })}
            />
          ))}
        </div>,
      )}
      {!alert &&
        row(
          "Text size",
          "--ss-size",
          <div className="row small wl-size">
            <Slider
              min={50}
              max={150}
              step={5}
              value={percent}
              aria-labelledby={`${id}--ss-size`}
              aria-valuetext={`${percent} per cent`}
              onChange={(e) => {
                const size = Number(e.currentTarget.value) / 100;
                onTrial({ ...trial, size: size === 1 ? undefined : size });
              }}
            />
            <span className="num">{percent}%</span>
          </div>,
        )}
      {row(
        "Font",
        "--ss-font",
        <select
          className="select wl-font"
          aria-labelledby={`${id}--ss-font`}
          value={trial.font ?? "theme"}
          onChange={(e) => {
            const font = FONT_CHOICES.find((f) => f.value === e.currentTarget.value)?.value;
            onTrial({ ...trial, font: font === "theme" ? undefined : font });
          }}
        >
          {FONT_CHOICES.map((f) => (
            <option key={f.value} value={f.value}>
              {f.value === "theme" ? "Theme's" : f.label}
            </option>
          ))}
        </select>,
      )}
      {row("Card background", "--ss-card", null)}
      {alert && row("Card text", "--ss-card-text", null)}
      {EDGES.filter(([, name]) => usesStyle(source, name)).map(([title, name]) => (
        <Fragment key={name}>{row(title, name, null)}</Fragment>
      ))}
    </>
  );
}

const CHECK_LOOK = {
  good: { icon: "check", tone: "wl-ok" },
  warn: { icon: "alert", tone: "wl-warn" },
  bad: { icon: "x", tone: "wl-bad" },
  wait: { icon: "clock", tone: "" },
} as const;

export function ChecksTab({ rows }: { rows: readonly CheckRow[] }): ReactElement {
  return (
    <>
      {rows.map((row, i) => (
        <div key={i} className="wl-check">
          <Icon name={CHECK_LOOK[row.tone].icon} size="sm" className={CHECK_LOOK[row.tone].tone} />
          <div>
            <b>{row.title}</b>
            <span>{row.text}</span>
          </div>
        </div>
      ))}
      <p className="small muted">Checked again when you save.</p>
    </>
  );
}
