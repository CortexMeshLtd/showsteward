/**
 * The now-playing widget's page in Widgets (S-O03; O-04): its text size on this layout, and the way to
 * Now-playing display (S-M11), where what it says and when it shows are set, so nothing is set twice.
 */
import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import {
  MUSIC_SETTINGS_DEFAULTS,
  NOW_PLAYING_WIDGET_LIMITS,
  parseNowPlayingWidgetProps,
  type OverlayThemeSettings,
  type OwnTheme,
  type PlayerLayout,
  type PlayerWidget,
} from "@showsteward/protocol";
import { buttonClass, Chip, Icon, SettingRow } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { cardPreviewState, themeInUse, type CardSettings } from "../music/display-format.js";
import { NowPlayingStage } from "../music/now-playing-stage.js";
import { themeNameOf } from "./own-themes-format.js";
import type { LookParts } from "./look-parts.js";
import { SliderRow } from "./widget-rows.js";

export const DISPLAY_ROUTE = "#music/display";

export function NowPlayingWidgetPage({
  connection,
  widget,
  settings,
  own,
  canvas,
  look,
  note,
  disabled,
  save,
}: {
  connection: ConnectionState | null;
  widget: PlayerWidget;
  settings: OverlayThemeSettings;
  own: readonly OwnTheme[];
  canvas: PlayerLayout["canvas"];
  look: LookParts | null;
  /** Under the preview: which layout these settings are for. */
  note?: ReactNode;
  disabled: boolean;
  save: (patch: Record<string, unknown>) => Promise<boolean>;
}): ReactElement {
  const bridge = useBridge();
  const [card, setCard] = useState<CardSettings>(MUSIC_SETTINGS_DEFAULTS.card);
  useEffect(() => bridge.subscribe("music.settings", (now) => setCard(now.card)), [bridge]);
  useEffect(() => {
    if (connection !== "connected") return;
    let live = true;
    // Without an answer the preview shows the card as it is to begin with.
    bridge.request("music.getSettings", {}).then(
      (now) => live && setCard(now.card),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge, connection]);
  const parsed = parseNowPlayingWidgetProps({ textSize: widget.props.textSize });
  const name = themeNameOf(themeInUse(settings, card.theme, own), own) ?? "";
  return (
    <div className="ovs-split">
      <div className="col wl-settings">
        <div className="card ovs-settings">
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
          <SettingRow
            title="What it shows, and when"
            text="Its artwork, artist, theme, how long it stays and the words for a request"
            control={
              <a className={buttonClass({ size: "sm" })} href={DISPLAY_ROUTE}>
                <Icon name="music" size="sm" /> Now-playing display
              </a>
            }
          />
        </div>
        {look?.card}
      </div>
      {look?.preview ?? (
        <div className="col ovs-live">
          <div className="row">
            <h2 className="ovs-cap">Live preview</h2>
            <Chip tone="accent">
              <>{name}</>
            </Chip>
          </div>
          <NowPlayingStage state={cardPreviewState(widget, canvas, card, settings, own)} label={`${name} preview`} />
          <p className="small muted">A sample track. On stream the card shows only while music plays to your viewers.</p>
          {note}
        </div>
      )}
    </div>
  );
}
