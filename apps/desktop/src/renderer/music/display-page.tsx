/**
 * S-M11 Now-playing display (Studio, Music): the card on stream that shows what is playing.
 *
 * - What it says, how long it stays and its theme are settings of its own (`musicSettingsSchema.card`,
 *   music.getSettings and music.setSettings). Whether it shows and which corner it is in belong to the
 *   widget on the layout, so those are saved there (overlayLayout.add and overlayLayout.place). The layout
 *   is always named: "In Main" with one, a list to pick from with more.
 * - With the widget in no layout (UX-091) the card says so first, with "Add it to Main", and the preview
 *   is dimmed and marked "Not on stream": nothing shows on stream until it is in a layout.
 * - The preview is the real overlay player with the mock-up's track. Picking the overlay's own theme
 *   means "follow it".
 * - "Show it now" (music.showCard) brings the real one in on the overlay.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from "react";
import {
  MUSIC_SETTINGS_DEFAULTS,
  NOW_PLAYING_LIMITS,
  NOW_PLAYING_SAMPLE,
  NOW_PLAYING_WIDGET,
  requestWords,
  type MusicSettingsView,
  type OwnTheme,
} from "@showsteward/protocol";
import { Banner, Button, buttonClass, Icon, PageHeader, Segmented, SettingRow, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { layoutName, layoutRoute, openLayout } from "../overlays/layouts-format.js";
import { useLayouts, useOverlayLayout } from "../overlays/overlay-frame.js";
import { useThemeData } from "../overlays/own-themes-data.js";
import { useCommitOnLeave, useTypedNumber } from "../overlays/widget-rows.js";
import {
  cardPreviewState,
  CORNER_NAMES,
  cornerOf,
  cornerPlace,
  CORNERS,
  pickedTheme,
  themeChoices,
  themeInUse,
  type CardSettings,
  type Corner,
} from "./display-format.js";
import { NowPlayingStage } from "./now-playing-stage.js";
import { musicCrumbs } from "./page-parts.js";

/** S-M10 "What another app is playing". */
const SOURCES_ROUTE = "#music/sources";
const NO_OWN_THEMES: readonly OwnTheme[] = [];
const CANVAS = { width: 1920, height: 1080 };

/** The card's settings as the Core has them, with a change shown at once while it is being saved. */
function useCardSettings(connection: ConnectionState | null): { card: CardSettings | null; save: (change: Partial<CardSettings>) => Promise<void> } {
  const bridge = useBridge();
  const toaster = useToaster();
  const [saved, setSaved] = useState<MusicSettingsView | null>(null);
  const [sending, setSending] = useState<readonly { n: number; change: Partial<CardSettings> }[]>([]);
  const serial = useRef(0);
  useEffect(() => bridge.subscribe("music.settings", setSaved), [bridge]);
  useEffect(() => {
    if (connection !== "connected") return;
    let live = true;
    bridge.request("music.getSettings", {}).then(
      (now) => live && setSaved(now),
      (err: unknown) => live && toaster.show({ kind: "problem", title: "The settings could not be read", text: failureText(err, "change") }),
    );
    return () => {
      live = false;
    };
  }, [bridge, connection, toaster]);
  const save = async (change: Partial<CardSettings>): Promise<void> => {
    const n = ++serial.current;
    setSending((all) => [...all, { n, change }]);
    try {
      setSaved(await bridge.request("music.setSettings", { card: change }));
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not saved", text: failureText(err, "save") });
    } finally {
      setSending((all) => all.filter((s) => s.n !== n));
    }
  };
  const card = useMemo(() => (saved ? sending.reduce((now, { change }) => ({ ...now, ...change }), saved.card) : null), [saved, sending]);
  return { card, save };
}

