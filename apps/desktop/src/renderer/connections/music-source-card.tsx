/**
 * S-05's "ShowSteward Music" card (studio.html): the scenes it is heard in, and why not in the others (hidden, missing
 * from a scene it was in, a new scene asked about, left out by the streamer); "Add to <scene>" (or "Put it back in N
 * scenes"), Repair, "Add to another scene" with "Every scene", and "Remove from OBS" with its question. A source that has
 * gone opens X-05's music dialog; one the streamer removed goes back where it was. The music page's own address is here
 * with Copy, for a browser source in Streamlabs Desktop, Meld or XSplit (archive/04-feature-inventory: "manual URL fallback").
 */
import { useState, type ReactElement } from "react";
import type { MusicRouting } from "@showsteward/protocol";
import { Button, Chip, Icon, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { copyText } from "../app-pages/app-pages-data.js";
import { MenuButton } from "../commands/commands-ui.js";
import { musicFailure } from "../music/failure.js";
import { useMusicLive } from "../music/live.js";
import type { LayoutsData } from "../overlays/overlay-frame.js";
import { MusicPutBackDialog } from "../states/music-put-back.js";
import { MUSIC_NAME, musicSceneChips, musicSourceChip, type MusicPutBack } from "../states/music-source-format.js";
import { shortAddress } from "../states/layout-overlay-format.js";

export function useMusicRouting(connection: ConnectionState | null): { routing: MusicRouting | null; refresh: () => Promise<void> } {
  const live = useMusicLive("music.routing", connection);
  return { routing: live.connected ? live.value : null, refresh: live.refresh };
}

export function MusicSourceCard({
  connection,
  obsConnected,
  offline,
  layouts,
  routing,
  refresh,
}: {
  connection: ConnectionState | null;
  obsConnected: boolean;
  offline: boolean;
  layouts: LayoutsData | null;
  routing: MusicRouting | null;
  refresh: () => Promise<void>;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [putBack, setPutBack] = useState<MusicPutBack | null>(null);
  const chip = musicSourceChip(obsConnected && connection === "connected" ? routing : null);
  const canAct = obsConnected && !offline && busy === null;
  const inObs = routing?.source === "connected" || routing?.source === "in-obs";

  const repair = async (key: string, scenes: "all" | "before" | string[], done: string): Promise<void> => {
    setBusy(key);
    try {
      const { ok, message } = await bridge.request("music.repairSource", { scenes });
      toaster.show(
        ok
          ? { kind: "done", title: done }
          : { kind: "problem", title: `${MUSIC_NAME} was not put right`, text: message ?? "Check that OBS is open, then try again." },
      );
    } catch (err) {
      toaster.show({ kind: "problem", title: `${MUSIC_NAME} was not put right`, text: musicFailure(err) });
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  const remove = async (): Promise<void> => {
    const sure = await confirm({
      title: "Remove this source from OBS?",
      body: "It will be taken out of every scene. Viewers stop hearing your music straight away. You can put it back at any time with Put it back in OBS.",
      confirmLabel: "Remove",
      cancelLabel: "Keep it",
    });
    if (!sure) return;
    setBusy("remove");
    try {
      const { ok, message } = await bridge.request("music.removeSource", {});
      toaster.show(
        ok
          ? { kind: "done", title: "Source removed from OBS" }
          : { kind: "problem", title: `ShowSteward could not remove ${MUSIC_NAME}`, text: message ?? undefined },
      );
    } catch (err) {
      toaster.show({ kind: "problem", title: `ShowSteward could not remove ${MUSIC_NAME}`, text: musicFailure(err) });
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  const copy = async (address: string): Promise<void> => {
    const copied = await copyText(address);
    toaster.show(
      copied ? { kind: "done", title: "The music page's address copied" } : { kind: "problem", title: "Could not copy", text: shortAddress(address) },
    );
  };

  const chips = routing && inObs ? musicSceneChips(routing) : [];
  // Where "Add to …" puts it: the scenes it is missing from, asked about, or hidden in; not those left out on purpose.
  const toAdd = chips.filter((c) => c.kind === "taken-out" || c.kind === "new" || c.kind === "not-in" || c.kind === "hidden");
  const others = routing?.missingScenes ?? [];
  const first = toAdd[0];
  const address = routing?.address ?? null;

  return (
    <div className={`card conn-source conn-music-source${chip.tone === "warn" ? " attention" : ""}`} data-testid="s05-music">
      <div className="row">
        <Icon name="music" size="lg" />
        <div className="grow">
          <b className="conn-source-name">{MUSIC_NAME}</b>
          <div className="small muted">Carries your music to the stream · has its own volume slider in the OBS mixer</div>
        </div>
        <Chip tone={chip.tone === "neutral" ? undefined : chip.tone} icon={chip.tone === "good" ? "check" : chip.tone === "warn" ? "alert" : undefined}>
          {chip.label}
        </Chip>
      </div>
      <div className="divider" />
      {!obsConnected || !routing ? (
        <p className="small muted">Connect OBS to see and look after this source.</p>
      ) : !inObs ? (
        <div className="row wrap conn-scenes">
          <span className="small muted grow" data-testid="s05-music-missing">
            {routing.removed
              ? "You removed it from OBS. Music plays in ShowSteward, but viewers don't hear it."
              : "It isn't in OBS. Music plays in ShowSteward, but viewers don't hear it."}
          </span>
          {routing.removed ? (
            <Button
              label="Put it back in OBS"
              size="sm"
              variant="primary"
              busy={busy === "restore"}
              disabled={!canAct}
              onClick={() => void repair("restore", "before", `${MUSIC_NAME} is back in OBS`)}
            />
          ) : (
            <Button label="Put it back" size="sm" variant="primary" disabled={!canAct} onClick={() => setPutBack({ whole: true })} />
          )}
        </div>
      ) : (
        <div className="row wrap conn-scenes">
          <span className="label">In scenes</span>
          {chips.map((c) => (
            <span key={`${c.kind}|${c.scene}`} className={`chip ${c.tone === "neutral" ? "" : c.tone}`.trim()} data-testid="s05-music-chip">
              {c.label}
            </span>
          ))}
          {chips.length === 0 && <span className="small muted">OBS has no scenes yet</span>}
          <span className="spacer" />
          {first && (
            <Button
              label={
                toAdd.length > 1 ? `Put it back in ${toAdd.length} scenes` : first.kind === "hidden" ? `Show it in ${first.scene}` : `Add to ${first.scene}`
              }
              asWritten
              size="sm"
              variant="primary"
              busy={busy === "add"}
              disabled={!canAct}
              onClick={() =>
                void repair(
                  "add",
                  toAdd.map((c) => c.scene),
                  toAdd.length > 1 ? `${MUSIC_NAME} is in ${toAdd.length} more scenes` : `Added ${MUSIC_NAME} to ${first.scene}`,
                )
              }
            />
          )}
          <Button
            label="Repair"
            size="sm"
            variant="ghost"
            busy={busy === "repair"}
            disabled={!canAct}
            onClick={() => void repair("repair", [], routing.problem ? `Checked and repaired ${MUSIC_NAME}` : `Nothing to repair. ${MUSIC_NAME} is healthy.`)}
          />
          <MenuButton
            label="Add to another scene"
            heading="Your other scenes"
            trigger={
              <button type="button" className="btn ghost sm" disabled={!canAct || routing.scenes.length + others.length === 0}>
                <span>Add to another scene</span>
                <Icon name="down" size="sm" />
              </button>
            }
            items={() => [
              ...others.map((scene) => ({ label: scene, onSelect: () => void repair(`add:${scene}`, [scene], `Added to ${scene}`) })),
              { label: "Every scene", divider: others.length > 0, onSelect: () => void repair("add:all", "all", "Added to every scene") },
            ]}
          />
          <Button label="Remove from OBS" size="sm" variant="ghost" busy={busy === "remove"} disabled={!canAct} onClick={() => void remove()} />
        </div>
      )}
      {routing?.problem && obsConnected && <p className="small conn-warn-text">{routing.problem}</p>}
      <p className="small muted conn-music-note">
        Music is only heard on stream in scenes that contain this source. That can be useful: leave it out of a scene where you want silence.
      </p>
      <div className="lsrc conn-music-address">
        <div>
          <div className="t">The music page's address</div>
          <div className="small muted">For a browser source in Streamlabs Desktop, Meld or XSplit, with its audio switched on.</div>
        </div>
        {address ? (
          <span className="addr" title="The music page's own address" data-testid="s05-music-address">
            {shortAddress(address)}
          </span>
        ) : (
          <span className="small muted">No address while the overlay is off</span>
        )}
        <Button
          label="Copy"
          icon="copy"
          size="sm"
          variant="ghost"
          disabled={!address}
          data-testid="s05-music-copy"
          onClick={() => address && void copy(address)}
        />
      </div>
      {putBack && (
        <MusicPutBackDialog
          what={putBack}
          routing={routing}
          layouts={layouts}
          onClose={() => {
            setPutBack(null);
            void refresh();
          }}
        />
      )}
      {confirmDialog}
    </div>
  );
}
