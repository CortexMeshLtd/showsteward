/** One line of what is set up (W-16, W-18): the tick, its name and what it is really set to. */
import type { ReactElement, ReactNode } from "react";
import { Icon } from "@showsteward/ui";
import type { SetupFact } from "./setup-facts.js";

export function FactRow({ name, fact, action }: { name: string; fact: SetupFact; action?: ReactNode }): ReactElement {
  const no = fact.state === "no";
  return (
    <div data-state={fact.state}>
      {fact.state === "wait" ? (
        <span className="spin" aria-hidden="true" />
      ) : (
        <Icon name={no ? "min" : fact.state === "look" ? "alert" : "check"} className={fact.state === "look" ? "setup-look" : no ? "no" : "ok"} />
      )}
      <div className="grow">
        <b className={no ? "muted" : undefined}>{name}</b>
        <div className={no ? "dim small" : "muted small"}>{fact.text}</div>
      </div>
      {action}
    </div>
  );
}
