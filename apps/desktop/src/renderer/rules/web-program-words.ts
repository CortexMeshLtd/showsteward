/**
 * The rule editor's words for decision record 63's Web request and Run a program steps (S-17-web,
 * S-17-run): their rows folded, what a new one starts with, what is not finished, and their place in
 * Add a step's group "Lights and other apps". Kept apart from rule-words.ts, which asks here first.
 */
import {
  defaultProgramStep,
  defaultWebRequestStep,
  methodHasBody,
  PROGRAM_LIMITS,
  PROGRAM_NUMBER_VARIABLES,
  programArgumentsProblem,
  programName,
  REPLY_VARIABLE,
  RUN_PROGRAM_ACTION,
  WEB_METHODS,
  WEB_REQUEST_ACTION,
  WEB_REQUEST_LIMITS,
  type ActionNode,
  type ProgramStep,
  type WebHeader,
  type WebMethod,
  type WebRequestStep,
} from "@showsteward/protocol";

type ActionStep = Extract<ActionNode, { type: "action" }>;

export const WEB_PROGRAM_ACTIONS: readonly string[] = [WEB_REQUEST_ACTION, RUN_PROGRAM_ACTION];

/** S-17's Add a step, "Lights and other apps": both marked New. */
export const WEB_PROGRAM_MENU = [
  { action: WEB_REQUEST_ACTION, label: "Web request" },
  { action: RUN_PROGRAM_ACTION, label: "Run a program" },
] as const;

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const whole = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : fallback;

/** A step's params as the editor shows them; anything missing or odd is the default, as the Core reads it. */
export function webStepOf(params: Record<string, unknown>): WebRequestStep {
  const base = defaultWebRequestStep();
  const method = (WEB_METHODS as readonly string[]).includes(str(params.method)) ? (str(params.method) as WebMethod) : base.method;
  const headers: WebHeader[] = Array.isArray(params.headers)
    ? params.headers.flatMap((h): WebHeader[] => {
        if (typeof h !== "object" || h === null) return [];
        const x = h as Record<string, unknown>;
        return [
          {
            name: str(x.name),
            value: str(x.value),
            secretRef: typeof x.secretRef === "string" ? x.secretRef : null,
            hint: typeof x.hint === "string" ? x.hint : null,
          },
        ];
      })
    : base.headers;
  return {
    method,
    url: str(params.url),
    headers,
    body: str(params.body),
    timeoutSeconds: whole(params.timeoutSeconds, WEB_REQUEST_LIMITS.minSeconds, WEB_REQUEST_LIMITS.maxSeconds, base.timeoutSeconds),
  };
}

export function programStepOf(params: Record<string, unknown>): ProgramStep {
  const base = defaultProgramStep();
  return {
    program: typeof params.program === "string" && params.program ? params.program : null,
    args: str(params.args),
    startIn: typeof params.startIn === "string" && params.startIn ? params.startIn : null,
    wait: params.wait !== false,
    waitSeconds: whole(params.waitSeconds, PROGRAM_LIMITS.minWaitSeconds, PROGRAM_LIMITS.maxWaitSeconds, base.waitSeconds),
  };
}

/** "board.example.com/api/donations": the address without its scheme, for a folded row. */
export function addressWords(url: string): string {
  return url
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/$/, "");
}

/** "seconds" words: "30 seconds", "1 second". */
const secondsWords = (n: number): string => `${n} second${n === 1 ? "" : "s"}`;

export function webProgramStepTitle(node: ActionStep): string | null {
  if (node.action === WEB_REQUEST_ACTION) return "Web request";
  if (node.action === RUN_PROGRAM_ACTION) return "Run a program";
  return null;
}

/**
 * S-17-web and S-17-run, folded: "POST board.example.com/api/donations · reply as {reply}",
 * "lightshow.exe --pattern sparkle --times {count} · waits up to 30 seconds". Undefined for other actions.
 */
