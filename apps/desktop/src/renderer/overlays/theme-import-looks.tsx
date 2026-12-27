/**
 * The widgets' HTML in a theme being imported (decision 73): the list in S-O52 to S-O54, one of it looked at (S-O53), and
 * what is wrong with one (S-O54). The dialog around them is theme-import-dialog.tsx's, or game-import-dialog.tsx's for the
 * theme in a game's file (S-O83).
 */
import { useCallback, useEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import type { ArrivedLookInfo, OwnTheme, PlayerTheme, ThemeExportKind } from "@showsteward/protocol";
import { Banner, Button, buttonClass, Chip, useToaster } from "@showsteward/ui";
import { bytesWords } from "../assets/assets-format.js";
import {
  drawnState,
  forKind,
  lookTheme,
  notAllowed,
  standing,
  standingLine,
  type Drawn,
  type LookAnswer,
  type Stays,
} from "../widget-looks/arriving-format.js";
import { LookAtIt, LookCard, LookProblems } from "../widget-looks/look-at-it.js";
import { lookedAt } from "../widget-looks/look-import-dialog.js";
import { LookMini } from "../widget-looks/look-rows.js";
import { fileNameParts } from "./own-themes-format.js";
import { problemPlace } from "./looks-format.js";
import { themePart } from "./theme-places.js";

export type Answers = ReadonlyMap<string, LookAnswer>;
const answerOf = (look: ArrivedLookInfo, answers: Answers): LookAnswer | undefined => (look.hash === null ? undefined : answers.get(look.hash));
export const standingOf = (look: ArrivedLookInfo, answers: Answers) => standing(look, answerOf(look, answers));

const NOT_DRAWN: Drawn = drawnState(null);
/** One widget's HTML on show, or what is wrong with it, by its place in the file. */
type Step = { readonly view: "look" | "wrong"; readonly at: number };

export interface LookSteps {
  readonly looks: readonly ArrivedLookInfo[];
  /** What was said of each, by the hash of what was on show: the same one in a file checked again keeps its answer. */
  readonly answers: Answers;
  readonly step: Step | null;
  /** Another number each time another view comes: it starts from its top, with the keyboard on its main button. */
  readonly views: number;
  readonly drawn: Drawn;
  readonly setDrawn: (drawn: Drawn) => void;
  readonly waiting: readonly ArrivedLookInfo[];
  readonly kept: readonly ArrivedLookInfo[];
  /** Those that can't come in at all, or not before an update. */
  readonly unfit: readonly ArrivedLookInfo[];
  /** Opens one of them; null for the list again. */
  readonly show: (next: Step | null) => void;
  readonly answer: (look: ArrivedLookInfo, said: LookAnswer | null) => Answers;
  /** A file has been checked: undefined when it can't be used. `same`: it is the file that was here already. */
  readonly arrived: (looks: readonly ArrivedLookInfo[] | undefined, same: boolean) => void;
  /** Back at the list, if one was open. */
  readonly leave: () => void;
}

/** Going through the widgets' HTML in a file, one at a time, and what was said of each. */
export function useLookSteps(dialog: RefObject<HTMLDialogElement | null>, looks: readonly ArrivedLookInfo[]): LookSteps {
  const toaster = useToaster();
  const [answers, setAnswers] = useState<Answers>(new Map());
  const [step, setStep] = useState<Step | null>(null);
  const [drawn, setDrawn] = useState<Drawn>(NOT_DRAWN);
  const [views, setViews] = useState(0);
  const stepNow = useRef<Step | null>(null);
  const show = useCallback((next: Step | null): void => {
    stepNow.current = next;
    setStep(next);
    setDrawn(NOT_DRAWN);
    setViews((n) => n + 1);
  }, []);
  // Esc goes back from one widget to the list (S-O53), and closes the dialog from there.
  useEffect(() => {
    const el = dialog.current;
    if (!el || !step) return;
    const back = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      show(null);
    };
    el.addEventListener("keydown", back, true);
    return () => el.removeEventListener("keydown", back, true);
  }, [dialog, step, show]);
  const arrived = useCallback<LookSteps["arrived"]>(
    (next, same) => {
      // The one whose lines were being put right: it passes now, or is still where it was.
      const wrong = stepNow.current?.view === "wrong" ? stepNow.current.at : null;
      const again = wrong === null ? undefined : next?.[wrong];
      if (again?.state === "problems") toaster.show({ kind: "info", title: "Checked again. It still can't be used." });
      else if (again) toaster.show({ kind: "done", title: `Checked. ${again.name} passes now.` });
      if (!same) setAnswers(new Map());
      show(again?.state === "problems" ? { view: "wrong", at: wrong! } : null);
    },
    [toaster, show],
  );
  const leave = useCallback((): void => {
    if (stepNow.current) show(null);
  }, [show]);
  const answer = (look: ArrivedLookInfo, said: LookAnswer | null): Answers => {
    const next = new Map(answers);
    if (look.hash !== null) {
      if (said) next.set(look.hash, said);
      else next.delete(look.hash);
    }
    setAnswers(next);
    return next;
  };
  const of = (...which: ReturnType<typeof standingOf>[]): ArrivedLookInfo[] => looks.filter((l) => which.includes(standingOf(l, answers)));
  return {
    looks,
    answers,
    step,
    views,
    drawn,
    setDrawn,
    waiting: of("ask"),
    kept: of("kept"),
    unfit: [...of("bad"), ...of("newer")],
    show,
    answer,
    arrived,
    leave,
  };
}

