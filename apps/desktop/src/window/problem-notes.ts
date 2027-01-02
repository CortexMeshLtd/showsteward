/**
 * The system messages this window process sent about a problem that isn't over yet. Each one goes from the system's list
 * (Windows' notification centre) once the problem is over (decision 108; lesson 80; WARN4-11). Those that the Core sent while
 * no window was open are taken back by the Core (notifications.ts).
 */
import type { Notice } from "@showsteward/protocol";

/** A message as the system has it. */
export interface Note {
  close(): void;
}

export interface ProblemNotes {
  /** Every notice, with the message it was sent in; null when none was. */
  noticed(notice: Pick<Notice, "kind" | "about" | "connection">, note: Note | null): void;
  /** The warnings on now, by what they are `about`. */
  warningsOn(about: ReadonlySet<string>): void;
}

export function createProblemNotes(): ProblemNotes {
  const warnings = new Map<string, Note>();
  const connections = new Map<string, Note>();
  const over = (notes: Map<string, Note>, problem: string): void => {
    notes.get(problem)?.close();
    notes.delete(problem);
  };
  return {
    noticed({ kind, about, connection }, note) {
      // Lost again, or back.
      if (connection) over(connections, connection);
      if (!note) return;
      if (connection && kind === "problem") connections.set(connection, note);
      if (about) {
        over(warnings, about);
        warnings.set(about, note);
      }
    },
    warningsOn(about) {
      for (const problem of [...warnings.keys()]) if (!about.has(problem)) over(warnings, problem);
    },
  };
}
