/**
 * A typed registry of IPC methods and topics. A contract is plain data (schemas
 * keyed by name) plus checks that use them, so a client and a server can both be
 * typed from the one declaration.
 */
import type { z } from "zod";
import { fail, parseWith, type Result } from "./validate.js";

export interface MethodSpec<P extends z.ZodType = z.ZodType, R extends z.ZodType = z.ZodType> {
  readonly params: P;
  readonly result: R;
}

export interface TopicSpec<T extends z.ZodType = z.ZodType> {
  readonly payload: T;
}

export interface ContractSpec {
  readonly methods: Readonly<Record<string, MethodSpec>>;
  readonly topics: Readonly<Record<string, TopicSpec>>;
}

export function defineMethod<P extends z.ZodType, R extends z.ZodType>(spec: { params: P; result: R }): MethodSpec<P, R> {
  return spec;
}

export function defineTopic<T extends z.ZodType>(spec: { payload: T }): TopicSpec<T> {
  return spec;
}

export type MethodName<C extends ContractSpec> = keyof C["methods"] & string;
export type TopicName<C extends ContractSpec> = keyof C["topics"] & string;
/** Params after validation (what a handler receives). */
export type MethodParams<C extends ContractSpec, M extends MethodName<C>> = z.output<C["methods"][M]["params"]>;
/** Params before validation (what a caller sends). */
export type MethodParamsInput<C extends ContractSpec, M extends MethodName<C>> = z.input<C["methods"][M]["params"]>;
export type MethodResult<C extends ContractSpec, M extends MethodName<C>> = z.output<C["methods"][M]["result"]>;
export type TopicPayload<C extends ContractSpec, T extends TopicName<C>> = z.output<C["topics"][T]["payload"]>;

/** What a server implements: one handler per method. */
export type MethodHandlers<C extends ContractSpec> = {
  readonly [M in MethodName<C>]: (params: MethodParams<C, M>) => MethodResult<C, M> | Promise<MethodResult<C, M>>;
};

export interface Contract<C extends ContractSpec> {
  readonly spec: C;
  readonly methodNames: readonly MethodName<C>[];
  readonly topicNames: readonly TopicName<C>[];
  isMethod(name: string): name is MethodName<C>;
  isTopic(name: string): name is TopicName<C>;
  /** Server side: check a request's params before calling the handler. */
  parseParams<M extends MethodName<C>>(method: M, params: unknown): Result<MethodParams<C, M>>;
  /** Both sides: the server checks a handler's result before sending it; the client checks it on arrival. */
  parseResult<M extends MethodName<C>>(method: M, result: unknown): Result<MethodResult<C, M>>;
  /** Both sides: check a topic payload before publishing and on arrival. */
  parsePayload<T extends TopicName<C>>(topic: T, payload: unknown): Result<TopicPayload<C, T>>;
}

export function defineContract<const C extends ContractSpec>(spec: C): Contract<C> {
  const isMethod = (name: string): name is MethodName<C> => Object.hasOwn(spec.methods, name);
  const isTopic = (name: string): name is TopicName<C> => Object.hasOwn(spec.topics, name);

  // Own keys only, so names like "toString" are never treated as methods.
  const methodOf = <M extends MethodName<C>>(name: M) => (isMethod(name) ? (spec.methods[name] as C["methods"][M]) : undefined);
  const topicOf = <T extends TopicName<C>>(name: T) => (isTopic(name) ? (spec.topics[name] as C["topics"][T]) : undefined);

  return {
    spec,
    methodNames: Object.keys(spec.methods),
    topicNames: Object.keys(spec.topics),
    isMethod,
    isTopic,
    parseParams<M extends MethodName<C>>(method: M, params: unknown): Result<MethodParams<C, M>> {
      const entry = methodOf(method);
      if (!entry) return fail(`unknown method "${method}"`);
      return parseWith<C["methods"][M]["params"]>(entry.params, params, `params of ${method}`);
    },
    parseResult<M extends MethodName<C>>(method: M, result: unknown): Result<MethodResult<C, M>> {
      const entry = methodOf(method);
      if (!entry) return fail(`unknown method "${method}"`);
      return parseWith<C["methods"][M]["result"]>(entry.result, result, `result of ${method}`);
    },
    parsePayload<T extends TopicName<C>>(topic: T, payload: unknown): Result<TopicPayload<C, T>> {
      const entry = topicOf(topic);
      if (!entry) return fail(`unknown topic "${topic}"`);
      return parseWith<C["topics"][T]["payload"]>(entry.payload, payload, `payload of ${topic}`);
    },
  };
}