/** The one that is open, for the dialog around it: its title, its middle and its buttons. Null when none is. */
export function openedLook(
  steps: LookSteps,
  {
    ids,
    file,
    theme,
    main,
    again,
    done,
  }: {
    ids: string;
    file: { readonly name: string; readonly kind: ThemeExportKind };
    /** The theme it is in, which isn't added yet. */
    theme: Pick<OwnTheme, "look" | "parts"> & { readonly font: { readonly family: string } | null };
    main: (el: HTMLElement | null) => void;
    /** "Check again", for a file changed meanwhile. */
    again: { readonly busy: boolean; readonly run: () => void };
    /** The main button where one can't be used and no other waits to be looked at. */
    done: ReactElement;
  },
): { title: string; count: string | null; describedBy: string | undefined; middle: ReactElement; foot: ReactElement } | null {
  const { looks, answers, step, drawn, waiting, show, answer } = steps;
  const opened = step ? looks[step.at] : undefined;
  if (!step || !opened) return null;
  const back = <Button label="Back" variant="ghost" onClick={() => show(null)} />;
  if (step.view === "wrong") {
    const said = answerOf(opened, answers);
    return {
      title: `What's wrong with ${opened.name}`,
      count: null,
      describedBy: `${ids}-wrong`,
      middle: <WrongStep id={`${ids}-wrong`} look={opened} answer={said} file={file.name} kind={file.kind} />,
      foot: (
        <div className="row end">
          {back}
          <span className="spacer" />
          {said === undefined ? (
            <Button label="Check again" icon="refresh" busy={again.busy} onClick={again.run} />
          ) : (
            <Button
              label="Look again"
              onClick={() => {
                answer(opened, null);
                show({ view: "look", at: step.at });
              }}
            />
          )}
          {/* While others wait to be looked at, there is more to do before it is added. */}
          {waiting.length === 0 ? done : <Button label="Back to the others" variant="primary" ref={main} onClick={() => show(null)} />}
        </div>
      ),
    };
  }
  const toSee = looks.filter((l) => ["ask", "kept", "left"].includes(standingOf(l, answers)));
  const go = (said: LookAnswer): void => {
    const next = answer(opened, said);
    const after = looks.findIndex((l, at) => at !== step.at && standingOf(l, next) === "ask");
    show(said !== "left" && after >= 0 ? { view: "look", at: after } : null);
  };
  return {
    title: `Look at ${opened.name}`,
    count: toSee.length > 1 ? `${toSee.indexOf(opened) + 1} of ${toSee.length}` : null,
    describedBy: undefined,
    middle: (
      <LookStep
        look={opened}
        file={file.name}
        theme={lookTheme({ look: theme.look, parts: theme.parts })}
        note={
          theme.font && opened.type && theme.parts[themePart(opened.type)].font === "own"
            ? `Drawn in Nunito here. The theme's own font, ${theme.font.family}, is there once it is added.`
            : null
        }
        onDrawn={steps.setDrawn}
      />
    ),
    foot: (
      <div className="row end">
        {back}
        <span className="spacer" />
        <Button label="Leave it out" onClick={() => go("left")} />
        {drawn.cant ? (
          <Button
            label="See what's wrong"
            variant="primary"
            ref={main}
            onClick={() => {
              answer(opened, drawn.cant);
              show({ view: "wrong", at: step.at });
            }}
          />
        ) : (
          // The keyboard starts on the time line of HTML for alerts, so Space plays it (S-O70).
          <Button
            label={waiting.some((l) => l !== opened) ? "Keep it, see the next" : "Keep it"}
            variant="primary"
            busy={!drawn.seen}
            {...(opened.type === "alert" ? {} : { ref: main })}
            onClick={() => go("kept")}
          />
        )}
      </div>
    ),
  };
}

