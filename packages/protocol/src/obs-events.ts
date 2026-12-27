/**
 * OBS event types for the rule engine (task 3.6, decision record 17: "scene changes are also
 * available as a trigger"). Kept out of event-catalogue.ts so the OBS wiring owns its own types;
 * the Core joins the two with combineEventCatalogues where it builds the event bus.
 *
 * Every OBS event has source "obs". Payloads say what changed and no more: no file paths, no
 * passwords, no figures.
 */
import { z } from "zod";
import { fail, ok, parseWith, type Result } from "./validate.js";

const text = (max: number) => z.string().max(max);

/** The scene on air in OBS changed, whoever changed it (OBS itself, ShowSteward, a deck). */
export const obsSceneChangedPayloadSchema = z.object({
  /** The scene now on air, by name: what a rule's "field equals" condition compares. */
  scene: text(256),
  /** OBS's permanent ID for it. */
  sceneUuid: text(64),
  /** The scene on air before, when ShowSteward knew it. */
  previousScene: text(256).nullable(),
});

/** OBS started or stopped streaming or recording. Nothing else is needed to react to it. */
export const obsOutputPayloadSchema = z.object({});

export const obsConnectedPayloadSchema = z.object({
  /** OBS's own version, for example "33.0.3". */
  obsVersion: text(64),
});

export const obsDisconnectedPayloadSchema = z.object({});

const entry = <S extends z.ZodType>(schema: S, label: string, example: z.input<S>) => ({ schema, label, example });

export const OBS_EVENT_CATALOGUE = {
  "obs.scene.changed": entry(obsSceneChangedPayloadSchema, "OBS scene changed", {
    scene: "Just Chatting",
    sceneUuid: "00000000-0000-4000-8000-000000000001",
    previousScene: "Starting Soon",
  }),
  "obs.stream.started": entry(obsOutputPayloadSchema, "OBS started streaming", {}),
  "obs.stream.stopped": entry(obsOutputPayloadSchema, "OBS stopped streaming", {}),
  "obs.recording.started": entry(obsOutputPayloadSchema, "OBS started recording", {}),
  "obs.recording.stopped": entry(obsOutputPayloadSchema, "OBS stopped recording", {}),
  "obs.connected": entry(obsConnectedPayloadSchema, "Connected to OBS", { obsVersion: "33.0.3" }),
  "obs.disconnected": entry(obsDisconnectedPayloadSchema, "Lost the connection to OBS", {}),
};

export type ObsEventType = keyof typeof OBS_EVENT_CATALOGUE;
export const OBS_EVENT_TYPES = Object.keys(OBS_EVENT_CATALOGUE) as ObsEventType[];
export type ObsEventPayloads = { [K in ObsEventType]: z.output<(typeof OBS_EVENT_CATALOGUE)[K]["schema"]> };

export function isObsEventType(type: string): type is ObsEventType {
  return Object.hasOwn(OBS_EVENT_CATALOGUE, type);
}

const unknownType = (type: string): Result<unknown> => fail(`"${type.slice(0, 64)}" is not a known event type`);

/** The same shape as `eventCatalogue` (event-catalogue.ts), for OBS's types only. */
export const obsEventCatalogue = {
  types: (): readonly string[] => OBS_EVENT_TYPES,
  check: (type: string, payload: unknown): Result<unknown> =>
    isObsEventType(type) ? parseWith(OBS_EVENT_CATALOGUE[type].schema as z.ZodType, payload, `payload of ${type}`) : unknownType(type),
  label: (type: string): string | null => (isObsEventType(type) ? OBS_EVENT_CATALOGUE[type].label : null),
  example: (type: string): Result<unknown> =>
    isObsEventType(type) ? ok(JSON.parse(JSON.stringify(OBS_EVENT_CATALOGUE[type].example)) as unknown) : unknownType(type),
};

/** What the event bus and screens need from a catalogue. `eventCatalogue` and `obsEventCatalogue` both fit. */
export interface EventCatalogueParts {
  types(): readonly string[];
  check(type: string, payload: unknown): Result<unknown>;
  label(type: string): string | null;
  example(type: string): Result<unknown>;
}

/**
 * One catalogue made of several, for `createEventBus({ catalogue })`. A type belongs to the first
 * catalogue that lists it; a type none lists is refused with a plain reason.
 */
export function combineEventCatalogues(...catalogues: readonly EventCatalogueParts[]): EventCatalogueParts {
  const owner = (type: string): EventCatalogueParts | undefined => catalogues.find((c) => c.types().includes(type));
  return {
    types: () => [...new Set(catalogues.flatMap((c) => c.types()))],
    check: (type, payload) => owner(type)?.check(type, payload) ?? unknownType(type),
    label: (type) => owner(type)?.label(type) ?? null,
    example: (type) => owner(type)?.example(type) ?? unknownType(type),
  };
}
