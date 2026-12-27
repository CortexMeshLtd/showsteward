/** Wheels as windows see them: the `wheels.*` methods. The `wheels.state` topic is published by app/core.ts. */
import type { AppMethodHandlers, WheelsResult } from "@showsteward/protocol";
import type { WheelChanged, Wheels } from "./wheels.js";

export type WheelsMethod = Extract<keyof AppMethodHandlers, `wheels.${string}`>;

export function createWheelsHandlers(wheels: Wheels): Pick<AppMethodHandlers, WheelsMethod> {
  const result = (did: WheelChanged): WheelsResult =>
    did.ok
      ? { ok: true, state: wheels.state(), id: did.id }
      : { ok: false, state: wheels.state(), reason: did.reason.slice(0, 300), changedElsewhere: did.changedElsewhere === true };
  return {
    "wheels.get": () => wheels.state(),
    "wheels.create": ({ name }) => result(wheels.create(name)),
    "wheels.save": ({ rev, wheel }) => result(wheels.save(rev, wheel)),
    "wheels.setOn": ({ id, on }) => result(wheels.setOn(id, on)),
    "wheels.remove": ({ id }) => result(wheels.remove(id)),
    "wheels.restore": ({ wheel, at }) => result(wheels.restore(wheel, at)),
    "wheels.reset": ({ id }) => result(wheels.reset(id)),
    "wheels.spin": ({ id, from }) => wheels.spin(id, from),
    "wheels.try": ({ shares }) => wheels.tryIt(shares),
  };
}
