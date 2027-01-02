/**
 * S-O03: every kind of widget's own settings, as Overlay layouts shows them beside its picture (widget-panel.tsx), and the
 * live preview that "Look closer" opens. Each layout keeps its own settings (decision record 47).
 *
 * Each change saves at once (use-widget-settings.ts); the Core checks it with the overlay page's own rules, so a value the
 * page would refuse is refused here, in plain words. A countdown can be started and stopped, and "When it reaches zero" lists
 * the rules that start from it, with "Make a rule for it". The kinds with more to them have a file of their own.
 *
 * Chat's preview shows the dashboard's real chat (`chat.log`), with what the settings would leave out.
 */
import { type ReactElement, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  type AlertSetId,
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
  parseChatHighlightSettings,
  type PlayerLayout,
  type PlayerTheme,
  type PlayerWidget,
  type RuleView,
  SOUNDS_WIDGET,
  type TwitchGoalsState,
  WHEEL_WIDGET,
} from "@showsteward/protocol";
import { CHAT_DEFAULTS, parseChatProps, parseCountdownProps, parseImageProps, parseTextLabelProps } from "@showsteward/player";
import { Banner, Button, buttonClass, Chip, EmptyState, Icon, SettingRow, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { AssetPicker } from "../assets/asset-picker.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { ruleRoute } from "../rules/rule-routes.js";
import { TAKING_TURNS } from "../studio/studio-routes.js";
import { useDelayedSave } from "../shell/delayed-save.js";
import { CharityGoalHidden, CharityGoalSettings } from "./charity-goal-settings.js";
import { OwnGoalHidden, OwnGoalSettings } from "./own-goal-settings.js";
import { goalFollows, GoalFollowsCard, TwitchGoalHidden, TwitchGoalSettings, useTwitchGoals } from "./twitch-goal-settings.js";
import { type Box, type PreviewLine, SAMPLE_LINES, SampleAlert, SampleChat, SampleTag, SampleWidget, ThemeStage } from "./overlay-preview.js";
import { botName, chatPreview, leftOutWords, minutesToSeconds, shownAgo, timeLeftWords, widgetHeading } from "./overlays-format.js";
import { isStreamWidget } from "./stream-widgets-format.js";
import { StreamWidgetPreview, StreamWidgetSettings } from "./stream-widgets-view.js";
import { isLiveWidget } from "./live-widgets-format.js";
import { LiveWidgetPreview, LiveWidgetSettings, TestInObs } from "./live-widgets-view.js";
import { NextStreamWidgetPage } from "./next-stream-widget.js";
import { EndCreditsWidgetPage } from "./end-credits-widget.js";
import { NowPlayingWidgetPage } from "./now-playing-widget.js";
import { HeistCardWidgetPage, LeaderboardWidgetPage } from "./points-widgets.js";
import { SoundsWidgetPage } from "./sounds-widget.js";
import { GiveawayCardWidgetPage } from "./giveaway-widget.js";
import { AlertsWidgetPage } from "./alerts-widget.js";
import { isAlertsStage } from "./alerts-widget-format.js";
import { LookStage } from "./look-preview.js";
import { useLookTest, type LookWidget } from "./widget-looks.js";
import { htmlDrawn, type WidgetHtml } from "./widget-html.js";
import { LOOK_KIND_SCREENS } from "./look-kind-screens.js";
import { LookPreview, OwnHtmlChip } from "./look-parts.js";
import { AlignRow, ChoiceRow, Help, helpOrWrong, MOVE_SAVE_DELAY_MS, SliderRow, TextRow, useHelp, useTypedNumber, type Save } from "./widget-rows.js";
import { WidgetSplit } from "./widget-split.js";

const COUNTDOWN_EVENT = "overlay.countdown.finished";

type Props = Record<string, unknown>;

const TOO_LONG = "Too many words for this box, so the last are left out. Say less, or make the box bigger.";

export interface WidgetSettingsProps {
  connection: ConnectionState | null;
  layoutId: string;
  /** The layout it is in. */
  layout: PlayerLayout;
  widget: PlayerWidget;
  /** There is more than one layout. */
  several: boolean;
  theme: PlayerTheme;
  themeName: string;
  themeId: string;
  /** The set of the alerts of a theme of the streamer's own. */
  alertSet: AlertSetId | undefined;
  /** The HTML it has in the theme in use; null for a kind that a theme has none for. */
  html: WidgetHtml | null;
  /** Which other layouts' goal bars have this one's number; empty when none has. */
  shared: string;
  /** It has more words than there is room for in its box, in the theme's own HTML. */
  tooLong: boolean;
  /** For a goal bar that follows a counter; null while they load. */
  counters: readonly CounterView[] | null;
  disabled: boolean;
  save: Save;
  onCountdown: (seconds: number | null) => void;
}

/** One widget's settings, and its preview for "Look closer". Keyed by its layout and its id: what was typed for one is never saved to another. */
export function WidgetSettings(props: WidgetSettingsProps): ReactElement {
  const { connection, layout, layoutId, widget, several, theme, themeName, html, disabled, save } = props;
  const lookTest = useLookTest(widget);
  // With HTML of its own the preview is the overlay's page, for the kinds with a preview of their own.
  const lookPreview = (more?: ReactNode): ReactNode =>
    html && isLookWidget(widget) ? <LookPreview layout={layoutId} test={lookTest} {...{ widget, html, themeName, more }} /> : null;
  const its = html && htmlDrawn(html) !== "built-in";
  const ownHtml = its ? lookPreview() : null;
  const common = { widget, theme, themeName, ownHtml, disabled, save };

  if (isStreamWidget(widget.type))
    // S-O12, S-O14 and S-O15.
    return (
      <WidgetSplit preview={ownHtml ?? <StreamWidgetPreview widget={widget} theme={theme} themeName={themeName} widgets={layout.widgets} />}>
        <StreamWidgetSettings layoutId={layoutId} widget={widget} disabled={disabled} save={save} />
      </WidgetSplit>
    );
  if (isLiveWidget(widget.type))
    // S-O17 and S-O18 (decision record 40): shown on stream only while one runs on Twitch.
    return (
      <WidgetSplit preview={its ? lookPreview(<TestInObs type={widget.type} />) : <LiveWidgetPreview widget={widget} theme={theme} themeName={themeName} />}>
        <LiveWidgetSettings widget={widget} disabled={disabled} save={save} />
      </WidgetSplit>
    );
  if (isAlertsStage(widget)) return <AlertsWidgetPage {...{ widget, theme, themeName, themeId: props.themeId, disabled, save }} canvas={layout.canvas} />;
  switch (widget.type) {
    case NOW_PLAYING_WIDGET:
      return <NowPlayingWidgetPage {...common} connection={connection} canvas={layout.canvas} several={several} />;
    case NEXT_STREAM_WIDGET:
      return <NextStreamWidgetPage {...common} />;
    case END_CREDITS_WIDGET:
      return <EndCreditsWidgetPage {...common} />;
    case HEIST_CARD_WIDGET:
      return <HeistCardWidgetPage {...common} />;
    case LEADERBOARD_WIDGET:
      return <LeaderboardWidgetPage {...common} />;
    case SOUNDS_WIDGET:
      return <SoundsWidgetPage {...common} />;
    case GIVEAWAY_CARD_WIDGET:
      return <GiveawayCardWidgetPage {...common} />;
    case WHEEL_WIDGET:
      // O-25 (decision record 58): nothing to set here; the wheels and their choices are S-44's.
      return (
        <WidgetSplit preview={lookPreview()}>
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
        </WidgetSplit>
      );
    case "goal":
      return <GoalSettings {...props} lookTest={lookTest} />;
    default:
      return (
        <WidgetSplit
          preview={
            (widget.type === "chat-highlight" && ownHtml) || (
              <LivePreview
                {...{ widget, theme, themeName, html, lookTest, connection }}
                alertSet={props.alertSet}
                layout={layoutId}
                goals={null}
                counters={null}
              />
            )
          }
        >
          {widget.type === "chat-highlight" && <HighlightNow disabled={connection !== "connected"} />}
          <div className="card ovs-settings">
            <KindSettings {...props} />
          </div>
        </WidgetSplit>
      );
  }
}

/** S-O16 (decision records 38 and 51): a goal bar has its own target, or follows the goal set on Twitch or a charity campaign. */
function GoalSettings({
  connection,
  layoutId,
  widget,
  theme,
  themeName,
  alertSet,
  html,
  shared,
  counters,
  disabled,
  save,
  lookTest,
}: WidgetSettingsProps & { lookTest: ReturnType<typeof useLookTest> }): ReactElement {
  const { props } = widget;
  const follows = goalFollows(props);
  const goals = useTwitchGoals(follows === "twitch");
  return (
    <WidgetSplit preview={<LivePreview {...{ widget, theme, themeName, alertSet, html, lookTest, goals, counters, connection }} layout={layoutId} />}>
      <GoalFollowsCard props={props} disabled={disabled} save={save} />
      {follows === "twitch" ? (
        <TwitchGoalSettings props={props} goals={goals} disabled={disabled} save={save} />
      ) : follows === "charity" ? (
        <CharityGoalSettings props={props} connection={connection} disabled={disabled} save={save} />
      ) : (
        <div className="card ovs-settings">
          <OwnGoalSettings props={props} counters={counters} shared={shared} disabled={disabled} save={save} />
        </div>
      )}
    </WidgetSplit>
  );
}

const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);
export const isLookWidget = (widget: PlayerWidget): widget is LookWidget => isLookType(widget.type);

