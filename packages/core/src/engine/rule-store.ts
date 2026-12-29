/**
 * The rule store (task 5.1): rules kept in the `rules` settings area, so they get the settings
 * module's atomic writes, rolling backups, migrations and credential guard. Add, update, remove,
 * enable, disable, reorder, and export or import a rule set as one JSON document.
 *
 * Order matters: the engine checks rules in this order, and every matching rule runs.
 */
import { randomUUID } from "node:crypto";
import { decodeJson, forAnotherComputerTree } from "@showsteward/protocol";
import type { Clock, Logger } from "../ports/index.js";
import { RUN_RULE_ACTION } from "./engine.js";
import { defineArea, SettingsError, type Settings } from "../settings/index.js";
import {
  MAX_RULES,
  parseRule,
  parseRuleList,
  RULE_SET_FORMAT,
  RULES_SCHEMA_VERSION,
  RuleValidationError,
  upgradeRuleV1,
  type ActionNode,
  type Condition,
  type Rule,
  type RuleInput,
  type RuleKind,
  type RuleSetDocument,
} from "./rules.js";

export { RULE_SET_FORMAT, type RuleSetDocument };

/**
 * Version 1 to 2: each rule's one `trigger` (with `also`) becomes the list `triggers`
 * (protocol `upgradeRuleV1`); the new fields take their defaults when the rules are read.
 */
export function upgradeRulesV1(data: unknown): unknown {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return data;
  const d = data as { rules?: unknown };
  return Array.isArray(d.rules) ? { ...d, rules: d.rules.map(upgradeRuleV1) } : data;
}

/**
 * The `rules` area's version. 3: reward animations play on the Full-screen effects lane (O-06:
 * "Reward effects share the same track as command animations"). 4: an alert's theme says what it plays (decision 92). The
 * rules themselves are moved with the themes (../theme-alerts), so nothing is changed here: the number only keeps a version
 * from before from reading them as its own, where such an alert would show nothing. Rule files keep their own
 * version (RULES_SCHEMA_VERSION), which this change does not touch.
 */
export const RULES_AREA_VERSION = 4;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Every "overlay.animation" step on the Alerts lane (or with no lane, which is Alerts) moved to Full-screen effects. */
function animationStepsToEffects(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(animationStepsToEffects);
  if (!isObj(node)) return node;
  if (node.type === "action" && node.action === "overlay.animation" && isObj(node.params) && (node.params.lane ?? "alerts") === "alerts") {
    return { ...node, params: { ...node.params, lane: "effects" } };
  }
  return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, key === "params" ? value : animationStepsToEffects(value)]));
}

/**
 * Version 2 to 3, once at load: channel point reward rules saved while their animations still
 * went on the Alerts lane move them to the Full-screen effects lane, where reward animations play
 * since O-06 (with the "Rookwood redeemed Hydrate!" tag). Other kinds of rule are untouched.
 */
export function rewardAnimationsToEffects(data: unknown): unknown {
  if (!isObj(data) || !Array.isArray(data.rules)) return data;
  return {
    ...data,
    rules: (data.rules as unknown[]).map((rule): unknown =>
      isObj(rule) && rule.kind === "reward" ? { ...rule, actions: animationStepsToEffects(rule.actions) } : rule,
    ),
  };
}

export interface RulesSettings {
  rules: Rule[];
}

/**
 * The `rules` settings area. The integrator registers it with the Core's other areas
 * (packages/core/src/app/areas.ts, `coreAreas`).
 */
export const rulesArea = defineArea<RulesSettings>({
  name: "rules",
  version: RULES_AREA_VERSION,
  defaults: { rules: [] },
  parse(data) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("rules settings must be an object");
    return { rules: parseRuleList((data as { rules?: unknown }).rules ?? [], "rules") };
  },
  migrations: [
    { from: 1, migrate: upgradeRulesV1 },
    { from: 2, migrate: rewardAnimationsToEffects },
    { from: 3, migrate: (data) => data },
  ],
  // Decision record 63: a program chosen on this PC never travels in a set-up file or a support bundle, and one
  // in a set-up file is not taken in (S-17-run: the step arrives with no program chosen, and needs a look).
  // A web request comes in held until it is looked at, with any key in it left out (WEB5-1, WEB5-4).
  forExport: (value) => ({ rules: value.rules.map(forAnotherComputer) }),
});

