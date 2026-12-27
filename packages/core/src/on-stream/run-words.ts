/**
 * A rule run's words as they go on stream (O-23): alerts, animations, name tags, an OBS text source,
 * and what Read aloud says. The run itself keeps what was written, so chat replies, Activity and the
 * queue are as before.
 *
 * Which variables a viewer wrote is told from the event: the names and texts in it are covered, and
 * the variables made from it once more. So "a, b and 3 more" has each name covered, a reward's title
 * or a membership's tier stays the streamer's, and a new variable is right without being listed.
 */
import { STREAM_TOP_VARIABLES, type StreamEvent } from "@showsteward/protocol";
import { eventVariables, renderTemplate, type ActionContext } from "../engine/index.js";
import type { StreamCover } from "../chat-filters/index.js";

type Run = Pick<ActionContext, "variables" | "event" | "render">;

export interface CoveredRun {
  readonly variables: Readonly<Record<string, string>>;
  render(template: string): string;
  readonly event: StreamEvent;
}

export interface RunWords {
  /** `only: "names"` for Read aloud, which leaves the words out of what was written by itself. */
  of(run: Run, only?: "names"): CoveredRun;
  readonly name: (name: string) => string;
  /** Something else is covered from now on. */
  subscribe(listener: () => void): () => void;
}

/** Nothing covered. */
export const AS_WRITTEN: RunWords = {
  of: (run) => ({ variables: run.variables, render: (template) => run.render(template), event: run.event }),
  name: (name) => name,
  subscribe: () => () => undefined,
};

/** A payload's fields that hold a viewer's name, and what a viewer typed. */
const NAMES = new Set(["donorName", "topBits", "topSubs", "names", "sharedWith", "winnerNames"]);
const TEXTS = new Set(["text", "message", "rawMessage", "input", "argsText", "args"]);
/** Variables from outside the event that are the streamer's, or only numbers. Counters' are {counter_<id>}. */
const OWN = new Set(["game", "uptime", "commands", "count", "clip_url", "next_stream"]);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function createRunWords(cover: Pick<StreamCover, "on" | "text" | "name" | "subscribe">): RunWords {
  const each = (value: unknown, change: (text: string) => string): unknown =>
    typeof value === "string" ? change(value) : Array.isArray(value) ? value.map((v: unknown) => (typeof v === "string" ? change(v) : v)) : value;

  function payload(value: unknown, only: "names" | undefined, depth = 0): unknown {
    if (!isObj(value) || depth > 3) return value;
    // A person: the login is the same name, so they are covered together.
    const { displayName, login } = value;
    const person = [displayName, login].filter((n): n is string => typeof n === "string");
    const hidden = person.map((n) => [n, cover.name(n)] as const).find(([n, shown]) => n !== shown)?.[1];
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => {
        if (hidden !== undefined && (key === "displayName" || key === "login") && typeof v === "string") return [key, hidden];
        if (NAMES.has(key)) return [key, each(v, cover.name)];
        if (TEXTS.has(key) && !isObj(v)) return [key, only === "names" ? v : each(v, cover.text)];
        return [key, payload(v, only, depth + 1)];
      }),
    );
  }

  return {
    of(run, only) {
      if (!cover.on()) return AS_WRITTEN.of(run);
      const event: StreamEvent = { ...run.event, payload: payload(run.event.payload, only) };
      const written = eventVariables(run.event);
      const covered = eventVariables(event);
      const variables = Object.fromEntries(
        Object.entries(run.variables).map(([variable, value]) => {
          if (Object.hasOwn(written, variable) && written[variable] === value) return [variable, covered[variable] ?? value];
          if (Object.hasOwn(STREAM_TOP_VARIABLES, variable)) {
            // "tin_can_tom (500 bits)"
            const amount = value.lastIndexOf(" (");
            return [variable, amount < 0 ? cover.name(value) : `${cover.name(value.slice(0, amount))}${value.slice(amount)}`];
          }
          if (only === "names" || OWN.has(variable) || variable.startsWith("counter_")) return [variable, value];
          return [variable, cover.text(value)];
        }),
      );
      return { variables, render: (template) => renderTemplate(template, variables), event };
    },
    name: cover.name,
    subscribe: cover.subscribe,
  };
}
