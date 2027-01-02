/**
 * Decision record 63's Web request and Run a program steps: their actions for rules and commands, the
 * step's own Test, the secret header values (S-17-web's lock) and the programs chosen on this PC.
 *
 * Both reach outside ShowSteward. Test this rule and the step's Test use them for real (S-17's note:
 * "Lights, web requests and programs are used for real"). A rehearsal (D-47) and a replay (decision record
 * 46) do not: each notes what it would have done instead, as a rehearsal reaches nothing kept elsewhere
 * and a replay sends nothing outside a second time.
 *
 * From the fifth review:
 * - A program is allowed with the arguments and folder it was chosen with, and runs with no others
 *   (WEB5-2). Script hosts (PowerShell, Python, Node and the like) are not refused: their script is in
 *   those fixed arguments, so an assistant or a file can't give one a new command.
 * - A secret header value is kept for the one site it was locked for (WEB5-7).
 * - What no step uses any more is let go: chosen programs, and secrets, which leave the password store
 *   too (WEB5-8). That is done when ShowSteward starts (`tidy`), so an Undo of a deleted rule within the
 *   session keeps its secrets, and when a list is full. Not while a whole restore can be undone.
 * - `tidy` also keeps secret any header value that was saved as it was before S-17-web locked such
 *   headers by themselves, and takes those values out of the settings' backups (WEB5-3).
 */
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  actionStepsOf,
  LEFT_OUT_SECRET_REF,
  looksSecretHeader,
  mapActionSteps,
  programArgumentsProblem,
  programName,
  programStepSchema,
  REPLY_VARIABLE,
  RUN_PROGRAM_ACTION,
  SECRET_REF,
  WEB_REQUEST_ACTION,
  webRequestStepSchema,
  type ActionNode,
  type ProgramStep,
  type StepTestResult,
  type WebOrProgramAction,
  type WebRequestStep,
} from "@showsteward/protocol";
import type { ActionContext, ActionDefinition } from "../engine/index.js";
import type { Logger, SecretStore } from "../ports/index.js";
import type { AreaDefinition, Settings } from "../settings/index.js";
import { MAX_CHOSEN_PROGRAMS, MAX_KEPT_SECRETS, webAndProgramsArea, type ChosenProgram, type KeptSecret } from "./area.js";
import { createProgramRunner, pathsOf, programRefusal, type ProgramStarter } from "./run-program.js";
import { addressOrigin, createWebSender, placeholderInSite, StepFailure, type WebMode, type WebSenderDeps } from "./web-request.js";

/** Longest a Web request step may take: its own limit is at most 60 seconds. */
/** Settings that hold Web request and Run a program steps: the rules and the running order (app/step-places.ts). */
export interface StepPlace<T = unknown> {
  area: AreaDefinition<T>;
  /** Every action tree in it. */
  trees(value: T): ActionNode[];
  /** The same settings with `change` applied to every action tree. */
  map(value: T, change: (tree: ActionNode) => ActionNode): T;
}

export const WEB_REQUEST_TIMEOUT_MS = 75_000;
/** Longest a Run a program step may take: it waits at most 300 seconds. */
export const RUN_PROGRAM_TIMEOUT_MS = 310_000;
/**
 * A program or secret kept this recently is never let go for being unused while ShowSteward runs:
 * the rule editor saves the step it was chosen for a moment after.
 */
export const UNUSED_GRACE_MS = 60 * 60_000;

/** The secret header values' names in the password store. */
const secretName = (ref: string): string => `web-header.${ref}`;

export interface WebAndProgramsDeps {
  settings: Settings;
  secrets: SecretStore;
  /** Where web requests may go: "off" unless the process entry says (lesson 78). */
  web: WebMode;
  /** Starts programs: null unless the process entry gives one (lesson 78). */
  starter: ProgramStarter | null;
  platform: NodeJS.Platform;
  /** Hides a secret header value from the logs and support bundles. */
  registerSecret(value: string): void;
  now(): number;
  logger: Logger;
  /** Where steps live (app/step-places.ts): what they use is kept. None: nothing is ever let go (a test's Core). */
  places?: readonly StepPlace[];
  /** What a rehearsal kept back, for its list of what wasn't sent. */
  notSent?: (what: string) => void;
  /** Where a web request's site is, and how it is sent: the system's own look-up and connection otherwise. */
  addressesOf?: WebSenderDeps["addressesOf"];
  sendTo?: WebSenderDeps["sendTo"];
  newId?: () => string;
}

