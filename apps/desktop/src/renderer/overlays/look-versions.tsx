/**
 * The versions of a widget's or an alert's HTML in its theme (S-O75 "Versions", decision 72): the last twenty, newest first;
 * one of them beside the newest, and every line that putting it back would change. Putting one back is a change to the open
 * theme like any other: Undo takes it out again, and it goes on stream with Save, as a new version.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { LOOK_LIMITS, type AppContract, type LookContent, type LookDetail, type LookPlace, type MethodResult, type PlayerTheme } from "@showsteward/protocol";
import { Button, Icon, Segmented, useToaster } from "@showsteward/ui";
import { AlertStage, TryAs, useTry } from "../alert-looks/alert-stage.js";
import { firstTry } from "../alert-looks/alert-look-editor.js";
import { TimeLine, useAlertClock } from "../alert-looks/time-line.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { useNow } from "../connections/use-now.js";
import { changedTab, diffLines } from "../widget-looks/suggestion-format.js";
import { LookStage, type PreviewedItem } from "./look-preview.js";
import { alwaysShown, isError, problemPlace, undrawnWords, versionLine, type CodeKind } from "./looks-format.js";
import type { PreviewedWidget } from "./theme-html-tab.js";

const KINDS: readonly CodeKind[] = ["html", "css"];
type Read = MethodResult<AppContract, "widgetLooks.version">;

interface VersionsOf {
  readonly look: LookDetail;
  /** "Goal bar". */
  readonly name: string;
  readonly theme: PlayerTheme;
  readonly inUse: boolean;
  readonly offline: boolean;
  readonly onBack: () => void;
  /** Its HTML is what the theme has, from now on, until it is saved or undone. */
  readonly onPut: (number: number, content: LookContent) => void;
}

/** A widget's, drawn as it is on the layout. */
export function WidgetVersions({ widget, ...of }: VersionsOf & { widget: PreviewedWidget }): ReactElement {
  return (
    <Versions
      {...of}
      draw={({ item, children, alone: _alone, ...picture }) => (
        <LookStage
          layout={widget.layout}
          widget={widget}
          theme={of.theme}
          test={alwaysShown(widget.type, item?.props ?? widget.props)}
          className="wl-close"
          {...picture}
        >
          {children}
        </LookStage>
      )}
    />
  );
}

/** An alert's, both playing on one time line. */
export function AlertVersions({ place, ...of }: VersionsOf & { place: LookPlace }): ReactElement {
  const state = useTopic("alertLooks.state");
  const clock = useAlertClock();
  const [ask, tryIt] = useTry(clock, firstTry(place, state));
  return (
    <Versions
      {...of}
      draw={({ item: _item, measure = false, alone = false, onItem, ...picture }) => (
        <AlertStage
          {...picture}
          ask={ask}
          clock={clock}
          theme={of.theme}
          view="close"
          measure={measure}
          leads={measure || alone}
          className="al-wide"
          {...(onItem ? { onItem } : {})}
        />
      )}
      under={
        <div className="row wrap al-both">
          <div className="grow">
            <TimeLine clock={clock} />
          </div>
          <TryAs state={state} ask={ask} onChange={tryIt} label="Which alert to try on both" />
        </div>
      }
    />
  );
}

/** One of the two pictures: the version chosen, or the newest. */
interface VersionPicture {
  readonly look: { readonly id: string; readonly hash: string };
  readonly label: string;
  /** The version chosen: how quickly it draws is found out, and `onItem` told. */
  readonly measure?: boolean;
  readonly onItem?: (item: PreviewedItem | null) => void;
  /** What the preview last said of the version chosen. */
  readonly item: PreviewedItem | null;
  /** There is no picture of the version chosen beside it. */
  readonly alone?: boolean;
  readonly children?: ReactNode;
}

