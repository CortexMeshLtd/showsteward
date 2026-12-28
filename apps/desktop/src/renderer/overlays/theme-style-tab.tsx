/**
 * The Style tab of the theme editor (S-O06, S-O75): one part's look beside its settings. A kind of widget is drawn as it is on
 * the layout, with its own HTML when it has any; alerts, chat and now playing can also be seen with the other parts.
 */
import { useState, type ReactElement } from "react";
import { lookPlaceType, OWN_THEME_PART_LABELS, type LookPlace, type OwnTheme, type OwnThemePart, type PlayerTheme } from "@showsteward/protocol";
import { Icon, Segmented, useToaster } from "@showsteward/ui";
import { firstTry } from "../alert-looks/alert-look-editor.js";
import { AlertStage, useTry } from "../alert-looks/alert-stage.js";
import { useAlertClock } from "../alert-looks/time-line.js";
import { useTopic } from "../bridge.js";
import { LOOK_KIND_WORDS } from "./look-routes.js";
import { LookStage } from "./look-preview.js";
import { SAMPLE_LINES, SampleAlert, SampleChat, SampleNowPlaying, SampleTag, SampleWidget, ThemeStage, type Backdrop } from "./overlay-preview.js";
import { draftLook, PART_NOTES } from "./own-themes-format.js";
import { useWidgetTest, type PreviewedWidget } from "./theme-html-tab.js";
import { PartSettings } from "./theme-part-settings.js";
import type { ShownHtml, ThemeDesk } from "./use-theme-draft.js";

/** S-O06's "Long name". */
const LONG_NAME = "xX_TheExtremelyLongNameOfDoom_Xx";
const BACKDROPS: readonly Backdrop[] = ["game", "dark", "light"];
const BACKDROP_NAMES: Readonly<Record<Backdrop, string>> = { game: "Game", dark: "Dark", light: "Light" };

interface StyleTabProps {
  readonly desk: ThemeDesk;
  readonly saved: OwnTheme;
  readonly part: OwnThemePart;
  /** What it is about; null for the name tags. */
  readonly place: LookPlace | null;
  readonly shown: ShownHtml | null;
  readonly widget: PreviewedWidget | null;
  /** "Goal bar", "Goal bar: Nether fund". */
  readonly name: string;
  /** "Nether fund", for one of them; null for the kind. */
  readonly one: string | null;
  readonly theme: PlayerTheme;
  readonly filesRoute: string;
  readonly onPart: (part: OwnThemePart) => void;
  readonly parts: PartsView;
  readonly onParts: (parts: PartsView) => void;
}

/** One part or all of them, and what is behind: the editor keeps it, so it stays as another part is opened. */
export interface PartsView {
  readonly all: boolean;
  readonly backdrop: Backdrop;
}

export function ThemeStyleTab({ desk, saved, part, place, shown, widget, name, one, theme, filesRoute, onPart, parts, onParts }: StyleTabProps): ReactElement {
  const toaster = useToaster();
  return (
    <div className="te-style">
      <div className="te-prev">
        {widget?.type === "sound-alert" ? (
          <>
            <WidgetPreview key={shown?.key} shown={shown} widget={widget} name={name} theme={theme} />
            <p className="small muted">
              A sound alert has the style of your alerts, so this changes those too. To change only the sound alert, use HTML. Its words and its corner are in{" "}
              <a href="#sounds/settings">Sounds</a>.
            </p>
          </>
        ) : part === "widgets" && widget ? (
          <>
            <WidgetPreview key={shown?.key} shown={shown} widget={widget} name={name} theme={theme} />
            <p className="small muted">
              Widgets share one style in a theme, so this changes them all. To change only{" "}
              {one === null ? `the ${LOOK_KIND_WORDS[widget.type].each}` : <span translate="no">{one}</span>}, use HTML.
            </p>
          </>
        ) : (
          <PartPreview {...{ desk, saved, part, place, shown, widget, name, theme, onPart, parts, onParts }} />
        )}
      </div>
      <aside className="te-set" aria-label={`${OWN_THEME_PART_LABELS[part]} settings`}>
        <PartSettings
          key={part}
          part={part}
          draft={desk.draft}
          saved={desk.saved}
          origin={saved.origin}
          madeFrom={saved.madeFrom}
          filesRoute={filesRoute}
          change={desk.change}
          toast={(title) => toaster.show({ kind: "info", title })}
        />
      </aside>
    </div>
  );
}

function WidgetPreview({ shown, widget, name, theme }: { shown: ShownHtml | null; widget: PreviewedWidget; name: string; theme: PlayerTheme }): ReactElement {
  const { setItem, stageTest, buttons } = useWidgetTest(widget.type, widget.props);
  return (
    <>
      <LookStage
        layout={widget.layout}
        widget={widget}
        look={shown?.drawn ?? "built-in"}
        label={name}
        test={stageTest}
        theme={theme}
        fit={0.7}
        className="wl-close te-close"
        onItem={setItem}
      />
      {buttons}
    </>
  );
}

