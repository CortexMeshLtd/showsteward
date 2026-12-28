/**
 * S-O03 Widget settings (Studio, Look): one widget's settings at a time, with a live preview in the
 * overlay theme beside them. #widgets opens on chat (or the first widget); #widgets/<id> on one, in
 * the layout showing now if that has it, else the first that has; #widgets/<layout>/<id> on one
 * layout's. Each layout keeps its own settings (decision record 47): the list at the top changes the
 * layout, and "Copy to other layouts…" (S-O21) puts these settings into others.
 *
 * Each change saves at once (`overlayWidgets.setProps`, only what changed); the Core puts it into
 * the widget's settings in that layout and checks them with the overlay page's own rules, so a value the page would refuse is refused here,
 * in plain words. A countdown can be started and stopped (`overlayWidgets.setCountdown`), and
 * "When it reaches zero" lists the rules that start from it, with "Make a rule for it". The Alerts
 * element has a page of its own (alerts-widget.tsx): how long alerts show and where they enter from.
 *
 * The list follows `settings.changed` for "overlay-layout" (a widget moved or added elsewhere) and
 * "overlay-theme" (the preview's look), and "rules" for the countdown's rules. Chat's preview shows
 * the dashboard's real chat (`chat.log`), with what the settings would leave out.
 */