/** A rule as it leaves this PC, or comes in from a file: what belongs to this PC taken out, and web requests held (protocol web-travel.ts). */
export const forAnotherComputer = (rule: Rule): Rule => ({ ...rule, actions: forAnotherComputerTree(rule.actions) });

/** Largest rule file ShowSteward will read. */
export const MAX_RULE_SET_BYTES = 2 * 1024 * 1024;

export type RuleStoreErrorCode =
  | "not-found"
  | "invalid-rule"
  | "too-many"
  /** A rule would hold a password, token or key. Those belong in the secret store. */
  | "secret-in-rule"
  /** The rules file is from a newer ShowSteward; nothing can be changed until it is updated. */
  | "read-only"
  /** The rules file could not be read yet; nothing is saved over it until it can be. */
  | "unreadable"
  /** The rule was changed since the version the save was made from. */
  | "changed-since"
  | "import-invalid"
  | "import-too-new"
  | "import-too-large"
  | "write-failed";

/** What a save made from an older version of a rule, alert or command is told. */
export const CHANGED_SINCE_TEXT = "This was changed somewhere else after you opened it, so nothing was saved.";

/** Every message is plain words a streamer can read. */
export class RuleStoreError extends Error {
  readonly code: RuleStoreErrorCode;
  constructor(code: RuleStoreErrorCode, message: string) {
    super(message);
    this.name = "RuleStoreError";
    this.code = code;
  }
}

export interface RuleImportResult {
  /** How many rules the file held. */
  imported: number;
  /** "add" mode: rules whose id was taken were given a new one (old id -> new id). */
  renamedIds: Record<string, string>;
}

export interface RuleStore {
  /** All rules in order, or only one kind (for the Alerts, Commands, Rewards and Automation screens). */
  list(kind?: RuleKind): readonly Rule[];
  get(id: string): Rule | null;
  /** Adds at the end. Resolves with the saved rule once it is on disk. */
  add(input: RuleInput): Promise<Rule>;
  /**
   * Adds several rules at the end in one save, each with the id given (a module moving its own
   * items into the store keeps their ids). Refuses an id already used.
   */
  addMany(inputs: readonly (RuleInput & { id: string })[]): Promise<Rule[]>;
  /**
   * Replaces the given fields. The id and creation time never change. `readAt` is the
   * `meta.updatedAt` of the version the changes were made from: if the rule has changed since, it is
   * left as it is ("changed-since"). Without it the rule is replaced whatever it holds.
   */
  update(id: string, changes: Partial<RuleInput>, readAt?: number): Promise<Rule>;
  /** The same for several rules in one save: all of them change, or none does. */
  updateMany(changes: readonly (Partial<RuleInput> & { id: string })[]): Promise<void>;
  remove(id: string): Promise<void>;
  setEnabled(id: string, enabled: boolean): Promise<Rule>;
  /** Moves one rule to a position (0 is first). */
  move(id: string, toIndex: number): Promise<void>;
  /** Sets the whole order. `ids` must name every rule exactly once. */
  reorder(ids: readonly string[]): Promise<void>;
  /** All rules, or the given ones, as one document. */
  exportRules(ids?: readonly string[]): RuleSetDocument;
  exportRulesText(ids?: readonly string[]): string;
  /**
   * Reads an exported rule set. "replace" swaps the whole set; "add" appends, giving clashing ids
   * new ones. Nothing changes unless the whole file is good. Refuses files from a newer ShowSteward.
   */
  /** `check` sees the rules before any is kept, and throws to refuse them all. */
  importRules(text: string, options?: { mode?: "replace" | "add"; check?: (rules: readonly Rule[]) => void }): Promise<RuleImportResult>;
  /** Called after every change with the new list. */
  subscribe(listener: (rules: readonly Rule[]) => void): () => void;
}

export interface RuleStoreDeps {
  /** Opened, with `rulesArea` registered. */
  settings: Settings;
  clock: Clock;
  logger: Logger;
  newId?: () => string;
}

