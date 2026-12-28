/**
 * S-05 "Made by ShowSteward" (decision record 20): the scenes ShowSteward built in OBS for an AI assistant
 * (only assistants build so far), and the sources it added to scenes of the streamer's, each with Remove. Read
 * from obsBuilt.get, again whenever OBS's scenes change or the window is come back to. Nothing is listed until something is made.
 *
 * Remove takes away only what ShowSteward made. When it has been changed in OBS since, it asks first,
 * naming each change (lesson 99), and "Remove anyway" never deletes a source of the streamer's.
 */
import { useCallback, useEffect, useState, type ReactElement } from "react";
import type { ObsBuiltRow, ObsBuiltState, ObsWindowState } from "@showsteward/protocol";
import { Button, Chip, Icon, useConfirm, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { timeOfDay } from "../clock.js";
import { errorWords } from "./twitch-shared.js";
import { useNow } from "./use-now.js";
import { dateLocale } from "../language.js";

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** "Claude Desktop · today 20:44". */
export function builtBy(row: Pick<ObsBuiltRow, "by" | "at">, now: number): string {
  const when = new Date(row.at);
  const day = new Date(now).toDateString() === when.toDateString() ? "today" : when.toLocaleDateString(dateLocale(), { day: "numeric", month: "short" });
  return `${row.by} · ${day} ${timeOfDay(when)}`;
}

/** "Scene · Background image, "Starting soon" text, ShowSteward Overlay: Gameplay". */
export function builtLine(row: Pick<ObsBuiltRow, "kind" | "sources">): string {
  const what = row.kind === "scene" ? "Scene" : "Added to your scene";
  return row.sources.length > 0 ? `${what} · ${row.sources.join(", ")}` : `${what} · nothing in it now`;
}

export function MadeByShowSteward({ obs, offline }: { obs: ObsWindowState | null; offline: boolean }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const now = useNow(60_000);
  const [confirm, confirmDialog] = useConfirm();
  const [built, setBuilt] = useState<ObsBuiltState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const connected = obs?.status === "connected";
  // Read again when OBS connects or its scenes change: a scene deleted in OBS leaves the list.
  const scenesKey = `${obs?.status ?? ""}|${obs?.sceneCollection ?? ""}|${(obs?.scenes ?? []).map((s) => `${s.uuid}:${s.name}`).join(",")}|${obs?.currentScene?.uuid ?? ""}`;

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setBuilt(await bridge.request("obsBuilt.get", {}));
    } catch {
      // The list is read again with the next change in OBS.
    }
  }, [bridge]);

  useEffect(() => {
    if (offline) return;
    void refresh();
    // A source put into one of these scenes in OBS changes no scene, so it is looked for on coming back from there.
    const back = (): void => void refresh();
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [refresh, scenesKey, offline]);

  if (!built || built.rows.length === 0) return null;

  const remove = async (row: ObsBuiltRow, anyway = false): Promise<void> => {
    setBusy(row.id);
    try {
      const done = await bridge.request("obsBuilt.remove", { row: row.id, ...(anyway ? { anyway: true } : {}) });
      if (!done.ok && done.changed.length > 0 && !anyway) {
        setBusy(null);
        const sure = await confirm({
          title: `${row.scene} has changed since ShowSteward made it`,
          body: `${done.changed.join(" ")} ${
            row.kind === "scene"
              ? "If you remove it anyway, what ShowSteward made goes, but no source of yours is deleted."
              : "If you remove them anyway, only what ShowSteward added goes."
          }`,
          confirmLabel: "Remove anyway",
          cancelLabel: "Keep it",
          tone: "danger",
        });
        if (sure) await remove(row, true);
        return;
      }
      toaster.show(
        done.ok ? { kind: "done", title: done.message } : { kind: "problem", title: `ShowSteward could not remove ${row.scene}`, text: done.message },
      );
    } catch (err) {
      toaster.show({ kind: "problem", title: `ShowSteward could not remove ${row.scene}`, text: errorWords(err) });
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  return (
    <section className="panel conn-built" aria-labelledby="s05-made-title" data-testid="s05-made">
      <div className="panel-head">
        <Icon name="obs" />
        <h3 className="panel-title" id="s05-made-title">
          Made by ShowSteward
        </h3>
        <Chip>{`${plural(built.counts.scenes, "scene")} · ${plural(built.counts.sources, "source")}`}</Chip>
        <span className="spacer" />
        <span className="small muted">Built for you by an AI assistant</span>
      </div>
      <div className="list" role="list">
        {built.rows.map((row) => (
          <div className="item" role="listitem" key={row.id} data-testid="s05-made-row">
            <Icon name="tv" />
            <div className="grow">
              <div className="t">
                {row.scene} {row.onAir && <Chip tone="good">On air</Chip>}
              </div>
              <div className="s">{builtLine(row)}</div>
            </div>
            <span className="small dim">{builtBy(row, now)}</span>
            <Button
              label="Remove"
              variant="ghost"
              size="sm"
              className="danger"
              aria-label={`Remove ${row.scene}`}
              busy={busy === row.id}
              disabled={!connected || offline || (busy !== null && busy !== row.id)}
              onClick={() => void remove(row)}
            />
          </div>
        ))}
      </div>
      <div className="panel-body small muted">
        {connected
          ? "Only things ShowSteward created are listed here and can be removed here. Scenes and sources you made yourself are never changed without asking you first."
          : "Connect OBS to remove these. Only things ShowSteward created are listed here."}
      </div>
      {confirmDialog}
    </section>
  );
}
