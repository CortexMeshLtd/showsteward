/** The sound devices the player finds the chosen one among. */
import { expect, it } from "vitest";
import { listOutputs } from "./output.js";

const device = (kind: string, deviceId: string, label: string): MediaDeviceInfo => ({ kind, deviceId, label }) as MediaDeviceInfo;
const media = (...devices: MediaDeviceInfo[]): MediaDevices => ({ enumerateDevices: () => Promise.resolve(devices) }) as unknown as MediaDevices;

it("lists each sound output once: not Windows' two entries that repeat one, nor a microphone, nor one it can't be told apart by", async () => {
  const outputs = await listOutputs(
    media(
      device("audiooutput", "default", "Default - Headphones (USB Audio)"),
      device("audiooutput", "communications", "Communications - Headphones (USB Audio)"),
      device("audioinput", "m1", "Microphone (USB Audio)"),
      device("audiooutput", "", ""),
      device("audiooutput", "a1", "Headphones (USB Audio)"),
      device("audiooutput", "b2", "Speakers (Realtek(R) Audio)"),
    ),
  );
  expect(outputs).toEqual([
    { id: "a1", name: "Headphones (USB Audio)" },
    { id: "b2", name: "Speakers (Realtek(R) Audio)" },
  ]);
});