export function DisplayPage({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const { card: settings, save } = useCardSettings(connection);
  const card = settings ?? MUSIC_SETTINGS_DEFAULTS.card;
  const themes = useThemeData(connection);
  const own = themes.own ?? NO_OWN_THEMES;

  const { state: layouts } = useLayouts(connection);
  // The layout this page is on: the one picked, else the one showing when it opened, so a scene change does not turn the page.
  const [chosen, setChosen] = useState<string | null>(null);
  const opened = useRef<string | null>(null);
  if (layouts) opened.current ??= layouts.showing;
  const layoutId = layouts ? openLayout(layouts, chosen ?? opened.current) : null;
  const { layout, set: setLayout, problem } = useOverlayLayout(connection, layoutId);
  const widget = layout?.widgets.find((w) => w.type === NOW_PLAYING_WIDGET) ?? null;

  const [showing, setShowing] = useState(false);
  const offline = connection !== "connected";
  const disabled = offline || settings === null;
  const noLayout = offline || layout === null;
  const [adding, setAdding] = useState(false);
  const name = layouts && layoutId !== null ? layoutName(layouts, layoutId) : "";
  // The layout is read and the widget is not in it: nothing here shows on stream yet.
  const missing = !noLayout && widget === null;

  const onLayout = async (asked: Promise<{ layout: NonNullable<typeof layout> }>): Promise<void> => {
    if (layoutId === null) return;
    try {
      setLayout(layoutId, (await asked).layout);
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not saved", text: failureText(err, "save") });
    }
  };
  const turn = (on: boolean): void => {
    if (layoutId === null || !widget) return;
    void onLayout(bridge.request("overlayLayout.place", { layout: layoutId, widgets: [{ id: widget.id, visible: on }] }));
  };
  const add = async (): Promise<void> => {
    if (layoutId === null) return;
    setAdding(true);
    try {
      await onLayout(bridge.request("overlayLayout.add", { layout: layoutId, widget: { type: NOW_PLAYING_WIDGET } }));
    } finally {
      setAdding(false);
    }
  };
  const moveTo = (corner: Corner): void => {
    if (layoutId === null || !widget || !layout) return;
    // A corner chosen here is where it belongs if the canvas changes size too.
    const place = { id: widget.id, ...cornerPlace(corner, widget, layout.canvas), anchor: corner };
    void onLayout(bridge.request("overlayLayout.place", { layout: layoutId, widgets: [place] }));
  };
  const showNow = async (): Promise<void> => {
    setShowing(true);
    try {
      const result = await bridge.request("music.showCard", {});
      if (result.ok) toaster.show({ kind: "done", title: result.message ?? "Showing the widget on your overlay" });
      else toaster.show({ kind: "problem", title: "The widget can't be shown now", ...(result.message ? { text: result.message } : {}) });
    } catch (err) {
      toaster.show({ kind: "problem", title: "The widget can't be shown now", text: failureText(err, "change") });
    } finally {
      setShowing(false);
    }
  };

  const choices = themes.settings ? themeChoices(themes.settings, card.theme, own) : [];
  const inUse = themes.settings ? themeInUse(themes.settings, card.theme, own) : null;
  const corner = widget && layout ? cornerOf(widget, layout.canvas) : null;
  const preview = themes.settings ? cardPreviewState(widget, layout?.canvas ?? CANVAS, card, themes.settings, own) : null;

  return (
    <div className="npd">
      <PageHeader
        crumbs={musicCrumbs(["Music", "#music"], ["Now-playing display"])}
        title="Now-playing display"
        lead="The small card on your stream that shows what's playing. It is a widget in your overlay layouts, so it shows in each scene whose layout has it."
        actions={
          <>
            {layouts && layouts.layouts.length > 1 ? (
              <select className="select npd-layout" aria-label="Layout" value={layoutId ?? ""} onChange={(event) => setChosen(event.currentTarget.value)}>
                {layouts.layouts.map((l) => (
                  <option key={l.id} value={l.id}>
                    In {l.name}
                  </option>
                ))}
              </select>
            ) : (
              name && (
                <span className="chip npd-layout-name">
                  <Icon name="layers" size="sm" /> In {name}
                </span>
              )
            )}
            <a className={buttonClass({})} href={layoutRoute({ layout: layoutId, widget: widget?.id ?? null })}>
              <Icon name="move" size="sm" /> Move or resize it in the overlay editor
            </a>
          </>
        }
      />
      {(problem ?? themes.problem) && <Banner tone="bad" title="ShowSteward could not read your overlay" text={problem ?? themes.problem ?? ""} asWritten />}
      <div className={missing ? "npd-split npd-missing" : "npd-split"}>
        <div className="col">
          <div className="row">
            <span className="label">Theme</span>
            <Segmented
              label="Theme"
              options={choices.map(({ label }) => ({ label: <>{label}</>, disabled }))}
              value={choices.findIndex((c) => c.id === inUse)}
              onChange={(i) => {
                const choice = choices[i];
                if (choice && themes.settings) void save({ theme: pickedTheme(choice.id, themes.settings) });
              }}
            />
            <span className="spacer" />
            <Button
              label="Show it now"
              icon="eye"
              size="sm"
              busy={showing}
              disabled={disabled || missing}
              title={missing ? "Add it to a layout first" : undefined}
              onClick={() => void showNow()}
            />
          </div>
          <NowPlayingStage
            state={preview}
            label={`Preview: ${NOW_PLAYING_SAMPLE.title}${card.artist ? ` by ${NOW_PLAYING_SAMPLE.artist}` : ""}${missing ? ". Not on stream" : ""}`}
          >
            <div className="ph npd-game">Your game</div>
            {missing && <span className="chip warn npd-off">Not on stream</span>}
          </NowPlayingStage>
          <p className="small dim">Preview only. The theme follows your overlay theme unless you choose a different one here.</p>
        </div>
        <div className="card npd-card">
          {missing && (
            <Banner
              tone="warn"
              className="npd-missing-line"
              title={`Not in your ${name} layout yet`}
              asWritten
              text="Nothing shows on stream until it's in a layout. Add it, then choose a corner here."
              actions={<Button label={`Add it to ${name}`} asWritten icon="plus" size="sm" variant="primary" busy={adding} onClick={() => void add()} />}
            />
          )}
          <SettingRow
            toggles
            title="Show the widget"
            text="Off hides it on stream without removing it from your layout."
            control={(names) => <Switch {...names} on={widget?.visible === true} disabled={noLayout || !widget} onChange={turn} />}
          />
          <SettingRow
            toggles
            title="Show artwork"
            text="Uses the album cover when the track has one."
            control={(names) => <Switch {...names} on={card.artwork} disabled={disabled} onChange={(artwork) => void save({ artwork })} />}
          />
          <SettingRow
            toggles
            title="Show artist"
            control={(names) => <Switch {...names} on={card.artist} disabled={disabled} onChange={(artist) => void save({ artist })} />}
          />
          <SettingRow
            className="npd-position"
            title="Position"
            text={missing ? "Once it's in the layout. Fine-tune it in the overlay editor." : "A quick choice of corner. Fine-tune it in the overlay editor."}
            control={
              <Segmented
                label="Position"
                options={CORNERS.map((c) => ({ label: CORNER_NAMES[c], disabled: noLayout || !widget }))}
                value={corner === null ? -1 : CORNERS.indexOf(corner)}
                onChange={(i) => moveTo(CORNERS[i]!)}
              />
            }
          />
          <When key={settings ? "read" : "reading"} card={card} disabled={disabled} save={save} />
          <RequestText key={`text-${settings ? "read" : "reading"}`} value={card.requestText} disabled={disabled} save={save} />
        </div>
      </div>
      <Banner
        tone="info"
        icon="monitor"
        title="Playing music in another app?"
        text="On Windows the widget can show that app's title and artist instead. ShowSteward doesn't control the other app. Its sound goes to your stream through the mixer, when that is on."
        actions={
          <a className={buttonClass({ size: "sm" })} href={SOURCES_ROUTE}>
            Set it up in Sources
          </a>
        }
      />
    </div>
  );
}

type Save = (change: Partial<CardSettings>) => Promise<void>;

function When({ card, disabled, save }: { card: CardSettings; disabled: boolean; save: Save }): ReactElement {
  const id = useId();
  const { box, wrong } = useTypedNumber({
    name: "When to show it",
    value: card.seconds,
    min: NOW_PLAYING_LIMITS.minSeconds,
    max: NOW_PLAYING_LIMITS.maxSeconds,
    whole: true,
    onCommit: (seconds) => void save({ seconds }),
  });
  return (
    <div className="setting npd-tall">
      <div className="grow" role="radiogroup" aria-labelledby={`${id}-t`}>
        <b id={`${id}-t`}>When to show it</b>
        <div className="col npd-when">
          <div className="check">
            <input
              type="radio"
              className="radio"
              id={`${id}-change`}
              name={id}
              checked={!card.always}
              disabled={disabled}
              onChange={() => void save({ always: false })}
            />
            <span>
              <label htmlFor={`${id}-change`}>When the track changes, for</label>{" "}
              <input className="input num npd-seconds" inputMode="numeric" aria-label="Seconds" disabled={disabled} {...box} /> seconds
            </span>
          </div>
          <label className="check">
            <input type="radio" className="radio" name={id} checked={card.always} disabled={disabled} onChange={() => void save({ always: true })} />
            <span>Always</span>
          </label>
          {wrong && (
            <span className="ovs-wrong small" role="alert">
              {wrong}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function RequestText({ value, disabled, save }: { value: string; disabled: boolean; save: Save }): ReactElement {
  const id = useId();
  const [draft, setDraft] = useState(value);
  const was = useRef(value);
  useEffect(() => {
    // Changed in another window: the box follows, unless something is being typed in it.
    const before = was.current;
    was.current = value;
    setDraft((shown) => (shown === before ? value : shown));
  }, [value]);
  const commit = (): void => {
    if (draft !== value) void save({ requestText: draft });
  };
  useCommitOnLeave(commit);
  const words = requestWords(draft, NOW_PLAYING_SAMPLE.requestedBy);
  return (
    <div className="setting npd-tall">
      <div className="grow">
        <div className="field">
          <label htmlFor={`${id}-i`}>Text for a requested track</label>
          <input
            id={`${id}-i`}
            className="input"
            value={draft}
            maxLength={NOW_PLAYING_LIMITS.requestText}
            aria-describedby={`${id}-h`}
            disabled={disabled}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === "Enter") commit();
            }}
          />
          <span className="help" id={`${id}-h`}>
            {"Shown under the artist when a viewer's reward or command picked the track. "}
            {words ? `Preview: "${words}". ` : ""}Leave it empty to show nothing.
          </span>
        </div>
      </div>
    </div>
  );
}
