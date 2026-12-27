/**
 * The setup wizard's frame: the title bar, then one column that starts at the same place on every page, with
 * the foot as its last row (W-01 to W-27; audit mock-up wizard-frame). Every page of setup and of bringing
 * settings across uses it, so they all look and behave the same: a new page starts at the top with its
 * heading read out, Back sits at the column's left edge and the main button at its right, one step
 * indicator sits in the middle, and the connection banner and the long-path guard come with it.
 */
import { createContext, useContext, useEffect, useRef, type ReactElement, type ReactNode } from "react";
import { SETUP_STEP_WORDS, type SetupStep } from "@showsteward/protocol";
import { Banner, Button, buttonClass } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { CONNECTION_LOOK } from "../status/format.js";
import { countedSteps } from "./setup-facts.js";

/** The window's connection to the background service, so every page says it when it is away. setup-app.tsx sets it. */
export const SetupConnection = createContext<ConnectionState | null>(null);

/** The steps setup leaves out (decision 85), so the foot doesn't count them. setup-app.tsx sets it. */
export const SetupLeftOut = createContext<readonly SetupStep[]>([]);

/** Where bringing settings across has got to: "From Intermission V1 · 2 of 7 · What to read". */
export interface FromPlace {
  /** "Firebot", "Intermission V1". */
  app: string;
  /** Its pages' names, "App" first. */
  labels: readonly string[];
  /** The page shown, counted from 0. */
  at: number;
}

export interface SetupFrameProps {
  /** Changes when the card shows something new ("waiting", "signed-in"): its heading gets the focus again. */
  view?: string;
  /** The title bar: "Setup", "Setup · Connect Twitch". */
  title?: string;
  /** The step the foot names; null before step 1 ("Before you start"), "none" for a foot without it (W-01, W-18). */
  step: SetupStep | null | "none";
  /** Bringing settings across (W-20 to W-27): the foot says where in the import, in place of setup's step. */
  from?: FromPlace;
  heading: ReactNode;
  /** Before the heading, on its line: W-25's tick. */
  headIcon?: ReactNode;
  /** After the heading, on its line: "Save the list", "Firebot is open on this PC". */
  headExtra?: ReactNode;
  lead?: ReactNode;
  /** 1,080 pixels for a wide table (W-22 to W-24, W-27) instead of the usual 940. */
  table?: boolean;
  /** Everything in the middle: only Welcome (W-01), the one page that is not a step. */
  centre?: boolean;
  /** Anything else on the card, as a class. */
  cardClass?: string;
  onBack?: () => void;
  /** In place of Back (W-18 "Start again", W-01's line). */
  left?: ReactNode;
  /** "Skip this step", with other words where the page has a real "later". */
  onSkip?: () => void;
  skipLabel?: string;
  /** What the skip button says where the foot is narrow. */
  skipShort?: string;
  /** Not while something is under way. */
  skipDisabled?: boolean;
  /** More buttons before the main one: W-27's "Do this later". */
  more?: ReactNode;
  /** Continue, or what the page calls it. */
  primary?: ReactNode;
  /** A line beside the buttons saying why the main one can't be pressed yet (X-17). */
  why?: ReactNode;
  whyId?: string;
  children?: ReactNode;
}

/** A foot button whose words are shorter where the foot is narrow: "Skip this step" and "Skip". */
export function FootButton({ label, short, disabled, onClick }: { label: string; short?: string; disabled?: boolean; onClick: () => void }): ReactElement {
  if (!short || !label.startsWith(short)) return <Button label={label} variant="ghost" disabled={disabled} onClick={onClick} />;
  return (
    <button type="button" className={buttonClass({ variant: "ghost" })} disabled={disabled} onClick={onClick}>
      <span>
        {short}
        <span className="wz-long">{label.slice(short.length)}</span>
      </span>
    </button>
  );
}

