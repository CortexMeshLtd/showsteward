/**
 * Looking at HTML somebody else made, before it is kept (S-O38, S-O53): its picture with made-up events to try on it,
 * what is inside, and its HTML and CSS to read. The picture is drawn in the closed frame by the overlay's own page
 * (look-picture.tsx); in this window it is only ever text, with hidden characters written out.
 */
import { useId, useState, type ReactElement, type ReactNode } from "react";
import type { ArrivedLookProblem, LookType, PlayerTheme } from "@showsteward/protocol";
import { Icon, Segmented } from "@showsteward/ui";
import { AlertTryOut } from "../alert-looks/alert-try-out.js";
import type { PreviewedItem } from "../overlays/look-preview.js";
import { drawnState, insideRows, SAMPLE_ICONS, type Drawn, type InsideRow } from "./arriving-format.js";
import { LookPicture } from "./look-picture.js";
import type { LookSample } from "./look-preview.js";
import { SAMPLES_FOR, shownLine } from "./suggestion-format.js";

/** Its HTML or its CSS, and the number of its first line in the file it came in. */
export interface LookPart {
  readonly line: number;
  readonly text: string;
}

export interface LookedAt {
  readonly type: LookType;
  readonly name: string;
  readonly frame: { readonly look: string; readonly hash: string };
  readonly bytes: number;
  readonly files: readonly { readonly name: string; readonly kind: "picture" | "font" }[];
  readonly html: LookPart;
  readonly css: LookPart;
}

/** The card that names what is being looked at. `line`: "2 KB · for goal bars · inside photocopy-punk.showsteward.html". */
export function LookCard({
  title,
  line,
  mono = false,
  bad = false,
  children,
}: {
  title: string;
  line: ReactNode;
  mono?: boolean;
  bad?: boolean;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className="card ot-file-row">
      <Icon name="layers" size="lg" className={bad ? "wl-bad" : "ot-file-icon"} />
      <div className="tsh-file">
        <b className={mono ? "mono ot-file-name" : "ot-file-name"}>{title}</b>
        <div className="small muted">{line}</div>
      </div>
      {children}
    </div>
  );
}

const TONES: Readonly<Record<InsideRow["tone"], string>> = { good: "wl-ok", info: "", warn: "wl-warn", bad: "wl-bad", wait: "" };

/** `fold`: its code is one press away (S-O38, which has it folded away); S-O53 shows it. */
export function LookAtIt({
  look,
  theme,
  widget = null,
  fold = false,
  note,
  onDrawn,
}: {
  look: LookedAt;
  theme?: PlayerTheme | undefined;
  widget?: { readonly layout: string; readonly widget: string } | null;
  fold?: boolean;
  /** What the picture leaves out: "The theme's own font isn't in this picture". */
  note?: string | null | undefined;
  onDrawn: (drawn: Drawn) => void;
}): ReactElement {
  const id = useId();
  const { type, name, frame } = look;
  const [sample, setSample] = useState<{ sample: LookSample; turn: number }>({ sample: "usual", turn: 0 });
  const [item, setItem] = useState<PreviewedItem | null>(null);
  const drawn = item?.drawn?.hash === frame.hash ? item.drawn : null;
  const how = drawnState(drawn, type);
  const rows = insideRows(type, { bytes: look.bytes, files: look.files, source: { html: look.html.text, css: look.css.text } }, how.row, how.unseen);
  const seen = (now: PreviewedItem | null): void => {
    setItem(now);
    onDrawn(drawnState(now?.drawn?.hash === frame.hash ? now.drawn : null, type));
  };
  const code = <LookCode name={name} html={look.html} css={look.css} heading={!fold} />;
  return (
    <>
      <div className="lks-two">
        <div className="lks-try">
          {type === "alert" ? (
            <AlertTryOut look={{ id: frame.look, hash: frame.hash }} name={name} theme={theme} onItem={seen} />
          ) : (
            <>
              <div className="lks-stage">
                <LookPicture type={type} frame={frame} widget={widget} theme={theme} {...sample} label={`${name}, as it looks`} onDrawn={seen} />
              </div>
              <div className="row wrap lks-tests" role="group" aria-label="Try it with made-up events">
                {SAMPLES_FOR[type].map((t) => (
                  <button key={t.sample} type="button" className="btn sm" onClick={() => setSample((was) => ({ sample: t.sample, turn: was.turn + 1 }))}>
                    <Icon name={t.icon} size="sm" /> {t.label}
                  </button>
                ))}
              </div>
            </>
          )}
          {note && <p className="small muted">{note}</p>}
        </div>
        <section className="lks-inside" aria-labelledby={`${id}-in`}>
          <h3 className="tsh-h4" id={`${id}-in`}>
            What&apos;s inside
          </h3>
          {rows.map((row) => (
            <div key={row.title} className="wl-check lks-check">
              <Icon name={SAMPLE_ICONS[row.tone]} size="sm" className={TONES[row.tone]} />
              <div>
                {row.title}
                <span>{row.text}</span>
              </div>
            </div>
          ))}
        </section>
      </div>
      {fold ? (
        <details className="lks-fold">
          <summary>Its HTML and CSS</summary>
          {code}
        </details>
      ) : (
        code
      )}
    </>
  );
}

const PARTS = [
  ["HTML", "html"],
  ["CSS", "css"],
] as const;

function LookCode({ name, html, css, heading }: { name: string; html: LookPart; css: LookPart; heading: boolean }): ReactElement {
  const [at, setAt] = useState(0);
  const [word, key] = PARTS[at]!;
  const part = { html, css }[key];
  const lines = part.text === "" ? [] : part.text.replace(/\r\n?/g, "\n").split("\n");
  return (
    <div className="lks-code">
      <div className="row">
        {heading ? <h3 className="tsh-h4 grow">Its HTML and CSS</h3> : <span className="grow" />}
        <Segmented label="Code" options={PARTS.map(([label]) => ({ label }))} value={at} onChange={setAt} />
      </div>
      <div key={key} className="tsh-lines lks-lines" role="group" tabIndex={0} aria-label={`The ${word} of ${name}`}>
        {lines.length === 0 && (
          <div>
            <span />
            <span className="tsh-comment">Nothing here</span>
          </div>
        )}
        {lines.map((text, n) => (
          <div key={n}>
            <span>{part.line + n}</span>
            <span>{shownLine(text) || " "}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Each thing that keeps it out, with the line itself as text (S-O38, S-O54). `where`: "Line 125" or "HTML, line 12". */
export function LookProblems({
  problems,
  more,
  where,
}: {
  problems: readonly ArrivedLookProblem[];
  more: number;
  where: (p: ArrivedLookProblem) => string;
}): ReactElement {
  return (
    <div className="card lks-problems">
      {problems.map((p, n) => (
        <div key={n} className="wl-check lks-check">
          <Icon name={p.severity === "error" ? "x" : "alert"} size="sm" className={p.severity === "error" ? "wl-bad" : "wl-warn"} />
          <div>
            <b>
              {where(p)}: {p.short}
            </b>
            <span>{p.text}</span>
            {p.source !== "" && <code className="lks-badline">{shownLine(p.source)}</code>}
          </div>
        </div>
      ))}
      {more > 0 && <p className="small muted">And {more} more.</p>}
    </div>
  );
}
