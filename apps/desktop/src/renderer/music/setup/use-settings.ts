/** Music settings as a screen shows and saves them: each change at once, sliders one value at a time. */
import type { MusicSettingsView } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../../bridge/api.js";
import { useBridge } from "../../bridge.js";
import { musicFailure } from "../failure.js";
import { useMusicLive, type Live } from "../live.js";
import { usePatchSaver } from "../patch-saver.js";

type Settings = Omit<MusicSettingsView, "card">;

export function useMusicSettings(connection: ConnectionState | null): {
  live: Live<MusicSettingsView>;
  /** The Core's settings with what is being saved over them; null until they are known. */
  settings: MusicSettingsView | null;
  change: (patch: Partial<Settings>) => void;
} {
  const bridge = useBridge();
  const toaster = useToaster();
  const live = useMusicLive("music.settings", connection);
  const saver = usePatchSaver<Settings>(
    async (patch) => live.put(await bridge.request("music.setSettings", patch)),
    (err) => toaster.show({ kind: "problem", title: "Not saved", text: musicFailure(err) }),
  );
  return { live, settings: live.value && { ...live.value, ...saver.waiting }, change: saver.change };
}
