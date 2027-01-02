/**
 * The built-in commands (decision record 38): S-12's "Built in" section after the list of the
 * streamer's own commands (beside it in a wide window), built to the approved mock-up (docs/v2/mockups/studio.html, S-12). Each
 * row has its On switch, its name (opening S-29), what it does, who can use it (changed straight
 * away), its cooldown, its uses and Edit. A built-in can be switched off and given other names, not
 * deleted.
 *
 * "Two commands can't share a name": when one of the streamer's own commands answers to a built-in's
 * word, a question above the table asks which one to keep (`builtinCommands.resolveClash`).
 *
 * The list comes from `builtinCommands.list` and follows the `builtinCommands.state` topic, which
 * the Core sends after every change from any window, chat or a clash appearing.
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import type { BuiltinCommand, BuiltinCommandId, BuiltinCommandSaveParams, BuiltinCommandsList } from "@showsteward/protocol";
import { Banner, Button, Icon, Switch, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { BUILTIN_INFO, builtinRoute, clashQuestion, rowChoices, waitCell } from "./builtin-format.js";
import { countText, failureText, foldedWait } from "./commands-format.js";
import { pickedRoleNames, useOwnRoles } from "./own-roles.js";

export type BuiltinState = { kind: "loading" } | { kind: "error" } | { kind: "ready"; list: BuiltinCommandsList };

export interface BuiltinData {
  state: BuiltinState;
  reload: () => Promise<void>;
  /** Saves the fields given; resolves with null when saved, else the Core's words. */
  save: (params: BuiltinCommandSaveParams) => Promise<string | null>;
}

/** The built-in commands as the Core last said, kept current by the topic. */
export function useBuiltinCommands(bridge: ShowStewardBridge): BuiltinData {
  const [state, setState] = useState<BuiltinState>({ kind: "loading" });
  const last = useRef<BuiltinCommandsList | null>(null);
  const take = useCallback((list: BuiltinCommandsList): void => {
    last.current = list;
    setState({ kind: "ready", list });
  }, []);
  const reload = useCallback(async (): Promise<void> => {
    try {
      take(await bridge.request("builtinCommands.list", {}));
    } catch {
      if (!last.current) setState({ kind: "error" });
    }
  }, [bridge, take]);
  useEffect(() => {
    void reload();
    return bridge.subscribe("builtinCommands.state", take);
  }, [bridge, reload, take]);
  const save = useCallback(
    async (params: BuiltinCommandSaveParams): Promise<string | null> => {
      try {
        const saved = await bridge.request("builtinCommands.save", params);
        const list = last.current;
        if (list) take({ ...list, commands: list.commands.map((c) => (c.id === saved.id ? saved : c)) });
        return null;
      } catch (err) {
        return failureText(err, "change");
      }
    },
    [bridge, take],
  );
  return { state, reload, save };
}

