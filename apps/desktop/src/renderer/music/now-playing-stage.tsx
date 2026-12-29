/**
 * The now-playing widget drawn small by the real overlay player, with the sample track: S-M11's preview
 * and the widget's settings in Overlay layouts (S-O03).
 */
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { PlayerState } from "@showsteward/protocol";
import type { PreviewPlayer } from "../overlays/preview-player.js";

type PlayerModule = { mountPreview: (host: HTMLElement) => PreviewPlayer };
let loading: Promise<PlayerModule> | null = null;
const loadPlayer = (): Promise<PlayerModule> => (loading ??= import("../overlays/preview-player.js"));

export function NowPlayingStage({ state, label, children }: { state: PlayerState | null; label: string; children?: ReactNode }): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  const preview = useRef<PreviewPlayer | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void loadPlayer().then(
      (m) => {
        if (!live || !host.current) return;
        preview.current = m.mountPreview(host.current);
        setReady(true);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
      preview.current?.dispose();
      preview.current = null;
    };
  }, []);

  const key = JSON.stringify(state);
  useEffect(() => {
    if (!ready || !preview.current || !state) return;
    setFailed(!preview.current.player.applyState(state).ok);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key holds everything in the state
  }, [ready, key]);

  return (
    <div className="stage game ovs-player-stage" role="img" aria-label={label}>
      {children}
      <div className="op-player" ref={host} />
      {failed && (
        <p className="op-note" role="status">
          The preview could not start. Close the Studio and open it again.
        </p>
      )}
    </div>
  );
}
