/**
 * S-48 "A scene for ad breaks" (decision record 58): what the Ad breaks row on Warnings opens (decision 99). Whether OBS
 * switches to a scene while ads play and back when they end, which scene, from which scenes only, and how long before an
 * ad the dashboard says so. With no scene under "Only when you are on", it switches from any scene but the waiting and
 * ending ones, so the line above it holds from the start (WARN4-6). Saved with the warnings' settings, as each change is made.
 */
import type { ReactElement } from "react";
import { WARNING_LIMITS, type AdTellBefore, type WarningsSettings } from "@showsteward/protocol";
import { Icon, SettingRow, Switch } from "@showsteward/ui";
import { MenuButton } from "../commands/commands-ui.js";
import { TELL_BEFORE_CHOICES } from "./warnings-format.js";

export function AdBreakRows({
  ads,
  scenes,
  offline,
  change,
}: {
  ads: WarningsSettings["ads"];
  /** OBS's scenes; null while OBS isn't connected. */
  scenes: readonly string[] | null;
  offline: boolean;
  change: (change: (settings: WarningsSettings) => WarningsSettings) => Promise<string | null>;
}): ReactElement {
  const set = (patch: Partial<typeof ads>): void => void change((s) => ({ ...s, ads: { ...s.ads, ...patch } }));
  const choices = [...(scenes ?? [])];
  if (ads.scene !== null && !choices.includes(ads.scene)) choices.push(ads.scene);
  const left = (scenes ?? []).filter((s) => !ads.onlyFrom.includes(s));
  const from = (scene: string, add: boolean): void =>
    void change((s) => ({
      ...s,
      ads: { ...s.ads, onlyFrom: add ? [...s.ads.onlyFrom.filter((n) => n !== scene), scene] : s.ads.onlyFrom.filter((n) => n !== scene) },
    }));

  return (
    <>
      <SettingRow
        title="Switch scene while ads play"
        text="And back to the scene you were on when they end"
        control={<Switch label="Switch scene while ads play" on={ads.switchScene} disabled={offline} onChange={(switchScene) => set({ switchScene })} />}
      />
      <SettingRow
        title="The scene"
        text={ads.scene !== null && scenes !== null && !scenes.includes(ads.scene) ? <>{`There is no "${ads.scene}" in OBS now.`}</> : undefined}
        control={
          <select
            className="select wn-ad-scene"
            id="ad-scene"
            aria-label="The scene for ads"
            value={ads.scene ?? ""}
            disabled={offline}
            onChange={(e) => set({ scene: e.currentTarget.value || null })}
          >
            <option value="">{scenes === null ? "OBS isn't connected" : "Choose a scene"}</option>
            {choices.map((scene) => (
              <option key={scene} value={scene}>
                {scene}
              </option>
            ))}
          </select>
        }
      />
      <SettingRow
        title="Only when you are on"
        text="So your Starting and Ending scenes are left alone"
        control={
          <span className="row wrap wn-chips wn-from" role="group" aria-label="Only when you are on">
            {ads.onlyFrom.length === 0 && <span className="small muted">Any but waiting and ending scenes</span>}
            {ads.onlyFrom.map((scene) => (
              <span className="chip" key={scene}>
                {scene}
                <button className="cmd-chip-x hit" type="button" aria-label={`Take off ${scene}`} disabled={offline} onClick={() => from(scene, false)}>
                  <Icon name="x" size="sm" />
                </button>
              </span>
            ))}
            {ads.onlyFrom.length < WARNING_LIMITS.scenes && (
              <MenuButton
                label="Add a scene to switch from"
                trigger={
                  <button className="btn ghost sm" type="button" disabled={offline} aria-label="Add a scene to switch from">
                    <Icon name="plus" size="sm" />
                    <span>Add</span>
                  </button>
                }
                items={() =>
                  scenes === null
                    ? [{ label: "OBS isn't connected", later: "Connect OBS to choose its scenes" }]
                    : left.length === 0
                      ? [{ label: "Every scene is in already", later: "There is no other scene in OBS" }]
                      : left.map((scene) => ({ label: scene, onSelect: () => from(scene, true) }))
                }
              />
            )}
          </span>
        }
      />
      <SettingRow
        title="Tell you before"
        text="A line on the dashboard, with Snooze"
        control={
          <select
            className="select wn-tell"
            aria-label="Tell you before"
            value={ads.tellBefore}
            disabled={offline}
            onChange={(e) => set({ tellBefore: Number(e.currentTarget.value) as AdTellBefore })}
          >
            {TELL_BEFORE_CHOICES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        }
      />
    </>
  );
}