import { type ReactElement, type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  type AlertSetId,
  assetPath,
  CHAT_HIGHLIGHT_DEFAULTS,
  CHAT_HIGHLIGHT_LIMITS,
  type ChatHighlightMessage,
  type ChatPanelEntry,
  COUNTDOWN_MAX_SECONDS,
  type CounterView,
  END_CREDITS_WIDGET,
  GIVEAWAY_CARD_WIDGET,
  HEIST_CARD_WIDGET,
  isLookType,
  LEADERBOARD_WIDGET,
  NEXT_STREAM_WIDGET,
  NOW_PLAYING_WIDGET,
  overlayThemeSettingsSchema,
  type OverlayWidgetsList,
  type OwnTheme,
  parseChatHighlightSettings,
  type PlayerTheme,
  type PlayerWidget,
  resolveOverlayTheme,
  type RuleView,
  SOUNDS_WIDGET,
  type TwitchGoalsState,
  WHEEL_WIDGET,
} from "@showsteward/protocol";
import { CHAT_DEFAULTS, parseChatProps, parseCountdownProps, parseImageProps, parseTextLabelProps } from "@showsteward/player";
import { Banner, Button, buttonClass, Chip, EmptyState, Icon, PageHeader, SettingRow, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { AssetPicker } from "../assets/asset-picker.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { useCountersData } from "../counters/counters-data.js";
import { ruleRoute } from "../rules/rule-routes.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { useDelayedSave } from "../shell/delayed-save.js";
import { useGuidance } from "../shell/guidance.js";
import { nameCounters } from "./layout-format.js";
import { CopyDialog } from "./layout-dialogs.js";
import { layoutName, layoutOptions, layoutRoute, layoutWith, sharedGoalWords, showingNow, widgetLayoutNote } from "./layouts-format.js";
import { useGameLayouts } from "./game-layouts-data.js";
import { groupOfLayout, useGroupLayouts, useLayoutContents } from "./overlay-frame.js";
import { CharityGoalHidden, CharityGoalSettings } from "./charity-goal-settings.js";
import { OwnGoalHidden, OwnGoalSettings } from "./own-goal-settings.js";
import { goalFollows, GoalFollowsCard, TwitchGoalHidden, TwitchGoalSettings, useTwitchGoals } from "./twitch-goal-settings.js";
import { useThemeData } from "./own-themes-data.js";
import { themeNameOf } from "./own-themes-format.js";
import { type Box, type PreviewLine, SAMPLE_LINES, SampleAlert, SampleChat, SampleTag, SampleWidget, Themed, ThemeStage } from "./overlay-preview.js";
import {
  botName,
  chatPreview,
  chosenWidget,
  leftOutWords,
  minutesToSeconds,
  type SentPatch,
  shownAgo,
  spotWords,
  themeInfo,
  timeLeftWords,
  widgetHeading,
  widgetNames,
  widgetRoute,
  widgetRouteOf,
  withPatches,
} from "./overlays-format.js";
import { isStreamWidget } from "./stream-widgets-format.js";
import { EmoteWallOff, EmoteWallSwitch, StreamWidgetPreview, StreamWidgetSettings } from "./stream-widgets-view.js";
import { isLiveWidget } from "./live-widgets-format.js";
import { LiveWidgetPreview, LiveWidgetSettings, TestInObs } from "./live-widgets-view.js";
import { NextStreamWidgetPage } from "./next-stream-widget.js";
import { EndCreditsWidgetPage } from "./end-credits-widget.js";
import { NowPlayingWidgetPage } from "./now-playing-widget.js";
import { HeistCardWidgetPage, LeaderboardWidgetPage } from "./points-widgets.js";
import { SoundsWidgetPage } from "./sounds-widget.js";
import { GiveawayCardWidgetPage } from "./giveaway-widget.js";
import { whereWords } from "./sounds-widget-format.js";
import { AlertsWidgetPage } from "./alerts-widget.js";
import { isAlertsStage } from "./alerts-widget-format.js";
import { LookSuggestionNotices } from "../widget-looks/look-suggestion-notice.js";
import { suggestionRoute } from "../widget-looks/suggestion-format.js";
import { HtmlOff } from "./how-it-looks.js";
import { LookStage } from "./look-preview.js";
import { useLookTest, useUnusedByLook, type LookWidget } from "./widget-looks.js";
import { htmlDrawn, htmlOf, type WidgetHtml } from "./widget-html.js";
import { LOOK_KIND_SCREENS } from "./look-kind-screens.js";
import { lookParts, OwnHtmlChip } from "./look-parts.js";
import { AlignRow, ChoiceRow, Help, helpOrWrong, LookUses, MOVE_SAVE_DELAY_MS, SliderRow, TextRow, useHelp, useTypedNumber, type Save } from "./widget-rows.js";

const COUNTDOWN_EVENT = "overlay.countdown.finished";

/** Widgets whose whole page is a file of its own. */
const OWN_PAGES: ReadonlySet<string> = new Set([
  NOW_PLAYING_WIDGET,
  NEXT_STREAM_WIDGET,
  END_CREDITS_WIDGET,
  WHEEL_WIDGET,
  HEIST_CARD_WIDGET,
  LEADERBOARD_WIDGET,
  SOUNDS_WIDGET,
  GIVEAWAY_CARD_WIDGET,
]);

type Props = Record<string, unknown>;
const NO_OWN_THEMES: readonly OwnTheme[] = [];

export function WidgetsView({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  // A theme of their own draws the preview its own way (decision 37).
  const ownThemes = useThemeData(connection).own ?? NO_OWN_THEMES;
  const toaster = useToaster();
  const wanted = useMemo(() => widgetRouteOf(hash), [hash]);
  // Decision 90: a widget's settings opened from the layout editor: its demo in OBS plays on.
  useTopic("layoutDemo.state");
  // The layout this page is on: the one the route names, else found once and then kept, so a scene
  // change does not turn the page to another layout while it is being set up.
  const [found, setFound] = useState<{ hash: string; layout: string } | null>(null);
  // Decision 77: its group's layouts, which needn't be the ones on stream.
  const { state: all } = useGameLayouts();
  const linked = groupOfLayout(all, wanted.layout);
  const group = linked === undefined && found?.hash === hash ? groupOfLayout(all, found.layout) : linked;
  const { state } = useGroupLayouts(connection, group, all);
  const many = state !== null && state.layouts.length > 1;
  const contents = useLayoutContents(connection, state, many);
  const known = (id: string | null | undefined): id is string => !!id && state?.layouts.some((l) => l.id === id) === true;
  let layout: string | null = known(wanted.layout) ? wanted.layout : found?.hash === hash && known(found.layout) ? found.layout : null;
  if (state && layout === null && (!many || wanted.id === null || contents)) {
    layout = (contents && wanted.id !== null && layoutWith(state, contents, (all) => all.some((w) => w.id === wanted.id))) || state.showing;
    setFound({ hash, layout });
  }

  /** What each layout's widgets were last read as. */
  const [lists, setLists] = useState<ReadonlyMap<string, OverlayWidgetsList>>(new Map());
  const changeList = useCallback(
    (of: string, next: (now: OverlayWidgetsList) => OverlayWidgetsList): void =>
      setLists((all) => {
        const now = all.get(of);
        return now ? new Map(all).set(of, next(now)) : all;
      }),
    [],
  );
  const read = layout === null ? null : (lists.get(layout) ?? null);
  /** Changes on their way to the Core, oldest first: shown on top of what it last said. */
  const [sending, setSending] = useState<readonly (SentPatch & { layout: string })[]>([]);
  const sent = useRef(0);
  /** The newest change each widget of each layout has had an answer to. */
  const answered = useRef(new Map<string, number>());
  const [failed, setFailed] = useState<{ layout: string; text: string } | null>(null);
  const problem = failed !== null && failed.layout === layout ? failed.text : null;
  const list = useMemo(
    () =>
      read && {
        ...read,
        widgets: withPatches(
          read.widgets,
          sending.filter((s) => s.layout === layout),
        ),
      },
    [read, sending, layout],
  );
  const counters = useCountersData(bridge, connection).list?.counters ?? null;
  const offline = connection !== "connected";
  const [copying, setCopying] = useState(false);

  const asked = useRef(0);
  const newest = useRef(new Map<string, number>());
  const load = useCallback(async (): Promise<void> => {
    if (layout === null) return;
    const n = ++asked.current;
    try {
      const now = await bridge.request("overlayWidgets.list", { layout });
      // An older reading that comes late never replaces a newer one's.
      if (n > (newest.current.get(layout) ?? 0)) {
        newest.current.set(layout, n);
        setLists((all) => new Map(all).set(layout, now));
      }
      setFailed(null);
    } catch (err) {
      setFailed({ layout, text: failureText(err, "change") });
    }
  }, [bridge, layout]);

  useEffect(() => {
    if (connection === "connected") void load();
  }, [connection, load]);

  useEffect(
    () =>
      bridge.subscribe("settings.changed", ({ area, value }) => {
        if (area === "overlay-layout") void load();
        if (area === "overlay-theme") {
          const parsed = overlayThemeSettingsSchema.safeParse(value);
          if (parsed.success) setLists((all) => new Map([...all].map(([id, now]) => [id, { ...now, theme: parsed.data }])));
        }
      }),
    [bridge, load],
  );

  const named = useMemo(() => nameCounters(list?.widgets ?? [], counters), [list, counters]);
  const widget = list ? chosenWidget(list.widgets, wanted.id) : null;
  const names = useMemo(() => widgetNames(named), [named]);
  /** The same with a counter's own name, for the words about it. */
  const shown = named.find((w) => w.id === widget?.id) ?? null;
  // S-O16 (decision records 38 and 51): a goal bar may follow the goal set on Twitch, or a charity campaign.
  const follows = widget?.type === "goal" ? goalFollows(widget.props) : "own";
  const followsTwitch = follows === "twitch";
  const goals = useTwitchGoals(followsTwitch);
  // Decision 76: the HTML it has in the theme in use, and the picture of it beside its settings.
  const looks = useTopic("widgetLooks.state");
  const html = looks && widget && isLookWidget(widget) ? htmlOf(widget, looks) : null;
  const unusedByLook = useUnusedByLook(widget?.type, html);
  const lookTest = useLookTest(widget);

  const save: Save = async (patch) => {
    if (!widget || layout === null) return false;
    const { id } = widget;
    const n = ++sent.current;
    setSending((all) => [...all, { n, layout, id, patch }]);
    const props = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    const remove = Object.keys(patch).filter((key) => patch[key] === undefined);
    try {
      const saved = await bridge.request("overlayWidgets.setProps", { layout, id, props, merge: true, ...(remove.length ? { remove } : {}) });
      // An answer to an older change never replaces a newer one's.
      const key = `${layout}/${id}`;
      if (n > (answered.current.get(key) ?? 0)) {
        answered.current.set(key, n);
        changeList(layout, (l) => ({ ...l, widgets: l.widgets.map((x) => (x.id === saved.id ? saved : x)) }));
      }
      return true;
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not saved", text: failureText(err, "save") });
      return false;
    } finally {
      setSending((all) => all.filter((s) => s.n !== n));
    }
  };

  const setCountdown = async (seconds: number | null): Promise<void> => {
    if (!widget || layout === null || !state) return;
    const { id } = widget;
    try {
      const saved = await bridge.request("overlayWidgets.setCountdown", { layout, id, seconds });
      changeList(layout, (l) => ({ ...l, widgets: l.widgets.map((x) => (x.id === saved.id ? saved : x)) }));
      // A countdown that is in several layouts runs in all of them.
      const on = showingNow(state);
      const live = on !== null && (on === layout || contents?.get(on)?.some((w) => w.id === id) === true);
      const text = live ? "It is live in OBS." : on === null ? undefined : `${layoutName(state, layout)} isn't showing at the moment.`;
      toaster.show({ kind: "done", title: seconds === null ? "Countdown stopped" : "Countdown started", ...(text ? { text } : {}) });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Nothing changed", text: failureText(err, "change") });
    }
  };

  const theme = useMemo(() => (read ? resolveOverlayTheme(read.theme, ownThemes) : null), [read, ownThemes]);
  const themeName = list && theme ? (themeNameOf(list.theme.theme, ownThemes) ?? themeInfo(theme.look).name) : "";
  const heading = widget ? widgetHeading(widget) : { title: "Widgets", text: "Settings for each widget in your overlay layouts, with a live preview." };
  const move = layoutRoute({ layout, widget: widget?.id ?? null });
  const disabled = offline || list === null;
  /** A layout's widget is its own page: what was typed for one is never saved to another. */
  const page = `${layout}/${widget?.id}`;
  const options = many && layout !== null ? layoutOptions(state, layout, shown, contents) : null;
  const layoutNote =
    many && layout !== null && shown && contents ? (
      <Banner tone="info" icon="layers" {...widgetLayoutNote(state, layout, shown, names.get(shown.id) ?? "", contents)} asWritten />
    ) : null;

  /** S-O77: "How it looks", and for the kinds with a page of their own the preview while the theme has HTML for them. */
  const own =
    html && widget && layout !== null && isLookWidget(widget)
      ? lookParts({
          ...{ layout, widget, html, test: lookTest, themeName, disabled },
          note: isLiveWidget(widget.type) ? (
            <>
              <TestInObs type={widget.type} />
              {layoutNote}
            </>
          ) : (
            layoutNote
          ),
        })
      : null;

  return (
    <LookUses.Provider value={unusedByLook}>
      <div className="ovs-page">
        <PageHeader
          title={<>{heading.title}</>}
          lead={
            // S-O29: "Where a sound's video shows while it plays. In Gameplay, bottom right."
            widget?.type === SOUNDS_WIDGET && state && layout !== null && list ? (
              <>{`${heading.text} ${whereWords(layoutName(state, layout), widget, list.canvas)}`}</>
            ) : (
              heading.text
            )
          }
          headingId="widgets-title"
          crumbs={widget ? studioCrumbs("widgets", { label: names.get(widget.id) ?? heading.title, asWritten: true }) : undefined}
          actions={
            <>
              {widget?.type === "emote-wall" && <EmoteWallSwitch props={widget.props} disabled={disabled} save={save} />}
              {options && (
                <select
                  className="select ovs-layout"
                  aria-label="Layout"
                  value={layout ?? ""}
                  onChange={(event) => {
                    const to = options.find((o) => o.layout === event.currentTarget.value);
                    if (to) location.hash = widgetRoute(to.widget, to.layout);
                  }}
                >
                  {options.map((o) => (
                    <option key={o.layout} value={o.layout} disabled={shown !== null && o.widget === null}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}
              {list && list.widgets.length > 0 && (
                <select
                  className="select ovs-which"
                  aria-label="Widget"
                  value={widget?.id ?? ""}
                  onChange={(event) => {
                    location.hash = widgetRoute(event.currentTarget.value, layout ?? undefined);
                  }}
                >
                  {list.widgets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {names.get(w.id)}
                    </option>
                  ))}
                </select>
              )}
              {many && widget && <Button label="Copy to other layouts…" icon="copy" disabled={disabled} onClick={() => setCopying(true)} />}
              <a className={buttonClass({})} href={move}>
                <Icon name="move" /> Move it
              </a>
            </>
          }
        />
        {copying && state && layout !== null && shown && (
          <CopyDialog key={page} connection={connection} state={state} from={layout} widget={shown} onClose={() => setCopying(false)} />
        )}
        {problem && <Banner tone="bad" title="ShowSteward could not read your overlay" text={problem} asWritten />}
        {widget?.type === "chat-highlight" && <HighlightNow disabled={offline} />}
        {list && !widget && <EmptyState icon="layers" title="No widgets in this layout yet" text="Add them in Overlay layouts, then set them up here." />}
        {widget?.type === "emote-wall" && <EmoteWallOff props={widget.props} />}
        {widget && isLookWidget(widget) && <LookSuggestionNotices type={widget.type} onLook={(s) => void (location.hash = suggestionRoute(s.id))} />}
        {html?.instead && <HtmlOff key={html.look?.id} look={html.look} />}
        {list && widget && widget.type === "goal" && <GoalFollowsCard props={widget.props} disabled={disabled} save={save} />}
        {list && widget && theme && isStreamWidget(widget.type) && (
          // S-O12, S-O14 and S-O15: their settings in cards, and the real player as the preview.
          <div className="ovs-split" key={page}>
            <div className="col wl-settings">
              <StreamWidgetSettings widget={widget} disabled={disabled} save={save} />
              {own?.card}
            </div>
            {own?.preview ?? <StreamWidgetPreview widget={widget} theme={theme} themeName={themeName} widgets={list.widgets} note={layoutNote} />}
          </div>
        )}
        {list && widget && theme && isLiveWidget(widget.type) && (
          // S-O17 and S-O18 (decision record 40): shown on stream only while one runs on Twitch.
          <div className="ovs-split" key={page}>
            <div className="col wl-settings">
              <LiveWidgetSettings widget={widget} disabled={disabled} save={save} />
              {own?.card}
            </div>
            {own?.preview ?? <LiveWidgetPreview widget={widget} theme={theme} themeName={themeName} note={layoutNote} />}
          </div>
        )}
        {list && widget && widget.type === NOW_PLAYING_WIDGET && (
          // O-04: what it says and when is S-M11's, so it is set in one place.
          <NowPlayingWidgetPage
            key={page}
            connection={connection}
            widget={widget}
            settings={list.theme}
            own={ownThemes}
            canvas={list.canvas}
            look={own}
            note={layoutNote}
            disabled={disabled}
            save={save}
          />
        )}
        {list && widget && theme && widget.type === NEXT_STREAM_WIDGET && (
          <NextStreamWidgetPage key={page} widget={widget} theme={theme} themeName={themeName} look={own} note={layoutNote} disabled={disabled} save={save} />
        )}
        {list && widget && theme && widget.type === END_CREDITS_WIDGET && (
          // O-26, S-O24 (decision record 58).
          <EndCreditsWidgetPage key={page} widget={widget} theme={theme} themeName={themeName} look={own} note={layoutNote} disabled={disabled} save={save} />
        )}
        {list && widget && theme && widget.type === HEIST_CARD_WIDGET && (
          // O-28, S-O25 (decision record 60).
          <HeistCardWidgetPage key={page} widget={widget} theme={theme} themeName={themeName} look={own} note={layoutNote} disabled={disabled} save={save} />
        )}
        {list && widget && theme && widget.type === LEADERBOARD_WIDGET && (
          // O-29, S-O26 (decision record 60).
          <LeaderboardWidgetPage key={page} widget={widget} theme={theme} themeName={themeName} look={own} note={layoutNote} disabled={disabled} save={save} />
        )}
        {list && widget && theme && widget.type === SOUNDS_WIDGET && (
          // O-31, S-O29 (decision record 66).
          <SoundsWidgetPage key={page} widget={widget} theme={theme} themeName={themeName} note={layoutNote} disabled={disabled} save={save} />
        )}
        {list && widget && theme && widget.type === GIVEAWAY_CARD_WIDGET && (
          // O-32, S-O30 (decision 68).
          <GiveawayCardWidgetPage key={page} widget={widget} theme={theme} themeName={themeName} look={own} note={layoutNote} disabled={disabled} save={save} />
        )}
        {list && widget && theme && isAlertsStage(widget) && (
          // S-O03: how long alerts show and where they enter from, in this layout.
          <AlertsWidgetPage
            key={page}
            widget={widget}
            theme={theme}
            themeName={themeName}
            canvas={list.canvas}
            note={layoutNote}
            disabled={disabled}
            save={save}
          />
        )}
        {list && widget && widget.type === WHEEL_WIDGET && (
          // O-25 (decision record 58): nothing to set here; the wheels and their choices are S-44's.
          <EmptyState
            icon="repeat"
            title="Your wheels are set up on the Wheels page"
            text="Their choices, who can spin them and what happens when one lands are all there. This widget only shows the wheel while it spins."
            action={
              <a className={buttonClass({})} href="#wheels">
                <Icon name="repeat" /> Open Wheels
              </a>
            }
          />
        )}
        {list && widget && theme && !OWN_PAGES.has(widget.type) && !isAlertsStage(widget) && !isStreamWidget(widget.type) && !isLiveWidget(widget.type) && (
          <div className="ovs-split">
            <div className="col wl-settings">
              {followsTwitch ? (
                <div className="col" key={`${page}-twitch`}>
                  <TwitchGoalSettings props={widget.props} goals={goals} disabled={disabled} save={save} />
                </div>
              ) : follows === "charity" ? (
                <div className="col" key={`${page}-charity`}>
                  <CharityGoalSettings props={widget.props} connection={connection} disabled={disabled} save={save} />
                </div>
              ) : (
                <div className="card ovs-settings" key={page}>
                  <WidgetSettings
                    widget={widget}
                    move={move}
                    all={list.widgets}
                    canvas={list.canvas}
                    shared={state && layout !== null && contents && widget.type === "goal" ? sharedGoalWords(state, layout, widget, contents) : ""}
                    counters={counters}
                    disabled={disabled}
                    save={save}
                    now={list.now}
                    onCountdown={(s) => void setCountdown(s)}
                  />
                </div>
              )}
              {own?.card}
            </div>
            {(widget.type === "chat-highlight" && own?.preview) || (
              <LivePreview
                widget={widget}
                theme={theme}
                alertSet={ownThemes.find((t) => t.id === read?.theme.theme)?.alertSet}
                layout={layout ?? ""}
                html={html}
                lookTest={lookTest}
                themeName={themeName}
                goals={goals}
                counters={counters}
                connection={connection}
                note={layoutNote}
              />
            )}
          </div>
        )}
      </div>
    </LookUses.Provider>
  );
}

const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);
const isLookWidget = (widget: PlayerWidget): widget is LookWidget => isLookType(widget.type);

// ---------------------------------------------------------------- each widget's settings

function WidgetSettings({
  widget,
  move,
  all,
  canvas,
  shared,
  counters,
  disabled,
  save,
  now,
  onCountdown,
}: {
  widget: PlayerWidget;
  /** The layout editor, on this widget. */
  move: string;
  all: readonly PlayerWidget[];
  canvas: OverlayWidgetsList["canvas"];
  /** Which other layouts' goal bars have this one's number; empty when none has. */
  shared: string;
  /** For a goal bar that follows a counter; null while they load. */
  counters: readonly CounterView[] | null;
  disabled: boolean;
  save: Save;
  now: number;
  onCountdown: (seconds: number | null) => void;
}): ReactElement {
  const p = widget.props;
  switch (widget.type) {
    case "chat":
      return <ChatSettings props={p} disabled={disabled} save={save} />;
    case "animation-stage":
      return (
        <>
          <SettingRow
            toggles
            title="Name tag"
            text="Who it is for, in a tag under the animation, in your theme"
            control={(names) => <Switch {...names} on={p.nameTag !== false} disabled={disabled} onChange={(on) => void save({ nameTag: on })} />}
          />
          <p className="small muted ovs-note">
            How long the gap between alerts is, and what happens when many arrive, is on the <a href="#queues">Queues</a> page. Each alert's animation is chosen
            on the <a href="#alerts">Alerts</a> page.
          </p>
        </>
      );
    case "countdown":
      return <CountdownSettings widget={widget} disabled={disabled} save={save} now={now} onCountdown={onCountdown} />;
    case "goal":
      // S-O16 "Its own target".
      return <OwnGoalSettings props={p} counters={counters} shared={shared} disabled={disabled} save={save} />;
    case "image":
      return <ImageSettings props={p} disabled={disabled} save={save} />;
    case "chat-highlight":
      return <ChatHighlightSettings widget={widget} move={move} all={all} canvas={canvas} disabled={disabled} save={save} />;
    case "latest-follower":
    case "latest-donation": {
      const fallback = widget.type === "latest-follower" ? "Latest follower" : "Latest donation";
      return (
        <>
          <TextRow
            title="Label"
            help="The small line above the name"
            naming
            value={str(p.label, fallback)}
            max={60}
            disabled={disabled}
            onCommit={(label) => void save({ label })}
          />
          <AlignRow value={str(p.align, "left")} disabled={disabled} save={save} />
        </>
      );
    }
    case "text-label": {
      const parsed = parseTextLabelProps(p);
      const t = parsed.ok ? parsed.value : { text: str(p.text), size: 48, color: "#ffffff", align: "left", card: false, label: "" };
      return (
        <>
          <SettingRow
            toggles
            title="On a card"
            text={<Help uses="card">Draws it on your theme's card, with a small label above</Help>}
            // The card's usual size is smaller; a size the streamer chose stays.
            control={(names) => (
              <Switch
                {...names}
                on={t.card}
                disabled={disabled}
                onChange={(card) => void save({ card, ...(t.size === (card ? 48 : 35) ? { size: card ? 35 : 48 } : {}) })}
              />
            )}
          />
          {t.card && (
            <TextRow
              title="Label"
              naming
              help="The small line above, such as Tonight"
              value={t.label}
              max={60}
              disabled={disabled}
              onCommit={(label) => void save({ label })}
            />
          )}
          <TextRow title="Text" help="What it says" value={t.text} max={1000} multiline disabled={disabled} onCommit={(text) => void save({ text })} />
          <SliderRow
            title="Text size"
            uses="size"
            help="Measured on a 1080p canvas"
            value={Math.round(t.size)}
            min={12}
            max={200}
            disabled={disabled}
            onCommit={(size) => void save({ size })}
          />
          {!t.card && <ColourRow value={t.color} disabled={disabled} onChange={(color) => void save({ color })} />}
          <AlignRow value={t.align} disabled={disabled} save={save} help="Where the words sit" />
        </>
      );
    }
    case "counter": {
      // S-28 (the counter's own page) places and sizes its card, and keeps its box to fit: not set here too.
      const counter = str(p.counter);
      return (
        <SettingRow
          title="Size and place"
          text="Set on the counter's own page, with its name, number and where it shows."
          control={
            counter && (
              <a className={buttonClass({ size: "sm" })} href={`#counters/${encodeURIComponent(counter)}`}>
                Open the counter
              </a>
            )
          }
        />
      );
    }
    default:
      return <p className="muted ovs-note">This widget has no settings of its own.</p>;
  }
}

// ---------------------------------------------------------------- S-O13 chat highlight

/** S-O13's banner: the message on stream now, with Hide it, or how to show one. */
function HighlightNow({ disabled }: { disabled: boolean }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const state = useTopic("chatHighlight.state");
  const current = state?.current ?? null;
  if (!current)
    return (
      <Banner
        tone="neutral"
        icon="info"
        className="ovs-hl-now"
        title="Nothing on stream"
        text={`Open a message's menu in the dashboard chat and choose "Show on stream".`}
      />
    );
  const who = current.entry.user?.displayName || current.entry.user?.login || "Someone";
  return (
    <Banner
      tone="info"
      icon="chat"
      className="ovs-hl-now"
      title={`On stream now: ${who}'s message${current.test ? " (test)" : ""}`}
      asWritten
      text={`"${current.entry.text}" · ${shownAgo(current.shownAt, Date.now())}`}
      actions={
        <Button
          size="sm"
          icon="eyeoff"
          label="Hide it"
          disabled={disabled}
          onClick={() =>
            void bridge
              .request("chatHighlight.hide", {})
              .then(() => toaster.show({ kind: "done", title: "Chat highlight hidden" }))
              .catch(() => toaster.show({ kind: "problem", title: "Not hidden", text: "ShowSteward's background service did not answer. Try again." }))
          }
        />
      }
    />
  );
}

/** "Hide by itself": after N seconds, with its switch. The number is kept while it is off. */
function HideByItselfRow({ on, seconds, disabled, save }: { on: boolean; seconds: number; disabled: boolean; save: Save }): ReactElement {
  const { minHideSeconds: min, maxHideSeconds: max } = CHAT_HIGHLIGHT_LIMITS;
  const { box, wrong } = useTypedNumber({
    name: "Hide by itself",
    value: seconds,
    min,
    max,
    whole: true,
    waits: on,
    onCommit: (autoHideSeconds) => void save({ autoHideSeconds }),
  });
  return (
    <SettingRow
      title="Hide by itself"
      text={helpOrWrong(on ? `On: it leaves ${seconds} seconds after it shows` : "Off: it stays until you hide it or show another", on ? wrong : null)}
      control={(names) => (
        <>
          <span className="small muted" aria-hidden="true">
            after
          </span>
          <input
            className="input num-in ovs-num"
            inputMode="numeric"
            aria-label={`Seconds before it hides, ${min} to ${max}`}
            disabled={disabled || !on}
            {...box}
          />
          <span className="small muted" aria-hidden="true">
            seconds
          </span>
          <Switch {...names} on={on} disabled={disabled} onChange={(autoHide) => void save({ autoHide })} />
        </>
      )}
    />
  );
}

/** S-O13: the chat highlight card's own settings. Changes apply at once, also to a card on stream now. */
function ChatHighlightSettings({
  widget,
  move,
  all,
  canvas,
  disabled,
  save,
}: {
  widget: PlayerWidget;
  move: string;
  all: readonly PlayerWidget[];
  canvas: OverlayWidgetsList["canvas"];
  disabled: boolean;
  save: Save;
}): ReactElement {
  const parsed = parseChatHighlightSettings(widget.props);
  const h = parsed.ok ? parsed.value : CHAT_HIGHLIGHT_DEFAULTS;
  const pct = (n: number, of: number): string => `${Math.max(0, Math.min(100, (n / of) * 100))}%`;
  const boxes = all.filter((w) => w.visible && w.type !== "animation-stage");
  return (
    <>
      <SettingRow
        title="Its spot"
        text={spotWords(widget, all, canvas)}
        control={
          <a href={move} className="stage game ovs-spot" title="Open the layout editor" aria-label="Open the layout editor to move it">
            {boxes.map((w) => (
              <span
                key={w.id}
                className={w.id === widget.id ? "ovs-spot-box is-this" : "ovs-spot-box"}
                style={{ left: pct(w.x, canvas.width), top: pct(w.y, canvas.height), width: pct(w.width, canvas.width), height: pct(w.height, canvas.height) }}
              />
            ))}
          </a>
        }
      />
      <HideByItselfRow on={h.autoHide} seconds={h.autoHideSeconds} disabled={disabled} save={save} />
      <SettingRow
        toggles
        title="Show badges"
        text={useHelp("Moderator, VIP and subscriber badges", "badges")}
        control={(names) => <Switch {...names} on={h.showBadges} disabled={disabled} onChange={(on) => void save({ showBadges: on })} />}
      />
      <SettingRow
        toggles
        title="Show emotes"
        text={useHelp("Twitch emotes as pictures. Off shows their names", "emotes")}
        control={(names) => <Switch {...names} on={h.showEmotes} disabled={disabled} onChange={(on) => void save({ showEmotes: on })} />}
      />
      <ChoiceRow
        title="Name colour"
        help={useHelp("The theme's accent or the viewer's own Twitch colour", "colours")}
        value={h.nameColours}
        choices={[
          { value: "theme", label: "Theme" },
          { value: "viewer", label: "Viewer's own" },
        ]}
        disabled={disabled}
        onChange={(nameColours) => void save({ nameColours })}
      />
      <SliderRow
        title="Text size"
        uses="size"
        help="Long messages get smaller to fit"
        value={h.fontSize}
        min={CHAT_HIGHLIGHT_LIMITS.minFontSize}
        max={CHAT_HIGHLIGHT_LIMITS.maxFontSize}
        disabled={disabled}
        onCommit={(fontSize) => void save({ fontSize })}
      />
      <SettingRow
        title="Hide it from a deck or key"
        text="“Hide chat highlight” is an action for deck buttons, hotkeys and rules"
        control={
          <a className="btn ghost sm" href="#hotkeys">
            Hotkeys
          </a>
        }
      />
    </>
  );
}

/** The sample S-O13's preview shows when nothing is on stream, and its long one. */
const HIGHLIGHT_SAMPLES = {
  short: { name: "Rookwood", badges: ["vip", "subscriber"], colour: "#d2b3ff", text: "that creeper had a plan and honestly so did I" },
  long: {
    name: "DeeDeeBricks",
    badges: ["subscriber"],
    colour: "#ffb38a",
    text: "okay hear me out: if we build the nether portal next to the workshop we can run a rail line straight through, put the smelters on the way, and never walk past that creeper farm again. also I named the cat Biscuit and I will not be taking questions",
  },
} as const;

/** A widget's box in its layout, on a stage of 1920 x 1080: one of a bigger or a taller layout is moved in. */
function boxOf({ x, y, width, height }: PlayerWidget): Box {
  const [w, h] = [Math.min(width, 1920), Math.min(height, 1080)];
  const within = (at: number, room: number): number => Math.max(0, Math.min(at, room));
  return [within(x, 1920 - w), within(y, 1080 - h), w, h];
}

/** O-11's card in S-O13's preview: the message on stream now, or a dimmed sample. */
function HighlightPreview({ props, box, long }: { props: Props; box: Box; long: boolean }): ReactElement {
  const state = useTopic("chatHighlight.state");
  const parsed = parseChatHighlightSettings(props);
  const h = parsed.ok ? parsed.value : CHAT_HIGHLIGHT_DEFAULTS;
  const entry = long ? null : (state?.current?.entry ?? null);
  const roles = entry?.user?.roles ?? [];
  const sample = long ? HIGHLIGHT_SAMPLES.long : HIGHLIGHT_SAMPLES.short;
  const name = entry ? entry.user?.displayName || entry.user?.login || "" : sample.name;
  const text = entry ? entry.text : sample.text;
  const badges = entry ? (["moderator", "vip", "subscriber"] as const).filter((r) => roles.includes(r)) : [...sample.badges];
  const color = entry ? entry.display?.color : sample.colour;
  const message: ChatHighlightMessage = {
    ...{ id: "shown", userId: name, name, badges, action: false, fragments: [{ text }] },
    ...(color ? { color } : {}),
  };
  return <SampleWidget kind="chat-highlight" props={{ ...h, message }} box={box} className={!entry && !long ? "is-sample" : undefined} />;
}

function ColourRow({ value, disabled, onChange }: { value: string; disabled: boolean; onChange: (colour: string) => void }): ReactElement {
  // The colour while the picker moves; saved a moment after it stops.
  const [moving, setMoving] = useState<string | null>(null);
  const saver = useDelayedSave<"value", string>(MOVE_SAVE_DELAY_MS, (_key, colour) => {
    setMoving(null);
    if (colour !== value) onChange(colour);
  });
  const hex = moving ?? (/^#[0-9a-f]{6}$/i.test(value) ? value : "#ffffff");
  return (
    <SettingRow
      title="Colour"
      text={useHelp("The text's colour", "colour")}
      control={(names) => (
        <input
          type="color"
          className="ovs-colour"
          {...names}
          value={hex}
          disabled={disabled}
          onChange={(e) => {
            setMoving(e.currentTarget.value);
            saver.later("value", e.currentTarget.value);
          }}
        />
      )}
    />
  );
}

function ChatSettings({ props, disabled, save }: { props: Props; disabled: boolean; save: Save }): ReactElement {
  const parsed = parseChatProps(props);
  const c = parsed.ok ? parsed.value : CHAT_DEFAULTS;
  const paused = Array.isArray(props.hiddenNamesOff) ? (props.hiddenNamesOff as unknown[]).filter((n): n is string => typeof n === "string") : [];
  const hiding = paused.length === 0;
  const names = hiding ? [...c.hiddenNames] : paused;
  const [adding, setAdding] = useState(false);
  const [typed, setTyped] = useState("");
  const fade = useTypedNumber({
    name: "Fade old lines",
    value: c.fadeAfterSeconds || 30,
    min: 3,
    max: 3600,
    whole: true,
    waits: c.fadeAfterSeconds !== 0,
    onCommit: (fadeAfterSeconds) => void save({ fadeAfterSeconds }),
  });
  const addInput = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const ids = useId();
  const sizeHelp = useHelp("Measured on a 1080p canvas", "size");
  const coloursHelp = useHelp("Use each viewer's Twitch colour or the theme's", "colours");
  const typedName = botName(typed);

  const saveNames = (next: string[]): void => void save(hiding ? { hiddenNames: next } : { hiddenNamesOff: next.length ? next : undefined });

  const addName = (): void => {
    if (!typedName) return;
    if (!names.includes(typedName)) saveNames([...names, typedName]);
    setTyped("");
    setAdding(false);
    addButton.current?.focus();
  };

  return (
    <>
      <SettingRow
        title="Lines shown"
        text="Older lines leave as new ones arrive"
        control={(names) => (
          <div className="row ovs-stepper" role="group" aria-labelledby={names["aria-labelledby"]}>
            <Button
              label="One line fewer"
              icon="min"
              iconOnly
              size="sm"
              disabled={disabled || c.maxLines <= 1}
              onClick={() => void save({ maxLines: c.maxLines - 1 })}
            />
            <b className="num ovs-count" aria-live="polite">
              {c.maxLines}
            </b>
            <Button
              label="One line more"
              icon="plus"
              iconOnly
              size="sm"
              disabled={disabled || c.maxLines >= 50}
              onClick={() => void save({ maxLines: c.maxLines + 1 })}
            />
          </div>
        )}
      />
      <SettingRow
        title="Fade old lines"
        text={helpOrWrong("Keeps the picture clear when chat is quiet", c.fadeAfterSeconds > 0 ? fade.wrong : null)}
        control={(names) => (
          <>
            <span className="small muted">after</span>
            <input
              className="input num-in ovs-num"
              aria-label="Fade old lines after this many seconds"
              inputMode="numeric"
              disabled={disabled || c.fadeAfterSeconds === 0}
              {...fade.box}
            />
            <span className="small muted">seconds</span>
            <Switch {...names} on={c.fadeAfterSeconds > 0} disabled={disabled} onChange={(on) => void save({ fadeAfterSeconds: on ? 30 : 0 })} />
          </>
        )}
      />
      <SettingRow
        toggles
        title="Show badges"
        text="Moderator, VIP and subscriber badges"
        control={(names) => <Switch {...names} on={c.showBadges} disabled={disabled} onChange={(showBadges) => void save({ showBadges })} />}
      />
      <SettingRow
        toggles
        title="Show emotes"
        text="Twitch emotes as pictures. Off shows their names as text"
        control={(names) => <Switch {...names} on={c.showEmotes} disabled={disabled} onChange={(showEmotes) => void save({ showEmotes })} />}
      />
      <SettingRow
        toggles
        title="Hide commands"
        text="Leaves out messages that start with !"
        control={(names) => <Switch {...names} on={c.hideCommands} disabled={disabled} onChange={(hideCommands) => void save({ hideCommands })} />}
      />
      <SettingRow
        toggles
        id={`${ids}-bots`}
        title="Hide these bots"
        text="Their messages stay in your dashboard chat"
        control={(n) => (
          <Switch
            {...n}
            on={hiding}
            disabled={disabled || (hiding && names.length === 0)}
            onChange={(on) => void save(on ? { hiddenNames: paused, hiddenNamesOff: undefined } : { hiddenNames: [], hiddenNamesOff: [...c.hiddenNames] })}
          />
        )}
        more={
          <ul className="row wrap ovs-chips" aria-labelledby={`${ids}-bots`}>
            {names.map((name) => (
              <li key={name} className="chip">
                {name}
                <button
                  type="button"
                  className="ovs-chip-x hit"
                  aria-label={`Stop hiding ${name}`}
                  disabled={disabled}
                  onClick={() => saveNames(names.filter((n) => n !== name))}
                >
                  <Icon name="x" size="sm" />
                </button>
              </li>
            ))}
            <li>
              {adding ? (
                <span className="row ovs-add-name">
                  <input
                    ref={addInput}
                    className="input ovs-name-in"
                    aria-label="The bot's Twitch name"
                    placeholder="nightbot"
                    value={typed}
                    maxLength={64}
                    autoFocus
                    onChange={(e) => setTyped(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") addName();
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setAdding(false);
                        setTyped("");
                        addButton.current?.focus();
                      }
                    }}
                  />
                  <Button label="Add" size="sm" variant="primary" disabled={!typedName || disabled} onClick={addName} />
                </span>
              ) : (
                <Button
                  ref={addButton}
                  label="Add a name"
                  icon="plus"
                  size="sm"
                  variant="ghost"
                  disabled={disabled || names.length >= 50}
                  onClick={() => setAdding(true)}
                />
              )}
            </li>
          </ul>
        }
      />
      <SliderRow title="Text size" help={sizeHelp} value={c.fontSize} min={12} max={96} disabled={disabled} onCommit={(fontSize) => void save({ fontSize })} />
      <ChoiceRow
        title="Direction"
        help="Where new messages appear"
        value={c.newest}
        choices={[
          { value: "bottom", label: "Newest at the bottom" },
          { value: "top", label: "Newest at the top" },
        ]}
        disabled={disabled}
        onChange={(newest) => void save({ newest })}
      />
      <ChoiceRow
        title="Name colours"
        help={coloursHelp}
        value={c.nameColours}
        choices={[
          { value: "theme", label: "Theme" },
          { value: "viewer", label: "Viewer's own" },
        ]}
        disabled={disabled}
        onChange={(nameColours) => void save({ nameColours })}
      />
    </>
  );
}

function ImageSettings({ props, disabled, save }: { props: Props; disabled: boolean; save: Save }): ReactElement {
  const bridge = useBridge();
  const parsed = parseImageProps(props);
  const img = parsed.ok ? parsed.value : { asset: "", label: "", frame: true, align: "center" };
  const [choosing, setChoosing] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!img.asset) return setName(null);
    let live = true;
    bridge.request("assets.get", { id: img.asset }).then(
      (a) => live && setName(a.name),
      () => live && setName("A picture that is not in your media library"),
    );
    return () => {
      live = false;
    };
  }, [bridge, img.asset]);
  return (
    <>
      <SettingRow
        title="Picture"
        text={img.asset ? <>{name ?? "…"}</> : "None chosen yet: the widget shows nothing"}
        control={
          <Button
            ref={opener}
            label={img.asset ? "Change…" : "Choose a picture…"}
            icon="image"
            size="sm"
            disabled={disabled}
            onClick={() => setChoosing(true)}
          />
        }
      />
      <TextRow title="Label" help="Text under the picture, or none" value={img.label} max={60} disabled={disabled} onCommit={(label) => void save({ label })} />
      <SettingRow
        toggles
        title="On a card"
        text="Draws it on your theme's card. Off shows the picture alone, for a logo"
        control={(names) => <Switch {...names} on={img.frame} disabled={disabled} onChange={(frame) => void save({ frame })} />}
      />
      <AlignRow value={img.align} disabled={disabled} save={save} />
      {choosing && (
        <AssetPicker
          kind="image"
          current={img.asset || null}
          onPick={(asset) => {
            setName(asset.name);
            void save({ asset: asset.id });
          }}
          onClose={() => setChoosing(false)}
          fallbackFocus={() => opener.current}
        />
      )}
    </>
  );
}

function CountdownSettings({
  widget,
  disabled,
  save,
  now,
  onCountdown,
}: {
  widget: PlayerWidget;
  disabled: boolean;
  save: Save;
  now: number;
  onCountdown: (seconds: number | null) => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const parsed = parseCountdownProps(widget.props);
  const c = parsed.ok ? parsed.value : { label: "", doneText: "", fontSize: 64, align: "center", endsAt: null };
  const [minutes, setMinutes] = useState("5");
  const seconds = minutesToSeconds(minutes, COUNTDOWN_MAX_SECONDS);
  // The Core's clock and the window's may differ: count from the Core's.
  const skew = useMemo(() => now - Date.now(), [now]);
  const [tick, setTick] = useState(() => Date.now() + skew);
  useEffect(() => {
    const timer = setInterval(() => setTick(Date.now() + skew), 1000);
    return () => clearInterval(timer);
  }, [skew]);
  const left = timeLeftWords(c.endsAt, tick);

  const [rules, setRules] = useState<RuleView[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = (): void =>
      void bridge.request("rules.list", {}).then(
        (r) => live && setRules(r.rules),
        () => live && setRules([]),
      );
    load();
    const stop = bridge.subscribe("settings.changed", ({ area }) => {
      if (area === "rules") load();
    });
    return () => {
      live = false;
      stop();
    };
  }, [bridge]);
  const mine = (rules ?? []).filter(
    (v) =>
      v.rule.triggers.some((t) => t.event === COUNTDOWN_EVENT) &&
      v.rule.conditions.every((c2) => c2.kind !== "field" || c2.field !== "widget" || c2.equals === widget.id),
  );

  const makeRule = async (): Promise<void> => {
    try {
      const made = await bridge.request("rules.save", {
        rule: {
          name: `When ${c.label.trim() || "the countdown"} reaches zero`.slice(0, 100),
          kind: "custom",
          triggers: [{ event: COUNTDOWN_EVENT }],
          conditions: [{ kind: "field", field: "widget", equals: widget.id }],
        },
      });
      location.hash = ruleRoute(made.rule.id, "action");
    } catch (err) {
      toaster.show({ kind: "problem", title: "The rule was not made", text: failureText(err, "save") });
    }
  };

  return (
    <>
      <TextRow
        title="Label"
        naming
        help="Text above the time, such as Nether trip in"
        value={c.label}
        max={60}
        disabled={disabled}
        onCommit={(label) => void save({ label })}
      />
      <TextRow
        title="At zero, show"
        uses="done"
        help="Words in place of 00:00 once it is over, or none"
        value={c.doneText}
        max={60}
        disabled={disabled}
        onCommit={(doneText) => void save({ doneText })}
      />
      <SliderRow
        title="Time size"
        uses="size"
        help="Measured on a 1080p canvas"
        value={c.fontSize}
        min={24}
        max={300}
        disabled={disabled}
        onCommit={(fontSize) => void save({ fontSize })}
      />
      <AlignRow value={c.align} disabled={disabled} save={save} />
      <SettingRow
        className="ovs-wrap"
        id={`${ids}-run`}
        title="Run it"
        text={
          <>
            {left ? `Reaches zero in ${left}` : c.endsAt !== null ? "It has reached zero" : "Not running: it shows nothing"}
            {/* Said once when it starts, ends or stops, not every second. */}
            <span className="sr-only" role="status">
              {left ? "The countdown is running" : c.endsAt !== null ? "The countdown has reached zero" : "The countdown is not running"}
            </span>
          </>
        }
        control={
          <div className="row" role="group" aria-labelledby={`${ids}-run`}>
            <input
              className="input num-in ovs-num"
              inputMode="decimal"
              aria-label="How many minutes"
              aria-invalid={seconds === null ? "true" : undefined}
              value={minutes}
              disabled={disabled}
              onChange={(e) => setMinutes(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && seconds !== null) onCountdown(seconds);
              }}
            />
            <span className="small muted">minutes</span>
            <Button
              label="Start"
              icon="play"
              size="sm"
              variant="primary"
              disabled={disabled || seconds === null}
              onClick={() => seconds !== null && onCountdown(seconds)}
            />
            <Button label="Stop" icon="stop" size="sm" disabled={disabled || c.endsAt === null} onClick={() => onCountdown(null)} />
          </div>
        }
      />
      <SettingRow
        id={`${ids}-zero`}
        title="When it reaches zero"
        text="A rule can start from it: switch scenes, play an animation, post in chat"
        control={<Button label="Make a rule for it" icon="zap" size="sm" disabled={disabled} onClick={() => void makeRule()} />}
        more={
          mine.length > 0 && (
            <ul className="col ovs-rules" aria-labelledby={`${ids}-zero`}>
              {mine.map((v) => (
                <li key={v.rule.id} className="row">
                  <Icon name="zap" size="sm" />
                  <a href={ruleRoute(v.rule.id)}>{v.rule.name}</a>
                  {!v.rule.enabled && <Chip>Off</Chip>}
                </li>
              ))}
            </ul>
          )
        }
      />
      <p className="small muted ovs-note">Rules can start it too, with the action "Start a countdown".</p>
    </>
  );
}

