/** What every page of earlier versions has (S-O75, S-O87): the list of them, and the lines that putting one back would change. */
import { useMemo, useRef, type KeyboardEvent, type ReactElement } from "react";
import { Segmented } from "@showsteward/ui";
import { diffLines } from "../widget-looks/suggestion-format.js";
import type { CodeKind, LookSource } from "./looks-format.js";

const KINDS: readonly CodeKind[] = ["html", "css"];

export function VersionList<V extends { readonly number: number }>({
  versions,
  chosen,
  live,
  words,
  onChoose,
}: {
  /** Newest first. */
  versions: readonly V[];
  chosen: number;
  /** The one on stream; null when none of them is. */
  live: number | null;
  words: (version: V) => string;
  onChoose: (number: number) => void;
}): ReactElement {
  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent): void => {
    const at = versions.findIndex((v) => v.number === chosen);
    const last = versions.length - 1;
    const to = { ArrowDown: Math.min(at + 1, last), ArrowUp: Math.max(at - 1, 0), Home: 0, End: last }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    onChoose(versions[to]!.number);
    list.current?.querySelectorAll<HTMLElement>("[role=option]")[to]?.focus();
  };
  return (
    <div className="wl-vlist" role="listbox" aria-label="Versions" ref={list} onKeyDown={onKeyDown}>
      {versions.map((v) => (
        <button
          key={v.number}
          type="button"
          role="option"
          aria-selected={v.number === chosen}
          tabIndex={v.number === chosen ? 0 : -1}
          className="item"
          onClick={() => onChoose(v.number)}
        >
          <span className={v.number === live ? "dot live" : "dot"} aria-hidden="true" />
          <span className="grow">
            <span className="t">Version {v.number}</span>
            <span className="s">{words(v)}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export function VersionDiff({
  title,
  before,
  after,
  kind,
  onKind,
}: {
  title: string;
  before: LookSource;
  /** Null until it is read. */
  after: LookSource | null;
  /** 0: the HTML, 1: the CSS. */
  kind: number;
  onKind: (kind: number) => void;
}): ReactElement {
  const part = KINDS[kind]!;
  const lines = useMemo(() => after && diffLines(before[part], after[part]), [before, after, part]);
  return (
    <>
      <div className="row">
        <h3 className="ovs-cap grow">{title}</h3>
        <Segmented label="Show the lines of" value={kind} options={[{ label: "HTML" }, { label: "CSS" }]} onChange={onKind} />
      </div>
      <div className="wl-diff" tabIndex={0} role="region" aria-label={`${part.toUpperCase()}: lines that change`}>
        <div>
          {lines === null ? null : lines.length > 0 ? (
            lines.map((l, i) => (
              <span key={i} className={`wl-d is-${l.kind}`}>
                {l.kind === "add" && <span className="sr-only">Comes: </span>}
                {l.kind === "del" && <span className="sr-only">Goes: </span>}
                {l.kind === "gap" ? "…" : l.text}
              </span>
            ))
          ) : (
            <span className="wl-d is-gap">Nothing is different here</span>
          )}
        </div>
      </div>
    </>
  );
}
