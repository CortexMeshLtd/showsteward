/** The Next stream widget's settings in Overlay layouts (S-O23; O-24; decision record 56). */
import type { ReactElement, ReactNode } from "react";
import { NEXT_STREAM_SIZE, NEXT_STREAM_VARIABLE, zoneWords, type PlayerTheme, type PlayerWidget, type ScheduleState } from "@showsteward/protocol";
import { buttonClass, Chip, Icon, SettingRow, Switch } from "@showsteward/ui";
import { useTopic } from "../bridge.js";
import { NowPlayingStage } from "../music/now-playing-stage.js";
import { whenWords } from "../schedule/schedule-format.js";
import { sampleNextStream, widgetPreviewState } from "./stream-widgets-format.js";
import { Help, SliderRow, TextRow, useHelp } from "./widget-rows.js";
import { WidgetSplit } from "./widget-split.js";

const LABEL = "Next stream";

/** The row's line about the streamer's own schedule. */
function nextWords(schedule: ScheduleState | null): string {
  if (!schedule || schedule.status === "reading") return "Reading it from Twitch…";
  if (schedule.status === "signed-out") return "Connect Twitch first";
  if (!schedule.next) return schedule.status === "failed" ? "It could not be read from Twitch" : "Nothing on it, so the widget shows nothing";
  return `Next: ${whenWords(schedule.next.startsAt, schedule.zone)}`;
}

export function NextStreamWidgetPage({
  widget,
  theme,
  themeName,
  ownHtml,
  disabled,
  save,
}: {
  widget: PlayerWidget;
  theme: PlayerTheme;
  themeName: string;
  /** Its preview while its theme has HTML for it. */
  ownHtml: ReactNode;
  disabled: boolean;
  save: (patch: Record<string, unknown>) => Promise<boolean>;
}): ReactElement {
  const schedule = useTopic("schedule.state");
  const { label, streamTitle, category, timeZone, fontSize } = widget.props;
  const zone = schedule?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const own = schedule?.next ?? null;
  const next = own
    ? {
        startsAt: own.startsAt,
        title: own.title,
        category: own.category?.name ?? "",
        zone,
        holidayUntil: schedule?.holiday?.now ? schedule.holiday.until : null,
      }
    : sampleNextStream(Date.now(), zone);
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
            <NowPlayingStage state={widgetPreviewState(widget, theme, { next })} label={`${themeName} preview`} />
            {!own && <p className="small muted">A made-up stream. On stream the widget shows the next one on your own schedule.</p>}
            <div className="card ovs-hint">
              <div className="row top">
                <Icon name="type" size="sm" />
                <div className="grow small">
                  <b>Use it in text</b>
                  <div className="muted">
                    <code>{`{${NEXT_STREAM_VARIABLE}}`}</code> works in text widgets, timed messages and command replies.
                  </div>
                </div>
              </div>
            </div>
          </div>
        )
      }
    >
      <div className="card ovs-settings">
        <TextRow
          title="Title"
          uses="label"
          help="Leave it empty to hide it"
          value={typeof label === "string" ? label : LABEL}
          max={60}
          disabled={disabled}
          onCommit={(to) => void save({ label: to.trim() })}
        />
        <SettingRow
          toggles
          title="Show the stream's title"
          text={useHelp(undefined, "title")}
          control={(names) => <Switch {...names} on={streamTitle !== false} disabled={disabled} onChange={(on) => void save({ streamTitle: on })} />}
        />
        <SettingRow
          toggles
          title="Show the category"
          text={useHelp(undefined, "category")}
          control={(names) => <Switch {...names} on={category !== false} disabled={disabled} onChange={(on) => void save({ category: on })} />}
        />
        <SettingRow
          toggles
          title="Say the time zone"
          text={<Help uses="zone">{`Adds "${zoneWords(zone)}" after the time, for viewers elsewhere`}</Help>}
          control={(names) => <Switch {...names} on={timeZone === true} disabled={disabled} onChange={(on) => void save({ timeZone: on })} />}
        />
        <SliderRow
          title="Text size"
          uses="size"
          help="The whole card grows and shrinks with it"
          value={typeof fontSize === "number" ? fontSize : NEXT_STREAM_SIZE}
          min={24}
          max={200}
          disabled={disabled}
          onCommit={(to) => void save({ fontSize: to })}
        />
        <SettingRow
          title="Your schedule"
          text={nextWords(schedule)}
          control={
            <a className={buttonClass({ size: "sm" })} href="#schedule">
              Open the schedule
            </a>
          }
        />
      </div>
    </WidgetSplit>
  );
}
