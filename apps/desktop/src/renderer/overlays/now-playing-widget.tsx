/**
 * The Now playing widget's settings in Overlay layouts (S-O03; O-04; decision 99): what its card shows, when and for how
 * long, and the words for a track a viewer asked for. Those are one card's, the same in every layout
 * (`musicSettingsSchema.card`, music.getSettings and music.setSettings); its text size is the layout's own. It follows the
 * overlay's theme and stands where the layout has it, as every widget does. "Show it now" (music.showCard) brings the real one
 * in on the overlay.
 */
import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  MUSIC_SETTINGS_DEFAULTS,
  NOW_PLAYING_LIMITS,
  NOW_PLAYING_SAMPLE,
  NOW_PLAYING_WIDGET_LIMITS,
  parseNowPlayingWidgetProps,
  requestWords,
  type MusicSettingsView,
  type PlayerLayout,
  type PlayerTheme,
  type PlayerWidget,
} from "@showsteward/protocol";
import { Button, Chip, SettingRow, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { NowPlayingStage } from "../music/now-playing-stage.js";
import { cardPreviewState, type CardSettings } from "./now-playing-format.js";
import { NumberRow, SliderRow, TextRow } from "./widget-rows.js";
import { WidgetSplit } from "./widget-split.js";

/** S-M10 "What another app is playing". */
const SOURCES_ROUTE = "#music/sources";

interface CardData {
  /** The card's settings with a change shown at once while it is being saved; null until they are read. */
  readonly card: CardSettings | null;
  readonly save: (change: Partial<CardSettings>) => Promise<void>;
}

function useCardSettings(connection: ConnectionState | null): CardData {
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

/** The card's rows, which are the same in every layout. `canShow`: the open layout has the widget. */
function CardRows({
  connection,
  data,
  canShow,
  several,
}: {
  connection: ConnectionState | null;
  data: CardData;
  canShow: boolean;
  several: boolean;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [showing, setShowing] = useState(false);
  const { save } = data;
  const card = data.card ?? MUSIC_SETTINGS_DEFAULTS.card;
  const disabled = connection !== "connected" || data.card === null;
  // The boxes begin again once the settings are read, so nothing typed is saved over what they are.
  const read = data.card ? "read" : "reading";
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
  return (
    <>
      <SettingRow
        toggles
        title="Show artwork"
        text="Uses the album cover when there is one"
        control={(names) => <Switch {...names} on={card.artwork} disabled={disabled} onChange={(artwork) => void save({ artwork })} />}
      />
      <SettingRow
        toggles
        title="Show artist"
        control={(names) => <Switch {...names} on={card.artist} disabled={disabled} onChange={(artist) => void save({ artist })} />}
      />
      <SettingRow
        title="When to show it"
        control={(names) => (
          <select
            {...names}
            className="select"
            value={card.always ? "always" : "change"}
            disabled={disabled}
            onChange={(e) => void save({ always: e.currentTarget.value === "always" })}
          >
            <option value="change">When the track changes</option>
            <option value="always">Always</option>
          </select>
        )}
      />
      {!card.always && (
        <NumberRow
          key={`seconds-${read}`}
          title="For how long"
          help=""
          value={card.seconds}
          min={NOW_PLAYING_LIMITS.minSeconds}
          max={NOW_PLAYING_LIMITS.maxSeconds}
          whole
          unit="seconds"
          disabled={disabled}
          onCommit={(seconds) => void save({ seconds })}
        />
      )}
      <TextRow
        key={`words-${read}`}
        title="Words for a request"
        help={(typed) => {
          const shown = requestWords(typed, NOW_PLAYING_SAMPLE.requestedBy);
          return `Under the artist when a viewer asked for the track. ${shown ? `It says “${shown}”. ` : ""}Leave it empty to show nothing`;
        }}
        value={card.requestText}
        max={NOW_PLAYING_LIMITS.requestText}
        disabled={disabled}
        onCommit={(requestText) => void save({ requestText })}
      />
      <SettingRow
        title="Show it now"
        text={canShow ? "On your overlay, with a made-up track when nothing is playing" : "Once it's in the layout"}
        control={(names) => (
          <Button {...names} label="Show" icon="play" size="sm" busy={showing} disabled={disabled || !canShow} onClick={() => void showNow()} />
        )}
      />
      <SettingRow
        title="Music in another app"
        text="On Windows it can show that app's title and artist"
        control={
          <a className="btn ghost sm" href={SOURCES_ROUTE}>
            Sources
          </a>
        }
      />
      {several && <p className="small muted ovs-note">These are the same in every layout.</p>}
    </>
  );
}

/** Its settings for a layout that doesn't have it yet: they aren't the layout's, so they can be set first. */
export function NowPlayingCardSettings({ connection, several }: { connection: ConnectionState | null; several: boolean }): ReactElement {
  const data = useCardSettings(connection);
  return (
    <div className="card ovs-settings">
      <CardRows connection={connection} data={data} canShow={false} several={several} />
    </div>
  );
}

export function NowPlayingWidgetPage({
  connection,
  widget,
  theme,
  themeName,
  canvas,
  several,
  ownHtml,
  disabled,
  save,
}: {
  connection: ConnectionState | null;
  widget: PlayerWidget;
  theme: PlayerTheme;
  themeName: string;
  canvas: PlayerLayout["canvas"];
  /** There is more than one layout. */
  several: boolean;
  /** Its preview while its theme has HTML for it. */
  ownHtml: ReactNode;
  disabled: boolean;
  save: (patch: Record<string, unknown>) => Promise<boolean>;
}): ReactElement {
  const data = useCardSettings(connection);
  const parsed = parseNowPlayingWidgetProps({ textSize: widget.props.textSize });
  return (
    <WidgetSplit
      preview={
        ownHtml ?? (
          <div className="col ovs-live">
            <div className="row">
              <h3 className="ovs-cap">Live preview</h3>
              <Chip tone="accent">
                <>{themeName}</>
              </Chip>
            </div>
            <NowPlayingStage state={cardPreviewState(widget, canvas, data.card ?? MUSIC_SETTINGS_DEFAULTS.card, theme)} label={`${themeName} preview`} />
            <p className="small muted">A sample track. On stream the card shows only while music plays to your viewers.</p>
          </div>
        )
      }
    >
      <div className="card ovs-settings">
        <CardRows connection={connection} data={data} canShow several={several} />
        <SliderRow
          title="Text size"
          uses="size"
          help="The whole card grows and shrinks with it"
          value={parsed.ok ? parsed.value.textSize : 100}
          min={NOW_PLAYING_WIDGET_LIMITS.minTextSize}
          max={NOW_PLAYING_WIDGET_LIMITS.maxTextSize}
          unit="%"
          disabled={disabled}
          onCommit={(textSize) => void save({ textSize })}
        />
      </div>
    </WidgetSplit>
  );
}
