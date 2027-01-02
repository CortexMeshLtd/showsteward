/**
 * D-09 (decision record 60): a viewer's points in their card, under the four tiles. Add and Remove open a small
 * field in place (Enter adds, Esc cancels; Remove can't take more than they have). One row for each currency;
 * with viewer points switched off, nothing at all. Follows `points.state`'s version, so it is live.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { placeWords, type PointsViewer } from "@showsteward/protocol";
import { Icon, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { changeProblem, count, readWhole, thisStreamCell } from "./points-format.js";
import { whyNot } from "../shell/why-not.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";

type Balance = PointsViewer["balances"][number];

/** "4th of 1,482 · +95 this stream", or what a viewer with none yet hears. */
export function balanceNote(b: Pick<Balance, "place" | "of" | "thisStream">): string {
  if (b.place === null) return "Earning starts with their first minutes in chat while you're live";
  const stream = b.thisStream === null || b.thisStream === 0 ? "" : ` · ${thisStreamCell(b.thisStream)} this stream`;
  return `${placeWords(b.place)} of ${count(b.of)}${stream}`;
}

export function PointsTile({ who }: { who: { id: string; login: string; name: string } }): ReactElement | null {
  const bridge = useBridge();
  const state = useTopic("points.state");
  const [viewer, setViewer] = useState<PointsViewer | null>(null);
  const [open, setOpen] = useState<{ currency: string; how: "add" | "remove" } | null>(null);
  const version = state?.version ?? -1;
  const on = state?.on ?? false;

  // The newest question wins: an answer to an older one is dropped.
  const asked = useRef(0);
  useEffect(() => {
    if (!on) return;
    const n = ++asked.current;
    bridge.request("points.viewer", { userId: who.id }).then(
      (answer) => n === asked.current && setViewer(answer),
      () => undefined,
    );
  }, [bridge, who.id, on, version]);

  if (!state || !state.on || !viewer || !viewer.on || viewer.balances.length === 0) return null;
  const many = viewer.balances.length > 1;
  const buttons = (b: Balance): ReactElement => (
    <>
      <button type="button" className="btn sm" id={`pt-tile-add-${b.currency}`} onClick={() => setOpen({ currency: b.currency, how: "add" })}>
        <Icon name="plus" size="sm" /> Add
      </button>
      {b.balance > 0 && (
        <button type="button" className="btn sm" id={`pt-tile-remove-${b.currency}`} onClick={() => setOpen({ currency: b.currency, how: "remove" })}>
          <Icon name="minus" size="sm" /> Remove
        </button>
      )}
    </>
  );
  const close = (b: Balance, how: "add" | "remove"): void => {
    setOpen(null);
    requestAnimationFrame(() => (document.getElementById(`pt-tile-${how}-${b.currency}`) ?? document.getElementById(`pt-tile-add-${b.currency}`))?.focus());
  };

  if (!many) {
    const b = viewer.balances[0]!;
    if (open)
      return (
        <div className="tile pt-tile is-open">
          <div className="row">
            <Icon name="coin" size="lg" />
            <div className="grow">
              <span>{b.name}</span>
              <b>{count(b.balance)}</b>
            </div>
          </div>
          <ChangeField who={who} balance={b} how={open.how} onDone={() => close(b, open.how)} />
        </div>
      );
    return (
      <div className="tile pt-tile">
        <Icon name="coin" size="lg" className={b.place === null ? "dim" : undefined} />
        <div className="grow">
          <span>{b.name}</span>
          <b>{count(b.balance)}</b>
          <small>{balanceNote(b)}</small>
        </div>
        {buttons(b)}
      </div>
    );
  }
  return (
    <div className="tile pt-tile is-many">
      {viewer.balances.map((b) => (
        <div key={b.currency} className="col pt-tile-one">
          <div className="row">
            <Icon name="coin" />
            <div className="grow">
              <span>{b.name}</span>
              <b>{count(b.balance)}</b>
            </div>
            {open?.currency !== b.currency && buttons(b)}
          </div>
          {open?.currency === b.currency && <ChangeField who={who} balance={b} how={open.how} onDone={() => close(b, open.how)} />}
        </div>
      ))}
    </div>
  );
}

function ChangeField({
  who,
  balance,
  how,
  onDone,
}: {
  who: { id: string; login: string; name: string };
  balance: Balance;
  how: "add" | "remove";
  onDone: () => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const id = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Opened in place (from a button or a menu, which gives focus back before what was chosen is done): the amount has the keyboard.
  const amountBox = useRef<HTMLInputElement>(null);
  useEffect(() => amountBox.current?.focus(), []);
  const verb = how === "add" ? "Add" : "Remove";
  const n = readWhole(text);

  const go = async (): Promise<void> => {
    const problem = changeProblem(text, how, balance.balance, balance.name);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const answer = await bridge.request("points.change", { currency: balance.currency, who, how, amount: n! });
      if (answer.ok) {
        toaster.show({
          kind: "done",
          title: how === "add" ? `Gave ${who.name} ${count(n!)} ${balance.name}` : `Took ${count(n!)} ${balance.name} from ${who.name}`,
        });
        return onDone();
      }
      setError(answer.reason);
    } catch (err) {
      setError(whyNot(err, NO_ANSWER));
    }
    setBusy(false);
  };
  const keys = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onDone();
    } else if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      void go();
    }
  };
  return (
    <div className="col pt-tile-field" onKeyDown={keys}>
      <div className="row">
        <span className="small muted">{verb}</span>
        <input
          ref={amountBox}
          className="input num pt-amount"
          inputMode="numeric"
          aria-label={`${balance.name} to ${how}`}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={error ? `${id}-why` : undefined}
          value={text}
          onChange={(e) => {
            setText(e.currentTarget.value);
            setError(null);
          }}
        />
        <span className="small muted">{balance.name}</span>
        <span className="spacer" />
        <button type="button" className="btn sm ghost" onClick={onDone}>
          Cancel
        </button>
        <button type="button" className="btn sm primary" disabled={busy} onClick={() => void go()}>
          {n !== null && n > 0 ? `${verb} ${count(n)}` : verb}
        </button>
      </div>
      {error && (
        <span id={`${id}-why`} className="small pt-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
