/**
 * What the process entry gives decision record 63's steps (lesson 78): a Core built anywhere else, as in
 * a test, sends no web request and starts no program.
 *
 *   SHOWSTEWARD_WEB_REQUESTS  "off": none; "loopback": to this computer only (the plan suite); anything else: anywhere
 *   SHOWSTEWARD_PROGRAMS      "off": no program is ever started (the plan suite, except the group about it)
 */
import { spawn } from "node:child_process";
import type { ProgramStarter } from "./run-program.js";
import type { WebMode } from "./web-request.js";

export function webAndProgramsFrom(env: NodeJS.ProcessEnv): { web: WebMode; starter: ProgramStarter | null } {
  const web = env.SHOWSTEWARD_WEB_REQUESTS;
  return {
    web: web === "off" ? "off" : web === "loopback" ? "loopback" : "on",
    starter: env.SHOWSTEWARD_PROGRAMS === "off" ? null : (file, args, options) => spawn(file, [...args], { ...options, shell: false }),
  };
}