/** "cooldownSeconds" -> "cooldown seconds" */
const fieldWords = (field: string): string => field.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/**
 * Where a rule is wrong, in words a streamer can read: "rules[2].triggers[0].command.name: must be…"
 * is "rule 3, trigger 1, command name: must be…". A step's own place is left as "an action": the
 * rule editor shows the problem beside it. `value` is the rule (or the list of rules) checked.
 */
function plainPath(message: string, value: unknown): string {
  const match = /^([\w[\].]+): ([\s\S]*)$/.exec(message);
  if (!match) return message;
  let path = (match[1] ?? "").replace(/^rule(\.|$)/, "");
  let rule = value;
  const where: string[] = [];
  const take = (pattern: RegExp): number | null => {
    const found = pattern.exec(path);
    if (!found) return null;
    path = path.slice(found[0].length);
    return Number(found[1]);
  };
  const listed = take(/^rules\[(\d+)\]\.?/);
  if (listed !== null) {
    where.push(`rule ${listed + 1}`);
    rule = Array.isArray(value) ? (value[listed] as unknown) : undefined;
  }
  const trigger = take(/^triggers\[(\d+)\]\.?/);
  if (trigger !== null) where.push(`trigger ${trigger + 1}`);
  const check = take(/^conditions\[(\d+)\]\.?/);
  if (check !== null) {
    // "Any check passes" is one group round every check: its members are the checks on screen.
    const inner = take(/^conditions\[(\d+)\]\.?/);
    const only = isObj(rule) && Array.isArray(rule.conditions) && rule.conditions.length === 1;
    where.push(`check ${(inner !== null && only ? inner : check) + 1}`);
  }
  if (path.startsWith("actions")) {
    where.push("an action");
    path = "";
  }
  const field = path
    .replace(/\[\d+\]/g, "")
    .split(".")
    .filter(Boolean)
    .map(fieldWords)
    .join(" ");
  if (field) where.push(field);
  return where.length > 0 ? `${where.join(", ")}: ${match[2] ?? ""}` : (match[2] ?? "");
}

/**
 * A rule from a file whose rules got new ids: what it says about them by id goes to the new ones
 * ("Run another rule", and a cooldown kept under a rule's id).
 */
function followRenames(rule: Rule, renamed: Readonly<Record<string, string>>): Rule {
  const to = (id: unknown): string | undefined => (typeof id === "string" && Object.hasOwn(renamed, id) ? renamed[id] : undefined);
  if (Object.keys(renamed).length === 0) return rule;
  const actions = (node: ActionNode): ActionNode => {
    switch (node.type) {
      case "sequence":
        return { ...node, steps: node.steps.map(actions) };
      case "parallel":
        return { ...node, branches: node.branches.map(actions) };
      case "random":
        return { ...node, choices: node.choices.map((c) => ({ ...c, action: actions(c.action) })) };
      case "first":
        return {
          ...node,
          cases: node.cases.map((c) => ({ ...c, when: c.when.map(condition), action: actions(c.action) })),
          ...(node.otherwise ? { otherwise: actions(node.otherwise) } : {}),
        };
      case "action": {
        const id = node.action === RUN_RULE_ACTION ? to(node.params.rule) : undefined;
        return id === undefined ? node : { ...node, params: { ...node.params, rule: id } };
      }
      default:
        return node;
    }
  };
  const condition = (c: Condition): Condition => {
    if (c.kind === "all" || c.kind === "any") return { ...c, conditions: c.conditions.map(condition) };
    if (c.kind === "not") return { ...c, condition: condition(c.condition) };
    const key = c.kind === "cooldown" ? to(c.key) : undefined;
    return key === undefined ? c : ({ ...c, key } as Condition);
  };
  return { ...rule, conditions: rule.conditions.map(condition), actions: actions(rule.actions) };
}

