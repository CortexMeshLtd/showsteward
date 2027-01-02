/** S-64's Scenes: which sound is heard in which OBS scene. The scene on air is marked, and many scenes scroll sideways past the names. */
import type { ReactElement } from "react";
import type { MixerState } from "@showsteward/protocol";
import type { Mixer } from "./use-mixer.js";

export function MixerScenes({ mixer, state, disabled }: { mixer: Mixer; state: MixerState; disabled: boolean }): ReactElement {
  if (state.scenes.length === 0) return <p className="muted mx-empty">{state.obs ? "Reading your scenes…" : "Your scenes show here once OBS is connected."}</p>;
  return (
    <>
      <div className="mx-card mx-scroll" tabIndex={0} role="region" aria-label="Sounds in each scene">
        <table className="mx-scenes">
          <thead>
            <tr>
              <th scope="col">Heard in</th>
              {state.scenes.map((s) => (
                <th key={s.uuid} scope="col" className={s.uuid === state.onAir ? "mx-on-air" : undefined}>
                  {s.name}
                  {s.uuid === state.onAir && " · on air"}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {state.channels.map((c) => (
              <tr key={c.id}>
                <th scope="row">{c.name}</th>
                {state.scenes.map((s) => (
                  <td key={s.uuid}>
                    <input
                      type="checkbox"
                      className="box"
                      aria-label={`${c.name} in ${s.name}`}
                      checked={!c.silentIn.includes(s.uuid)}
                      disabled={disabled}
                      onChange={(event) => mixer.setScene(c.id, s.uuid, event.currentTarget.checked)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted mx-under">
        Sounds fade in and out when the scene changes. A new scene in OBS starts with all of them. Music starts out in the scenes it is in on the OBS page.
      </p>
    </>
  );
}
