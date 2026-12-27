/** What S-53 and S-54 share: the "Used by" column, and a row of "What your rules can use". */
import { useId, type ReactElement } from "react";
import { buttonClass, Icon, SettingRow } from "@showsteward/ui";
import type { LightsUse } from "./lights-format.js";

export function UsedBy({ uses, note, none }: { uses: readonly LightsUse[] | null; note: string; none: string }): ReactElement {
  const id = useId();
  return (
    <section className="col lt-used" aria-labelledby={`${id}-h`}>
      <h2 className="lt-h" id={`${id}-h`}>
        Used by
      </h2>
      {uses === null ? (
        <p className="small muted" role="status">
          Reading your rules and commands…
        </p>
      ) : uses.length === 0 ? (
        <p className="small muted">{none}</p>
      ) : (
        <div className="panel">
          <div className="list" role="list">
            {uses.map((use) => (
              <div className="item" role="listitem" key={use.id}>
                <Icon name={use.command ? "command" : "zap"} size="sm" />
                <div className="grow">
                  <div className="t truncate">{use.title}</div>
                  <div className="s">{use.line}</div>
                </div>
                <a className={buttonClass({ variant: "ghost", size: "sm" })} href={use.href} aria-label={`Open ${use.title}`}>
                  Open
                </a>
              </div>
            ))}
          </div>
        </div>
      )}
      <p className="small muted lt-note">{note}</p>
    </section>
  );
}

/** "Rooms · Office (4 lights), Living room (5), Hallway (2) · 3". Its line is names, so it is drawn as written. */
export function CountRow({ title, text, count }: { title: string; text: string; count: number }): ReactElement {
  return <SettingRow title={title} text={<>{text}</>} control={<span className="num lt-count">{count.toLocaleString("en-GB")}</span>} />;
}
