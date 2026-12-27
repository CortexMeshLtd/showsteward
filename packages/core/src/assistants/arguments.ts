/**
 * A tool call's arguments, read as the tool means them. Some assistant apps can't send null, or send every value as text: a
 * revision of "null" or "3", a list as the text of its JSON. Each was refused, and an assistant gave up on a widget's HTML
 * for it (lesson 298). Where the tool takes no text, the text is read as what it does take.
 *
 * Only the form changes. What comes out is checked by the tool's own schema like any other call, and it is what every
 * question to the streamer is made from.
 */
import { assistantToolJsonSchema, type AssistantToolName } from "@showsteward/protocol";

type Schema = Readonly<Record<string, unknown>>;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const NUMBER = /^-?\d+(\.\d+)?$/;
const NOTHING = /^(null|none)?$/i;

export function readArguments(tool: AssistantToolName, args: Record<string, unknown>): Record<string, unknown> {
  const root: Schema = assistantToolJsonSchema(tool);
  const defs = isObject(root.$defs) ? root.$defs : {};

  /** The kinds of value a place takes, its references and choices followed. */
  function choices(schema: unknown, depth = 0): Schema[] {
    if (!isObject(schema) || depth > 8) return [];
    if (typeof schema.$ref === "string") return choices(schema.$ref === "#" ? root : defs[schema.$ref.replace("#/$defs/", "")], depth + 1);
    const several = schema.anyOf ?? schema.oneOf;
    return Array.isArray(several) ? several.flatMap((s) => choices(s, depth + 1)) : [schema];
  }

  function read(value: unknown, schema: unknown): unknown {
    const all = choices(schema);
    const kinds = new Set(all.flatMap((s) => s.type ?? (s.const === undefined && s.enum === undefined ? "any" : typeof s.const)));
    const takes = (...names: string[]): boolean => names.some((n) => kinds.has(n));
    if (typeof value === "string") {
      if (takes("any")) return value;
      const text = value.trim();
      // Where text is taken as well, only the word itself means nothing; beside numbers and yes or no, even that is text.
      if (takes("string")) return text === "null" && takes("null") && !takes("number", "integer", "boolean") ? null : value;
      if (takes("null") && NOTHING.test(text)) return null;
      if (takes("number", "integer") && NUMBER.test(text)) return Number(text);
      if (takes("boolean") && (text === "true" || text === "false")) return text === "true";
      if ((takes("object") && text.startsWith("{")) || (takes("array") && text.startsWith("["))) {
        try {
          return read(JSON.parse(text) as unknown, schema);
        } catch {
          return value;
        }
      }
      return value;
    }
    if (Array.isArray(value)) {
      const lists = all.filter((s) => s.type === "array" && s.items !== undefined);
      return lists.length === 1 ? value.map((v) => read(v, lists[0]!.items)) : value;
    }
    if (!isObject(value)) return value;
    // Of several, the one whose fixed values (such as an action's type) are the ones given. Not certain: left alone.
    const objects = all.filter((s) => s.type === "object");
    const fits = objects.length < 2 ? objects : objects.filter((s) => fixedOf(s).length > 0 && fixedOf(s).every(([key, fixed]) => value[key] === fixed));
    const [one] = fits;
    if (!one || fits.length > 1) return value;
    const known = isObject(one.properties) ? one.properties : {};
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, read(v, Object.hasOwn(known, key) ? known[key] : one.additionalProperties)]));
  }

  return read(args, root) as Record<string, unknown>;
}

const fixedOf = (schema: Schema): [string, unknown][] =>
  isObject(schema.properties) ? Object.entries(schema.properties).flatMap(([key, s]) => (isObject(s) && s.const !== undefined ? [[key, s.const]] : [])) : [];
