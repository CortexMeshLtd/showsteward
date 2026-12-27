import { NAME } from "../state/player-state.js";
import type { WidgetDefinition } from "./types.js";

export interface WidgetRegistry {
  /** Adds a widget type. Registering a type twice is a programming error and throws. */
  register<P>(definition: WidgetDefinition<P>): void;
  get(type: string): WidgetDefinition<unknown> | undefined;
  types(): string[];
}

export function createWidgetRegistry(): WidgetRegistry {
  const byType = new Map<string, WidgetDefinition<unknown>>();
  return {
    register(definition) {
      if (!NAME.test(definition.type)) throw new Error(`Widget type "${definition.type}" must be a lower-case word`);
      if (byType.has(definition.type)) throw new Error(`Widget type "${definition.type}" is already registered`);
      byType.set(definition.type, definition);
    },
    get: (type) => byType.get(type),
    types: () => [...byType.keys()],
  };
}