function Versions({
  look,
  name,
  inUse,
  offline,
  onBack,
  onPut,
  draw,
  under,
}: VersionsOf & {
  draw: (picture: VersionPicture) => ReactElement;
  /** Under both pictures. */
  under?: ReactNode;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const now = useNow(60_000);
  const current = look.current.number;

  const fault = useTopic("widgetLooks.state")?.looks.find((l) => l.id === look.id)?.fault ?? null;
  const used = inUse && fault === null;

  const [chosen, setChosen] = useState<number | null>(null);
  // The one before the newest: what somebody opens this page for.
  const number = look.versions.some((v) => v.number === chosen) ? chosen! : (look.versions[1] ?? look.versions[0]!).number;
  const old = number !== current;

  const [read, setRead] = useState<ReadonlyMap<number, Read>>(new Map());
  const [failed, setFailed] = useState<string | null>(null);
  const version_ = read.get(number);
  useEffect(() => {
    if (version_ || offline) return;
    let here = true;
    setFailed(null);
    bridge.request("widgetLooks.version", { id: look.id, number }).then(
      (answer) => here && setRead((all) => new Map(all).set(number, answer)),
      (err: unknown) => here && setFailed(failureText(err, "change")),
    );
    return () => {
      here = false;
    };
  }, [bridge, version_, look.id, number, offline]);

  /** The tab that was pressed, for the version it was pressed on; otherwise the one with something in it. */
  const [tab, setTab] = useState<{ number: number; kind: number } | null>(null);
  const kind = useMemo(() => (tab?.number === number ? tab.kind : changedTab(look.current, version_?.version ?? null)), [tab, number, look, version_]);
  const lines = useMemo(() => {
    const k = KINDS[kind]!;
    return version_ ? diffLines(look.current[k], version_.version[k]) : null;
  }, [version_, look, kind]);

  const [item, setItem] = useState<PreviewedItem | null>(null);
  const drawn = item?.drawn?.hash === version_?.version.hash ? (item?.drawn ?? null) : null;
  const wrong = version_?.check.problems.find(isError);
  const undrawn = undrawnWords(drawn);
  const cant = offline
    ? "ShowSteward's background service isn't answering"
    : !old
      ? "This is the newest version already"
      : !version_
        ? (failed ?? "Reading it…")
        : wrong
          ? `It doesn't pass today's checks. ${problemPlace(wrong)}: ${wrong.text}`
          : null;
  const putBack = (): void => {
    if (!version_ || cant) return;
    const { html, css, files, ownWay } = version_.version;
    onPut(number, { html, css, files, ...(ownWay ? { ownWay } : {}) });
    toaster.show({
      kind: "done",
      title: `Version ${number} is back in the editor`,
      text: `${inUse ? "Save puts it on your stream" : "Save keeps it"}. Undo takes it out again.`,
    });
  };

  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent): void => {
    const at = look.versions.findIndex((v) => v.number === number);
    const last = look.versions.length - 1;
    const to = { ArrowDown: Math.min(at + 1, last), ArrowUp: Math.max(at - 1, 0), Home: 0, End: last }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    setChosen(look.versions[to]!.number);
    list.current?.querySelectorAll<HTMLElement>("[role=option]")[to]?.focus();
  };

  return (
    <div className="wl-ed">
      <div className="te-line">
        <Button label="Back to the HTML" icon="left" size="sm" variant="ghost" onClick={onBack} />
        <h3 className="ovs-cap grow">
          Versions of <span translate="no">{name}</span>
        </h3>
        <span className="small muted">The last {LOOK_LIMITS.versions} are kept, stored locally</span>
      </div>
      <div className="wl-vgrid">
        <div className="wl-vlist" role="listbox" aria-label="Versions" ref={list} onKeyDown={onKeyDown}>
          {look.versions.map((v) => (
            <button
              key={v.number}
              type="button"
              role="option"
              aria-selected={v.number === number}
              tabIndex={v.number === number ? 0 : -1}
              className="item"
              onClick={() => setChosen(v.number)}
            >
              <span className={v.number === current && used ? "dot live" : "dot"} aria-hidden="true" />
              <span className="grow">
                <span className="t">Version {v.number}</span>
                <span className="s">{versionLine(v, current, used, now)}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="wl-vmain">
          <div className="wl-cmp">
            <div className="col">
              <h3 className="ovs-cap">Version {number}</h3>
              {version_?.check.ok ? (
                draw({
                  look: { id: look.id, hash: version_.version.hash },
                  label: `${name}, version ${number}`,
                  measure: true,
                  onItem: setItem,
                  item,
                  children: undrawn && drawn?.state !== "shown" && <span className="wl-stage-note">{undrawn}, so this is the built-in one</span>,
                })
              ) : (
                <div className="stage game wl-close wl-undrawn">
                  <p className="wl-none">{version_ ? "It doesn't pass today's checks, so it isn't drawn." : (failed ?? "Reading it…")}</p>
                </div>
              )}
            </div>
            <div className="col">
              <h3 className="ovs-cap">
                {used ? "On stream now" : "The newest"}: version {current}
              </h3>
              {draw({ look: { id: look.id, hash: look.current.hash }, label: `${name}, version ${current}`, item, alone: !version_?.check.ok })}
            </div>
          </div>
          {under}
          <div className="row">
            <h3 className="ovs-cap grow">
              {old ? `What putting version ${number} back would change` : used ? "This is the version on stream" : "This is the newest version"}
            </h3>
            <Segmented label="Show the lines of" value={kind} options={[{ label: "HTML" }, { label: "CSS" }]} onChange={(kind) => setTab({ number, kind })} />
          </div>
          <div className="wl-diff" tabIndex={0} role="region" aria-label={`${KINDS[kind]!.toUpperCase()}: lines that change`}>
            <div>
              {lines === null ? null : lines.length > 0 ? (
                lines.map((l, i) => (
                  <span key={i} className={`wl-d is-${l.kind}`}>
                    {l.kind === "add" && <span className="sr-only">Comes: </span>}
                    {l.kind === "del" && <span className="sr-only">Goes: </span>}
                    {l.kind === "gap" ? "…" : l.text}
                  </span>
                ))
              ) : (
                <span className="wl-d is-gap">Nothing is different here</span>
              )}
            </div>
          </div>
          {old && wrong && (
            <p className="wl-unused" role="status">
              <Icon name="alert" size="sm" /> {cant}
            </p>
          )}
          <div className="row wrap wl-vfoot">
            <span className="small muted grow">It goes on stream with Save, as a new version, so nothing in the list is lost.</span>
            <Button
              label={`Put version ${number} back`}
              icon="history"
              variant="primary"
              disabled={cant !== null}
              title={cant ?? undefined}
              onClick={putBack}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
