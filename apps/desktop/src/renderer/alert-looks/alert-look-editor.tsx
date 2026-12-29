/**
 * The HTML of an alert in a theme (S-O75, decision 72): the widgets' editor (overlays/theme-html-tab.tsx) with a
 * time line under the preview. It can be tried as any alert, in a big or a small animation, with a long name, a long message or
 * a big amount, all made up. After typing it stays at the same moment, so the way out can be put right while looking at it.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { builtInAnimation, type AlertLookState, type LookPlace, type LookTrial } from "@showsteward/protocol";
import { Button, Segmented, Tabs } from "@showsteward/ui";
import { useTopic } from "../bridge.js";
import { lessMotion } from "../less-motion.js";
import { ChecksTab, CodeColumn, StyleTab, useLookCode, VarButton, type CodeOn } from "../overlays/look-editor.js";
import type { PreviewedItem } from "../overlays/look-preview.js";
import { cutWords, trialOrNone } from "../overlays/looks-format.js";
import { useThemeAlerts } from "../overlays/theme-alerts-data.js";
import { playsIn } from "../overlays/theme-alerts-format.js";
import { HtmlNews, Turns, useHtmlOpen, type HtmlTab, type Turn } from "../overlays/theme-html-tab.js";
import { alertCheckRows, momentRows, ownWayMs, setAnimation, START_WAY, timeRows, tryWith, valueGroups, type AlertValueRow } from "./alert-looks-format.js";
import { optionIn, useAlertCatalogue, useAlertSound } from "./alert-sound.js";
import { AlertStage, CHEER, TryAs, useTry } from "./alert-stage.js";
import { alertNow, type AlertNow, type AlertTry, type AlertView } from "./alert-view.js";
import { TimeLine, useAlertClock } from "./time-line.js";
import { WhatAlertsGive } from "./what-alerts-give.js";

const VIEWS: readonly { readonly view: AlertView; readonly label: string }[] = [
  { view: "close", label: "Close up" },
  { view: "whole", label: "Whole screen" },
];
/** What it opens with: the alert it is about, or a cheer before any other. */
export function firstTry(place: LookPlace, state: Pick<AlertLookState, "alerts"> | null): AlertTry {
  if (place.kind === "alert") {
    const alert = state?.alerts.find((a) => a.id === place.alert);
    return alert ? { kind: alert.type, id: alert.id, ...(place.variation === null ? {} : { variation: place.variation }) } : CHEER;
  }
  const having = (state?.alerts ?? []).filter((a) => a.hasCard);
  const alert = having.find((a) => a.type === "cheer") ?? having[0];
  return alert ? { kind: alert.type, id: alert.id } : CHEER;
}

