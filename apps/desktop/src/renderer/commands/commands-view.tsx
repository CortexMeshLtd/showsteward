/**
 * The Commands screens, built to the approved mock-ups (docs/v2/mockups/studio.html):
 *   #commands        the Commands list (S-12)
 *   #commands/new    the command editor for a new command (S-13)
 *   #commands/<id>   the command editor (S-13)
 *   #commands/built-in/<id>  a built-in command's settings (S-29: title, game, clip, marker)
 *   #automation      Automation (S-16): timers (the Core's timed messages) and your rules
 *
 * Everything comes from the Core (`commands.*`, `timedMessages.*`, `rules.*`, and
 * `alerts.catalogue` for the animations a command can play); the Core checks every rule and its
 * words are shown as they are. Commands and timers are rules, so changes from anywhere arrive as
 * `settings.changed` for the area "rules" (the shared settings: "commands"); app.tsx calls
 * `load()`. Both screens share one copy of the lists.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type { AlertsCatalogue, BuiltinCommandId, ChatCommandMessage, CommandsList, RuleView } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";
import { AutomationView } from "./automation-view.js";
import { BuiltinEditor } from "./builtin-editor.js";
import { builtinRouteOf } from "./builtin-format.js";
import { CommandEditor } from "./command-editor.js";
import { CommandsListView, type ListMemory } from "./commands-list.js";
import { RuleEditorScreen } from "../rules/rule-editor.js";
import { useRuleNames } from "../rules/rule-names.js";
import { ruleEditorInstance, ruleRouteOf, type RuleEditorInstance } from "../rules/rule-routes.js";

/** Labels for the rule summaries (S-16 "Your rules"), from `rules.catalogue`. */
export interface RuleLabels {
  events: ReadonlyMap<string, string>;
  actions: ReadonlyMap<string, string>;
}

/** What arrives with the lists, each null when the Core did not answer for it. */
export interface CommandsExtras {
  /** The animations a command can play, by group (the Alerts screens' catalogue). */
  catalogue: AlertsCatalogue | null;
  /** S-16 "Your rules": the streamer's own rules (kind "custom"). */
  rules: RuleView[] | null;
  labels: RuleLabels | null;
}

export type LoadState = { kind: "loading" } | { kind: "error" } | ({ kind: "ready"; data: CommandsList } & CommandsExtras);

export interface CommandsData {
  state: LoadState;
  /** The lists as last loaded, or null. */
  data: () => CommandsList | null;
  /** The animation catalogue, once loaded. */
  catalogue: () => AlertsCatalogue | null;
  /** Fetches the lists again (a call while one runs makes it run once more). */
  load: () => Promise<void>;
  /** Fetches the lists and the animation catalogue again: the streamer's own animations may have changed in the Studio. */
  refresh: () => Promise<void>;
}

/** The commands, timed messages and the streamer's own rules, shared by both screens and kept while another screen shows. */
export function useCommandsData(bridge: ShowStewardBridge, connection: ConnectionState | null): CommandsData {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const store = useRef({
    data: null as CommandsList | null,
    catalogue: null as AlertsCatalogue | null,
    /** The catalogue is to be fetched again. */
    stale: false,
    labels: null as RuleLabels | null,
    rules: null as RuleView[] | null,
    failed: false,
    loading: null as Promise<void> | null,
    again: false,
  });

  const load = useCallback((): Promise<void> => {
    const s = store.current;
    if (s.loading) {
      s.again = true;
      return s.loading;
    }
    const optional = <T,>(run: () => Promise<T>): Promise<T | null> => run().catch(() => null);
    s.loading = (async () => {
      do {
        s.again = false;
        const fresh = s.stale;
        s.stale = false;
        const [list, catalogue, rules, labels] = await Promise.all([
          optional(() => bridge.request("commands.list", {})),
          s.catalogue && !fresh ? Promise.resolve(s.catalogue) : optional(() => bridge.request("alerts.catalogue", {})),
          optional(() => bridge.request("rules.list", { kind: "custom" })),
          s.labels
            ? Promise.resolve(s.labels)
            : optional(async () => {
                const c = await bridge.request("rules.catalogue", {});
                return { events: new Map(c.events.map((e) => [e.type, e.label])), actions: new Map(c.actions.map((a) => [a.name, a.label])) };
              }),
        ]);
        if (list) s.data = list;
        s.failed = list === null;
        // A catalogue that could not be fetched again keeps the last one.
        s.catalogue = catalogue ?? s.catalogue;
        s.labels = labels;
        // Rules that could not be loaded this time keep the last good list.
        if (rules) s.rules = rules.rules;
        setState(
          s.data
            ? { kind: "ready", data: s.data, catalogue: s.catalogue, rules: s.rules, labels: s.labels }
            : s.failed
              ? { kind: "error" }
              : { kind: "loading" },
        );
      } while (s.again);
    })().finally(() => {
      s.loading = null;
    });
    return s.loading;
  }, [bridge]);

  const refresh = useCallback((): Promise<void> => {
    store.current.stale = true;
    return load();
  }, [load]);

  // Fetch again whenever the connection comes back.
  const was = useRef<ConnectionState>("connecting");
  useEffect(() => {
    if (connection === null) return;
    const before = was.current;
    was.current = connection;
    if (connection === "connected" && before !== "connected") void load();
  }, [connection, load]);

  return useMemo(() => ({ state, data: () => store.current.data, catalogue: () => store.current.catalogue, load, refresh }), [state, load, refresh]);
}