// ---------------------------------------------------------------- the kinds with one card of settings

function KindSettings({ layoutId, widget, html, tooLong, disabled, save, onCountdown }: WidgetSettingsProps): ReactElement {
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
            How long the gap between alerts is, and what happens when many arrive, is in <a href={TAKING_TURNS}>Taking turns</a>, on Alerts. Which animation
            each alert plays is your theme's, on <a href="#overlay-themes">Themes</a>.
          </p>
        </>
      );
    case "countdown":
      return <CountdownSettings layout={layoutId} widget={widget} disabled={disabled} save={save} onCountdown={onCountdown} />;
    case "image":
      return <ImageSettings props={p} disabled={disabled} save={save} />;
    case "chat-highlight":
      return <ChatHighlightSettings widget={widget} disabled={disabled} save={save} />;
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
          <TextRow
            title="Text"
            help={helpOrWrong("What it says", tooLong && !(html && htmlDrawn(html) !== "built-in") ? TOO_LONG : null)}
            value={t.text}
            max={1000}
            multiline
            disabled={disabled}
            onCommit={(text) => void save({ text })}
          />
          <SliderRow
            title="Text size"
            uses="size"
            help="Measured on a 1080p canvas. Too many words get smaller to fit"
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
function ChatHighlightSettings({ widget, disabled, save }: { widget: PlayerWidget; disabled: boolean; save: Save }): ReactElement {
  const parsed = parseChatHighlightSettings(widget.props);
  const h = parsed.ok ? parsed.value : CHAT_HIGHLIGHT_DEFAULTS;
  return (
    <>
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
      <TextRow
        title="Label"
        uses="label"
        help="Text under the picture, or none"
        value={img.label}
        max={60}
        disabled={disabled}
        onCommit={(label) => void save({ label })}
      />
      <SettingRow
        toggles
        title="On a card"
        text={<Help uses="card">Draws it on your theme's card. Off shows the picture alone, for a logo</Help>}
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

/** The Core's clock, read when the countdown opens and whenever it is started or stopped; null until then. */
function useCoreClock(layout: string, endsAt: number | null): number | null {
  const bridge = useBridge();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    bridge.request("overlayWidgets.list", { layout }).then(
      (list) => live && setNow(list.now),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge, layout, endsAt]);
  return now;
}

function CountdownSettings({
  layout,
  widget,
  disabled,
  save,
  onCountdown,
}: {
  layout: string;
  widget: PlayerWidget;
  disabled: boolean;
  save: Save;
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
  const now = useCoreClock(layout, c.endsAt);
  const skew = useMemo(() => (now === null ? 0 : now - Date.now()), [now]);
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
}): ReactElement {
  const bridge = useBridge();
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
    case "image":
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
        <h3 className="ovs-cap">Live preview</h3>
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
    </div>
  );
}
