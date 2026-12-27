/**
 * Two rule steps of decision record 63 (S-17-web, S-17-run, S-13-lights), in the Add a step group
 * "Lights and other apps":
 *
 * - **Web request** (`web.request`): GET, POST, PUT or DELETE to an address the streamer types, with
 *   headers and a body that can use the event's details. What is put in is escaped for where it goes
 *   (JSON, a form, an address). A header value can be kept secret: it goes to the computer's password
 *   store, and the step keeps only a reference and its last four letters, so it never travels in a
 *   set-up file or a support bundle. The reply's text, cut to 500 characters, is `{reply}` for later
 *   steps; a failed request leaves it empty.
 * - **Run a program** (`program.run`): a program the streamer chose on this PC, with fixed arguments.
 *   Only the event's numbers may be put in; nothing a viewer typed. It is run by itself, never
 *   through a shell or a command prompt, so on Windows .bat and .cmd files are refused (Windows
 *   needs a command prompt for them). A program that came from somewhere else (a set-up file, a rule
 *   file) is not run until the streamer chooses it on this PC.
 */
import { z } from "zod";
import { holdArriving, mapActionSteps } from "./needs-look.js";
import type { ActionNode } from "./rules.js";

export const WEB_REQUEST_ACTION = "web.request";
export const RUN_PROGRAM_ACTION = "program.run";
/** The two steps, for lists of actions that act outside ShowSteward. */
export const WEB_AND_PROGRAM_ACTIONS = [WEB_REQUEST_ACTION, RUN_PROGRAM_ACTION] as const;
export type WebOrProgramAction = (typeof WEB_AND_PROGRAM_ACTIONS)[number];

export const WEB_METHODS = ["GET", "POST", "PUT", "DELETE"] as const;
export type WebMethod = (typeof WEB_METHODS)[number];

export const WEB_REQUEST_LIMITS = {
  maxAddress: 2000,
  maxHeaders: 20,
  maxHeaderName: 100,
  maxHeaderValue: 2000,
  maxBody: 8000,
  /** S-17-web "Give up after … seconds". */
  minSeconds: 1,
  maxSeconds: 60,
  defaultSeconds: 10,
  /** The reply's text later steps can use as {reply}. */
  replyChars: 500,
  /** The most of a reply ShowSteward reads before it stops listening. */
  maxReplyBytes: 256 * 1024,
  /** Redirects followed, to http or https only. */
  maxRedirects: 3,
} as const;

export const PROGRAM_LIMITS = {
  maxPath: 2048,
  maxArguments: 1000,
  /** S-17-run "Wait for it to finish, at most … seconds". */
  minWaitSeconds: 1,
  maxWaitSeconds: 300,
  defaultWaitSeconds: 30,
} as const;

/** The variable later steps use for the reply's text. */
export const REPLY_VARIABLE = "reply";

/** A reference to a secret header value in the password store. */
export const SECRET_REF = /^[a-z0-9-]{8,64}$/;

/** One header row (S-17-web). A kept-secret value has `secretRef` and `hint` (its last four letters), and no `value`. */
export const webHeaderSchema = z.object({
  name: z.string().max(WEB_REQUEST_LIMITS.maxHeaderName).default(""),
  value: z.string().max(WEB_REQUEST_LIMITS.maxHeaderValue).default(""),
  secretRef: z.string().regex(SECRET_REF, "is not a secret's reference").nullable().default(null),
  hint: z.string().max(4).nullable().default(null),
});
export type WebHeader = z.output<typeof webHeaderSchema>;

export const webRequestStepSchema = z.object({
  method: z.enum(WEB_METHODS).default("POST"),
  url: z.string().max(WEB_REQUEST_LIMITS.maxAddress).default(""),
  headers: z.array(webHeaderSchema).max(WEB_REQUEST_LIMITS.maxHeaders, `may hold at most ${WEB_REQUEST_LIMITS.maxHeaders} headers`).default([]),
  body: z.string().max(WEB_REQUEST_LIMITS.maxBody).default(""),
  timeoutSeconds: z.number().int().min(WEB_REQUEST_LIMITS.minSeconds).max(WEB_REQUEST_LIMITS.maxSeconds).default(WEB_REQUEST_LIMITS.defaultSeconds),
});
export type WebRequestStep = z.output<typeof webRequestStepSchema>;

