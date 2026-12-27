/** The running order as windows see it: the `shows.*` methods. The `shows.state` topic is published by app/core.ts. */
import type { AppMethodHandlers, ShowsResult } from "@showsteward/protocol";
import type { Changed, Pressed, Shows } from "./shows.js";

export type ShowsMethod = Extract<keyof AppMethodHandlers, `shows.${string}`>;

export function createShowsHandlers(shows: Shows): Pick<AppMethodHandlers, ShowsMethod> {
  const result = (did: Changed | Pressed): ShowsResult =>
    did.ok
      ? { ok: true, state: shows.state(), id: "id" in did ? did.id : null }
      : { ok: false, state: shows.state(), reason: did.reason.slice(0, 300), changedElsewhere: "changedElsewhere" in did && did.changedElsewhere === true };
  return {
    "shows.get": () => shows.state(),
    "shows.create": (from) => result(shows.create(from)),
    "shows.save": ({ rev, show }) => result(shows.save(rev, show)),
    "shows.remove": ({ id }) => result(shows.remove(id)),
    "shows.restore": ({ show, at }) => result(shows.restore(show, at)),
    "shows.pick": ({ id }) => result(shows.pick(id)),
    "shows.start": ({ from }) => result(shows.startShow(from)),
    "shows.next": ({ from, in: part }) => result(shows.next(from, part)),
    "shows.back": ({ from, in: part }) => result(shows.back(from, part)),
    "shows.goTo": ({ from, in: part, to }) => result(shows.goTo(from, part, to)),
    "shows.stay": ({ on }) => result(shows.stay(on)),
    "shows.retry": ({ thing }) => result(shows.retry(thing)),
    "shows.end": ({ from }) => result(shows.endShow(from)),
    "shows.answer": async ({ id, answer }) => result(await shows.answer(id, answer)),
    "shows.try": ({ show, part, whileLive }) => shows.tryPart(show, part, whileLive),
  };
}