// ---------------------------------------------------------------- the live preview

/** In the place of a picture that isn't chosen yet. */
const NO_PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320" fill="none" stroke="#a9a3b5" stroke-width="10"><rect width="480" height="320" fill="#a9a3b533" stroke="none"/><rect x="150" y="80" width="180" height="160" rx="16"/><circle cx="205" cy="135" r="16"/><path d="m160 230 60-50 30 25 45-45 30 30"/></svg>',
)}`;

/** The guidance area's name for "Every widget has a page like this" once Hide this is pressed (UX-135). */
const WIDGET_PAGES_NOTE = "widget-pages";

function LivePreview({
  widget,
  theme,
  alertSet,
  layout,
  html,
  lookTest,
  themeName,
  goals,
  counters,
  connection,
  note: below,
}: {
  widget: PlayerWidget;
  theme: PlayerTheme;
  /** The set of the alerts of a theme of the streamer's own. */
  alertSet: AlertSetId | undefined;
  layout: string;
  /** For the kinds a theme can have HTML for: their preview is the overlay's own page. */
  html: WidgetHtml | null;
  lookTest: ReturnType<typeof useLookTest>;
  themeName: string;
  goals: TwitchGoalsState | null;
  /** For a goal bar that follows a counter. */
  counters: readonly CounterView[] | null;
  connection: ConnectionState | null;
  /** Under the preview: which layout these settings are for. */
  note: ReactNode;
}): ReactElement {
  const bridge = useBridge();
  const [guidance, saveGuidance] = useGuidance(connection);
  const heading = useRef<HTMLHeadingElement>(null);
  const [entries, setEntries] = useState<ChatPanelEntry[]>([]);
  const [samples, setSamples] = useState(0);
  const [long, setLong] = useState(false);
  // The built-in chat box is drawn here with the real chat. HTML of the streamer's own is drawn by the overlay's own page,
  // which is never sent what viewers say (S-O34), so its lines are made up.
  const madeUpChat = widget.type === "chat" && htmlDrawn(html) !== "built-in";
  const isChat = widget.type === "chat" && !madeUpChat;
  // The chat highlight's too; with HTML of its own, look-parts.tsx has the preview.
  const drawnHere = isChat || widget.type === "chat-highlight";
  useEffect(() => {
    if (!isChat) return;
    return bridge.subscribe("chat.log", (change) => {
      setEntries((now) => {
        if (change.replace) return change.entries.slice(-200);
        const byKey = new Map(now.map((e) => [e.key, e]));
        for (const e of change.entries) byKey.set(e.key, e);
        return [...byKey.values()].slice(-200);
      });
    });
  }, [bridge, isChat]);

  let body: ReactNode = null;
  let note = "This is how it looks in your theme. Where it sits on stream is set in the layout.";
  const p = widget.props;
  switch (widget.type) {
    case "chat": {
      if (madeUpChat) {
        note = "These lines are made up: your real chat is never sent to this preview. On stream, it shows what your viewers say.";
        break;
      }
      const parsed = parseChatProps(p);
      const c = parsed.ok ? parsed.value : CHAT_DEFAULTS;
      const preview = chatPreview(
        // Held messages (D-29) never reach the overlay's chat box.
        entries.filter((e) => !e.held || e.held.state === "allowed"),
        { hideCommands: c.hideCommands, hiddenNames: c.hiddenNames, maxLines: c.maxLines },
      );
      const real: PreviewLine[] = preview.shown.map((e) => ({
        key: e.key,
        name: e.user?.displayName ?? "",
        text: e.text,
        badge: e.user?.roles.includes("broadcaster")
          ? "host"
          : e.user?.roles.includes("moderator")
            ? "mod"
            : e.user?.roles.includes("vip")
              ? "vip"
              : e.user?.roles.includes("subscriber")
                ? "sub"
                : null,
        colour: e.display?.color ?? "",
      }));
      const extra: PreviewLine[] = Array.from({ length: samples }, (_, i) => ({ ...SAMPLE_LINES[i % SAMPLE_LINES.length]!, key: `sample-${i}` }));
      const lines = [...real, ...extra].slice(-c.maxLines);
      body = <SampleChat lines={lines.length ? lines : SAMPLE_LINES.slice(-c.maxLines)} props={p} box={boxOf(widget)} moves />;
      const leftOut = leftOutWords(preview);
      note = real.length
        ? `This is your real chat.${leftOut ? ` In the last few minutes ${leftOut.charAt(0).toLowerCase()}${leftOut.slice(1)}` : ""}`
        : "Your chat is quiet, so these are sample lines. Real lines show here as they arrive.";
      break;
    }
    case "chat-highlight":
      body = <HighlightPreview props={p} box={boxOf(widget)} long={long} />;
      note = "The card takes the theme's Chat look, so it matches your chat box. Only you see the preview.";
      break;
    case "animation-stage":
      body = (
        <>
          <SampleAlert />
          {p.nameTag !== false && p.lane !== "effects" && <SampleTag name="mossy_owl" />}
        </>
      );
      break;
    case "countdown":
    case "text-label":
      if (lookTest.item?.sample && !lookTest.test) note = LOOK_KIND_SCREENS[widget.type]!.note;
      break;
    case "goal": {
      const follows = goalFollows(p);
      if (follows === "twitch") note = "Twitch sends every change, so the bar moves as soon as someone follows.";
      if (lookTest.test) break;
      body =
        follows === "twitch" ? (
          <TwitchGoalHidden props={p} goals={goals} />
        ) : follows === "charity" ? (
          <CharityGoalHidden props={p} connection={connection} />
        ) : (
          <OwnGoalHidden props={p} counters={counters} />
        );
      break;
    }
    case "image": {
      const parsed = parseImageProps(p);
      const img = parsed.ok ? parsed.value : { asset: "", label: "", frame: true, align: "center" as const };
      body = (
        <Themed
          kind="image"
          box={boxOf(widget)}
          picture={img.asset ? assetPath(img.asset) : NO_PICTURE}
          now={{ texts: { label: img.label }, classes: img.frame ? ["framed"] : [], align: img.align }}
        />
      );
      break;
    }
    case "latest-follower":
    case "latest-donation":
      if (lookTest.item?.sample) note = "Sample names: the overlay shows the real last one.";
      break;
    case "counter":
      if (lookTest.item?.sample) note = "A sample name and number: the overlay shows the counter's own.";
      break;
    default:
      body = null;
  }

  return (
    <div className="col ovs-live">
      <div className="row">
        <h2 className="ovs-cap" ref={heading} tabIndex={-1}>
          Live preview
        </h2>
        <Chip tone="accent">
          <>{themeName}</>
        </Chip>
        {htmlDrawn(html) !== "built-in" && <OwnHtmlChip />}
        <span className="spacer" />
        {html && !drawnHere && lookTest.button && lookTest.press && (
          <Button label={lookTest.button.label} icon={lookTest.button.icon} size="sm" onClick={lookTest.press} />
        )}
        {isChat && <Button label="Add sample lines" icon="chat" size="sm" onClick={() => setSamples((n) => n + 6)} />}
        {widget.type === "chat-highlight" && (
          <Button label={long ? "Short message" : "Long message"} icon="type" size="sm" aria-pressed={long} onClick={() => setLong((on) => !on)} />
        )}
      </div>
      {isLookWidget(widget) && !drawnHere ? (
        html && (
          <LookStage
            layout={layout}
            widget={widget}
            look={htmlDrawn(html)}
            label={`${widgetHeading(widget).title}, as it looks in ${themeName}`}
            {...(lookTest.test ? { test: lookTest.test } : {})}
            fit={0.84}
            onItem={lookTest.setItem}
          >
            {body}
          </LookStage>
        )
      ) : (
        <ThemeStage look={{ theme, ...(alertSet ? { alertSet } : {}) }} label={`${widgetHeading(widget).title}, as it looks in ${themeName}`}>
          {body}
        </ThemeStage>
      )}
      <p className="small muted" role="status">
        {note}
      </p>
      {guidance && !guidance.hiddenNotes.includes(WIDGET_PAGES_NOTE) && (
        // UX-135: remembered in the guidance area, so once hidden it shows on no widget page.
        <div data-testid="ovs-pages-note">
          <Banner
            tone="neutral"
            title="Every widget has a page like this"
            text="Alerts set how long they show and where they enter from. A goal bar sets its target and what counts towards it. A countdown sets when it ends and what happens at zero. Pick another in the list above."
            actions={
              <Button
                size="sm"
                variant="ghost"
                label="Hide this"
                onClick={() => {
                  // The button goes with the card, so the focus moves to the preview's heading (lesson 168).
                  heading.current?.focus();
                  saveGuidance({ hiddenNotes: [...guidance.hiddenNotes, WIDGET_PAGES_NOTE] });
                }}
              />
            }
          />
        </div>
      )}
      {below}
    </div>
  );
}
