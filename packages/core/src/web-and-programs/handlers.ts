/** rules.testStep, webRequests.keepSecret and programs.allow (app-contract.ts), over decision record 63's two steps and the Post to Discord step. */
import { DISCORD_ACTION, type AppMethodHandlers, type StepTestResult } from "@showsteward/protocol";
import { eventVariables } from "../engine/index.js";
import { IpcMethodError } from "../ipc/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { ruleSampleEvent, type SampleCatalogue } from "../rules-ipc/index.js";
import { SecretStoreError } from "../secrets/index.js";
import { StepFailure } from "./web-request.js";
import type { WebAndPrograms } from "./web-and-programs.js";

export type WebAndProgramsMethod = "rules.testStep" | "webRequests.keepSecret" | "programs.allow";

export interface WebAndProgramsHandlerDeps {
  webAndPrograms: WebAndPrograms;
  /** S-17-discord's Test (decision record 34): posts the step now. Missing: refused. */
  discordStep?: (params: Record<string, unknown>, variables: Readonly<Record<string, string>>) => Promise<StepTestResult>;
  /** The bus's catalogue: the example events Test this rule uses. */
  catalogue: SampleCatalogue;
  clock: Clock;
  newId: () => string;
  logger: Logger;
}

export function createWebAndProgramsHandlers(deps: WebAndProgramsHandlerDeps): Pick<AppMethodHandlers, WebAndProgramsMethod> {
  return {
    "rules.testStep": async ({ triggers, sample, action, params }) => {
      const s = sample ?? {};
      // With no trigger yet, the step is tried with no event's details: what it puts in is left as written.
      const built =
        triggers.length > 0 ? ruleSampleEvent({ id: "step-test", triggers }, s, deps.catalogue, { id: deps.newId(), now: deps.clock.now().getTime() }) : null;
      if (built && !built.ok) return { ok: false, words: built.reason.slice(0, 600), ms: 0, reply: null, ran: null };
      const variables = built ? eventVariables(built.event) : {};
      if (action === DISCORD_ACTION)
        return deps.discordStep
          ? deps.discordStep(params, variables)
          : { ok: false, words: "Posting to Discord is switched off in this copy of ShowSteward.", ms: 0, reply: null, ran: null };
      return deps.webAndPrograms.test(action, params, variables);
    },
    "webRequests.keepSecret": async ({ value, url }) => {
      try {
        return await deps.webAndPrograms.keepSecret(value, url);
      } catch (err) {
        if (err instanceof StepFailure) throw new IpcMethodError("bad_request", err.message);
        if (err instanceof SecretStoreError) {
          deps.logger.warn("secret header value could not be kept", { code: err.code });
          throw new IpcMethodError("internal", "This computer's password store couldn't keep it, so nothing was kept. Try again.");
        }
        throw err;
      }
    },
    "programs.allow": async ({ path, args, startIn }) => {
      try {
        return await deps.webAndPrograms.allow({ path, args, startIn });
      } catch (err) {
        if (err instanceof StepFailure) throw new IpcMethodError("bad_request", err.message);
        throw err;
      }
    },
  };
}
