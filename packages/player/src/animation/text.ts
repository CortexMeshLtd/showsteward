/**
 * Text variables in text layers: "{user} cheered {bits} bits".
 *
 * Same token rules as the engine's templates (packages/core/src/engine/template.ts), so a text
 * reads the same in a chat reply and on the overlay: one pass only (a value containing "{user}"
 * is inserted as text), only the given variables (no prototype lookups), control characters and
 * line breaks in values become spaces, values are capped, "{{" and "}}" are literal braces.
 *
 * One difference, from mock-up S-A10: a variable the event does not have is left blank on stream
 * ("A follow has no amount or message, so those chips would be left blank there"), where the
 * engine leaves the token as written.
 *
 * Counts read naturally (an addition to the engine's rules): "{count|a sub|# subs}" shows the first
 * form when the value is "1" and the second otherwise, with # replaced by the value. A blank value
 * shows nothing. The forms are plain text.
 *
 * The result is put on screen with textContent only.
 */
import { ANIMATION_LIMITS, oneLine } from "@showsteward/protocol";

const TOKEN = /\{\{|\}\}|\{([A-Za-z0-9_]{1,32})(?:\|([^{}|]*)\|([^{}|]*))?\}/g;

export type Variables = Readonly<Record<string, string>>;

const valueOf = (variables: Variables, name: string): string =>
  Object.hasOwn(variables, name) ? oneLine(variables[name] ?? "").slice(0, ANIMATION_LIMITS.maxVariableLength) : "";

/** The text with its variables filled in. */
export function fillText(template: string, variables: Variables): string {
  const out = template.replace(TOKEN, (token: string, name: string | undefined, one: string | undefined, other: string | undefined) => {
    if (token === "{{") return "{";
    if (token === "}}") return "}";
    if (name === undefined) return token;
    const value = valueOf(variables, name);
    if (one === undefined || other === undefined || value.trim() === "") return value;
    return (value.trim() === "1" ? one : other).replaceAll("#", value);
  });
  return out.slice(0, ANIMATION_LIMITS.maxTextLength * 2);
}

/** The variable names a text uses, in order of first use. */
export function variablesIn(template: string): string[] {
  const names: string[] = [];
  for (const match of template.matchAll(TOKEN)) {
    const name = match[1];
    if (name !== undefined && !names.includes(name)) names.push(name);
  }
  return names;
}

/** True when a text uses variables and every one of them is empty (S-10: an empty line is hidden). */
export function isBlank(template: string, variables: Variables): boolean {
  const names = variablesIn(template);
  return names.length > 0 && names.every((name) => valueOf(variables, name).trim() === "");
}
