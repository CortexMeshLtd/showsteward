/**
 * Where the rule editor (S-17) lives in the Studio window, and where its Done goes. Pure apart from
 * a little remembered state, so it is tested alone.
 *
 *   #automation/rule/new             a new rule of the streamer's own
 *   #automation/rule/new/from-<t>    a new rule from a template (S-16 "Start from a template")
 *   #automation/rule/<id>            a rule: one of theirs, or an alert's or a command's
 *   #automation/rule/<id>/<add>      the same, with "Add a trigger", "Add a check" or "Add an action"
 *                                    open (S-10's and S-13's Advanced buttons)
 *
 * Done goes back to where the editor was opened from: the alert or command editor it came from, or
 * Automation (S-16).
 */
export const AUTOMATION_ROUTE = "#automation";
const PREFIX = "#automation/rule/";

export type RuleAdd = "trigger" | "check" | "action";
const ADDS: readonly RuleAdd[] = ["trigger", "check", "action"];

export interface RuleRoute {
  /** Null for a new rule. */
  id: string | null;
  add: RuleAdd | null;
  /** A new rule from this template (RULE_TEMPLATES id). */
  template?: string | null;
}

const TEMPLATE_ID = /^[a-z0-9-]{1,40}$/;

const decode = (part: string): string => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

export function ruleRouteOf(hash: string): RuleRoute | null {
  if (!hash.startsWith(PREFIX)) return null;
  const [rawId, rawAdd] = hash.slice(PREFIX.length).split("/");
  if (!rawId) return null;
  const add = rawAdd?.startsWith("add-") ? (rawAdd.slice(4) as RuleAdd) : null;
  const template = rawId === "new" && rawAdd?.startsWith("from-") && TEMPLATE_ID.test(rawAdd.slice(5)) ? rawAdd.slice(5) : null;
  return { id: rawId === "new" ? null : decode(rawId), add: add && ADDS.includes(add) ? add : null, ...(template ? { template } : {}) };
}

export function ruleRoute(id: string | null, add: RuleAdd | null = null): string {
  return `${PREFIX}${id === null ? "new" : encodeURIComponent(id)}${add ? `/add-${add}` : ""}`;
}

/** A new rule from a template (S-16 "Start from a template"). */
export function templateRoute(template: string): string {
  return `${PREFIX}new/from-${template}`;
}

/** Where Done goes for one rule. */
export interface RuleReturn {
  forId: string | null;
  to: string;
}

const isEditorOf = (hash: string): boolean => /^#(alerts|commands)\/[^/]+$/.test(hash);

/**
 * After the route goes from `from` to `next`: into a rule's editor from an alert or command editor,
 * back there; from anywhere else (the list, another window: `from` null), Automation. Moving within
 * the same rule's editor keeps what it had. A new rule that is saved keeps its way back.
 */
export function ruleReturnAfter(current: RuleReturn | null, from: string | null, next: string): RuleReturn | null {
  const target = ruleRouteOf(next);
  if (!target) return current;
  const was = from === null ? null : ruleRouteOf(from);
  if (was && current && (was.id === target.id || (was.id === null && current.forId === null))) return { forId: target.id, to: current.to };
  return { forId: target.id, to: from !== null && isEditorOf(from) ? from : AUTOMATION_ROUTE };
}

let remembered: RuleReturn | null = null;

/** Called on every route change in the Studio window (studio-app.tsx). */
export function noteRuleRoute(from: string, to: string): void {
  remembered = ruleReturnAfter(remembered, from, to);
}

/** Where Done goes for the rule with this id (null: a new one). */
export function ruleDoneRoute(id: string | null): string {
  if (!remembered) return AUTOMATION_ROUTE;
  if (remembered.forId === id || remembered.forId === null) return remembered.to;
  return AUTOMATION_ROUTE;
}

/** A new rule was saved and now has an id: its way back stays. */
export function noteRuleSaved(id: string): void {
  if (remembered && remembered.forId === null) remembered = { ...remembered, forId: id };
}

/**
 * Which rule editor is open: `key` is its React key. A new rule's first save changes the route from
 * "new" to the rule's id (history.replaceState), and that must not open the editor again: the
 * editor that saved it stays, as it does for every later save. Any other change of rule, template or
 * "Add a …" opens a fresh editor. Pure, so it is tested alone.
 */
export interface RuleEditorInstance {
  key: number;
  /** The route it shows: id, add and template. */
  route: string;
  /** The id a new rule in this editor was saved as, once it is. */
  savedAs: string | null;
}

const routeIdentity = (route: RuleRoute): string => `${route.id === null ? "new" : `=${route.id}`}/${route.add ?? ""}/${route.template ?? ""}`;

export function ruleEditorInstance(prev: RuleEditorInstance | null, route: RuleRoute | null, nextKey: number): RuleEditorInstance | null {
  if (!route) return null;
  const identity = routeIdentity(route);
  if (prev && prev.route === identity) return prev;
  if (prev && prev.savedAs !== null && route.id === prev.savedAs && route.add === null && !route.template) return { ...prev, route: identity };
  return { key: nextKey, route: identity, savedAs: null };
}

const WINDOW_ROUTE = /^#[a-z0-9][a-z0-9/_-]{0,95}$/;

/** The route another window may ask the Studio for: the rule's own, or Automation when its id cannot go in a route. */
export function routeForWindow(route: string): string {
  return WINDOW_ROUTE.test(route) ? route : AUTOMATION_ROUTE;
}

// ---------- the open rule's name, for the Studio's title bar ----------

let open: { id: string | null; name: string } | null = null;
let version = 0;
const listeners = new Set<() => void>();

export function setOpenRule(rule: { id: string | null; name: string } | null): void {
  if (open?.id === rule?.id && open?.name === rule?.name) return;
  open = rule;
  version++;
  for (const listener of listeners) listener();
}

/** "Big Ko-fi donation" for the rule now open in the editor. */
export function openRuleName(id: string | null): string | undefined {
  return open && open.id === id && open.name ? open.name : undefined;
}

export function subscribeOpenRule(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const openRuleVersion = (): number => version;

/**
 * Opens the rule editor at `route`: in this window when it is the Studio, otherwise the Studio
 * window opens (or comes forward) there.
 */
export async function openRuleEditor(windows: { open: (target: "studio", route: string) => Promise<unknown> }, route: string): Promise<void> {
  if (location.pathname.endsWith("/studio.html")) location.hash = route;
  else await windows.open("studio", routeForWindow(route));
}
