/**
 * Checks a widget's settings from a screen or an assistant with the very code the overlay page draws from, so one
 * the page would refuse is refused with its words.
 */
import { defaultRegistry } from "@showsteward/player";

/** What is wrong with a widget's settings, in plain words; null when nothing is. */
export type SettingsCheck = (type: string, settings: Readonly<Record<string, unknown>>) => string | null;

export function createSettingsCheck(): SettingsCheck {
  const registry = defaultRegistry();
  return (type, settings) => {
    const checked = registry.get(type)?.props?.(settings);
    return checked && !checked.ok ? `That setting is not right: ${checked.error}.` : null;
  };
}