/** S-O52's list. In the smallest window (S-O60) the buttons say what the chips do. */
export function ArrivingLooks({
  looks,
  answers,
  stays,
  theme,
  small,
  onOpen,
  onLeave,
}: {
  looks: readonly ArrivedLookInfo[];
  answers: Answers;
  stays: Stays;
  theme: PlayerTheme;
  small: boolean;
  onOpen: (index: number) => void;
  /** A link out of the dialog was pressed. */
  onLeave: () => void;
}): ReactElement {
  return (
    <ul className="card lks-rows" aria-label="HTML in it">
      {looks.map((look, at) => {
        const now = standingOf(look, answers);
        const off = now === "left" || now === "bad" || now === "newer";
        return (
          <li key={at} className="lks-row">
            <LookMini type={look.type} frame={look.frame} theme={theme} off={off} label={look.name} />
            <div className="grow">
              <b>{look.name}</b>
              <span className="small muted">{standingLine(look, answerOf(look, answers), stays)}</span>
            </div>
            {now === "kept" && (
              <Chip tone="good" icon="check">
                Kept
              </Chip>
            )}
            {now === "left" && <Chip>Left out</Chip>}
            {!small && now === "ask" && <Chip tone="warn">Look at it first</Chip>}
            {!small && now === "bad" && <Chip tone="bad">Can&apos;t be added</Chip>}
            {!small && now === "newer" && <Chip tone="warn">Can&apos;t be added yet</Chip>}
            {now === "newer" ? (
              <a className={buttonClass({ size: "sm" })} href="#about" onClick={onLeave}>
                Check for an update
              </a>
            ) : (
              <Button
                label={now === "ask" ? "Look at it" : now === "bad" ? "What's wrong" : "Look again"}
                size="sm"
                aria-label={now === "ask" ? `Look at ${look.name}` : now === "bad" ? `What's wrong with ${look.name}` : `Look at ${look.name} again`}
                onClick={() => onOpen(at)}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

const FileName = ({ name }: { name: string }): ReactElement => (
  <span className="mono">
    {fileNameParts(name).map((part, i) => (
      <span key={i}>
        {i > 0 && <wbr />}
        {part}
      </span>
    ))}
  </span>
);

/** The middle of S-O53. */
function LookStep({
  look,
  file,
  theme,
  note,
  onDrawn,
}: {
  look: ArrivedLookInfo;
  file: string;
  theme: PlayerTheme;
  note: string | null;
  onDrawn: (drawn: Drawn) => void;
}): ReactElement | null {
  const at = lookedAt(look);
  if (!at) return null;
  return (
    <>
      <LookCard
        title={look.name}
        line={
          <>
            {bytesWords(look.bytes)} · {forKind(look)} · inside <FileName name={file} />
          </>
        }
      />
      <LookAtIt key={at.frame.look} look={at} theme={theme} note={note} onDrawn={onDrawn} />
    </>
  );
}

/** The middle of S-O54's "What's wrong with Goal bar". */
function WrongStep({
  id,
  look,
  answer,
  file,
  kind,
}: {
  id: string;
  look: ArrivedLookInfo;
  answer: LookAnswer | undefined;
  file: string;
  kind: ThemeExportKind;
}): ReactElement {
  if (answer === "slow" || answer === "undrawn" || answer === "stuck")
    return (
      <div id={id} role="alert">
        <Banner
          tone="bad"
          icon="shield"
          title={answer === "slow" ? "Slow to draw" : answer === "stuck" ? "It never finishes drawing" : "It couldn't be drawn"}
          text={
            answer === "slow"
              ? "It takes too long to draw on this PC, so it could slow your stream. Ask whoever made the theme for a lighter one."
              : answer === "stuck"
                ? "As one kind of alert, or in one of its parts, it would keep your overlay busy for ever. Ask whoever made the theme about it."
                : "Something in it stops it from being drawn, so your viewers would only see the built-in one. Ask whoever made the theme about it."
          }
        />
      </div>
    );
  const them = look.errors === 1 ? "it" : "them";
  const page = kind === "page";
  return (
    <>
      <div id={id} role="alert">
        <Banner
          tone="bad"
          icon="shield"
          title="It can't be used as it is"
          text={`${notAllowed(look.errors, look.type)} Ask whoever made the theme for a version without ${them}${page ? `, or change ${look.errors === 1 ? "this line" : "these lines"} in the file` : ""}.`}
          asWritten
        />
      </div>
      <LookProblems
        problems={look.problems}
        more={Math.max(0, look.errors - look.problems.filter((p) => p.severity === "error").length)}
        where={(p) => (page || !p.within ? `Line ${p.line}` : problemPlace({ where: p.within.part, line: p.within.line }))}
      />
      {page && (
        <p className="small">
          These are the line numbers in <FileName name={file} />. The page shows the same list at its top when you open it in a browser.
        </p>
      )}
    </>
  );
}
