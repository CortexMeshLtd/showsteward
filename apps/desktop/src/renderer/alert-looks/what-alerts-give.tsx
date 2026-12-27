/** What every alert gives a look (S-O68), from the editor's Values tab. */
import { useId, useRef, useState, type ReactElement } from "react";
import { alertType } from "@showsteward/protocol";
import { autofocus, Button, Dialog, Icon } from "@showsteward/ui";
import { findGives, givesCount } from "./alert-looks-format.js";

const MOMENT_ROWS = [
  [".coming-in", "The way in"],
  [".on-show", "In between"],
  [".going-out", "The way out"],
] as const;
const FIVE = ["{title}", "{main}", "{second}", "{alert}"] as const;
const Var = ({ children, title }: { children: string; title?: string }): ReactElement => (
  <span className="wl-var al-var" title={title}>
    {children}
  </span>
);

export function WhatAlertsGive({ onClose }: { onClose: () => void }): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState("");
  const rows = findGives(typed);
  return (
    <Dialog ref={dialog} className="dialog al-gives" labelledBy={`${id}-title`} onClose={onClose}>
      <div className="row">
        <h2 id={`${id}-title`} className="grow">
          What every alert gives
        </h2>
        <input
          type="search"
          className="input al-gives-find"
          placeholder="Find an alert or a value"
          aria-label="Find an alert or a value"
          ref={autofocus}
          value={typed}
          onChange={(event) => setTyped(event.currentTarget.value)}
        />
        <span className="small muted num al-gives-count" role="status">
          {givesCount(rows.length)}
        </span>
      </div>
      <div className="al-when">
        {MOMENT_ROWS.map(([name, text]) => (
          <div key={name}>
            <code>{name}</code>
            <span>{text}</span>
          </div>
        ))}
      </div>
      <p className="small">
        Every alert has {FIVE.map((name) => [<Var key={name}>{name}</Var>, " "])} and <Var>{"{number}"}</Var>. HTML made with these five works for all of them.
      </p>
      <div className="al-gives-body" tabIndex={0} role="region" aria-label="The list of alerts">
        {rows.length === 0 ? (
          <p className="muted">No alert has that.</p>
        ) : (
          <table className="al-table">
            <thead>
              <tr>
                <th scope="col">Alert</th>
                <th scope="col">Its class</th>
                <th scope="col">Its own values</th>
                <th scope="col">{"{number}"} is</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.kind}>
                  <th scope="row">
                    <Icon name={alertType(row.kind)?.icon ?? "bell"} size="sm" /> {row.label}
                  </th>
                  <td>
                    <code>{row.className}</code>
                  </td>
                  <td>
                    {row.values.map((v) => (
                      <Var key={v.name} title={v.text}>
                        {v.name}
                      </Var>
                    ))}
                  </td>
                  <td>{row.number ? <code>{row.number}</code> : <span className="dim">empty</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="row end">
        <Button label="Done" variant="primary" onClick={() => dialog.current?.close()} />
      </div>
    </Dialog>
  );
}