export const programStepSchema = z.object({
  /** The program's full path, or null until it is chosen (and after it came from another computer). */
  program: z.string().max(PROGRAM_LIMITS.maxPath).nullable().default(null),
  args: z.string().max(PROGRAM_LIMITS.maxArguments).default(""),
  /** S-17-run "Start in": null is the program's own folder. */
  startIn: z.string().max(PROGRAM_LIMITS.maxPath).nullable().default(null),
  wait: z.boolean().default(true),
  waitSeconds: z.number().int().min(PROGRAM_LIMITS.minWaitSeconds).max(PROGRAM_LIMITS.maxWaitSeconds).default(PROGRAM_LIMITS.defaultWaitSeconds),
});
export type ProgramStep = z.output<typeof programStepSchema>;

/** A new Web request step (S-17-web): POST, JSON, give up after 10 seconds. */
export const defaultWebRequestStep = (): WebRequestStep => ({
  method: "POST",
  url: "",
  headers: [{ name: "Content-Type", value: "application/json", secretRef: null, hint: null }],
  body: "",
  timeoutSeconds: WEB_REQUEST_LIMITS.defaultSeconds,
});

/** A new Run a program step (S-17-run): no program yet, wait for it to finish, at most 30 seconds. */
export const defaultProgramStep = (): ProgramStep => ({ program: null, args: "", startIn: null, wait: true, waitSeconds: PROGRAM_LIMITS.defaultWaitSeconds });

/** A GET or DELETE has no body (S-17-web). */
export const methodHasBody = (method: WebMethod): boolean => method === "POST" || method === "PUT";

// ---- what may go into a program's arguments ----

/**
 * The event's numbers, the only details a program may be given (decision record 63). Each is put in
 * as digits only, whatever the event holds, so nothing else can reach the program.
 */
export const PROGRAM_NUMBER_VARIABLES: readonly string[] = [
  "amount",
  "bits",
  "months",
  "count",
  "viewers",
  "total",
  "streak",
  "level",
  "cost",
  "won",
  "bet",
  "current",
  "target",
  "ad_left",
  "ad_length",
];

/** S-17-run: said under Insert a number, and when anything else in braces is typed. */
export const PROGRAM_NUMBERS_ONLY = "Only numbers from the event. Nothing a viewer typed can be passed to a program.";
/** S-17-run: said under the step. */
export const PROGRAM_NO_SHELL = "It runs the program itself, never through a command prompt, so the arguments can't start anything else.";
/** Windows starts .bat and .cmd files through a command prompt, which ShowSteward never uses. */
export const PROGRAM_BATCH_REFUSED =
  "ShowSteward can't run .bat or .cmd files: Windows starts them through a command prompt, which ShowSteward never uses. Choose the program itself.";

const TOKEN = /\{\{|\}\}|\{([^{}]{0,40})\}/g;

/** The words in braces in `text` that are not an event number ({user}, {message}), in order. */
export function textInserts(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const name = m[1];
    if (name !== undefined && !PROGRAM_NUMBER_VARIABLES.includes(name) && !out.includes(name)) out.push(name);
  }
  return out;
}

/** PROGRAM_NUMBERS_ONLY when the arguments put in anything but an event number, else null. */
export const programArgumentsProblem = (args: string): string | null => (textInserts(args).length > 0 ? PROGRAM_NUMBERS_ONLY : null);

/** A number from an event's text ("£15.00", "1,500", "Tier 2"): digits, a minus and a point only. Nothing there is 0 (S-17-run). */
export function programNumber(value: string | undefined): string {
  const found = /-?\d+(?:\.\d+)?/.exec((value ?? "").replace(/(\d),(?=\d{3}\b)/g, "$1"));
  return found ? found[0] : "0";
}

/**
 * The arguments as the program gets them: split at spaces, with "double quotes" keeping spaces in
 * one argument, then each event number put in. The split comes first, so nothing put in can add an
 * argument; and what is put in is digits.
 */
export function programArguments(args: string, variables: Readonly<Record<string, string>>): string[] {
  const words: string[] = [];
  let word = "";
  let quoted = false;
  let started = false;
  for (const ch of args) {
    if (ch === '"') {
      quoted = !quoted;
      started = true;
    } else if (!quoted && /\s/.test(ch)) {
      if (started) words.push(word);
      word = "";
      started = false;
    } else {
      word += ch;
      started = true;
    }
  }
  if (started) words.push(word);
  return words.map((w) =>
    w.replace(TOKEN, (token: string, name: string | undefined) => {
      if (token === "{{") return "{";
      if (token === "}}") return "}";
      return name !== undefined && PROGRAM_NUMBER_VARIABLES.includes(name) ? programNumber(variables[name]) : "0";
    }),
  );
}

