/**
 * The S-O03 pages for the Poll and Prediction widgets (S-O17) and the Hype train bar (S-O18),
 * decision record 40, shown by widgets-view.tsx for those widgets. Each change saves at once
 * through the page's `save` (`overlayWidgets.setProps`), as on the other widget pages.
 *
 * - The widgets show on stream only while one runs on Twitch; their previews run the real overlay
 *   player with the mock-ups' samples in the live prop the Core fills in.
 * - "Test in OBS" (`polls.testOnStream`) plays a sample on the overlay; nothing happens on Twitch.
 * - Without the permission they need ("polls"; hype trains are part of "alerts"), or on a channel
 *   that is not an Affiliate or Partner, the page says so, with "Allow it on Twitch" (X-03).
 * - The hype train bar's page links to its two alerts, the Hype Train row in Alerts (S-09).
 */
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  HYPE_TRAIN_WIDGET_DEFAULTS,
  parseHypeTrainWidgetSettings,
  parsePollWidgetSettings,
  parsePredictionWidgetSettings,
  POLL_WIDGET_DEFAULTS,
  POLL_WIDGET_LIMITS,
  PREDICTION_WIDGET_DEFAULTS,
  type AlertsList,
  type PlayerTheme,
  type PlayerWidget,
  type TwitchAuthState,
} from "@showsteward/protocol";
import { Banner, Button, buttonClass, Chip, Icon, SettingRow, Switch, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { usePermissionAsk } from "../connections/twitch-shared.js";
import type { PreviewPlayer } from "./preview-player.js";
import {
  hypeAlertSummary,
  isLiveWidget,
  liveWidgetNeeds,
  type LiveWidgetNeeds,
  liveWidgetPreviewState,
  sampleFor,
  TEST_TOASTS,
  type LiveWidgetType,
} from "./live-widgets-format.js";
import { ChoiceRow, NumberRow, SliderRow, TextRow, useHelp } from "./widget-rows.js";

type Props = Record<string, unknown>;
type Save = (patch: Props) => Promise<boolean>;

const L = POLL_WIDGET_LIMITS;

/** What the page shows as missing: nothing until Twitch's state is known. */
const shownNeeds = (type: LiveWidgetType, auth: TwitchAuthState | null): LiveWidgetNeeds =>
  auth === null ? { permission: true, affiliate: true } : liveWidgetNeeds(type, auth);

// ---------------------------------------------------------------- what may stop it showing

/** S-O17's and S-O18's "Needs permission" banners, and the Affiliates note. */
function NeedsBanners({ type, auth, permission, affiliate }: { type: LiveWidgetType; auth: TwitchAuthState | null } & LiveWidgetNeeds): ReactElement | null {
  const [needs, askDialog] = usePermissionAsk(auth);
  const hype = type === "hype-train";
  return (
    <>
      {!permission && (
        <Banner
          tone="warn"
          icon="shield"
          title={hype ? "ShowSteward can't see hype trains yet" : "ShowSteward can't see your polls yet"}
          text={
            hype
              ? "Twitch needs you to allow one more thing: reading your hype trains. Until then the bar and its alerts stay quiet."
              : "Twitch needs you to allow one more thing: running and reading your polls. Until then the widget stays hidden."
          }
          actions={<Button label="Allow it on Twitch" variant="primary" size="sm" onClick={() => void needs(hype ? "alerts" : "polls")} />}
        />
      )}
      {!affiliate && (
        <Banner
          tone="neutral"
          icon="info"
          title="Polls and predictions are for Affiliates and Partners"
          text="Twitch only lets Affiliates and Partners run them. You can place the widgets now; they show once your channel can run them."
        />
      )}
      {askDialog}
    </>
  );
}

// ---------------------------------------------------------------- the settings

/**
 * The page's settings for one of the three widgets. Without the permission the widget stays hidden,
 * so the page shows only what is missing (the mock-ups' "Needs permission"). Until Twitch's state
 * is known, the settings show.
 */
export function LiveWidgetSettings({ widget, disabled, save }: { widget: PlayerWidget; disabled: boolean; save: Save }): ReactElement | null {
  const auth = useTopic("twitch.auth");
  if (!isLiveWidget(widget.type)) return null;
  const needs = shownNeeds(widget.type, auth);
  return (
    <div className="col ovs-cards lw-cards">
      <NeedsBanners type={widget.type} auth={auth} {...needs} />
      {needs.permission && widget.type === "poll" && <PollSettings props={widget.props} disabled={disabled} save={save} />}
      {needs.permission && widget.type === "prediction" && <PredictionSettings props={widget.props} disabled={disabled} save={save} />}
      {needs.permission && widget.type === "hype-train" && <HypeTrainSettings props={widget.props} disabled={disabled} save={save} />}
    </div>
  );
}

function TextSizeRow({ value, disabled, save }: { value: number; disabled: boolean; save: Save }): ReactElement {
  return (
    <SliderRow
      title="Text size"
      uses="size"
      help=""
      value={value}
      min={L.minTextSize}
      max={L.maxTextSize}
      unit="%"
      disabled={disabled}
      onCommit={(textSize) => void save({ textSize })}
    />
  );
}

function WinnerRow({ value, help, disabled, save }: { value: number; help: string; disabled: boolean; save: Save }): ReactElement {
  return (
    <NumberRow
      title="Show the winner for"
      help={help}
      value={value}
      min={L.minWinnerSeconds}
      max={L.maxWinnerSeconds}
      whole
      unit="seconds"
      disabled={disabled}
      onCommit={(winnerSeconds) => void save({ winnerSeconds })}
    />
  );
}

function PollSettings({ props, disabled, save }: { props: Props; disabled: boolean; save: Save }): ReactElement {
  const parsed = parsePollWidgetSettings(props);
  const s = parsed.ok ? parsed.value : POLL_WIDGET_DEFAULTS;
  return (
    <div className="card ovs-settings">
      <TextRow
        title="Label above the question"
        uses="label"
        help="Left empty, there is no label"
        value={s.label}
        max={L.label}
        placeholder="Poll"
        disabled={disabled}
        onCommit={(label) => void save({ label })}
      />
      <ChoiceRow
        title="Show each choice's share"
        help={useHelp("", "share")}
        value={s.share}
        choices={[
          { value: "percent", label: "Percentage" },
          { value: "votes", label: "Votes" },
          { value: "both", label: "Both" },
        ]}
        disabled={disabled}
        onChange={(share) => void save({ share })}
      />
      <SettingRow
        toggles
        title="Show the time left"
        text={useHelp(undefined, "time")}
        control={(names) => <Switch {...names} on={s.showTimeLeft} disabled={disabled} onChange={(showTimeLeft) => void save({ showTimeLeft })} />}
      />
      <SettingRow
        toggles
        title="Show the total votes"
        text={useHelp(undefined, "total")}
        control={(names) => <Switch {...names} on={s.showTotal} disabled={disabled} onChange={(showTotal) => void save({ showTotal })} />}
      />
      <WinnerRow help="Then the card goes" value={s.winnerSeconds} disabled={disabled} save={save} />
      <SettingRow
        toggles
        title="Polls started on Twitch too"
        text="When off, only polls started from ShowSteward show"
        control={(names) => <Switch {...names} on={s.twitchToo} disabled={disabled} onChange={(twitchToo) => void save({ twitchToo })} />}
      />
      <TextSizeRow value={s.textSize} disabled={disabled} save={save} />
    </div>
  );
}

function PredictionSettings({ props, disabled, save }: { props: Props; disabled: boolean; save: Save }): ReactElement {
  const parsed = parsePredictionWidgetSettings(props);
  const s = parsed.ok ? parsed.value : PREDICTION_WIDGET_DEFAULTS;
  const noPoints = useHelp(undefined, "points", "Points");
  const noPeople = useHelp(undefined, "people", "People");
  const neither = useHelp(undefined, "points");
  return (
    <div className="card ovs-settings">
      <TextRow
        title="Label above the question"
        uses="label"
        help=""
        value={s.label}
        max={L.label}
        placeholder="Prediction"
        disabled={disabled}
        onCommit={(label) => void save({ label })}
      />
      <SettingRow
        title="Under each outcome"
        text={noPoints && noPeople ? neither : (noPoints ?? noPeople)}
        control={(names) => (
          <div className="row lw-checks" role="group" aria-labelledby={names["aria-labelledby"]}>
            <label className="check small">
              <input
                className="box"
                type="checkbox"
                checked={s.showPoints}
                disabled={disabled}
                onChange={(e) => void save({ showPoints: e.currentTarget.checked })}
              />
              <span>Points</span>
            </label>
            <label className="check small">
              <input
                className="box"
                type="checkbox"
                checked={s.showPeople}
                disabled={disabled}
                onChange={(e) => void save({ showPeople: e.currentTarget.checked })}
              />
              <span>People</span>
            </label>
          </div>
        )}
      />
      <ChoiceRow
        title="Two outcomes are drawn in"
        help={useHelp("With more than two, they share one colour", "colours")}
        value={s.colours}
        choices={[
          { value: "theme", label: "The theme's two colours" },
          { value: "twitch", label: "Twitch's blue and pink" },
        ]}
        disabled={disabled}
        onChange={(colours) => void save({ colours })}
      />
      <SettingRow
        toggles
        title="Show the time until it locks"
        text={useHelp(undefined, "time")}
        control={(names) => <Switch {...names} on={s.showLockTime} disabled={disabled} onChange={(showLockTime) => void save({ showLockTime })} />}
      />
      <WinnerRow help="" value={s.winnerSeconds} disabled={disabled} save={save} />
      <ChoiceRow
        title="When it's cancelled"
        help=""
        value={s.whenCancelled}
        choices={[
          { value: "say", label: "Say points were returned" },
          { value: "hide", label: "Just hide it" },
        ]}
        disabled={disabled}
        onChange={(whenCancelled) => void save({ whenCancelled })}
      />
    </div>
  );
}

const UNDER_CHOICES = [
  { value: "tops", label: "Top cheerer and top gifter" },
  { value: "progress", label: "How far to the next level only" },
  { value: "nothing", label: "Nothing" },
] as const;

/** The Hype Train row in Alerts (S-09), for the "Start and end alerts" card, and the streamer's own sets for their names. */
function useAlertsList(): { list: AlertsList | null; ownSets: readonly { id: string; name: string }[] } {
  const bridge = useBridge();
  const [list, setList] = useState<AlertsList | null>(null);
  const [ownSets, setOwnSets] = useState<readonly { id: string; name: string }[]>([]);
  useEffect(() => {
    let live = true;
    const load = (): void =>
      void bridge.request("alerts.list", {}).then(
        (l) => {
          if (!live) return;
          setList(l);
          // Asked each time with the list: a set just made or renamed has its name here too.
          bridge.request("animationSets.list", {}).then(
            (sets) => live && setOwnSets(sets.sets),
            () => undefined,
          );
        },
        () => undefined,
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
  return { list, ownSets };
}

function HypeTrainSettings({ props, disabled, save }: { props: Props; disabled: boolean; save: Save }): ReactElement {
  const parsed = parseHypeTrainWidgetSettings(props);
  const s = parsed.ok ? parsed.value : HYPE_TRAIN_WIDGET_DEFAULTS;
  const alerts = useAlertsList();
  return (
    <>
      <div className="card ovs-settings">
        <SettingRow
          toggles
          title="Show the time left"
          text={useHelp(undefined, "time")}
          control={(names) => <Switch {...names} on={s.showTimeLeft} disabled={disabled} onChange={(showTimeLeft) => void save({ showTimeLeft })} />}
        />
        <SettingRow
          title="Under the bar"
          text={useHelp("The first part says how far to the next level", "under")}
          control={(names) => (
            <select {...names} className="select lw-under" value={s.under} disabled={disabled} onChange={(e) => void save({ under: e.currentTarget.value })}>
              {UNDER_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
        />
        <SettingRow
          toggles
          title="Say who it is shared with"
          text={useHelp("When channels share one hype train", "shared")}
          control={(names) => <Switch {...names} on={s.sayShared} disabled={disabled} onChange={(sayShared) => void save({ sayShared })} />}
        />
        <SettingRow
          toggles
          title="Label special trains"
          text={useHelp("Such as a Golden Kappa train", "special")}
          control={(names) => <Switch {...names} on={s.labelSpecial} disabled={disabled} onChange={(labelSpecial) => void save({ labelSpecial })} />}
        />
        <TextSizeRow value={s.textSize} disabled={disabled} save={save} />
      </div>
      <div className="card lw-alerts">
        <div className="row">
          <Icon name="bell" />
          <div className="grow">
            <b>Start and end alerts</b>
            <div className="small muted">{hypeAlertSummary(alerts.list, alerts.ownSets)}</div>
          </div>
          <a className={buttonClass({ size: "sm" })} href="#alerts">
            Edit in Alerts
          </a>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- the live preview

type PlayerModule = { mountPreview: (host: HTMLElement) => PreviewPlayer };
let loading: Promise<PlayerModule> | null = null;
const loadPlayer = (): Promise<PlayerModule> => (loading ??= import("./preview-player.js"));

/** The samples' time left starts again this often, so the preview keeps counting. */
const RESTAMP_MS = 30_000;

/** "Test in OBS": a sample on the overlay, with whichever look the widget has. */
export function TestInObs({ type }: { type: LiveWidgetType }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [testing, setTesting] = useState(false);
  const test = async (): Promise<void> => {
    setTesting(true);
    try {
      const result = await bridge.request("polls.testOnStream", { widget: type });
      if (result.ok) toaster.show({ kind: "done", title: TEST_TOASTS[type] });
      else toaster.show({ kind: "problem", title: "Nothing was sent to OBS", text: result.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Nothing was sent to OBS", text: failureText(err, "change") });
    } finally {
      setTesting(false);
    }
  };
  return (
    <div className="row">
      <Button label="Test in OBS" icon="tv" busy={testing} onClick={() => void test()} />
    </div>
  );
}

/** S-O17's and S-O18's live preview (the real player, this widget only), and Test in OBS. */
export function LiveWidgetPreview({
  widget,
  theme,
  themeName,
  note,
}: {
  widget: PlayerWidget;
  theme: PlayerTheme;
  themeName: string;
  /** Under the preview: which layout these settings are for. */
  note?: ReactNode;
}): ReactElement {
  const bridge = useBridge();
  const auth = useTopic("twitch.auth");
  const host = useRef<HTMLDivElement>(null);
  const preview = useRef<PreviewPlayer | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const type: LiveWidgetType = isLiveWidget(widget.type) ? widget.type : "poll";
  const { permission } = shownNeeds(type, auth);

  useEffect(() => {
    let live = true;
    void loadPlayer().then(
      (m) => {
        if (!live || !host.current) return;
        preview.current = m.mountPreview(host.current);
        setReady(true);
      },
      () => live && setFailed(true),
    );
    const timer = setInterval(() => setNow(Date.now()), RESTAMP_MS);
    return () => {
      live = false;
      clearInterval(timer);
      preview.current?.dispose();
      preview.current = null;
    };
  }, []);

  const filled = permission || auth === null ? sampleFor(type, now) : {};
  const stateKey = JSON.stringify([widget, theme, filled]);
  useEffect(() => {
    if (!ready || !preview.current) return;
    const shown = preview.current.player.applyState(liveWidgetPreviewState(widget, theme, filled));
    setFailed(!shown.ok);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key holds everything the state is made from
  }, [ready, stateKey]);

  const hiddenWords = type === "hype-train" ? "Hidden until ShowSteward can read hype trains" : "Hidden until ShowSteward can read your polls";
  return (
    <div className="col ovs-live">
      <div className="row">
        <h2 className="ovs-cap">Live preview</h2>
        <Chip tone="accent">
          <>{themeName}</>
        </Chip>
      </div>
      <div className="stage game ovs-player-stage" role="img" aria-label={`${themeName} preview`}>
        <div className="op-player" ref={host} />
        {auth !== null && !permission && <span className="state-note">{hiddenWords}</span>}
        {failed && (
          <p className="op-note" role="status">
            The preview could not start. Close the Studio and open it again.
          </p>
        )}
      </div>
      {type !== "hype-train" && (
        <p className="small muted">
          {`Sample ${type}. `}
          <button type="button" className="lw-link" onClick={() => void bridge.windows.open("dashboard")}>
            Start a real one from the dashboard
          </button>
          , or press Test to see it on your overlay in OBS.
        </p>
      )}
      <TestInObs type={type} />
      {note}
    </div>
  );
}