const stale = (connection: ConnectionState | null): string | undefined => (connection === null ? undefined : String(connection !== "connected"));

type Shown =
  | { kind: "none" }
  | { kind: "list"; seq: number }
  | { kind: "editor"; seq: number; command: ChatCommandMessage | null }
  | { kind: "builtin"; id: BuiltinCommandId };

export interface CommandsViewProps {
  hash: string;
  commands: CommandsData;
  connection: ConnectionState | null;
  memory: ListMemory;
}

/** #commands and #commands/<id>: the list, or one command's editor. */
export function CommandsView({ hash, commands, connection, memory }: CommandsViewProps): ReactElement {
  const toaster = useToaster();
  const [shown, setShown] = useState<Shown>({ kind: "none" });
  const seq = useRef(0);
  /** The open editor's command id (null for a new one not yet saved), or undefined with no editor. */
  const editorId = useRef<string | null | undefined>(undefined);
  const latest = useRef(commands);
  latest.current = commands;

  useEffect(() => {
    let current = true;
    // S-29: a built-in command's settings (decision record 38).
    const builtin = builtinRouteOf(hash);
    if (builtin) {
      editorId.current = undefined;
      setShown((was) => (was.kind === "builtin" && was.id === builtin ? was : { kind: "builtin", id: builtin }));
      return;
    }
    const target = hash.startsWith("#commands/") ? decodeURIComponent(hash.slice("#commands/".length)) : null;
    if (target === null) {
      editorId.current = undefined;
      setShown({ kind: "list", seq: ++seq.current });
      void latest.current.load();
      return;
    }
    // The editor already open (a new command that has just been saved keeps its editor).
    if (editorId.current !== undefined && (editorId.current === target || (target === "new" && editorId.current === null))) return;
    void (async () => {
      if (!latest.current.data()) await latest.current.load();
      if (!current) return;
      const data = latest.current.data();
      const command = target === "new" ? null : (data?.commands.find((c) => c.id === target) ?? null);
      if (target !== "new" && !command) {
        if (data) toaster.show({ kind: "problem", title: "That command no longer exists" });
        location.hash = "#commands";
        return;
      }
      editorId.current = command?.id ?? null;
      setShown({ kind: "editor", seq: ++seq.current, command });
    })();
    return () => {
      current = false;
    };
  }, [hash, toaster]);

  // The list's heading takes focus each time the list is shown.
  useLayoutEffect(() => {
    if (shown.kind === "list") document.getElementById("commands-title")?.focus({ preventScroll: true });
  }, [shown]);
  // S-29 takes focus on its tabs when it opens; moving between them keeps it there.
  const builtinOpen = shown.kind === "builtin";
  useLayoutEffect(() => {
    if (builtinOpen) document.querySelector<HTMLElement>(".bi-tabs [role=radio][aria-checked=true]")?.focus({ preventScroll: true });
  }, [builtinOpen]);

  return (
    <div className="cmd-host" data-stale={stale(connection)}>
      {shown.kind === "builtin" && <BuiltinEditor id={shown.id} />}
      {shown.kind === "list" && <CommandsList commands={commands} memory={memory} connection={connection} />}
      {shown.kind === "editor" && (
        <CommandEditor
          key={shown.seq}
          command={shown.command}
          data={commands.data}
          catalogue={commands.catalogue}
          reload={commands.load}
          refresh={commands.refresh}
          onSaved={(id) => {
            editorId.current = id;
          }}
        />
      )}
    </div>
  );
}

/**
 * The list (S-12) with the rule editor's names, so a command of several steps is described in the
 * editor's words (UX-060): its animations, sounds, counters, scenes and the rules it runs.
 */
function CommandsList({ commands, memory, connection }: { commands: CommandsData; memory: ListMemory; connection: ConnectionState | null }): ReactElement {
  const { state } = commands;
  const names = useRuleNames(null, state.kind === "ready" ? state.catalogue : null, undefined, connection === null || connection === "connected");
  const labels = { ...names.labels, ...(state.kind === "ready" && state.labels ? state.labels : {}) };
  return <CommandsListView state={state} reload={commands.load} memory={memory} connection={connection} labels={labels} />;
}

/** #automation, and in the Studio window the rule editor under it (#automation/rule/..., S-17). */
export function AutomationScreen({
  commands,
  connection,
  hash = "",
}: {
  commands: CommandsData;
  connection: ConnectionState | null;
  hash?: string;
}): ReactElement {
  const { load } = commands;
  useEffect(() => {
    void load();
  }, [load]);
  const rule = ruleRouteOf(hash);
  // The open editor: a new rule's first save moves the route to its id, and the same editor stays.
  const editor = useRef<RuleEditorInstance | null>(null);
  const editorKeys = useRef(0);
  const next = ruleEditorInstance(editor.current, rule, editorKeys.current + 1);
  if (next && next.key > editorKeys.current) editorKeys.current = next.key;
  editor.current = next;
  if (rule && next) {
    const savedNew = (id: string): void => {
      if (editor.current?.key === next.key) editor.current = { ...editor.current, savedAs: id };
    };
    return (
      <div className="cmd-host" data-stale={stale(connection)}>
        <RuleEditorScreen key={next.key} route={rule} commands={commands} connection={connection} onSavedNew={savedNew} />
      </div>
    );
  }
  return <AutomationView state={commands.state} reload={commands.load} stale={stale(connection)} />;
}