function BuiltinRow({ command, save }: { command: BuiltinCommand; save: BuiltinData["save"] }): ReactElement {
  const toaster = useToaster();
  const info = BUILTIN_INFO[command.id];
  const name = `!${command.name}`;
  const off = !command.enabled;
  // Shows the change at once; the Core's answer follows.
  const [on, setOn] = useState(command.enabled);
  useEffect(() => setOn(command.enabled), [command.enabled]);
  const [who, setWho] = useState(command.who);
  const whoLabel = rowChoices(command.id).find((c) => c.value === who)?.label ?? who;
  useEffect(() => setWho(command.who), [command.who]);

  async function change(params: Omit<BuiltinCommandSaveParams, "id">, undo: () => void, title: string): Promise<void> {
    const problem = await save({ id: command.id, ...params });
    if (problem) {
      undo();
      toaster.show({ kind: "problem", title, text: problem });
    }
  }

  const dim = (...names: string[]): string => [...names, off && "dim"].filter(Boolean).join(" ");
  const roleNames = pickedRoleNames(command.roles, useOwnRoles());
  return (
    <tr className={off ? "off" : undefined}>
      <td>
        <Switch
          label={name}
          on={on}
          onChange={(enabled) => {
            setOn(enabled);
            void change({ enabled }, () => setOn(!enabled), enabled ? `Could not switch ${name} on` : `Could not switch ${name} off`);
          }}
        />
      </td>
      <td>
        <div className="cmd-nm" title={command.aliases.length ? `${name} ${command.aliases.map((a) => `!${a}`).join(" ")}` : name}>
          <a className={dim("mono", "cmd-name")} href={builtinRoute(command.id)}>
            <b>{name}</b>
          </a>
          {command.aliases.length > 0 && (
            <span className="cmd-als">
              {command.aliases.map((a) => (
                <span key={a} className="dim small mono cmd-alias">
                  {` !${a}`}
                </span>
              ))}
            </span>
          )}
        </div>
      </td>
      <td className={dim("small", "cmd-does")}>
        <div className="cmd-does-line" title={info.does}>
          <Icon name={info.icon} size="sm" /> <span className="cmd-cut">{info.does}</span>
        </div>
        <span className="cmd-sub">
          <span className="bi-sub-who">{whoLabel} · </span>
          {foldedWait(waitCell(command.waitSeconds, command.id))}
        </span>
      </td>
      <td className="bi-who-cell">
        <select
          className="select bi-who"
          aria-label={info.whoAria}
          value={who}
          onChange={(event) => {
            const before = who;
            const next = event.currentTarget.value;
            setWho(next);
            void change({ who: next }, () => setWho(before), `Could not change who can use ${name}`);
          }}
        >
          {rowChoices(command.id).map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        {who !== "everyone" && roleNames.length > 0 && <div className="small muted">or anyone with {roleNames.join(", ")}</div>}
      </td>
      <td className={dim("small", "num", "cmd-cooldown")}>{waitCell(command.waitSeconds, command.id)}</td>
      <td className={dim("num", "cmd-uses")}>{countText(command.uses)}</td>
      <td>
        <div className="row end cmd-row-actions">
          <a className="btn sm" href={builtinRoute(command.id)} aria-label={`Edit ${name}`}>
            Edit
          </a>
        </div>
      </td>
    </tr>
  );
}

/** One question for each word a built-in shares with one of the streamer's own commands (S-12, and S-35 for !permit). */
export function ClashQuestions({ commands }: { commands: BuiltinCommand[] }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const [busy, setBusy] = useState<string | null>(null);
  const clashes = commands.flatMap((c) => c.clashes.map((clash) => ({ id: c.id, clash })));
  if (clashes.length === 0) return null;

  async function resolve(id: BuiltinCommandId, word: string, keep: "builtin" | "mine"): Promise<void> {
    setBusy(`${id}/${word}`);
    try {
      await bridge.request("builtinCommands.resolveClash", { id, word, keep });
      toaster.show({
        kind: "done",
        title: keep === "builtin" ? `The built-in !${id} now answers to !${word}` : `Your command now answers to !${word}`,
        text:
          keep === "builtin"
            ? "Your command with that name is switched off."
            : word === id
              ? `The built-in !${id} is switched off.`
              : `!${word} is no longer another name for !${id}.`,
      });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Nothing was changed", text: failureText(err, "change") });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="col bi-clashes" role="group" aria-label="Commands that share a name">
      {clashes.map(({ id, clash }) => {
        const q = clashQuestion(clash, id);
        const key = `${id}/${clash.word}`;
        return (
          <Banner
            key={key}
            tone="warn"
            title={q.title}
            text={q.text}
            asWritten
            actions={
              <>
                <Button label="Keep the built-in" size="sm" busy={busy === key} onClick={() => void resolve(id, clash.word, "builtin")} />
                <Button label={q.mine} asWritten size="sm" variant="primary" busy={busy === key} onClick={() => void resolve(id, clash.word, "mine")} />
              </>
            }
          />
        );
      })}
    </div>
  );
}

/** S-12 "Built in": the built-in commands. */
export function BuiltinSection(): ReactElement {
  const bridge = useBridge();
  const data = useBuiltinCommands(bridge);
  const { state } = data;
  let body: ReactElement;
  if (state.kind === "loading")
    body = (
      <div className="empty">
        <span className="spinner" aria-hidden="true" />
        <p>Loading the built-in commands…</p>
      </div>
    );
  else if (state.kind === "error")
    body = (
      <Banner
        tone="warn"
        title="The built-in commands could not be loaded"
        text="ShowSteward's background service did not answer. They load again as soon as it does."
        actions={<Button label="Try again" size="sm" onClick={() => void data.reload()} />}
      />
    );
  else
    body = (
      <>
        <ClashQuestions commands={state.list.commands} />
        <div className="panel">
          <table className="table cmd-table cmd-list bi-table">
            <caption className="sr-only">Built-in commands</caption>
            <thead>
              <tr>
                <th scope="col" className="cmd-col-on">
                  On
                </th>
                <th scope="col" className="cmd-col-name">
                  Command
                </th>
                <th scope="col">What it does</th>
                <th scope="col" className="bi-col-who">
                  Who can use it
                </th>
                <th scope="col" className="cmd-col-cooldown">
                  Cooldown
                </th>
                <th scope="col" className="cmd-col-uses">
                  Uses
                </th>
                <th scope="col" className="bi-col-acts">
                  <span className="sr-only">Edit</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {state.list.commands.map((command) => (
                <BuiltinRow key={command.id} command={command} save={data.save} />
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  return (
    <section className="bi-section" aria-labelledby="builtin-title">
      <div className="bi-head">
        <h2 id="builtin-title" className="sec-title">
          Built in
        </h2>
        <p className="muted small bi-intro">
          Commands ShowSteward does for you. They can be switched off and given other names, but not deleted. Only the people you choose can use them.
        </p>
      </div>
      {body}
    </section>
  );
}
