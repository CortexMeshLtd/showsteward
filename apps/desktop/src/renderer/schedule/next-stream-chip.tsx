/** D-44: the next stream in the top bar while the channel is offline, where the next ad is while it is live. */
import type { ReactElement } from "react";
import type { ScheduleState, ShowsState, TwitchAuthState } from "@showsteward/protocol";
import { Button, Icon } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { useNow } from "../connections/use-now.js";
import { Popover } from "../shell/popover.js";
import { chipWords, detailWords, holidayWords, untilWords, whenWords } from "./schedule-format.js";
import { showNameOf, useScheduleChanges, type ScheduleChanges } from "./use-schedule.js";

export function NextStreamChip({ offline, auth }: { offline: boolean; auth: TwitchAuthState | null }): ReactElement | null {
  const state = useTopic("schedule.state");
  const shows = useTopic("shows.state");
  const changes = useScheduleChanges(auth);
  const now = useNow(offline ? 60_000 : null);
  const chip = offline && state ? chipWords(state, now) : null;
  return (
    <>
      {state && chip && <NextStreamPopover state={state} chip={chip} now={now} shows={shows} changes={changes} />}
      {changes.dialogs}
    </>
  );
}

function NextStreamPopover({
  state,
  chip,
  now,
  shows,
  changes,
}: {
  state: ScheduleState;
  chip: NonNullable<ReturnType<typeof chipWords>>;
  now: number;
  shows: ShowsState | null;
  changes: ScheduleChanges;
}): ReactElement {
  const bridge = useBridge();
  const { next, zone } = state;
  const open = (close: () => void): void => {
    close();
    void bridge.windows.open("studio", "#schedule");
  };
  const holiday = chip.holiday && state.holiday ? holidayWords(state.holiday) : null;
  const uses = next && showNameOf(next, shows?.shows);
  return (
    <Popover
      id="next-stream-button"
      trigger={
        <>
          <Icon name={holiday ? "sun" : "calendar"} size="sm" />
          <span>
            <span className="adchip-words">{chip.words}</span> <b className="num">{chip.bold}</b>
          </span>
        </>
      }
      triggerClass="adchip"
      triggerLabel={`${chip.words} ${chip.bold}`}
      label={holiday ? "Your holiday" : "Next stream"}
      className="next-pop"
    >
      {(close) => (
        <div className="col next-card">
          {holiday ? (
            <>
              <h3>{holiday.title}</h3>
              <p className="small muted">{holiday.text}</p>
            </>
          ) : (
            next && (
              <>
                <div className="row">
                  <h3 className="grow">Next stream</h3>
                  <span className="muted small">{untilWords(next.startsAt, now, zone)}</span>
                </div>
                <div>
                  <b className="sch-when">{whenWords(next.startsAt, zone)}</b>
                  <div className="muted">{detailWords(next)}</div>
                  {uses && (
                    <div className="muted small next-uses">
                      <Icon name="flag" size="sm" /> Uses {uses}
                    </div>
                  )}
                </div>
              </>
            )
          )}
          <div className="row wrap">
            {holiday ? (
              <Button
                label="I'm back"
                size="sm"
                onClick={() => {
                  close();
                  void changes.run(() => bridge.request("schedule.setHoliday", { on: false }), "Your holiday is off on Twitch", "Your holiday is still on");
                }}
              />
            ) : (
              next?.canCancel && (
                <Button
                  label="Cancel this one"
                  size="sm"
                  onClick={() => {
                    close();
                    void changes.cancel(next, zone);
                  }}
                />
              )
            )}
            <span className="spacer" />
            <Button label="Open the schedule" size="sm" variant="ghost" onClick={() => open(close)} />
          </div>
        </div>
      )}
    </Popover>
  );
}
