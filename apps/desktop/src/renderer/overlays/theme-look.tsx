/**
 * A theme's Look (S-O06 for one of the streamer's own, S-O91 for a built-in one): a part at a time, its settings on the left and
 * the theme on a stream on the right, at its real size. Alerts, chat and now playing are parts to themselves; every other widget
 * is under Widgets. What it shows is whatever it is given: one of their own changes with its settings, a built-in one asks for a
 * copy when a setting is more than it can hold (theme-view.tsx).
 */
import { useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { lookPlaceKey, lookPlaceType, OWN_THEME_PART_LABELS, OWN_THEME_PARTS, type LookPlace, type LookType, type OwnThemePart } from "@showsteward/protocol";
import { partOfKind, type OwnPlaceHtml } from "@showsteward/player/theme-html";
import { buttonClass, Icon, Segmented, SettingRow, spell, spelt, useToaster } from "@showsteward/ui";
import { firstTry } from "../alert-looks/alert-look-editor.js";
import { AlertStage, useTry } from "../alert-looks/alert-stage.js";
import { useAlertClock } from "../alert-looks/time-line.js";
import { useTopic } from "../bridge.js";
import { LookPicture } from "../widget-looks/look-picture.js";
import type { ThemeLooksShown } from "../widget-looks/look-rows.js";
import { LOOK_KIND_WORDS } from "./look-routes.js";
import { LookStage, type PreviewedLook } from "./look-preview.js";
import {
  SAMPLE_LINES,
  SampleAlert,
  SampleChat,
  SampleGoal,
  SampleNowPlaying,
  SampleTag,
  SampleWidget,
  ThemeStage,
  type Backdrop,
  type ThemeLook,
} from "./overlay-preview.js";
import { PART_NOTES, type ThemeDraft } from "./own-themes-format.js";
import { useThemeAlerts } from "./theme-alerts-data.js";
import { playsIn } from "./theme-alerts-format.js";
import { useWidgetTest, type PreviewedWidget } from "./theme-html-tab.js";
import { PartSettings } from "./theme-part-settings.js";
import { partChoices, type NavGroup } from "./theme-places.js";
import type { ChangeTheme } from "./use-theme-draft.js";

/** S-O06's "Long name". */
const LONG_NAME = "xX_TheExtremelyLongNameOfDoom_Xx";
const BACKDROPS: readonly Backdrop[] = ["game", "dark", "light"];
const BACKDROP_NAMES: Readonly<Record<Backdrop, string>> = { game: "Game", dark: "Dark", light: "Light" };

/** The kinds that have the style of another that is what the theme's settings show: what is said under each. */
const SHARES_STYLE: Readonly<Partial<Record<LookType, ReactElement>>> = {
  "sound-alert": (
    <>
      A sound alert has the style of your alerts, so this changes those too. Its words and its corner are in <a href="#sounds/settings">Sounds</a>.
    </>
  ),
  replay: <>An instant replay has the style of your name tags, so this changes those too.</>,
};

/** One part or all of them, and what is behind. */
interface PartsView {
  readonly all: boolean;
  readonly backdrop: Backdrop;
}

export interface ThemeLookProps {
  readonly theme: { readonly id: string; readonly name: string };
  /** How it draws now. */
  readonly look: ThemeLook;
  /** The HTML it has for its widgets and alerts; undefined for none. */
  readonly looks: ThemeLooksShown | undefined;
  readonly draft: ThemeDraft;
  /** The HTML of the streamer's own in it, which says what its settings do. */
  readonly own: readonly OwnPlaceHtml[];
  readonly back: Parameters<typeof PartSettings>[0]["back"];
  readonly change: ChangeTheme;
  readonly filesRoute: string;
  /** The accent and the font of the whole theme. */
  readonly whole: ReactElement;
  readonly at: LookPlace;
  /** "Goal bar", "Goal bar: Nether fund". */
  readonly name: string;
  /** "Nether fund", for one of them; null for the kind. */
  readonly one: string | null;
  /** What it is drawn with. Null: still being read. */
  readonly drawn: PreviewedLook | null;
  readonly widget: PreviewedWidget | null;
  readonly groups: readonly NavGroup[];
  /** It has HTML of its own. */
  readonly has: (place: LookPlace) => boolean;
  readonly onOpen: (at: LookPlace) => void;
  readonly onPart: (part: OwnThemePart) => void;
  /** The HTML of what is open, and what else can be done with it. */
  readonly html: ReactNode;
}

export function ThemeLookTab(props: ThemeLookProps): ReactElement {
  const { theme, draft, own, back, change, filesRoute, whole, at, groups, has, onOpen, onPart, html } = props;
  const toaster = useToaster();
  const [view, setView] = useState<PartsView>({ all: true, backdrop: "game" });
  const part: OwnThemePart = partOfKind(lookPlaceType(at));
  const choices = partChoices(groups, part);
  return (
    <div className="th-two">
      <div className="th-set">
        <Segmented
          className="th-parts"
          label="Part of the theme"
          options={OWN_THEME_PARTS.map((p) => ({ label: OWN_THEME_PART_LABELS[p] }))}
          value={OWN_THEME_PARTS.indexOf(part)}
          onChange={(i) => onPart(OWN_THEME_PARTS[i]!)}
        />
        {choices.length > 1 && (
          <select
            className="select th-which"
            aria-label={part === "widgets" ? "Which widget" : `Which one in ${OWN_THEME_PART_LABELS[part]}`}
            value={lookPlaceKey(at)}
            onChange={(e) => {
              const chosen = choices.find((c) => lookPlaceKey(c.at) === e.currentTarget.value);
              if (chosen) onOpen(chosen.at);
            }}
          >
            {choices.map((c) => (
              <option key={lookPlaceKey(c.at)} value={lookPlaceKey(c.at)}>
                {`${c.label}${has(c.at) ? ", with its own HTML" : ""}`}
              </option>
            ))}
          </select>
        )}
        <div className="card ovs-settings">{whole}</div>
        <section className="card th-part" aria-label={`${OWN_THEME_PART_LABELS[part]} settings`}>
          <PartSettings
            key={part}
            part={part}
            draft={draft}
            own={own}
            back={back}
            filesRoute={filesRoute}
            change={change}
            toast={(title) => toaster.show({ kind: "info", title })}
          />
        </section>
        {html}
      </div>
      <div className="th-see">
        <Preview {...props} part={part} view={view} onView={setView} />
        <p className="small muted th-note">
          <b>{OWN_THEME_PART_LABELS[part]}:</b> {PART_NOTES[part]}{" "}
          {part === "widgets" && !props.one && `They share one style in ${theme.name}, so this changes them all.`}
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the whole theme

/** Accent and font for all of its parts at once. */
export function WholeTheme({
  theme,
  swatches,
  accent,
  onAccent,
  font,
  fonts,
  onFont,
  disabled,
}: {
  theme: string;
  /** The theme's own colour is first. */
  swatches: readonly { readonly name: string; readonly colour: string }[];
  /** Null: its parts don't have the same one. */
  accent: string | null;
  onAccent: (colour: string) => void;
  /** Empty: its parts don't have the same one. */
  font: string;
  fonts: readonly { readonly value: string; readonly label: string }[];
  onFont: (font: string) => void;
  disabled: boolean;
}): ReactElement {
  const ids = useId();
  const input = useRef<HTMLInputElement>(null);
  const custom = accent !== null && !swatches.some((s) => s.colour === accent);
  return (
    <>
      <SettingRow
        title={spell("Accent colour")}
        text="For the whole theme"
        className="ovs-wrap"
        control={(names) => (
          <span className="row ovs-swatches" role="group" aria-labelledby={names["aria-labelledby"]}>
            {swatches.map(({ name, colour }, i) => (
              <button
                key={colour}
                type="button"
                className="ovs-swatch"
                style={{ background: colour }}
                title={i === 0 ? `${name} (${theme}'s own)` : name}
                aria-label={i === 0 ? `${name}, ${theme}'s own` : name}
                aria-pressed={accent === colour}
                disabled={disabled}
                onClick={() => onAccent(colour)}
              />
            ))}
            <button
              type="button"
              className={buttonClass({ variant: "ghost", size: "sm", className: "ovs-custom" })}
              aria-pressed={custom}
              disabled={disabled}
              onClick={() => input.current?.click()}
            >
              {custom && <span className="ovs-swatch ovs-swatch-sm" style={{ background: accent }} aria-hidden="true" />}
              Another…
            </button>
            <input
              ref={input}
              className="ovs-colour-input"
              type="color"
              tabIndex={-1}
              aria-label={spelt`Another accent colour for ${theme}`}
              value={accent ?? swatches[0]!.colour}
              disabled={disabled}
              onChange={(event) => onAccent(event.currentTarget.value.toLowerCase())}
            />
          </span>
        )}
      />
      <SettingRow
        title="Font"
        text="For the whole theme"
        control={(names) => (
          <select
            {...names}
            id={`${ids}-font`}
            className="select ovs-font"
            value={font}
            disabled={disabled}
            onChange={(event) => onFont(event.currentTarget.value)}
          >
            {font === "" && <option value="">More than one</option>}
            {fonts.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        )}
      />
    </>
  );
}

// ---------------------------------------------------------------- the preview

function Preview({
  theme,
  look,
  looks,
  at,
  part,
  name,
  drawn,
  widget,
  onPart,
  view: { all, backdrop },
  onView,
}: ThemeLookProps & { part: OwnThemePart; view: PartsView; onView: (view: PartsView) => void }): ReactElement {
  const [longName, setLongName] = useState(false);
  const [play, setPlay] = useState(0);
  const shares = SHARES_STYLE[lookPlaceType(at)];
  /** One kind of widget, or HTML of its own: as viewers see that one, on its own. */
  const alone = !all && (part === "widgets" || typeof drawn === "object" || shares) ? at : null;
  return (
    <>
      <div className="row wrap th-view">
        <Segmented
          label="Preview"
          options={[{ label: "All together" }, { label: "This part" }]}
          value={all ? 0 : 1}
          onChange={(i) => onView({ all: i === 0, backdrop })}
        />
        <span className="spacer" />
        {!alone && (
          <Segmented
            label="Behind it"
            options={BACKDROPS.map((b) => ({ label: BACKDROP_NAMES[b] }))}
            value={BACKDROPS.indexOf(backdrop)}
            onChange={(i) => onView({ all, backdrop: BACKDROPS[i]! })}
          />
        )}
      </div>
      {alone ? (
        lookPlaceType(alone) === "alert" ? (
          <AlertPreview key={lookPlaceKey(alone)} theme={theme.id} place={alone} drawn={drawn ?? "built-in"} name={name} look={look} />
        ) : (
          widget && <WidgetPreview key={lookPlaceKey(alone)} drawn={drawn ?? "built-in"} widget={widget} name={name} look={look} />
        )
      ) : (
        <>
          <ThemeStage
            look={look}
            backdrop={backdrop}
            className="te-stage"
            label={all ? `${theme.name} on a stream` : `${OWN_THEME_PART_LABELS[part]} in ${theme.name}`}
          >
            {all ? <AllParts part={part} long={longName} play={play} looks={looks} onPick={onPart} /> : <OnePart part={part} long={longName} play={play} />}
          </ThemeStage>
          <SampleButtons onPlay={() => setPlay((n) => n + 1)} long={longName} onLong={() => setLongName((on) => !on)} />
          <p className="small muted">Real size and place on a 1920 × 1080 stream.</p>
        </>
      )}
      {shares && <p className="small muted">{shares}</p>}
    </>
  );
}

function WidgetPreview({ drawn, widget, name, look }: { drawn: PreviewedLook; widget: PreviewedWidget; name: string; look: ThemeLook }): ReactElement {
  const { setItem, stageTest, buttons } = useWidgetTest(widget.type, widget.props);
  return (
    <>
      <LookStage
        layout={widget.layout}
        widget={widget}
        look={drawn}
        label={name}
        test={stageTest}
        theme={look.theme}
        fit={0.7}
        className="wl-close te-close"
        onItem={setItem}
      />
      {buttons}
    </>
  );
}

function SampleButtons({ onPlay, long, onLong }: { onPlay: () => void; long: boolean; onLong: () => void }): ReactElement {
  return (
    <div className="row wrap">
      <button type="button" className="btn sm" onClick={onPlay}>
        <Icon name="play" size="sm" /> Play
      </button>
      <button type="button" className="btn sm" aria-pressed={long} onClick={onLong}>
        <Icon name="type" size="sm" /> Long name
      </button>
    </div>
  );
}

/** An alert with HTML of its own, as it plays in this theme. */
function AlertPreview({
  theme,
  place,
  drawn,
  name,
  look,
}: {
  theme: string;
  place: LookPlace;
  drawn: PreviewedLook;
  name: string;
  look: ThemeLook;
}): ReactElement {
  const state = useTopic("alertLooks.state");
  const { alerts } = useThemeAlerts(theme);
  const clock = useAlertClock();
  const [ask, tryIt] = useTry(clock, firstTry(place, state));
  const long = ask.longName === true;
  return (
    <>
      <AlertStage look={drawn} ask={{ ...ask, ...playsIn(ask, alerts) }} clock={clock} label={name} theme={look.theme} />
      <SampleButtons
        onPlay={() => clock.again()}
        long={long}
        onLong={() => {
          const { longName: _was, ...rest } = ask;
          tryIt(long ? rest : { ...rest, longName: true });
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------- made-up parts

const COUNTER = { label: "Deaths", value: 12 };
const again = (play: number): string | undefined => (play > 0 ? "te-play" : undefined);

function OnePart({ part, long, play }: { part: OwnThemePart; long: boolean; play: number }): ReactElement {
  switch (part) {
    case "alerts":
      return <SampleAlert play={play} sub={long ? LONG_NAME : "Rookwood"} />;
    case "chat":
      return (
        <SampleChat key={play} className={again(play)} lines={SAMPLE_LINES.slice(0, 5).map((l, i) => (long && i === 2 ? { ...l, name: LONG_NAME } : l))} />
      );
    case "now-playing":
      return <SampleNowPlaying key={play} className={again(play)} />;
    case "widgets":
      return (
        <div key={play} className={["te-fill", again(play)].filter(Boolean).join(" ")}>
          <SampleWidget kind="text-label" props={{ card: true, label: "Tonight", text: "Building the workshop" }} box={[640, 492, 640, 96]} />
          <SampleWidget kind="counter" props={COUNTER} box={[1590, 196, 300, 150]} />
          <SampleWidget kind="latest-follower" props={{ label: "Latest follower", name: long ? LONG_NAME : "mossy_owl" }} box={[30, 36, 500, 110]} />
          <SampleGoal />
        </div>
      );
    case "tags":
      return <SampleTag key={play} className={again(play)} name={long ? LONG_NAME : "tin_can_tom"} />;
  }
}

/** Where a kind's own HTML goes among the others. */
const LOOK_AT: Readonly<Partial<Record<LookType, readonly [x: number, y: number]>>> = {
  alert: [0, 0],
  chat: [48, 486],
  "now-playing": [1370, 914],
  goal: [1450, 36],
  "latest-follower": [30, 36],
  "name-tag": [1100, 560],
};

/** A press on one of them opens its settings. The buttons over the settings do the same for the keyboard. */
function AllParts({
  part,
  long,
  play,
  looks,
  onPick,
}: {
  part: OwnThemePart;
  long: boolean;
  play: number;
  looks: ThemeLooksShown | undefined;
  onPick: (p: OwnThemePart) => void;
}): ReactElement {
  const pick = (p: OwnThemePart) => ({
    className: part === p ? "te-picked" : undefined,
    onClick: () => onPick(p),
  });
  const own = (type: LookType, sample: ReactElement): ReactElement => {
    const frame = looks?.frames[type];
    return frame ? (
      <div className="lks-lay" aria-hidden="true">
        <LookPicture type={type} frame={frame} widget={null} theme={looks.theme} label={LOOK_KIND_WORDS[type].one} small whole={LOOK_AT[type] ?? [0, 0]} />
      </div>
    ) : (
      sample
    );
  };
  return (
    <div className="te-fill te-all">
      <div {...pick("widgets")}>
        {own("latest-follower", <SampleWidget kind="latest-follower" props={{ label: "Latest follower", name: "mossy_owl" }} box={[30, 36, 500, 110]} />)}
        {own("goal", <SampleGoal />)}
      </div>
      <div {...pick("chat")}>{own("chat", <SampleChat lines={[SAMPLE_LINES[1]!, SAMPLE_LINES[4]!]} props={{ showBadges: false }} />)}</div>
      {/* On stream it is where the chat is, and only for a moment. */}
      {part === "tags" && <div {...pick("tags")}>{own("name-tag", <SampleTag box={[1100, 560, 772, 300]} name={long ? LONG_NAME : "tin_can_tom"} />)}</div>}
      <div {...pick("now-playing")}>{own("now-playing", <SampleNowPlaying />)}</div>
      <div {...pick("alerts")}>{own("alert", <SampleAlert play={play} sub={long ? LONG_NAME : "Rookwood"} />)}</div>
    </div>
  );
}
