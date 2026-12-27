/**
 * S-21's Stream Deck row (decision 44): which Stream Decks are plugged in, and how many ShowSteward
 * keys each shows now, as the official Stream Deck SDK tells the plugin (`streamDeck.devices`: each
 * device's `type`, `isConnected` and `actions`, the plugin's actions visible on it). The plugin sends
 * it to ShowSteward (`POST /app/hardware`) when it changes. Pure, so the tests check it.
 */
import type { LocalHardware } from "@showsteward/protocol";

/**
 * The SDK's DeviceType values (@elgato/schemas, streamdeck/plugins/device-type), by the names
 * Elgato gives them. A type a newer Stream Deck app adds is a "Stream Deck".
 */
const MODELS: Readonly<Record<number, string>> = {
  0: "Stream Deck",
  1: "Stream Deck Mini",
  2: "Stream Deck XL",
  3: "Stream Deck Mobile",
  4: "Corsair G-keys",
  5: "Stream Deck Pedal",
  6: "Corsair Voyager",
  7: "Stream Deck +",
  8: "SCUF controller",
  9: "Stream Deck Neo",
  10: "Stream Deck Studio",
  11: "Virtual Stream Deck",
  12: "Galleon 100 SD",
  13: "Stream Deck + XL",
};

export const deviceModel = (type: number): string => MODELS[type] ?? "Stream Deck";

/** What the SDK says about one device. */
export interface DeviceSeen {
  id: string;
  type: number;
  isConnected: boolean;
  /** How many of this plugin's actions it shows now. */
  keys: number;
}

/** The report: the connected devices only, each with its model and keys. */
export function hardwareReport(devices: Iterable<DeviceSeen>): LocalHardware {
  return {
    devices: [...devices]
      .filter((d) => d.isConnected)
      .slice(0, 16)
      .map((d) => ({ model: deviceModel(d.type), keys: Math.min(1000, Math.max(0, d.keys)) })),
  };
}