/** True for a file Windows runs through a command prompt. */
export const isBatchFile = (file: string): boolean => /\.(bat|cmd)\s*$/i.test(file);

/** The file's name from a Windows or other path ("lightshow.exe"). */
export const programName = (file: string): string => file.split(/[\\/]/).filter(Boolean).pop() ?? file;

// ---- secret header values ----

/**
 * A header whose value is a key, a password or a sign-in, by its name (WEB5-3): Authorization, Cookie,
 * X-Api-Key, and any name with token, secret, key, auth, password or session in it. Such a value is
 * kept secret as it is typed, and never saved in a rule as it is.
 */
export const SECRET_HEADER_NAME = /authori[sz]ation|cookie|token|secret|key|auth|passw|pwd|session|signature/i;

/** True when a header's value should be kept secret: by its name, or a value that starts like a sign-in ("Bearer …"). */
export const looksSecretHeader = (name: string, value = ""): boolean =>
  SECRET_HEADER_NAME.test(name) || /^\s*(bearer|basic|token|apikey|digest)\s+\S/i.test(value);

/**
 * The reference a secret header value gets when it was left out of a file (WEB5-4): it is never
 * kept, so on any PC the step says to type the value again.
 */
export const LEFT_OUT_SECRET_REF = "left-out-of-the-file";

/** Put in place of a key in an address that was left out of a file (WEB5-4). */
export const ADDRESS_KEY_LEFT_OUT = "(key-left-out)";

/** What a step says when its address had a key left out of the file it came in. */
export const ADDRESS_KEY_LEFT_OUT_PROBLEM = "A key in this address was left out of the file it came in. Type the whole address again.";

// ---- for another computer ----

/**
 * The same actions with what belongs to this PC taken out, for a set-up file, a rule file and a
 * support bundle, and for one coming in: a program step loses its program and folder, so it needs a
 * look until the streamer chooses them here (S-17-run); a web request, and a Home Assistant scene, script or
 * action step, a post to Discord and a file on another computer are held until the streamer has looked at them (needs-look.ts; WEB5-1, HA5-2). Secret header values are not in a rule at all; their reference stays,
 * and on another PC the step says to type the value again.
 */
export function withoutThisComputer(node: ActionNode): ActionNode {
  return holdArriving(
    mapActionSteps(node, (step) =>
      step.action === RUN_PROGRAM_ACTION && (step.params.program != null || step.params.startIn != null)
        ? { ...step, params: { ...step.params, program: null, startIn: null } }
        : step,
    ),
  );
}

// ---- the methods ----

/** S-17-web's lock: the value, and the step's address, whose site is the only one the value is ever sent to (WEB5-7). */
export const webSecretParamsSchema = z.object({
  value: z.string().min(1).max(WEB_REQUEST_LIMITS.maxHeaderValue),
  url: z.string().max(WEB_REQUEST_LIMITS.maxAddress),
});
export const webSecretResultSchema = z.object({ secretRef: z.string().regex(SECRET_REF), hint: z.string().max(4) });

/**
 * S-17-run "Choose": the program chosen in the file dialog, with the arguments and folder it may run
 * with (WEB5-2). A step runs only with exactly these; any change is allowed again on this PC.
 */
export const programAllowParamsSchema = z.object({
  path: z.string().min(1).max(PROGRAM_LIMITS.maxPath),
  args: z.string().max(PROGRAM_LIMITS.maxArguments).default(""),
  startIn: z.string().min(1).max(PROGRAM_LIMITS.maxPath).nullable().default(null),
});
export const programAllowResultSchema = z.object({ path: z.string().max(PROGRAM_LIMITS.maxPath), name: z.string().max(PROGRAM_LIMITS.maxPath) });

/** S-17-web and S-17-run "Test": what happened, for the line under the button. */
export const stepTestResultSchema = z.object({
  ok: z.boolean(),
  /** "200 OK", "Finished in 2.1 s", or why it failed. */
  words: z.string().max(600),
  /** How long it took, in milliseconds. */
  ms: z.number().int().nonnegative(),
  /** A web request's reply, cut to 500 characters; null when there was none. */
  reply: z.string().max(WEB_REQUEST_LIMITS.replyChars).nullable(),
  /** A program's name and arguments as run ("lightshow.exe --pattern sparkle --times 5"); null for a web request. */
  ran: z.string().max(600).nullable(),
});
export type StepTestResult = z.output<typeof stepTestResultSchema>;