/** S-17-run "Choose": a program and what it may run with. */
export interface ProgramChoice {
  path: string;
  args: string;
  startIn: string | null;
}

export interface WebAndPrograms {
  readonly webAction: ActionDefinition<WebRequestStep>;
  readonly programAction: ActionDefinition<ProgramStep>;
  /** S-17-web's lock, for the site of the step's address. Throws StepFailure with the refusal. */
  keepSecret(value: string, url: string): Promise<{ secretRef: string; hint: string }>;
  /** S-17-run "Choose": the streamer chose this program in the file dialog, to run with these. Throws StepFailure with the refusal. */
  allow(choice: ProgramChoice): Promise<{ path: string; name: string }>;
  /** S-17-web and S-17-run "Test", with the event's variables. Never throws. */
  test(action: WebOrProgramAction, params: Record<string, unknown>, variables: Readonly<Record<string, string>>): Promise<StepTestResult>;
  /**
   * When ShowSteward starts: secret values saved as they were are kept secret, and what no step uses is let go, unless `keepUnused`:
   * a restore that can still be undone brings back steps that use them. Never throws.
   */
  tidy(o?: { keepUnused: boolean }): Promise<void>;
}

/** The same program on Windows, whatever the case of its letters. */
function samePath(platform: NodeJS.Platform): (a: string, b: string) => boolean {
  const norm = (p: string): string => (platform === "win32" ? path.win32.normalize(p).toLowerCase() : path.normalize(p));
  return (a, b) => norm(a) === norm(b);
}

