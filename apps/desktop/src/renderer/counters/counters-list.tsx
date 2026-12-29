/**
 * S-27 Counters (Studio, Alerts and chat): every counter with − and + to change it, where it shows on
 * stream, its chat command and who may change it, and Edit. "New counter" opens S-28 for a new one.
 * Counts follow `counters.state`, so a change from chat or the dashboard shows here at once.
 *
 * The "Hotkeys and deck" column shows the counter's first hotkey (S-28 sets them) and how many web deck
 * buttons it has (S-22), as "Ctrl Alt D · 1 button"; or None.
 */
import type { ReactElement } from "react";
import { Badge, Banner, Button, EmptyState, Icon, PageHeader, spell } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { counterButtons } from "../decks/decks-format.js";
import { KeyCaps, useHotkeys } from "../hotkeys/hotkey-parts.js";
import { COUNTER_HOTKEY_ACTIONS, counterRow, keyCaps } from "../hotkeys/hotkeys-format.js";
import { useCounterChange, type CountersData } from "./counters-data.js";
import { countOf, numberText, POSITION_LABELS, roleBadges, stepText } from "./counters-format.js";

export function CountersListView({ data }: { data: CountersData }): ReactElement {
  const bridge = useBridge();
  const change = useCounterChange(bridge, data.put);
  const hotkeys = useHotkeys();
  const deck = useTopic("deck.state");
  const list = data.list;
  const full = list !== null && list.counters.length >= list.max;

  let body: ReactElement;
  if (!list) {
    body =
      data.state.kind === "error" ? (
        <Banner
          tone="warn"
          title="Your counters could not be loaded"
          text="ShowSteward's background service did not answer. They load again as soon as it does."
          actions={<Button label="Try again" size="sm" onClick={() => void data.reload()} />}
        />
      ) : (
        <div className="empty">
          <span className="spinner" aria-hidden="true" />
          <p>Loading your counters…</p>
        </div>
      );
  } else if (list.counters.length === 0) {
    body = (
      <EmptyState
        icon="hash"
        title="No counters yet"
        text="A counter keeps a number during your stream, such as deaths or wins, and can show it on stream."
        action={
          <a className="btn sm primary" href="#counters/new">
            <Icon name="plus" size="sm" />
            <span>New counter</span>
          </a>
        }
      />
    );
  } else {
    body = (
      <table className="table ctr-table">
        <caption className="sr-only">Your counters</caption>
        <thead>
          <tr>
            <th scope="col">Counter</th>
            <th scope="col">Count</th>
            <th scope="col">On stream</th>
            <th scope="col">Chat</th>
            <th scope="col">Hotkeys and deck</th>
            <th scope="col">
              <span className="sr-only">Edit</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {list.counters.map((c) => {
            const who = roleBadges(c.chat.changeBy);
            return (
              <tr key={c.id} data-counter={c.id}>
                <td>
                  <a className="ctr-name" href={`#counters/${c.id}`}>
                    <b>{c.name}</b>
                  </a>
                  <div className="small muted">{stepText(c.step)}</div>
                </td>
                <td>
                  <div className="ctr-step">
                    <Button
                      icon="min"
                      iconOnly
                      variant="ghost"
                      size="sm"
                      title={`Take ${numberText(c.step)} away`}
                      label={`Take ${numberText(c.step)} away from ${c.name}`}
                      asWritten
                      disabled={c.value <= c.min}
                      onClick={() => void change({ id: c.id, op: "subtract" })}
                    />
                    <span className="v num" aria-label={`${c.name}: ${numberText(c.value)}`}>
                      {numberText(c.value)}
                    </span>
                    <Button
                      icon="plus"
                      iconOnly
                      variant="ghost"
                      size="sm"
                      title={`Add ${numberText(c.step)}`}
                      label={`Add ${numberText(c.step)} to ${c.name}`}
                      asWritten
                      onClick={() => void change({ id: c.id, op: "add" })}
                    />
                  </div>
                </td>
                <td className={c.onStream ? "small" : "small dim"}>
                  <Icon name={c.onStream ? "eye" : "eyeoff"} size="sm" /> {c.onStream ? spell(POSITION_LABELS[c.onStream.position]) : "Not on stream"}
                </td>
                <td className={c.chat.enabled ? "small" : "small dim"}>
                  {c.chat.enabled ? (
                    <>
                      <span className="mono">
                        {list.prefix}
                        {c.chat.command}
                      </span>{" "}
                      ·{" "}
                      {who.badges.map((b) => (
                        <Badge key={b} kind={b}>
                          {b === "vip" ? "VIPs" : "mods"}
                        </Badge>
                      ))}
                      {who.words}
                    </>
                  ) : (
                    "No command"
                  )}
                </td>
                <CounterKeysCell
                  keys={COUNTER_HOTKEY_ACTIONS.map((a) => counterRow(hotkeys, c.id, a)?.keys ?? null).filter((k): k is string => k !== null)}
                  buttons={counterButtons(deck, c.id).length}
                />
                <td>
                  <div className="row end">
                    <a className="btn sm" href={`#counters/${c.id}`} aria-label={`Edit ${c.name}`}>
                      Edit
                    </a>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  }

  return (
    <section className="ctr-page" aria-labelledby="counters-title">
      <PageHeader
        title="Counters"
        headingId="counters-title"
        lead="Numbers you keep during a stream, such as deaths, wins or boss attempts. Each one can show on stream, and you change it from the dashboard or chat."
        actions={
          <>
            {list && (
              <span className="chip" title={`ShowSteward keeps up to ${list.max} counters`}>
                {countOf(list.counters.length)}
              </span>
            )}
            <a
              className="btn primary"
              href={full ? undefined : "#counters/new"}
              aria-disabled={full ? "true" : undefined}
              title={full ? "ShowSteward keeps up to 50 counters. Delete one you no longer use first." : undefined}
            >
              <Icon name="plus" size="sm" />
              <span>New counter</span>
            </a>
          </>
        }
      />
      <div className="panel ctr-list-panel">{body}</div>
      <p className="small dim ctr-foot">
        A count is saved the moment it changes, stored locally on this computer where we have no access to it, so it is still there after a restart. Tests never
        change a real count. To change counts while you are live, use the Counters panel in the main window.
      </p>
    </section>
  );
}

/** S-27's "Hotkeys and deck": the first hotkey ("Ctrl Alt D"), with how many more, then the deck buttons ("· 1 button"); or None. */
function CounterKeysCell({ keys, buttons }: { keys: readonly string[]; buttons: number }): ReactElement {
  const first = keys[0];
  const deck = buttons === 1 ? "1 button" : `${buttons} buttons`;
  if (!first) return buttons > 0 ? <td className="small muted">{deck}</td> : <td className="small dim">None</td>;
  return (
    <td className="small">
      <KeyCaps caps={keyCaps(first)} />
      {keys.length > 1 && <span className="muted"> · {keys.length - 1} more</span>}
      {buttons > 0 && <span className="muted"> · {deck}</span>}
    </td>
  );
}
