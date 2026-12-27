/** D-44 in the running order panel: the show picked from the Twitch schedule, with its title and category offered. */
import type { ReactElement } from "react";
import { Button, Icon } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { useNow } from "../connections/use-now.js";
import { dueWords } from "./schedule-format.js";
import { useScheduleChanges } from "./use-schedule.js";

export function DueLine({ connection, pickedShow }: { connection: ConnectionState | null; pickedShow: string | null }): ReactElement | null {
  const bridge = useBridge();
  const state = useTopic("schedule.state");
  const changes = useScheduleChanges(useTopic("twitch.auth"));
  const due = connection === "connected" ? (state?.due ?? null) : null;
  const now = useNow(due ? 60_000 : null);
  const line = due && state ? dueWords(due, due.stream.show !== null && due.stream.show === pickedShow, now, state.zone) : null;
  const startsAt = due?.stream.startsAt ?? 0;
  return (
    <>
      {line && (
        <div className="due-line">
          <Icon name="calendar" size="sm" />
          <span className="grow">
            {line.words}
            {line.still && (
              <>
                {" "}
                <b>{line.still}</b>
              </>
            )}
            {line.end}
          </span>
          {line.use && (
            <Button
              label={line.use}
              asWritten
              size="sm"
              busy={changes.busy}
              onClick={() =>
                void changes.run(
                  () => bridge.request("schedule.useDue", { startsAt }),
                  "Title and category are now the schedule's",
                  "Your title and category were not changed",
                )
              }
            />
          )}
        </div>
      )}
      {changes.dialogs}
    </>
  );
}