export function AlertHtmlTab({ desk, place, shown, name, theme, accent, offline, edit }: HtmlTab): ReactElement {
  const { at, look, locked, on, bad, say, rows } = useHtmlOpen({ desk, shown, edit });
  const alerts = useTopic("alertLooks.state");

  // ---------- the preview

  const clock = useAlertClock();
  const [tried, tryIt] = useTry(clock, firstTry(place, alerts));
  const { alerts: its } = useThemeAlerts(desk.id);
  const ask = { ...tried, ...playsIn(tried, its) };
  const catalogue = useAlertCatalogue();
  const [size, setSize] = useState<"own" | "big" | "small">("own");
  const [view, setView] = useState<AlertView>("close");
  const [sound, setSound] = useState(true);
  const [item, setItem] = useState<PreviewedItem | null>(null);
  const [trial, setTrial] = useState<LookTrial>({});
  const now = alertNow(item?.props);
  const measured = shown.own && item?.drawn?.hash === shown.check.hash ? item.drawn : null;

  /** The one play nobody asked for has no sound. */
  const quiet = useRef<number | null>(null);
  const opened = useRef(false);
  const seen = now !== null && (shown.drawn === "built-in" || item?.drawn?.state === "shown");
  useEffect(() => {
    if (!seen || opened.current) return;
    opened.current = true;
    if (lessMotion() || clock.command().playing) return;
    clock.again();
    quiet.current = clock.command().turn;
  }, [clock, seen]);
  useAlertSound(clock, ask, catalogue, sound, () => quiet.current);

  const inSize = (next: typeof size): void => {
    setSize(next);
    const { animation: _was, ...rest } = tried;
    const set = builtInAnimation(its?.[0]?.own ?? "")?.set ?? null;
    tryIt(next === "own" ? rest : { ...rest, animation: setAnimation(set, next, (id) => optionIn(catalogue, id) !== undefined) });
  };
  const can = tryWith(ask.kind);
  const toggle = (what: "longName" | "longMessage" | "big"): void => {
    const { [what]: on, ...rest } = tried;
    tryIt(on ? rest : { ...rest, [what]: true });
  };

  // ---------- the code

  const root = useRef<HTMLDivElement>(null);
  const code = useLookCode(root, on);
  const [turn, setTurn] = useState<Turn>("prev");
  const insert = (written: string): void => {
    setTurn("code");
    code.insert(written);
  };

  const onKeys = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === " " && event.ctrlKey && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      clock.toggle();
      return;
    }
    if (event.key !== "F8") return;
    event.preventDefault();
    if (shown.check.problems.length > 0) setTurn("code");
    code.goToNext();
  };

  // ---------- what is on the screen

  const [giving, setGiving] = useState(false);
  const cut = cutWords(measured?.cut);
  const [runs, net, big, quick] = rows;

  return (
    <div ref={root} className="wl-ed al-ed" data-turn={turn} onKeyDown={onKeys}>
      <Turns turn={turn} onTurn={setTurn} />
      <HtmlNews desk={desk} at={at} name={name} theme={theme} />
      <div className="wl-main">
        <section className="wl-prev" aria-label="Preview">
          <div className="row al-prev-head">
            <h3 className="ovs-cap grow">Preview</h3>
            <Button
              label="Play the sound too"
              icon={sound ? "volume" : "volumeoff"}
              iconOnly
              size="sm"
              variant="ghost"
              pressed={sound}
              title="Play the sound too"
              onClick={() => setSound(!sound)}
            />
            <Segmented
              label="How much to show"
              value={VIEWS.findIndex((v) => v.view === view)}
              options={VIEWS.map((v) => ({ label: v.label }))}
              onChange={(i) => setView(VIEWS[i]?.view ?? "close")}
            />
          </div>
          <AlertStage
            look={shown.drawn}
            ask={ask}
            clock={clock}
            label={name}
            theme={theme}
            view={view}
            measure
            {...(trialOrNone(trial) ? { trial } : {})}
            onItem={(next) => {
              setItem(next);
              desk.book.note("alert", next);
            }}
          >
            {locked ? (
              <span className="wl-stage-note">The built-in one, until you have looked at yours</span>
            ) : look && !shown.check.ok ? (
              <span className="wl-stage-note">The last one without problems</span>
            ) : say?.undrawn && measured?.state !== "shown" ? (
              <span className="wl-stage-note">{say.undrawn}, so this is the built-in card</span>
            ) : now?.box === null ? (
              <span className="wl-stage-note">This animation has no card for HTML to replace</span>
            ) : (
              cut && <span className="wl-stage-note">{cut.replace("its box", "its card")}</span>
            )}
          </AlertStage>
          <TimeLine clock={clock} />
          <div className="al-tries">
            <TryAs
              state={alerts}
              ask={tried}
              words="Try it as"
              onChange={(next) => {
                setSize("own");
                const { animation: _was, ...rest } = next;
                tryIt(rest);
              }}
            />
            <label className="al-try-as">
              in{" "}
              <select
                className="select al-try"
                aria-label="Which animation to try it in"
                value={size}
                disabled={catalogue === null}
                onChange={(e) => inSize(e.currentTarget.value === "big" || e.currentTarget.value === "small" ? e.currentTarget.value : "own")}
              >
                <option value="own">its usual animation</option>
                <option value="big">a big one, full screen</option>
                <option value="small">a small one, in the corner</option>
              </select>
            </label>
          </div>
          <div className="row wrap al-opts" role="group" aria-label="Try the preview with">
            {(
              [
                ["longName", "Long name", "type"],
                ["longMessage", "Long message", "chat"],
                ["big", "Big amount", "up"],
              ] as const
            ).map(([what, label, icon]) => (
              <Button
                key={what}
                label={label}
                icon={icon}
                size="sm"
                pressed={ask[what] === true}
                disabled={can[what] !== null}
                title={can[what] ?? undefined}
                onClick={() => toggle(what)}
              />
            ))}
          </div>
        </section>
        <CodeColumn on={on} code={code} offline={offline} />
        <section className="wl-info" aria-label="Values, movement, this theme's style and checks">
          <Tabs
            label="About this HTML"
            panelClassName="wl-info-body"
            tabs={[
              { label: "Values", panel: <ValuesTab ask={ask} now={now} onInsert={insert} onAll={() => setGiving(true)} /> },
              { label: "Movement", panel: <MovementTab on={on} now={now} onInsert={insert} /> },
              {
                label: "This theme's style",
                panel: <StyleTab alert source={shown.content} accent={accent} trial={trial} onTrial={setTrial} onInsert={insert} />,
              },
              {
                label: "Checks",
                panel: <ChecksTab rows={[runs!, net!, big!, ...(look ? alertCheckRows(bad ? null : measured) : []), quick!]} />,
              },
            ]}
          />
        </section>
      </div>
      {giving && <WhatAlertsGive onClose={() => setGiving(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------- the tabs that are only an alert's

function Rows({ rows, onInsert }: { rows: readonly AlertValueRow[]; onInsert: (written: string) => void }): ReactElement {
  return (
    <div className="wl-vals al-vals">
      {rows.map((row) => (
        <div key={row.written} className="wl-val">
          <VarButton written={row.written} onInsert={onInsert} />
          <span>
            {row.text}
            {row.now !== undefined && <span className="wl-now">Now: {row.now}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

function ValuesTab({
  ask,
  now,
  onInsert,
  onAll,
}: {
  ask: AlertTry;
  now: AlertNow | null;
  onInsert: (written: string) => void;
  onAll: () => void;
}): ReactElement {
  return (
    <>
      {valueGroups(ask.kind, now).map((group) => (
        <section key={group.heading} className="al-group">
          <h3 className="ovs-cap">{group.heading}</h3>
          <Rows rows={group.rows} onInsert={onInsert} />
        </section>
      ))}
      <p>
        <button type="button" className="alerts-link" onClick={onAll}>
          See what every alert gives
        </button>
      </p>
    </>
  );
}

function MovementTab({ on, now, onInsert }: { on: CodeOn; now: AlertNow | null; onInsert: (written: string) => void }): ReactElement {
  const {
    content: { ownWay },
    locked: disabled,
    type,
  } = on;
  return (
    <>
      <section className="al-group">
        <h3 className="ovs-cap" id="al-ways">
          How it comes in and out
        </h3>
        <div className="al-ways" role="radiogroup" aria-labelledby="al-ways">
          <label>
            <input type="radio" className="radio" name="al-way" checked={!ownWay} disabled={disabled} onChange={() => type({ ownWay: undefined })} />
            <span>
              <b>With the animation</b>
              <span>The alert's animation moves the card, as it moves the built-in one</span>
            </span>
          </label>
          <label>
            <input type="radio" className="radio" name="al-way" checked={Boolean(ownWay)} disabled={disabled} onChange={() => type({ ownWay: START_WAY })} />
            <span>
              <b>By its own CSS</b>
              <span>The card stays still and your CSS does the moving. The confetti and sound carry on as they are</span>
            </span>
          </label>
          {ownWay && (
            <div className="al-way-times">
              Comes in over{" "}
              <Seconds label="Seconds to come in" ms={ownWay.inMs} disabled={disabled} onChange={(inMs) => type({ ownWay: { ...ownWay, inMs } })} /> s, goes out
              over <Seconds label="Seconds to go out" ms={ownWay.outMs} disabled={disabled} onChange={(outMs) => type({ ownWay: { ...ownWay, outMs } })} /> s
            </div>
          )}
        </div>
      </section>
      {now && (
        <>
          <section className="al-group">
            <h3 className="ovs-cap">Moments</h3>
            <Rows rows={momentRows(now)} onInsert={onInsert} />
          </section>
          <section className="al-group">
            <h3 className="ovs-cap">Times, for your CSS</h3>
            <Rows rows={timeRows(now, now.vars["--number"] ?? 0)} onInsert={onInsert} />
          </section>
        </>
      )}
      <p className="small muted">These are the alert's real times. They change with the animation, with "Set a time" and with a long message.</p>
    </>
  );
}

/** Seconds, taken when the box is left or on Enter. Anything that is no time puts back what was there. */
function Seconds({ label, ms, disabled, onChange }: { label: string; ms: number; disabled: boolean; onChange: (ms: number) => void }): ReactElement {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = (): void => {
    const next = typed === null ? null : ownWayMs(typed);
    setTyped(null);
    if (next !== null && next !== ms) onChange(next);
  };
  return (
    <input
      className="input num al-secs"
      type="text"
      inputMode="decimal"
      autoComplete="off"
      aria-label={label}
      disabled={disabled}
      value={typed ?? String(ms / 1_000)}
      onChange={(event) => setTyped(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => event.key === "Enter" && commit()}
    />
  );
}
