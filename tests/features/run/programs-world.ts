/** Programs of mine that a step runs: none is, here. Which would have been is noted, and each is over at once. */
import { EventEmitter } from "node:events";
import type { CoreDeps } from "../../../packages/core/src/app/core-deps.js";

export class ProgramsWorld {
  /** Each that was started, in turn. */
  readonly started: string[] = [];
  readonly starts = ((file: string) => {
    this.started.push(file);
    const program = Object.assign(new EventEmitter(), { pid: 1, stdout: null, stderr: null, stdin: null, unref: () => undefined, kill: () => true });
    setImmediate(() => ["spawn", "exit", "close"].forEach((what) => program.emit(what, 0, null)));
    return program;
  }) as unknown as NonNullable<CoreDeps["programs"]>;
}
