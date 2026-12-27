/** What the dialogs for sharing a theme have in common (S-O43 to S-O48, and S-O49's scrolling middle). */
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode, type Ref } from "react";
import type { ThemeExportKind, ThemePageLine } from "@showsteward/protocol";
import { autofocus, Icon, nextIndex } from "@showsteward/ui";
import { fileNameParts } from "./own-themes-format.js";
import { KIND_ICONS, pageLineParts } from "./theme-share-format.js";

/**
 * The middle of a dialog: it scrolls, so the title and the buttons stay in view (S-O49). While there
 * is more than fits, it takes the keyboard, so the arrow keys can scroll it.
 */
export function DialogBody({ label, children }: { label: string; children: ReactNode }): ReactElement {
  const body = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el || !inner.current) return;
    const look = (): void => setScrolls(el.scrollHeight > el.clientHeight + 1);
    const watch = new ResizeObserver(look);
    watch.observe(el);
    watch.observe(inner.current);
    look();
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={body} className="tsh-body" {...(scrolls ? { tabIndex: 0, role: "group", "aria-label": label } : {})}>
      <div ref={inner} className="tsh-inner">
        {children}
      </div>
    </div>
  );
}

/**
 * The dialog's main button, which has the keyboard when it opens. When what the dialog shows changes
 * (`now`) and other buttons are drawn, the keyboard goes to the new one.
 */
export function useMainButton(now: unknown): (el: HTMLElement | null) => void {
  const main = useRef<HTMLElement | null>(null);
  useEffect(() => main.current?.focus(), [now]);
  return useCallback((el) => {
    main.current = el;
    autofocus(el);
  }, []);
}

/** UX-138: a file's name, which may break only after its hyphens and before its dots, never inside a word. */
function fileNameBreaks(name: string): ReactNode {
  return fileNameParts(name).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ));
}

/** The card that names a file: its kind's picture, its name, where it is, and one button. */
export function FileCard({
  kind,
  name,
  line,
  quiet = false,
  children,
}: {
  kind: ThemeExportKind;
  name: string;
  line: string;
  /** A file that can't be used: its picture is grey. */
  quiet?: boolean;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className="card ot-file-row">
      <Icon name={KIND_ICONS[kind]} size="lg" className={quiet ? "ot-file-icon tsh-quiet" : "ot-file-icon"} />
      <div className="tsh-file">
        <b className="mono ot-file-name" title={name}>
          {fileNameBreaks(name)}
        </b>
        <div className="small muted">{line}</div>
      </div>
      {children}
    </div>
  );
}

/** S-O43's still picture of the real page: undefined while it is being drawn, null when there is none. */
export type PagePicture = string | null | undefined;

export function PagePictureBox({ picture, alt }: { picture: PagePicture; alt: string }): ReactElement {
  return (
    <span className={picture ? "tsh-pic" : "tsh-pic tsh-filepic"}>
      {picture ? <img src={picture} alt={alt} draggable={false} /> : <Icon name="globe" size="xl" />}
    </span>
  );
}

/** Lines of a theme page as plain text, by their own numbers. `bad` is the one that needs putting right. */
export function PageLines({ lines, bad = null, label }: { lines: readonly ThemePageLine[]; bad?: number | null; label: string }): ReactElement {
  return (
    <div className="tsh-lines" role="group" tabIndex={0} aria-label={label}>
      {lines.map(({ line, text }) => {
        const { kind, text: words, note } = pageLineParts(text);
        return (
          <div key={line} className={line === bad ? "bad" : undefined}>
            <span>{line}</span>
            <span className={kind === "value" ? undefined : `tsh-${kind}`}>{words}</span>
            {note && <i>{note}</i>}
          </div>
        );
      })}
    </div>
  );
}

export interface PickCard<K extends string> {
  key: K;
  disabled?: boolean;
  content: ReactNode;
}

/** Cards to pick one of: the arrow keys change it, and Enter does what the dialog's main button does. */
export function PickCards<K extends string>({
  cards,
  value,
  onPick,
  onEnter,
  className,
  cardClass,
  labelledBy,
  label,
  pickedRef,
}: {
  cards: readonly PickCard<K>[];
  value: K;
  onPick: (key: K) => void;
  onEnter: () => void;
  className: string;
  cardClass: string;
  labelledBy?: string;
  label?: string;
  /** The card picked as it opens. */
  pickedRef?: Ref<HTMLButtonElement>;
}): ReactElement {
  const group = useRef<HTMLDivElement>(null);
  const keys = (event: KeyboardEvent, at: number): void => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) onEnter();
      return;
    }
    const enabled = cards.map((c) => !c.disabled);
    const next = nextIndex(at, event.key, enabled) ?? nextIndex(at, event.key, enabled, "vertical");
    if (next === null) return;
    event.preventDefault();
    if (next === at) return;
    onPick(cards[next]!.key);
    (group.current?.children[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <div ref={group} className={className} role="radiogroup" aria-labelledby={labelledBy} aria-label={label}>
      {cards.map((card, i) => {
        const on = card.key === value;
        return (
          <button
            key={card.key}
            type="button"
            role="radio"
            className={`card pick ${cardClass}${on ? " on" : ""}`}
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            disabled={card.disabled}
            ref={on ? pickedRef : undefined}
            onClick={() => onPick(card.key)}
            onKeyDown={(e) => keys(e, i)}
          >
            {card.content}
          </button>
        );
      })}
    </div>
  );
}