export function createRuleStore(deps: RuleStoreDeps): RuleStore {
  const { settings } = deps;
  const log = deps.logger.child("rules");
  const newId = deps.newId ?? randomUUID;
  const now = (): number => deps.clock.now().getTime();
  /** Always later than the version it replaces, so two changes in one millisecond can be told apart. */
  const stampAfter = (rule: Rule): number => Math.max(now(), rule.meta.updatedAt + 1);
  const rules = (): readonly Rule[] => settings.get(rulesArea).rules;

  const find = (id: string): Rule => {
    const rule = rules().find((r) => r.id === id);
    if (!rule) throw new RuleStoreError("not-found", "That rule no longer exists.");
    return rule;
  };

  const validate = (value: unknown): Rule => {
    try {
      return parseRule(value, "rule", now());
    } catch (err) {
      if (err instanceof RuleValidationError) throw new RuleStoreError("invalid-rule", `This rule is not valid: ${plainPath(err.message, value)}`);
      throw err;
    }
  };

  /** One write path: validation by the area, the credential guard, the atomic save. */
  async function write(next: Rule[]): Promise<void> {
    if (next.length > MAX_RULES) throw new RuleStoreError("too-many", `ShowSteward keeps at most ${MAX_RULES} rules.`);
    try {
      await settings.set(rulesArea, { rules: next });
    } catch (err) {
      if (err instanceof SettingsError) {
        if (err.code === "credential-in-settings") {
          throw new RuleStoreError(
            "secret-in-rule",
            "A rule cannot hold a password, token or key. ShowSteward keeps those stored locally, in your computer's secure store, where we have no access to them.",
          );
        }
        if (err.code === "read-only")
          throw new RuleStoreError(
            "read-only",
            "Your rules were saved by a newer ShowSteward, so they cannot be changed here. Update ShowSteward to edit them.",
          );
        if (err.code === "unreadable")
          throw new RuleStoreError("unreadable", "ShowSteward couldn't read your rules yet, so nothing was changed. It keeps trying: try again in a moment.");
        if (err.code === "write-failed")
          throw new RuleStoreError("write-failed", "ShowSteward could not save your rules. Your change is in use, and it keeps trying to save it.");
        if (err.code === "invalid-value") throw new RuleStoreError("invalid-rule", "This rule is not valid.");
      }
      throw err;
    }
  }

  const copy = (): Rule[] => [...rules()];

  function exportRules(ids?: readonly string[]): RuleSetDocument {
    const all = rules();
    const chosen = ids ? all.filter((r) => ids.includes(r.id)) : all;
    return { format: RULE_SET_FORMAT, schemaVersion: RULES_SCHEMA_VERSION, exportedAt: new Date(now()).toISOString(), rules: chosen.map(forAnotherComputer) };
  }

  function readRuleSet(text: string): Rule[] {
    if (text.length > MAX_RULE_SET_BYTES) throw new RuleStoreError("import-too-large", "This rule file is too large to be a ShowSteward rule file.");
    const decoded = decodeJson(text, MAX_RULE_SET_BYTES);
    if (!decoded.ok) {
      const tooLarge = decoded.error.includes("too large");
      throw new RuleStoreError(
        tooLarge ? "import-too-large" : "import-invalid",
        tooLarge ? "This rule file is too large." : "This file is not a ShowSteward rule file (it is not valid JSON).",
      );
    }
    const doc = decoded.value as Partial<RuleSetDocument> | null;
    if (typeof doc !== "object" || doc === null || Array.isArray(doc) || doc.format !== RULE_SET_FORMAT) {
      throw new RuleStoreError("import-invalid", "This file is not a ShowSteward rule file.");
    }
    if (!Number.isInteger(doc.schemaVersion) || (doc.schemaVersion as number) < 1) {
      throw new RuleStoreError("import-invalid", "This rule file has no valid version number.");
    }
    if ((doc.schemaVersion as number) > RULES_SCHEMA_VERSION) {
      throw new RuleStoreError("import-too-new", "This rule file was made by a newer ShowSteward. Update ShowSteward to import it.");
    }
    // A version 1 file had one trigger per rule.
    const listed: unknown = doc.schemaVersion === 1 && Array.isArray(doc.rules) ? (doc.rules as unknown[]).map(upgradeRuleV1) : doc.rules;
    try {
      return parseRuleList(listed, "rules", now()).map(forAnotherComputer);
    } catch (err) {
      if (err instanceof RuleValidationError) throw new RuleStoreError("import-invalid", `This rule file has a problem in ${plainPath(err.message, listed)}`);
      throw err;
    }
  }

  return {
    list: (kind) => (kind ? rules().filter((r) => r.kind === kind) : rules()),

    get: (id) => rules().find((r) => r.id === id) ?? null,

    async add(input) {
      const t = now();
      const rule = validate({ ...input, id: newId(), meta: { ...input.meta, createdAt: t, updatedAt: t } });
      if (rules().some((r) => r.id === rule.id)) throw new RuleStoreError("invalid-rule", "A rule with that id already exists.");
      await write([...rules(), rule]);
      log.info("rule added", { id: rule.id, kind: rule.kind });
      return rule;
    },

    async addMany(inputs) {
      const t = now();
      const added = inputs.map((input) => validate({ ...input, meta: { ...input.meta, createdAt: t, updatedAt: t } }));
      const taken = new Set(rules().map((r) => r.id));
      for (const rule of added) {
        if (taken.has(rule.id)) throw new RuleStoreError("invalid-rule", "A rule with that id already exists.");
        taken.add(rule.id);
      }
      if (added.length === 0) return [];
      await write([...rules(), ...added]);
      log.info("rules added", { count: added.length });
      return added;
    },

    async update(id, changes, readAt) {
      const current = find(id);
      if (readAt !== undefined && readAt !== current.meta.updatedAt) throw new RuleStoreError("changed-since", CHANGED_SINCE_TEXT);
      const rule = validate({
        ...current,
        ...changes,
        id,
        meta: { ...current.meta, ...changes.meta, createdAt: current.meta.createdAt, updatedAt: stampAfter(current) },
      });
      await write(copy().map((r) => (r.id === id ? rule : r)));
      return rule;
    },

    async updateMany(changes) {
      if (changes.length === 0) return;
      // The last would win without a word.
      if (new Set(changes.map((change) => change.id)).size !== changes.length)
        throw new RuleStoreError("invalid-rule", "A rule can only be changed once in a batch.");
      const changed = new Map(
        changes.map(({ id, ...change }) => {
          const current = find(id);
          const meta = { ...current.meta, ...change.meta, createdAt: current.meta.createdAt, updatedAt: stampAfter(current) };
          return [id, validate({ ...current, ...change, id, meta })] as const;
        }),
      );
      await write(rules().map((r) => changed.get(r.id) ?? r));
      log.info("rules changed together", { count: changed.size });
    },

    async remove(id) {
      find(id);
      await write(rules().filter((r) => r.id !== id));
      log.info("rule removed", { id });
    },

    async setEnabled(id, enabled) {
      const current = find(id);
      if (current.enabled === enabled) return current;
      const rule: Rule = { ...current, enabled, meta: { ...current.meta, updatedAt: stampAfter(current) } };
      await write(copy().map((r) => (r.id === id ? rule : r)));
      return rule;
    },

    async move(id, toIndex) {
      const rule = find(id);
      const rest = rules().filter((r) => r.id !== id);
      const index = Math.max(0, Math.min(rest.length, Math.trunc(toIndex)));
      rest.splice(index, 0, rule);
      await write(rest);
    },

    async reorder(ids) {
      const all = rules();
      const unique = new Set(ids);
      if (unique.size !== ids.length || ids.length !== all.length || !all.every((r) => unique.has(r.id))) {
        throw new RuleStoreError("invalid-rule", "The new order must list every rule exactly once.");
      }
      await write(ids.map((id) => find(id)));
    },

    exportRules,

    exportRulesText: (ids) => `${JSON.stringify(exportRules(ids), null, 2)}\n`,

    async importRules(text, options = {}) {
      const incoming = readRuleSet(text);
      options.check?.(incoming);
      const renamedIds: Record<string, string> = {};
      if (options.mode === "add") {
        const taken = new Set(rules().map((r) => r.id));
        const added = incoming.map((rule) => {
          if (!taken.has(rule.id)) {
            taken.add(rule.id);
            return rule;
          }
          let id = newId();
          while (taken.has(id)) id = newId();
          taken.add(id);
          renamedIds[rule.id] = id;
          return { ...rule, id };
        });
        await write([...rules(), ...added.map((rule) => followRenames(rule, renamedIds))]);
      } else {
        await write(incoming);
      }
      log.info("rules imported", { count: incoming.length, mode: options.mode ?? "replace" });
      return { imported: incoming.length, renamedIds };
    },

    subscribe(listener) {
      return settings.subscribe(rulesArea, (value) => listener(value.rules));
    },
  };
}
