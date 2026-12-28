/**
 * The HTML tab of the theme editor (S-O75, S-O79): the code on the left, the widget as viewers would see it on the right with
 * test data, and under it what the widget is given, the theme's style and the checks. An alert has the same with a time line
 * (alert-looks/alert-look-editor.tsx). Nothing typed here reaches the stream before the theme is saved.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import {
  isLookWidgetType,
  lookPlaceKey,
  NEW_LOOK_WIDGETS,
  type LookContent,
  type LookPlace,
  type LookTrial,
  type LookType,
  type PlayerTheme,
} from "@showsteward/protocol";
import { Banner, Button, Icon, Segmented, Tabs, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { timeOfDay } from "../clock.js";
import { failureText } from "../commands/commands-format.js";
import { useNow } from "../connections/use-now.js";
import { HeldLookDialog } from "../widget-looks/look-import-dialog.js";
import { ChecksTab, CodeColumn, StyleTab, useLookCode, ValuesTab, type CodeOn } from "./look-editor.js";
import { LookStage, type PreviewedItem } from "./look-preview.js";
import { LOOK_KIND_WORDS } from "./look-routes.js";
import {
  afterTest,
  alwaysShown,
  checkRows,
  cutWords,
  drawRow,
  faultWords,
  hasNoTarget,
  isError,
  testButtons,
  trialOrNone,
  type CheckRow,
} from "./looks-format.js";
import type { OpenPlace } from "./theme-html.js";
import type { PlacedWidget } from "./theme-places.js";
import type { ShownHtml, ThemeDesk } from "./use-theme-draft.js";
import { SlowCard } from "./widget-looks.js";

export interface HtmlTab {
  readonly desk: ThemeDesk;
  readonly place: LookPlace;
  readonly shown: ShownHtml;
  /** "Goal bar", "Goal bar: Nether fund". */
  readonly name: string;
  /** The theme as it is in the editor now. */
  readonly theme: PlayerTheme;
  /** Its accent colour for this. */
  readonly accent: string;
  readonly offline: boolean;
  readonly edit: (change: Partial<LookContent>) => void;
}

/** The widget a kind's preview shows: the one it is about, the first of its kind on a layout, or a made-up one. */
export type PreviewedWidget = Pick<PlacedWidget, "width" | "height" | "props"> & {
  /** Or a sound's small alert, which is made up here each time. */
  readonly type: Exclude<LookType, "alert">;
  readonly id?: string;
  readonly layout?: string;
};
export function widgetFor(place: Exclude<LookPlace, { kind: "alert" }>, widgets: readonly PlacedWidget[]): PreviewedWidget {
  const type = place.type as PreviewedWidget["type"];
  const id = place.kind === "widget" ? place.widget : null;
  return widgets.find((w) => w.id === id) ?? widgets.find((w) => w.type === type) ?? { type, ...NEW_LOOK_WIDGETS[type] };
}

/** What the tabs say of the HTML as the previews found it, and the code as the parts of the editor need it. */
export function useHtmlOpen({ desk, shown, edit }: Pick<HtmlTab, "desk" | "shown" | "edit">) {
  const at = desk.html.at(shown.key);
  const look = shown.own ? (at?.look ?? null) : null;
  const locked = look?.held === true;
  const on: CodeOn = { content: shown.content, check: shown.check, locked, type: edit };
  const bad = shown.check.problems.some(isError);
  const say = look && shown.check.ok ? desk.book.of(shown.check.hash) : null;
  const wait: CheckRow = { tone: "wait", title: "Drawn once the problems are fixed", text: drawRow(undefined).text };
  // The built-in HTML is drawn by the overlay itself, so there is nothing to find out before somebody changes it.
  const draw: CheckRow = !look
    ? { tone: "good", title: "The built-in HTML is quick to draw", text: "Yours is timed here as soon as you change it" }
    : bad
      ? wait
      : drawRow(say?.ms, say?.undrawn ?? null, say?.moves);
  return { at, look, locked, on, bad, say, rows: checkRows(shown.check, draw, say?.moves !== undefined) };
}

// ---------------------------------------------------------------- what must be said of it

