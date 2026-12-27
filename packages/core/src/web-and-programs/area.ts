/**
 * What decision record 63's two steps keep on this PC only (protocol NEVER_EXPORTED, BUNDLE_LEFT_OUT):
 *
 * - `programs`: each program the streamer chose in the file dialog (S-17-run "Choose"), with the
 *   arguments and folder it was chosen with (the fifth review, WEB5-2). A rule runs a program only
 *   with exactly these, so a rule from a set-up file, a rule file or an assistant can never start
 *   one by itself, nor give a chosen one other arguments.
 * - `secrets`: the header values kept in the password store (S-17-web's lock): each one's reference,
 *   the one site it is sent to (WEB5-7: null for one kept before that, until ShowSteward next starts
 *   and finds the step that uses it), and when it was kept.
 *
 * Version 2 (the fifth review): programs were paths alone, and secrets references alone. The chosen
 * programs are not carried over, as nothing said which arguments they were chosen for: each step
 * says "Choose the program again".
 */
import { PROGRAM_LIMITS, SECRET_REF, WEB_REQUEST_LIMITS } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

export const MAX_CHOSEN_PROGRAMS = 200;
export const MAX_KEPT_SECRETS = 1000;

export interface ChosenProgram {
  path: string;
  /** The arguments as typed, with the event numbers in braces. */
  args: string;
  /** Null: the program's own folder. */
  startIn: string | null;
  /** When it was chosen, in milliseconds. */
  at: number;
}

export interface KeptSecret {
  ref: string;
  /** "https://board.example.com": the only site it is sent to. */
  origin: string | null;
  /** When it was kept, in milliseconds. */
  at: number;
}

export interface WebAndProgramsSettings {
  programs: ChosenProgram[];
  secrets: KeptSecret[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function list<T>(value: unknown, name: string, max: number, read: (item: unknown) => T | null): T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) throw new Error(`${name} must be a list of at most ${max}`);
  return value.map((item) => {
    const read1 = read(item);
    if (read1 === null) throw new Error(`${name} holds something that is not one`);
    return read1;
  });
}

const path = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= PROGRAM_LIMITS.maxPath;

function program(item: unknown): ChosenProgram | null {
  if (!isObj(item) || !path(item.path)) return null;
  if (typeof item.args !== "string" || item.args.length > PROGRAM_LIMITS.maxArguments) return null;
  if (item.startIn !== null && !path(item.startIn)) return null;
  if (typeof item.at !== "number" || !Number.isFinite(item.at)) return null;
  return { path: item.path, args: item.args, startIn: item.startIn, at: item.at };
}

function secret(item: unknown): KeptSecret | null {
  if (!isObj(item) || typeof item.ref !== "string" || !SECRET_REF.test(item.ref)) return null;
  if (item.origin !== null && (typeof item.origin !== "string" || item.origin.length > WEB_REQUEST_LIMITS.maxAddress)) return null;
  if (typeof item.at !== "number" || !Number.isFinite(item.at)) return null;
  return { ref: item.ref, origin: item.origin, at: item.at };
}

export const webAndProgramsArea = defineArea<WebAndProgramsSettings>({
  name: "web-and-programs",
  version: 2,
  defaults: { programs: [], secrets: [] },
  migrations: [
    {
      from: 1,
      migrate(data) {
        const { secrets } = (isObj(data) ? data : {}) as { secrets?: unknown };
        return {
          programs: [],
          secrets: Array.isArray(secrets) ? secrets.filter((r): r is string => typeof r === "string").map((ref) => ({ ref, origin: null, at: 0 })) : [],
        };
      },
    },
  ],
  parse(data) {
    if (!isObj(data)) throw new Error("web-and-programs settings must be an object");
    return {
      programs: list(data.programs, "programs", MAX_CHOSEN_PROGRAMS, program),
      secrets: list(data.secrets, "secrets", MAX_KEPT_SECRETS, secret),
    };
  },
});
