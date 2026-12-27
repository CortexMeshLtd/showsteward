/**
 * Text templates for actions: "{user} just subscribed for {months} months".
 *
 * Substitution is safe by construction:
 * - one pass only: a value that itself contains "{user}" is inserted as text, never expanded;
 * - only the run's own variables (no object prototype lookups such as {constructor});
 * - control characters and line breaks in values become spaces, signs that turn the text round are
 *   taken out and each value is capped, so a viewer's name or message cannot break the layout of a
 *   chat line or an overlay;
 * - an unknown {name} is left as written, so a typo shows up in a test run instead of vanishing.
 * Write {{ or }} for a literal brace.
 */
import { oneLine } from "@showsteward/protocol";

export const MAX_VARIABLE_LENGTH = 500;
export const MAX_RENDERED_LENGTH = 2000;
/**
 * {commands} is ShowSteward's own list, not a viewer's words, so it may fill the three chat
 * messages a long reply is split into (with room for the words around it).
 */
export const MAX_COMMAND_LIST_LENGTH = 1300;
const LONGER: Readonly<Record<string, number>> = { commands: MAX_COMMAND_LIST_LENGTH };

const TOKEN = /\{\{|\}\}|\{([A-Za-z0-9_]{1,32})\}/g;

/** Cleans one value for insertion. */
export function cleanVariable(value: string, max: number = MAX_VARIABLE_LENGTH): string {
  return oneLine(value).slice(0, max);
}

/**
 * `encode`: what each cleaned value becomes where it goes, such as escaped for a JSON string or an
 * address (a web request, decision record 63), with its name; the template's own words are left as written.
 * `max`: the longest the result may be (default MAX_RENDERED_LENGTH).
 */
export function renderTemplate(
  template: string,
  variables: Readonly<Record<string, string>>,
  options: { encode?: (value: string, name: string) => string; max?: number } = {},
): string {
  const encode = options.encode ?? ((value: string) => value);
  const out = template.replace(TOKEN, (token: string, name: string | undefined) => {
    if (token === "{{") return "{";
    if (token === "}}") return "}";
    if (name !== undefined && Object.hasOwn(variables, name))
      return encode(cleanVariable(variables[name] ?? "", Object.hasOwn(LONGER, name) ? LONGER[name] : undefined), name);
    return token;
  });
  return out.slice(0, options.max ?? MAX_RENDERED_LENGTH);
}