/** Over the code: it was changed somewhere else, couldn't be kept, waits to be looked at, or failed on stream. */
export function HtmlNews({ desk, at, name, theme }: { desk: ThemeDesk; at: OpenPlace | null; name: string; theme: PlayerTheme }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const [looking, setLooking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const look = at?.look ?? null;
  const known = desk.looks?.looks.find((l) => l.id === look?.id);
  const fault = known?.fault ?? null;
  const now = useNow(fault?.kind === "undrawn" ? 5_000 : null);
  if (!at) return null;
  const { clash, failed } = at;
  const key = lookPlaceKey(at.place);
  const held = look?.held === true && desk.draft.html[key] !== null;
  const tryAgain = async (id: string): Promise<void> => {
    try {
      const result = await bridge.request("widgetLooks.tryAgain", { id });
      if (!result.ok) toaster.show({ kind: "problem", title: "It wasn't tried again", text: result.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: "It wasn't tried again", text: failureText(err, "change") });
    }
  };
  const words = fault && !held ? faultWords(fault, now) : null;
  if (!clash && failed === null && !held && !words && !looking) return null;
  return (
    <div role="alert" className="wl-alert">
      {clash ? (
        <Banner
          tone="warn"
          title="This HTML was changed somewhere else"
          text="Your changes to it aren't saved yet. Show the newer version, or keep yours in its place."
          actions={
            <>
              <Button label="Show the newer one" size="sm" onClick={() => desk.html.takeTheirs(key)} />
              <Button label="Keep mine" size="sm" variant="ghost" onClick={() => desk.html.keepMine(key)} />
            </>
          }
        />
      ) : failed !== null ? (
        <Banner
          tone="bad"
          title="What you typed isn't stored yet"
          text={failed}
          asWritten
          actions={<Button label="Try again" size="sm" onClick={() => void desk.html.flush([key])} />}
        />
      ) : held ? (
        <Banner
          tone="warn"
          title="This HTML stays off until you have looked at it"
          text="It came in a set-up file or a backup, so the built-in one shows until then."
          actions={<Button ref={button} label="Look at it" size="sm" onClick={() => setLooking(true)} />}
        />
      ) : (
        words && (
          <Banner
            tone="warn"
            title={words.title}
            text={words.text}
            asWritten
            actions={look && <Button label="Try it again now" size="sm" onClick={() => void tryAgain(look.id)} />}
          />
        )
      )}
      {!clash && failed === null && !held && fault?.kind === "slow" && <SlowCard name={name} when={`Since ${timeOfDay(fault.since)}`} fault={fault} />}
      {looking && look && (
        <HeldLookDialog
          id={look.id}
          theme={theme}
          onClose={() => setLooking(false)}
          onKept={() => void desk.html.reread([key])}
          fallbackFocus={() => button.current}
        />
      )}
    </div>
  );
}

/** Whose HTML this is, and the way back from HTML of its own. */
export function HtmlLine({
  place,
  own,
  one,
  theme,
  disabled,
  onBack,
}: {
  place: LookPlace;
  own: boolean;
  /** "Nether fund". */
  one: string;
  theme: string;
  disabled: boolean;
  onBack: () => void;
}): ReactElement {
  const { each } = LOOK_KIND_WORDS[place.kind === "alert" ? "alert" : place.type];
  return (
    <div className="te-line">
      <Icon name={own ? "edit" : "info"} size="sm" />
      <span className="grow">
        {place.kind === "type" ? (
          own ? (
            <>
              <b>
                <span translate="no">{theme}</span> has its own HTML for this.
              </b>{" "}
              Your other themes keep theirs.
            </>
          ) : (
            <>
              <b>This is the built-in HTML.</b> Change anything and <span translate="no">{theme}</span> gets its own.
            </>
          )
        ) : own ? (
          <>
            <b>
              Only <span translate="no">{one}</span> has this HTML,
            </b>{" "}
            and only in <span translate="no">{theme}</span>. Every other {each} uses the one above it in the list.
          </>
        ) : (
          <>
            <b>
              <span translate="no">{one}</span> has the same HTML as the others.
            </b>{" "}
            Change anything and it gets its own, only in <span translate="no">{theme}</span>.
          </>
        )}
      </span>
      {own && (
        <Button
          label={place.kind === "type" ? "Back to the built-in one" : "Same as the others"}
          size="sm"
          variant="ghost"
          disabled={disabled}
          onClick={onBack}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the smallest window

export const TURNS = ["prev", "code", "info"] as const;
export type Turn = (typeof TURNS)[number];
const TURN_WORDS = { prev: "Preview", code: "Code", info: "Values and checks" } as const;
/** Where there is no room for all three, they take turns: only then is this on the screen (widget-looks.css). */
export function Turns({ turn, onTurn }: { turn: Turn; onTurn: (turn: Turn) => void }): ReactElement {
  return (
    <div className="wl-turns">
      <Segmented
        label="Show one"
        value={TURNS.indexOf(turn)}
        options={TURNS.map((t) => ({ label: TURN_WORDS[t] }))}
        onChange={(i) => onTurn(TURNS[i] ?? "prev")}
      />
    </div>
  );
}

// ---------------------------------------------------------------- a widget's

/** The preview with its test buttons, on the HTML tab and on the Style tab. */
export function useWidgetTest(type: LookType, props: PreviewedWidget["props"]) {
  const [item, setItem] = useState<PreviewedItem | null>(null);
  const [test, setTest] = useState<ReturnType<typeof afterTest>>(null);
  const [fresh, setFresh] = useState(0);
  useEffect(() => {
    if (fresh === 0) return;
    const timer = setTimeout(() => setFresh(0), 1_000);
    return () => clearTimeout(timer);
  }, [fresh]);
  const now = item?.props ?? props;
  const press = (id: string): void => {
    setTest((was) => afterTest(type, id, now, was));
    if (id === "more" || id === "long" || id === "big" || id === "draw") setFresh((n) => n + 1);
  };
  const buttons = (
    <div className="row wrap wl-tests" role="group" aria-label="Try the preview with">
      {testButtons(type, now).map((b) => (
        <Button key={b.id} label={b.label} icon={b.icon} size="sm" onClick={() => press(b.id)} />
      ))}
    </div>
  );
  return { item, setItem, test, stageTest: { ...alwaysShown(type, now), ...test }, now, fresh: fresh > 0, buttons };
}

export function WidgetHtmlTab({ desk, shown, name, theme, accent, offline, edit, widget }: HtmlTab & { widget: PreviewedWidget }): ReactElement {
  const { type } = widget;
  const { at, look, locked, on, say, rows } = useHtmlOpen({ desk, shown, edit });
  const { item, setItem, test, stageTest, now, fresh, buttons } = useWidgetTest(type, widget.props);
  const [trial, setTrial] = useState<LookTrial>({});
  const [turn, setTurn] = useState<Turn>("prev");
  const root = useRef<HTMLDivElement>(null);
  const code = useLookCode(root, on);
  const insert = (written: string): void => {
    setTurn("code");
    code.insert(written);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== "F8") return;
    event.preventDefault();
    if (shown.check.problems.length > 0) setTurn("code");
    code.goToNext();
  };
  const cut = shown.own && item?.drawn?.hash === shown.check.hash ? cutWords(item.drawn.cut) : null;
  const note = !look
    ? null
    : locked
      ? "The built-in one, until you have looked at yours"
      : !shown.check.ok
        ? "The last one without problems"
        : say?.undrawn
          ? `${say.undrawn}, so this is the built-in one`
          : cut;
  return (
    <div ref={root} className="wl-ed" data-turn={turn} onKeyDown={onKeyDown}>
      <Turns turn={turn} onTurn={setTurn} />
      <HtmlNews desk={desk} at={at} name={name} theme={theme} />
      <div className="wl-main">
        <section className="wl-prev" aria-label="Preview">
          <div className="row">
            <h3 className="ovs-cap grow">Preview</h3>
            <span className="small muted">
              {Math.round(widget.width)} × {Math.round(widget.height)}{" "}
              {widget.layout === undefined && isLookWidgetType(type) ? "when you add one" : "on your canvas"}
            </span>
          </div>
          <LookStage
            layout={widget.layout}
            widget={widget}
            look={shown.drawn}
            label={name}
            test={stageTest}
            theme={theme}
            {...(trialOrNone(trial) ? { trial } : {})}
            measure
            fit={0.88}
            className={widget.height > widget.width / 2 ? "wl-close wl-tall" : "wl-close"}
            onItem={(next) => {
              setItem(next);
              desk.book.note(type, next);
            }}
          >
            {note && <span className="wl-stage-note">{note}</span>}
          </LookStage>
          {buttons}
          {type === "goal" && shown.own && test === null && item && widget.props.follows === "charity" && hasNoTarget(type, { ...now }) && (
            <p className="small muted">This goal has no target yet, so the stream shows the built-in HTML until it has one.</p>
          )}
        </section>
        <CodeColumn on={on} code={code} offline={offline} />
        <section className="wl-info" aria-label="Values, this theme's style and checks">
          <Tabs
            label="About this HTML"
            panelClassName="wl-info-body"
            tabs={[
              { label: "Values", panel: <ValuesTab type={type} props={now} fresh={fresh} onInsert={insert} /> },
              { label: "This theme's style", panel: <StyleTab source={shown.content} accent={accent} trial={trial} onTrial={setTrial} onInsert={insert} /> },
              { label: "Checks", panel: <ChecksTab rows={rows} /> },
            ]}
          />
        </section>
      </div>
    </div>
  );
}
