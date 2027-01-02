/** Library's word on what viewers hear: shown only while the music can't reach them, with what puts it right (UX-027). */
import { useState, type ReactElement } from "react";
import type { MusicStateView } from "@showsteward/protocol";
import { Banner, Button, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { musicFailure } from "./failure.js";
import { silentSceneNames } from "../states/music-source-format.js";
import { missingSourceText, silentScenes } from "./setup/settings-format.js";
import { useMusicConnected, useMusicTopic } from "./topics.js";

export function StreamBanner({ state }: { state: MusicStateView | null }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const routing = useMusicTopic("music.routing");
  const connected = useMusicConnected();
  const [fixing, setFixing] = useState(false);
  if (!state || !connected) return null;
  const openRouting = (
    <a className="btn sm ghost" href="#music/routing">
      Open Audio routing
    </a>
  );
  if (!state.sendToStream)
    return (
      <Banner
        tone="info"
        icon="headphones"
        title="Only you hear the music"
        text={'"Send music to stream" is off, so nothing here reaches your stream.'}
        actions={openRouting}
      />
    );
  if (!routing) return null;
  // The same action Audio routing offers: put the source back in the scenes it was in, or the ones named.
  const putBack = async (scenes: "before" | string[]): Promise<void> => {
    setFixing(true);
    try {
      const { ok, message } = await bridge.request("music.repairSource", { scenes });
      toaster.show(
        ok
          ? { kind: "done", title: message ?? '"ShowSteward Music" is back in OBS' }
          : { kind: "problem", title: '"ShowSteward Music" was not put back', text: message ?? "Check that OBS is open, then try again." },
      );
    } catch (err) {
      toaster.show({ kind: "problem", title: '"ShowSteward Music" was not put back', text: musicFailure(err) });
    } finally {
      setFixing(false);
    }
  };
  const missing = missingSourceText(routing);
  const silent = missing ? null : silentScenes(routing);
  const problem = missing ?? silent ?? (state.onStream ? null : routing.problem);
  if (!problem) return null;
  return (
    <Banner
      tone="warn"
      // In some scenes and not others: viewers hear it in the rest.
      title={silent ? '"ShowSteward Music" isn\'t in every scene' : "Music can't reach your stream"}
      text={problem}
      asWritten
      actions={
        <>
          {(missing || silent) && (
            <Button
              label="Put it back"
              size="sm"
              variant="primary"
              busy={fixing}
              onClick={() => void putBack(missing ? "before" : silentSceneNames(routing))}
            />
          )}
          {openRouting}
        </>
      }
    />
  );
}
