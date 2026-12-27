/** The Twitch schedule as windows see it: the `schedule.*` methods. The `schedule.state` topic is published by app/core.ts. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import { ScheduleProblem } from "./problems.js";
import type { TwitchSchedule } from "./schedule.js";

export type ScheduleMethod = Extract<keyof AppMethodHandlers, `schedule.${string}`>;

export function createScheduleHandlers(schedule: TwitchSchedule): Pick<AppMethodHandlers, ScheduleMethod> {
  return {
    "schedule.get": () => schedule.state(),
    "schedule.refresh": () => schedule.refresh(),
    "schedule.week": async ({ monday }) => {
      try {
        return await schedule.week(monday);
      } catch (err) {
        if (err instanceof ScheduleProblem) throw new IpcMethodError("unavailable", err.message);
        throw err;
      }
    },
    "schedule.add": ({ form }) => schedule.add(form),
    "schedule.change": ({ was, form, move }) => schedule.change(was, form, move),
    "schedule.cancel": ({ id, startsAt }) => schedule.cancel(id, startsAt),
    "schedule.remove": ({ was }) => schedule.remove(was),
    "schedule.setHoliday": (params) => schedule.setHoliday(params.on ? { from: params.from, until: params.until } : null),
    "schedule.useDue": ({ startsAt }) => schedule.useDue(startsAt),
    "schedule.putBack": ({ back }) => schedule.putBack(back),
  };
}
