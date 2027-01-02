/**
 * Request dispatch: method name and raw params in, a response body out. Knows nothing about
 * connections or specific methods; everything comes from the contract and the handler table.
 */
import type { Contract, ContractSpec, IpcError, IpcErrorCode, MethodHandlers, MethodName } from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import { SettingsError, unsavedWords } from "../settings/index.js";

/**
 * Throw this from a handler to answer with a specific error code. Its message is sent to the
 * window as written, so it must be plain text with no secrets or personal data. Anything else a
 * handler throws becomes `internal` with a generic message, and the real error is only logged.
 */
export class IpcMethodError extends Error {
  readonly code: IpcErrorCode;
  constructor(code: IpcErrorCode, message: string) {
    super(message);
    this.name = "IpcMethodError";
    this.code = code;
  }
}

export type DispatchOutcome = { readonly ok: true; readonly result: unknown } | { readonly ok: false; readonly error: IpcError };

export type Dispatcher = (method: string, params: unknown) => Promise<DispatchOutcome>;

export interface DispatcherDeps<C extends ContractSpec> {
  contract: Contract<C>;
  handlers: MethodHandlers<C>;
  logger: Logger;
}

const failure = (code: IpcErrorCode, message: string): DispatchOutcome => ({ ok: false, error: { code, message: message.slice(0, 1000) } });

export function createDispatcher<C extends ContractSpec>(deps: DispatcherDeps<C>): Dispatcher {
  const { contract, logger } = deps;
  return async (method, rawParams) => {
    if (!contract.isMethod(method)) return failure("unknown_method", `unknown method "${String(method)}"`);
    const params = contract.parseParams(method, rawParams);
    if (!params.ok) return failure("bad_request", params.error);
    const handler = deps.handlers[method] as (params: unknown) => unknown;
    let result: unknown;
    try {
      result = await handler(params.value);
    } catch (err) {
      if (err instanceof IpcMethodError) return failure(err.code, err.message);
      // Any method that saves can meet this one, and its words say what to do.
      if (err instanceof SettingsError && err.code === "unreadable") return failure("bad_request", err.message);
      logger.error("IPC handler failed", { method, error: err });
      // And this one: the change is in use, and isn't on the disk (decision 108).
      const kept = unsavedWords(err);
      if (kept) return failure("internal", kept);
      return failure("internal", `The Core could not complete "${method}".`);
    }
    const checked = contract.parseResult(method as MethodName<C>, result);
    if (!checked.ok) {
      logger.error("IPC handler returned a result that does not match the contract", { method, reason: checked.error });
      return failure("internal", `The Core could not complete "${method}".`);
    }
    return { ok: true, result: checked.value };
  };
}
