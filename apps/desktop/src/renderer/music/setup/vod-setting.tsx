/**
 * "Exclude music from VODs" (decision 80; the Core's music-audio/vod.ts): the switch, what is said of it (vodLook) with the button that
 * puts it right, and the sources a VOD would go without. S-M13 Audio routing and S-64's "What OBS gets" (decision 81) both draw it.
 */
import { useEffect, useState, type ReactElement } from "react";
import type { MusicOutcome, MusicRouting } from "@showsteward/protocol";
import { Button, Icon, SettingRow, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../../bridge/api.js";
import { useBridge } from "../../bridge.js";
import { vodLook, type VodLook } from "../../states/music-source-format.js";
import { musicFailure } from "../failure.js";
import { useMusicLive } from "../live.js";

export interface Vod {
  /** "ShowSteward Music" in OBS; null while it isn't known, or the background service is away. */
  routing: MusicRouting | null;
  look: VodLook | null;
  busy: boolean;
  /** Changes something in OBS and says how it went. */
  change: (ask: () => Promise<MusicOutcome>) => Promise<void>;
  exclude: (on: boolean) => void;
}

/** `before`: what the switch needs first (the mixer's "Split music channel"); a refusal there ends it. */
export function useVod(connection: ConnectionState | null, before?: (on: boolean) => Promise<MusicOutcome>): Vod {
  const bridge = useBridge();
  const toaster = useToaster();
  const live = useMusicLive("music.routing", connection);
  const [busy, setBusy] = useState(false);
  const routing = live.connected ? live.value : null;
  // OBS says nothing when its own settings change, so its Twitch VOD track is read again each time this page opens.
  useEffect(() => {
    if (connection !== "connected") return;
    bridge.request("music.checkSource", {}).catch(() => undefined);
  }, [bridge, connection]);

  const change = async (ask: () => Promise<MusicOutcome>): Promise<void> => {
    setBusy(true);
    try {
      const { ok, message } = await ask();
      toaster.show(ok ? { kind: "done", title: message ?? "Changed in OBS" } : { kind: "problem", title: "Not changed in OBS", text: message ?? undefined });
      await live.refresh();
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not changed in OBS", text: musicFailure(err) });
    } finally {
      setBusy(false);
    }
  };
  const exclude = (on: boolean): void =>
    void change(async () => {
      const first = before ? await before(on) : null;
      return first && !first.ok ? first : bridge.request("music.excludeFromVods", { on });
    });
  return { routing, look: vodLook(routing), busy, change, exclude };
}

/** `quietWhenGood`: nothing is said while it works, as the page says so in its own way. */
export function VodRows({ vod, text, quietWhenGood = false }: { vod: Vod; text: string; quietWhenGood?: boolean }): ReactElement {
  const bridge = useBridge();
  const { routing, busy } = vod;
  const look = quietWhenGood && vod.look?.tone === "good" ? null : vod.look;
  return (
    <>
      <SettingRow
        toggles
        title="Exclude music from VODs"
        text={text}
        control={
          routing?.vod ? <Switch on={routing.vod.on} disabled={busy} onChange={vod.exclude} /> : <span className="small muted">When OBS is connected</span>
        }
      />
      {look && (
        <div className={`banner ${look.tone === "neutral" ? "info" : look.tone}`} data-testid="music-vod">
          <Icon name={look.tone === "good" ? "check" : look.tone === "warn" ? "alert" : "info"} />
          <div className="grow">
            <b>{look.title}</b>
            <span>{look.text}</span>
          </div>
          {look.fix && <Button label={look.fix} size="sm" variant="primary" busy={busy} onClick={() => vod.exclude(true)} />}
        </div>
      )}
      {routing?.vod?.others.map(({ uuid, name }) => (
        <SettingRow
          key={uuid}
          data-testid="music-vod-other"
          title={<span>{name}</span>}
          text="Viewers hear it live, but it isn't in your VODs."
          control={
            <Button
              label="Put it in VODs"
              aria-label={`Put ${name} in VODs`}
              size="sm"
              disabled={busy}
              onClick={() => void vod.change(() => bridge.request("music.putInVods", { source: uuid }))}
            />
          }
        />
      ))}
    </>
  );
}