/** Alerts, chat, now playing and the name tags: on their own, or with the other parts, which stay on show as another is picked. */
function PartPreview({
  desk: { draft, willPlay },
  saved,
  part,
  place,
  shown,
  widget,
  name,
  theme,
  onPart,
  parts: { all, backdrop },
  onParts,
}: Omit<StyleTabProps, "one" | "filesRoute">): ReactElement {
  const [longName, setLongName] = useState(false);
  const [play, setPlay] = useState(0);
  const called = draft.name || saved.name;
  /** It has HTML of its own, so the sample cards here aren't what viewers see. */
  const html = !all && shown && shown.drawn !== "built-in" && place;
  return (
    <>
      <div className="row wrap">
        <Segmented
          label="Preview"
          options={[{ label: "This part" }, { label: "All parts together" }]}
          value={all ? 1 : 0}
          onChange={(i) => onParts({ all: i === 1, backdrop })}
        />
        <span className="spacer" />
        {!html && (
          <>
            <span className="label" aria-hidden="true">
              Behind it
            </span>
            <Segmented
              label="Behind it"
              options={BACKDROPS.map((b) => ({ label: BACKDROP_NAMES[b] }))}
              value={BACKDROPS.indexOf(backdrop)}
              onChange={(i) => onParts({ all, backdrop: BACKDROPS[i]! })}
            />
          </>
        )}
      </div>
      {html ? (
        lookPlaceType(place) === "alert" ? (
          <AlertPreview key={shown.key} place={place} shown={shown} name={name} theme={theme} set={willPlay} />
        ) : (
          widget && <WidgetPreview key={shown.key} shown={shown} widget={widget} name={name} theme={theme} />
        )
      ) : (
        <>
          <ThemeStage
            look={{ theme: { look: saved.look, accent: null, font: "theme", own: draftLook(draft) }, alertSet: saved.alertSet }}
            backdrop={backdrop}
            className="te-stage"
            label={all ? `All parts of ${called} together` : `${OWN_THEME_PART_LABELS[part]} in ${called}`}
          >
            {all ? <AllParts part={part} long={longName} play={play} onPick={onPart} /> : <OnePart part={part} long={longName} play={play} />}
          </ThemeStage>
          <SampleButtons onPlay={() => setPlay((n) => n + 1)} long={longName} onLong={() => setLongName((on) => !on)} />
        </>
      )}
      <p className="small muted">
        <b className="te-note-name">{OWN_THEME_PART_LABELS[part]}:</b> {PART_NOTES[part]}
      </p>
    </>
  );
}

function SampleButtons({ onPlay, long, onLong }: { onPlay: () => void; long: boolean; onLong: () => void }): ReactElement {
  return (
    <div className="row small te-prev-foot">
      <button type="button" className="btn sm" onClick={onPlay}>
        <Icon name="play" size="sm" /> Play a sample
      </button>
      <button type="button" className="btn sm" aria-pressed={long} onClick={onLong}>
        <Icon name="type" size="sm" /> Long name
      </button>
      <span className="spacer" />
      <span className="muted">
        <Icon name="eye" size="sm" /> Preview only. Nothing reaches your stream until you save.
      </span>
    </div>
  );
}

function AlertPreview({
  place,
  shown,
  name,
  theme,
  set,
}: {
  place: LookPlace;
  shown: ShownHtml;
  name: string;
  theme: PlayerTheme;
  set: ThemeDesk["willPlay"];
}): ReactElement {
  const alerts = useTopic("alertLooks.state");
  const clock = useAlertClock();
  const [ask, tryIt] = useTry(clock, firstTry(place, alerts));
  const long = ask.longName === true;
  return (
    <>
      <AlertStage look={shown.drawn} ask={ask} clock={clock} label={name} theme={theme} set={set} />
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
          <SampleWidget kind="counter" props={COUNTER} box={[1590, 176, 300, 150]} />
          <SampleWidget kind="latest-follower" props={{ label: "Latest follower", name: long ? LONG_NAME : "mossy_owl" }} box={[30, 36, 500, 110]} />
          <SampleWidget kind="goal" props={{ label: "Nether fund", current: 35, target: 100, currency: "GBP" }} box={[1450, 36, 440, 140]} />
        </div>
      );
    case "tags":
      return <SampleTag key={play} className={again(play)} name={long ? LONG_NAME : "tin_can_tom"} />;
  }
}

function AllParts({ part, long, play, onPick }: { part: OwnThemePart; long: boolean; play: number; onPick: (p: OwnThemePart) => void }): ReactElement {
  const pick = (p: OwnThemePart) => ({
    className: part === p ? "te-picked" : undefined,
    onClick: () => onPick(p),
  });
  return (
    <div className="te-fill te-all">
      <div {...pick("alerts")}>
        <SampleAlert play={play} sub={long ? LONG_NAME : "Rookwood"} />
      </div>
      <div {...pick("widgets")}>
        <SampleWidget kind="latest-follower" props={{ label: "Latest follower", name: "mossy_owl" }} box={[30, 36, 500, 110]} />
        <SampleWidget kind="counter" props={COUNTER} box={[1590, 36, 300, 150]} />
      </div>
      <div {...pick("chat")}>
        <SampleChat lines={[SAMPLE_LINES[1]!, SAMPLE_LINES[4]!, { ...SAMPLE_LINES[5]!, text: "nether tonight?" }]} />
      </div>
      <div {...pick("tags")}>
        {/* On stream it is where the chat is, and only for a moment. */}
        <SampleTag box={[1100, 560, 772, 300]} />
      </div>
      <div {...pick("now-playing")}>
        <SampleNowPlaying />
      </div>
    </div>
  );
}