function parseWith<T>(
  schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } } },
  params: unknown,
): T {
  const parsed = schema.safeParse(params);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  throw new Error(issue ? `${issue.path.map(String).join(".") || "settings"} ${issue.message}` : "its settings are not valid");
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
/** A header value with the event's details in it can't be kept secret: it is sent as it is. */
const hasPlaceholder = (value: string): boolean => /\{[A-Za-z0-9_]{1,32}\}/.test(value);

/** A header row as a rule holds it. */
interface HeaderRow {
  name: string;
  value: string;
  secretRef: string | null;
  hint: string | null;
}
const headerRows = (params: Obj): HeaderRow[] =>
  Array.isArray(params.headers)
    ? params.headers.filter(isObj).map((h) => ({
        name: str(h.name),
        value: str(h.value),
        secretRef: typeof h.secretRef === "string" ? h.secretRef : null,
        hint: typeof h.hint === "string" ? h.hint : null,
      }))
    : [];

/** A header value that was saved as it is but holds a key. */
const plainSecret = (h: HeaderRow): boolean => h.secretRef === null && h.value !== "" && !hasPlaceholder(h.value) && looksSecretHeader(h.name, h.value);

export function createWebAndPrograms(deps: WebAndProgramsDeps): WebAndPrograms {
  const log = deps.logger.child("web-and-programs");
  const same = samePath(deps.platform);
  const sameFolder = (a: string | null, b: string | null): boolean => (a === null || b === null ? a === b : same(a, b));
  const newId = deps.newId ?? randomUUID;
  const places = deps.places ?? [];
  const kept = () => deps.settings.get(webAndProgramsArea);
  const keptSecret = (ref: string): KeptSecret | undefined => kept().secrets.find((s) => s.ref === ref);

  const sender = createWebSender({
    mode: deps.web,
    readSecret: async (ref) => {
      const value = await deps.secrets.get(secretName(ref));
      if (value !== null) hide(value);
      return value;
    },
    keptSecret: (ref) => keptSecret(ref) ?? null,
    registerSecret: (value) => deps.registerSecret(value),
    now: () => deps.now(),
    logger: deps.logger,
    ...(deps.addressesOf ? { addressesOf: deps.addressesOf } : {}),
    ...(deps.sendTo ? { sendTo: deps.sendTo } : {}),
  });
  const chosen = (p: ChosenProgram, step: { program: string; args: string; startIn: string | null }): boolean =>
    same(p.path, step.program) && p.args === step.args && sameFolder(p.startIn, step.startIn);
  const runner = createProgramRunner({
    starter: deps.starter,
    allowed: (step) => {
      const list = kept().programs;
      if (!list.some((p) => same(p.path, step.program))) return "no";
      return list.some((p) => chosen(p, step)) ? "yes" : "other-arguments";
    },
    platform: deps.platform,
    now: () => deps.now(),
    logger: deps.logger,
  });

  /** A rehearsal or a replay: say what it would do, and do nothing. A rehearsal lists it too. */
  const pretend = (ctx: ActionContext, what: string): string | null => {
    if (ctx.rehearsal) deps.notSent?.(what);
    return ctx.rehearsal ? "Rehearsal" : ctx.replay ? "Replay" : null;
  };

  const webAction: ActionDefinition<WebRequestStep> = {
    name: WEB_REQUEST_ACTION,
    label: "Web request",
    outsideEffects: true,
    timeoutMs: WEB_REQUEST_TIMEOUT_MS,
    parse: (params) => parseWith(webRequestStepSchema, params),
    problem: (step) => sender.problem(step),
    async run(step, ctx) {
      // Left empty until this request answers, so a failed one leaves nothing behind (S-17-web).
      ctx.setVariable?.(REPLY_VARIABLE, "");
      const as = pretend(ctx, "send a web request");
      if (as) {
        ctx.note(`${as}: would send ${step.method} to the address, and nothing was sent`);
        return;
      }
      const answer = await sender.send(step, ctx.variables, ctx.signal);
      if (!answer.ok) throw new StepFailure(`It answered ${answer.words}, so {reply} is left empty.`, `status-${answer.status}`);
      ctx.setVariable?.(REPLY_VARIABLE, answer.reply);
      ctx.note(answer.reply ? `${answer.words}, "${answer.reply.replace(/\s+/g, " ").slice(0, 200)}"` : answer.words);
    },
  };

  const programAction: ActionDefinition<ProgramStep> = {
    name: RUN_PROGRAM_ACTION,
    label: "Run a program",
    outsideEffects: true,
    timeoutMs: RUN_PROGRAM_TIMEOUT_MS,
    parse: (params) => parseWith(programStepSchema, params),
    problem: (step) => runner.problem(step),
    async run(step, ctx) {
      const program = step.program ? programName(step.program) : "the program";
      const as = pretend(ctx, `run ${program}`);
      if (as) {
        ctx.note(`${as}: would run ${program}, and nothing was run`);
        return;
      }
      const outcome = await runner.run(step, ctx.variables, ctx.signal);
      ctx.note(`${outcome.words}: ${outcome.ran}`);
    },
  };

  // ---- what steps use ----

  /** Every web request and program step where steps live. */
  function stepsInUse(): { action: string; params: Obj }[] {
    const out: { action: string; params: Obj }[] = [];
    for (const place of places) {
      let trees: ActionNode[];
      try {
        trees = place.trees(deps.settings.get(place.area));
      } catch {
        // An area that can't be read keeps everything: nothing is let go on a guess.
        return [{ action: "unknown", params: {} }];
      }
      for (const tree of trees) for (const step of actionStepsOf(tree)) out.push({ action: step.action, params: step.params });
    }
    return out;
  }

  function inUse(): { refs: Set<string>; programs: ProgramChoice[]; all: boolean } {
    const steps = stepsInUse();
    const refs = new Set<string>();
    const programs: ProgramChoice[] = [];
    for (const { action, params } of steps) {
      if (action === WEB_REQUEST_ACTION) for (const h of headerRows(params)) if (h.secretRef) refs.add(h.secretRef);
      if (action === RUN_PROGRAM_ACTION && typeof params.program === "string" && params.program)
        programs.push({ path: params.program, args: str(params.args), startIn: typeof params.startIn === "string" && params.startIn ? params.startIn : null });
    }
    return { refs, programs, all: steps.some((s) => s.action === "unknown") };
  }

  /** The lists with what no step uses, and was kept longer ago than `graceMs`, taken out. The secrets taken out leave the password store too. */
  async function letGoUnused(graceMs: number): Promise<void> {
    if (places.length === 0) return;
    const use = inUse();
    if (use.all) return;
    const now = deps.now();
    const old = (at: number): boolean => now - at >= graceMs;
    const { programs, secrets } = kept();
    const dropSecrets = secrets.filter((s) => !use.refs.has(s.ref) && old(s.at));
    const keepPrograms = programs.filter((p) => use.programs.some((u) => chosen(p, { program: u.path, args: u.args, startIn: u.startIn })) || !old(p.at));
    if (dropSecrets.length === 0 && keepPrograms.length === programs.length) return;
    for (const s of dropSecrets)
      await deps.secrets.delete(secretName(s.ref)).catch((err: unknown) => log.warn("an unused secret could not be removed", { error: err }));
    const gone = new Set(dropSecrets.map((s) => s.ref));
    await deps.settings.update(webAndProgramsArea, (now2) => ({
      programs: now2.programs.filter((p) => keepPrograms.includes(p)),
      secrets: now2.secrets.filter((s) => !gone.has(s.ref)),
    }));
    log.info("unused programs and secrets let go", { programs: programs.length - keepPrograms.length, secrets: dropSecrets.length });
  }

  // ---- S-17-web's lock ----

  /** From the logs, whole and by itself: a site's answer may say the key back without the "Bearer" before it. */
  function hide(value: string): void {
    deps.registerSecret(value);
    const bare = /^[A-Za-z]+\s+(\S+)$/.exec(value.trim())?.[1];
    if (bare) deps.registerSecret(bare);
  }

  async function keepSecret(value: string, url: string): Promise<{ secretRef: string; hint: string }> {
    const origin = placeholderInSite(url) ? null : addressOrigin(url);
    if (origin === null) throw new StepFailure("Type the address first: a secret value is kept for that site, and sent nowhere else.", "no-site");
    if (kept().secrets.length >= MAX_KEPT_SECRETS) await letGoUnused(UNUSED_GRACE_MS);
    if (kept().secrets.length >= MAX_KEPT_SECRETS)
      throw new StepFailure(
        `ShowSteward keeps at most ${MAX_KEPT_SECRETS.toLocaleString("en-GB")} secret header values, and each one is used by a step. Take out a header you don't need, then try again.`,
        "too-many",
      );
    const secretRef = newId().toLowerCase();
    if (!SECRET_REF.test(secretRef)) throw new Error("a secret's reference must be letters, digits and dashes");
    await deps.secrets.set(secretName(secretRef), value);
    hide(value);
    await deps.settings.update(webAndProgramsArea, (now) => ({
      ...now,
      secrets: [...now.secrets.filter((s) => s.ref !== secretRef), { ref: secretRef, origin, at: deps.now() }],
    }));
    log.info("secret header value kept");
    return { secretRef, hint: [...value].slice(-4).join("") };
  }

  // ---- S-17-run "Choose" ----

  async function allow(choice: ProgramChoice): Promise<{ path: string; name: string }> {
    const refused = programRefusal(choice.path, deps.platform);
    if (refused) throw new StepFailure(refused, "refused");
    if (choice.startIn !== null && !pathsOf(deps.platform).isAbsolute(choice.startIn))
      throw new StepFailure("Choose the folder it starts in with Choose.", "refused");
    const args = programArgumentsProblem(choice.args);
    if (args) throw new StepFailure(args, "refused");
    const entry: ChosenProgram = { path: choice.path, args: choice.args, startIn: choice.startIn, at: deps.now() };
    const fresh = (now: { programs: ChosenProgram[] }): ChosenProgram[] => [
      ...now.programs.filter((p) => !chosen(p, { program: entry.path, args: entry.args, startIn: entry.startIn })),
      entry,
    ];
    if (fresh(kept()).length > MAX_CHOSEN_PROGRAMS) await letGoUnused(UNUSED_GRACE_MS);
    if (fresh(kept()).length > MAX_CHOSEN_PROGRAMS)
      throw new StepFailure(
        `ShowSteward keeps at most ${MAX_CHOSEN_PROGRAMS} chosen programs, and each one is used by a step. Take out a step you don't need, then try again.`,
        "too-many",
      );
    await deps.settings.update(webAndProgramsArea, (now) => ({ ...now, programs: fresh(now) }));
    log.info("program chosen", { program: programName(choice.path) });
    return { path: choice.path, name: programName(choice.path) };
  }

  async function test(action: WebOrProgramAction, params: Record<string, unknown>, variables: Readonly<Record<string, string>>): Promise<StepTestResult> {
    const signal = new AbortController().signal;
    try {
      if (action === WEB_REQUEST_ACTION) {
        const answer = await sender.send(parseWith(webRequestStepSchema, params), variables, signal);
        return { ok: answer.ok, words: answer.words, ms: answer.ms, reply: answer.reply || null, ran: null };
      }
      const step = parseWith(programStepSchema, params);
      const outcome = await runner.run(step, variables, signal);
      return { ok: true, words: outcome.words, ms: outcome.ms, reply: null, ran: outcome.ran };
    } catch (err) {
      const words = err instanceof Error ? err.message : String(err);
      if (!(err instanceof StepFailure)) log.warn("step test failed", { action, error: err });
      return { ok: false, words: words.slice(0, 600), ms: 0, reply: null, ran: null };
    }
  }

  // ---- when ShowSteward starts ----

  /** Secrets kept before they had a site: the site of the first step that uses each. */
  async function fillSites(): Promise<void> {
    const unknown = kept().secrets.filter((s) => s.origin === null);
    if (unknown.length === 0 || places.length === 0) return;
    const sites = new Map<string, string>();
    for (const { action, params } of stepsInUse()) {
      if (action !== WEB_REQUEST_ACTION) continue;
      const origin = addressOrigin(str(params.url));
      if (origin === null) continue;
      for (const h of headerRows(params)) if (h.secretRef && !sites.has(h.secretRef)) sites.set(h.secretRef, origin);
    }
    if (!unknown.some((s) => sites.has(s.ref))) return;
    await deps.settings.update(webAndProgramsArea, (now) => ({
      ...now,
      secrets: now.secrets.map((s) => (s.origin === null && sites.has(s.ref) ? { ...s, origin: sites.get(s.ref)! } : s)),
    }));
  }

  /**
   * Header values that hold a key but were saved as they were (before S-17-web locked them as they are
   * typed): each is kept secret now, for its step's site, and taken out of the backups. Values with the
   * event's details in them are left: they can't be kept secret.
   */
  async function lockSavedSecrets(): Promise<void> {
    /** The value and its site, to the secret now kept for it. */
    const locked = new Map<string, { secretRef: string; hint: string }>();
    const keyOf = (value: string, origin: string): string => `${origin}\u0000${value}`;
    for (const place of places) {
      let value: unknown;
      try {
        value = deps.settings.get(place.area);
      } catch {
        continue;
      }
      let found = false;
      for (const tree of place.trees(value))
        for (const step of actionStepsOf(tree)) {
          if (step.action !== WEB_REQUEST_ACTION) continue;
          const origin = addressOrigin(str(step.params.url));
          if (origin === null) continue;
          for (const h of headerRows(step.params)) {
            if (!plainSecret(h)) continue;
            found = true;
            if (!locked.has(keyOf(h.value, origin))) locked.set(keyOf(h.value, origin), await keepSecret(h.value, origin));
          }
        }
      if (!found) continue;
      const lockTree = (tree: ActionNode): ActionNode =>
        mapActionSteps(tree, (step) => {
          if (step.action !== WEB_REQUEST_ACTION) return step;
          const origin = addressOrigin(str(step.params.url));
          if (origin === null || !Array.isArray(step.params.headers)) return step;
          const headers = (step.params.headers as unknown[]).map((raw) => {
            if (!isObj(raw)) return raw;
            const [h] = headerRows({ headers: [raw] });
            const now = h && plainSecret(h) ? locked.get(keyOf(h.value, origin)) : undefined;
            return now ? { ...raw, value: "", secretRef: now.secretRef, hint: now.hint } : raw;
          });
          return { ...step, params: { ...step.params, headers } };
        });
      await deps.settings.update(place.area, (now) => place.map(now, lockTree));
      log.info("header values saved as they were are now kept secret", { area: place.area.name });
    }
    // The backups, every version of them: the same values become the same secrets, and any other such value is left out.
    const scrub = (data: unknown): unknown => {
      if (Array.isArray(data)) return data.map(scrub);
      if (!isObj(data)) return data;
      if (data.action === WEB_REQUEST_ACTION && isObj(data.params) && Array.isArray(data.params.headers)) {
        const origin = addressOrigin(str(data.params.url));
        const headers = data.params.headers.map((raw: unknown) => {
          if (!isObj(raw)) return raw;
          const [h] = headerRows({ headers: [raw] });
          if (!h || !plainSecret(h)) return raw;
          const now = origin === null ? undefined : locked.get(keyOf(h.value, origin));
          return { ...raw, value: "", secretRef: now?.secretRef ?? LEFT_OUT_SECRET_REF, hint: now?.hint ?? null };
        });
        return { ...data, params: { ...data.params, headers } };
      }
      return Object.fromEntries(Object.entries(data).map(([k, v]) => [k, scrub(v)]));
    };
    for (const place of places) await deps.settings.rewriteBackups(place.area, scrub);
  }

  async function tidy({ keepUnused } = { keepUnused: false }): Promise<void> {
    for (const [what, run] of [
      ["the sites of kept secrets", fillSites],
      ["header values saved as they were", lockSavedSecrets],
      ["programs and secrets no step uses", () => (keepUnused ? Promise.resolve() : letGoUnused(0))],
    ] as const) {
      try {
        await run();
      } catch (err) {
        log.warn(`could not tidy ${what}`, { error: err });
      }
    }
  }

  return { webAction, programAction, keepSecret, allow, test, tidy };
}