/** The step indicator in the middle of the foot: dots, then where this page is. */
function Where({ step, from }: { step: SetupStep | null | "none"; from?: FromPlace }): ReactElement | null {
  const leftOut = useContext(SetupLeftOut);
  if (from) {
    const count = from.labels.length;
    return (
      <div className="wz-mid">
        <span className="steps" aria-hidden="true">
          {from.labels.map((label, i) => (
            <i key={label} className={i < from.at ? "done" : i === from.at ? "now" : undefined} />
          ))}
        </span>
        <span className="where">
          <span className="wz-long">From {from.app} · </span>
          {from.at + 1} of {count}
          <span className="wz-long"> · {from.labels[from.at]}</span>
        </span>
      </div>
    );
  }
  if (step === "none") return null;
  if (step === null)
    return (
      <div className="wz-mid">
        <span className="where">Before you start</span>
      </div>
    );
  // Finish is the end, not a step: every dot is passed.
  const steps = countedSteps(leftOut.filter((s) => s !== step));
  const at = step === "finish" ? steps.length : steps.indexOf(step);
  return (
    <div className="wz-mid">
      <span className="steps" aria-hidden="true">
        {steps.map((s, i) => (
          <i key={s} className={i < at ? "done" : i === at ? "now" : undefined} />
        ))}
      </span>
      <span className="where">
        {step === "finish" ? (
          "Finish"
        ) : (
          <>
            <span className="wz-long">Step </span>
            {at + 1} of {steps.length} · {SETUP_STEP_WORDS[step]}
          </>
        )}
      </span>
    </div>
  );
}

export function SetupFrame(props: SetupFrameProps): ReactElement {
  const {
    view = "",
    title = "Setup",
    step,
    from,
    heading,
    headIcon,
    headExtra,
    lead,
    table,
    centre,
    cardClass,
    onBack,
    left,
    onSkip,
    skipLabel = "Skip this step",
    skipShort,
    skipDisabled,
    more,
    primary,
    why,
    whyId,
    children,
  } = props;
  const connection = useContext(SetupConnection);
  const main = useRef<HTMLElement>(null);
  const h1 = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (main.current) main.current.scrollTop = 0;
    h1.current?.focus({ preventScroll: true });
  }, [view]);
  const column = ["wizard-col", table && "table", centre && "center"].filter(Boolean).join(" ");
  const card = ["wizard-card", centre && "center", cardClass].filter(Boolean).join(" ");
  const short = skipShort ?? (skipLabel === "Skip this step" ? "Skip" : undefined);
  const title1 = (
    <h1 className={headIcon || headExtra ? "grow" : undefined} tabIndex={-1} ref={h1}>
      {heading}
    </h1>
  );
  return (
    <>
      <header className="titlebar">
        <span className="brand">ShowSteward</span>
        <span className="title" id="view-title">
          {title}
        </span>
      </header>
      <div className="window-body">
        <div className="wizard setup" data-step={from ? "from" : (step ?? "before")}>
          <div id="connection-region" role="status">
            {connection !== null && connection !== "connected" && (
              <Banner
                tone={CONNECTION_LOOK[connection].tone}
                title={CONNECTION_LOOK[connection].title}
                text={CONNECTION_LOOK[connection].text}
                icon={connection === "connecting" ? "wifi" : "alert"}
                className="strip"
              />
            )}
          </div>
          <main className="wizard-main" id="content" ref={main}>
            <div className={column}>
              <div className={card}>
                {headIcon || headExtra ? (
                  <div className="row wz-head">
                    {headIcon}
                    {title1}
                    {headExtra}
                  </div>
                ) : (
                  title1
                )}
                {lead && <p className="lead">{lead}</p>}
                {children}
              </div>
              {/* The column's last row: under the content, and stuck to the window's bottom only when the page is taller. */}
              <div className="wizard-foot wz-foot">
                <div className="wz-start">{left ?? (onBack && <Button label="Back" icon="left" variant="ghost" onClick={onBack} />)}</div>
                <Where step={step} from={from} />
                <div className="wz-end">
                  {why && (
                    <span className="small dim wz-why" id={whyId}>
                      {why}
                    </span>
                  )}
                  {onSkip && <FootButton label={skipLabel} short={short} disabled={skipDisabled} onClick={onSkip} />}
                  {more}
                  {primary}
                </div>
              </div>
            </div>
          </main>
        </div>
      </div>
    </>
  );
}
