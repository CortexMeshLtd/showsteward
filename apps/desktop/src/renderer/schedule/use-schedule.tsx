/** Changing the Twitch schedule from a window: one change at a time, asking Twitch for the permission first when it is missing. */
import { useRef, useState, type ReactNode } from "react";
import type { ScheduleResult, ScheduleStream, TwitchAuthState } from "@showsteward/protocol";
import { useConfirm, useToaster, spell, type ConfirmOptions } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { errorWords, usePermissionAsk } from "../connections/twitch-shared.js";
import { cancelQuestion } from "./schedule-format.js";

type Call = () => Promise<ScheduleResult>;

export interface ScheduleChanges {
  busy: boolean;
  /** Whether Twitch allows changes, asked for now when it doesn't yet. */
  allowed: () => Promise<boolean>;
  ask: (question: ConfirmOptions) => Promise<boolean>;
  /** The answer, to show where it belongs. Null when nothing was sent or nothing came back, which a toast has said. */
  send: (call: Call, failed: string) => Promise<ScheduleResult | null>;
  /** Sends it and says how it went in a toast. `done` null: nothing to say when it worked. */
  run: (call: Call, done: string | null, failed: string) => Promise<boolean>;
  /** Asks first: Twitch has no way back. */
  cancel: (stream: ScheduleStream, zone: string) => Promise<boolean>;
  dialogs: ReactNode;
}

export function useScheduleChanges(auth: TwitchAuthState | null): ScheduleChanges {
  const bridge = useBridge();
  const toaster = useToaster();
  const [needs, askDialog] = usePermissionAsk(auth);
  const [ask, confirmDialog] = useConfirm();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  const send: ScheduleChanges["send"] = async (call, failed) => {
    if (running.current) return null;
    running.current = true;
    setBusy(true);
    try {
      const answer = await call();
      if (answer.ok || answer.feature === null) return answer;
      return (await needs(answer.feature)) ? await call() : null;
    } catch (err) {
      toaster.show({ kind: "problem", title: failed, text: errorWords(err) });
      return null;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const run: ScheduleChanges["run"] = async (call, done, failed) => {
    const answer = await send(call, failed);
    if (!answer) return false;
    if (!answer.ok) toaster.show({ kind: "problem", title: failed, text: answer.reason });
    else if (done !== null || answer.note) toaster.show({ kind: "done", title: done ?? "Done", ...(answer.note ? { text: answer.note } : {}) });
    return answer.ok;
  };

  return {
    busy,
    allowed: () => needs("schedule"),
    ask,
    send,
    run,
    async cancel(stream, zone) {
      const { done, ...question } = cancelQuestion(stream, Date.now(), zone);
      if (!(await needs("schedule")) || !(await ask(question))) return false;
      return run(() => bridge.request("schedule.cancel", { id: stream.id, startsAt: stream.startsAt }), done, spell("The stream was not cancelled"));
    },
    dialogs: (
      <>
        {askDialog}
        {confirmDialog}
      </>
    ),
  };
}

/** The running order that goes with a stream, by name; null for none. */
export const showNameOf = (stream: Pick<ScheduleStream, "show">, shows: readonly { show: { id: string; name: string } }[] | undefined): string | null =>
  shows?.find((s) => s.show.id === stream.show)?.show.name ?? null;