export function webProgramStepDetail(node: ActionStep): string | null | undefined {
  if (node.action === WEB_REQUEST_ACTION) {
    const step = webStepOf(node.params);
    return step.url.trim() ? `${step.method} ${addressWords(step.url)} · reply as {${REPLY_VARIABLE}}` : "No address yet";
  }
  if (node.action === RUN_PROGRAM_ACTION) {
    const step = programStepOf(node.params);
    if (!step.program) return "No program chosen yet";
    const line = [programName(step.program), step.args.trim()].filter(Boolean).join(" ");
    return `${line} · ${step.wait ? `waits up to ${secondsWords(step.waitSeconds)}` : "carries on at once"}`;
  }
  return undefined;
}

/** For "In plain words": "send a web request to board.example.com", "run lightshow.exe". Null for other actions. */
export function webProgramPlainWords(node: ActionNode): string | null {
  if (node.type !== "action") return null;
  if (node.action === WEB_REQUEST_ACTION) {
    const host = addressWords(webStepOf(node.params).url).split(/[/?#]/)[0] ?? "";
    return host ? `send a web request to ${host}` : "send a web request";
  }
  if (node.action === RUN_PROGRAM_ACTION) {
    const program = programStepOf(node.params).program;
    return program ? `run ${programName(program)}` : "run a program";
  }
  return null;
}

/** What a new step starts with. Undefined for other actions. */
export function webProgramNewParams(action: string): Record<string, unknown> | undefined {
  if (action === WEB_REQUEST_ACTION) return { ...defaultWebRequestStep() };
  if (action === RUN_PROGRAM_ACTION) return { ...defaultProgramStep() };
  return undefined;
}

/** What is plainly not finished, or null. The Core says the rest (a program not chosen on this PC, a secret not here). */
export function webProgramActionGap(node: ActionStep): string | null {
  if (node.action === WEB_REQUEST_ACTION) return webStepOf(node.params).url.trim() ? null : "Type the address to send it to.";
  if (node.action === RUN_PROGRAM_ACTION) {
    const step = programStepOf(node.params);
    return step.program ? programArgumentsProblem(step.args) : "Choose the program to run.";
  }
  return null;
}

/** Whether a body box is shown: a GET or DELETE has none (S-17-web). */
export const showsBody = (method: WebMethod): boolean => methodHasBody(method);

/** The event numbers a rule's triggers give, for Insert a number (S-17-run): in the order the triggers give them. */
export const programNumbers = (variables: readonly string[]): string[] => variables.filter((v) => PROGRAM_NUMBER_VARIABLES.includes(v));

/** {reply}'s line under a chat message after a web request (S-17-web): which step it comes from. */
export function replyNote(stepNumber: number | null): string {
  return `{reply} is the reply to ${stepNumber === null ? "the web request" : `step ${stepNumber}`}, cut to fit a chat message. If there was no reply, it is left out.`;
}

/** The top-level step number (from 1) of the first web request in a rule's actions, or null. */
export function webRequestStepNumber(actions: ActionNode): number | null {
  const top = actions.type === "sequence" ? actions.steps : [actions];
  const i = top.findIndex((s) => s.type === "action" && s.action === WEB_REQUEST_ACTION);
  return i < 0 ? null : i + 1;
}

/** True when the tree has a web request anywhere, so later steps may use {reply}. */
export function hasWebRequest(node: ActionNode): boolean {
  switch (node.type) {
    case "action":
      return node.action === WEB_REQUEST_ACTION;
    case "sequence":
      return node.steps.some(hasWebRequest);
    case "parallel":
      return node.branches.some(hasWebRequest);
    case "random":
      return node.choices.some((c) => hasWebRequest(c.action));
    case "first":
      return node.cases.some((c) => hasWebRequest(c.action)) || (node.otherwise ? hasWebRequest(node.otherwise) : false);
    default:
      return false;
  }
}
