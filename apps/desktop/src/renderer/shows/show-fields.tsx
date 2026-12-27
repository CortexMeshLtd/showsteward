/** What S-37 and S-38 share: a name that saves itself, and what isn't saved. */
import { useEffect, useRef, useState, type ReactElement } from "react";
import { SHOW_LIMITS } from "@showsteward/protocol";
import { Button, Icon } from "@showsteward/ui";
import type { ShowKeeper } from "./shows-keeper.js";

/** Undo is offered this long. */
export const UNDO_MS = 10_000;

/** A name that saves as it is typed. Left empty, it goes back to what it was. */
export function NameBox({
  label,
  value,
  onChange,
  className,
  select = false,
}: {
  label: string;
  value: string;
  onChange: (name: string) => void;
  className: string;
  /** Starts in the box with the name selected: a part just made. */
  select?: boolean;
}): ReactElement {
  const [typed, setTyped] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (select) box.current?.select();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on arrival
  }, []);
  const empty = typed !== null && typed.trim() === "";
  return (
    <span className="sw-namebox">
      <input
        ref={box}
        className={`input ${className}`}
        type="text"
        autoComplete="off"
        maxLength={SHOW_LIMITS.name}
        aria-label={label}
        aria-invalid={empty ? "true" : undefined}
        value={typed ?? value}
        onChange={(event) => {
          const raw = event.currentTarget.value;
          setTyped(raw);
          if (raw.trim()) onChange(raw.trim());
        }}
        onBlur={() => setTyped(null)}
      />
      {empty && (
        <span className="error" role="status">
          Give it a name.
        </span>
      )}
    </span>
  );
}

/** Says when something isn't saved, and why. Nothing while all is well. */
export function SaveLine({ keeper, online }: { keeper: ShowKeeper; online: boolean }): ReactElement {
  const problem = keeper.problem();
  return (
    <div role="status" className="sw-save">
      {problem !== null ? (
        <div className="row wrap">
          <span className="error">
            <Icon name="alert" size="sm" /> A change isn't saved. {problem}
          </span>
          <Button label="Try again" size="sm" onClick={() => void keeper.settle()} />
          <Button label="Undo it" variant="ghost" size="sm" onClick={() => keeper.undo()} />
        </div>
      ) : !online && keeper.dirty() ? (
        <span className="small muted">ShowSteward's background service isn't running. Your changes are saved when it is back.</span>
      ) : null}
    </div>
  );
}
