/**
 * Sounds where other pages meet it (decision record 66):
 *   SoundsMovedNote   S-56-moved: the one-time note that commands which only played a sound are sounds now, on
 *                     Sounds (above the tabs) and on Commands (S-12, above the search), until Got it on either.
 *   MakeItASound      S-13: "This command only plays a sound", under What it does, with Make it a sound.
 *   SoundsAlertGroup  S-09: the Sounds row in the alerts list, after Big wins, opening Sounds' settings.
 *   RewardSoundCell   S-14 and S-15: a sound's reward "Plays the sound #bonk", opening the sound.
 */
import { useState, type ReactElement } from "react";
import { SOUND_NAME, SOUNDS_LIMITS, type ActionNode, type CommandPrice, type Reward } from "@showsteward/protocol";
import { Banner, Button, Icon, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { addSound } from "./sounds-draft.js";
import { movedWords, onlySoundStep, soundNameFrom, soundRoute } from "./sounds-format.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";

/** S-56-moved, until Got it is pressed here or on the other page. */
export function SoundsMovedNote({ place }: { place: "sounds" | "commands" }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const state = useTopic("sounds.state");
  const [busy, setBusy] = useState(false);
  const moved = state?.moved;
  if (!moved || moved.moved.length === 0) return null;
  const words = movedWords(moved);
  const gotIt = async (): Promise<void> => {
    setBusy(true);
    try {
      const result = await bridge.request("sounds.dismissMoved", {});
      if (!result.ok) toaster.show({ kind: "problem", title: "The note stays", text: result.reason });
    } catch {
      toaster.show({ kind: "problem", title: "The note stays", text: NO_ANSWER });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card sn-moved" aria-labelledby={`sn-moved-${place}`} data-testid="sounds-moved">
      <div className="row top">
        <Icon name="volume" size="lg" className="sn-moved-icon" />
        <div className="grow">
          <b id={`sn-moved-${place}`}>{words.title}</b>
          <div className="small muted sn-moved-text">{words.text}</div>
        </div>
      </div>
      <div className="panel sn-moved-list">
        {moved.moved.map((m) => (
          <div key={`${m.word}-${m.name}`} className="sn-cmd">
            <span className="mono">{`!${m.word}`}</span>
            <Icon name="right" size="sm" className="dim" />
            <span className="mono">{`#${m.name}`}</span>
            <span className={m.warn ? "sn-cmd-note warn" : "sn-cmd-note"}>{m.note}</span>
          </div>
        ))}
      </div>
      <div className="row">
        {place === "commands" && (
          <a className="btn sm" href="#sounds">
            See them in Sounds
          </a>
        )}
        <span className="spacer" />
        <Button label="Got it" size="sm" variant="primary" busy={busy} onClick={() => void gotIt()} />
      </div>
    </section>
  );
}

const CLOSED_KEY = "showsteward.sounds.make-it-a-sound-closed";

function closedHints(): string[] {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(CLOSED_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/**
 * S-13 "This command only plays a sound": shown while the command's only step is Play a sound. Make it a sound opens
 * S-57 filled in from the command, and the command is deleted once the sound is saved. It can be closed for that
 * command (remembered in this window's own storage).
 */
export function MakeItASound({
  id,
  name,
  steps,
  enabled,
  cooldownSeconds,
  price,
  plain,
}: {
  /** The command's rule id; null while it is new and not saved yet. */
  id: string | null;
  name: string;
  steps: readonly ActionNode[];
  enabled: boolean;
  cooldownSeconds: number;
  price: CommandPrice | null | undefined;
  /** Nothing else starts or stops it (no other trigger or check), so a sound can do all it does. */
  plain: boolean;
}): ReactElement | null {
  const [closed, setClosed] = useState(() => (id ? closedHints().includes(id) : false));
  const step = onlySoundStep(steps);
  if (!id || !step || !plain || closed) return null;
  const soundName = soundNameFrom(name) || "sound";
  const word = name.toLowerCase();
  return (
    <Banner
      tone="info"
      icon="volume"
      className="sn-make"
      title="This command only plays a sound"
      text={`As a sound, viewers play it with #${soundName}, it waits its turn with your alerts, and it shows in the list #sounds links to.`}
      asWritten
      actions={
        <>
          <Button
            label="Make it a sound"
            size="sm"
            onClick={() =>
              addSound({
                asset: step.asset,
                ...(id ? { fromCommand: id } : {}),
                start: {
                  ...(SOUND_NAME.test(soundName) ? { name: soundName } : {}),
                  on: enabled,
                  waitSeconds: Math.min(SOUNDS_LIMITS.waitSeconds, Math.max(0, Math.round(cooldownSeconds))),
                  volumePercent: step.volumePercent,
                  ...(price ? { price: { on: price.on, amount: price.amount, currency: price.currency } } : {}),
                  ...(/^[a-z0-9_]{1,50}$/.test(word) ? { origin: { kind: "command" as const, word } } : {}),
                },
              })
            }
          />
          <Button
            label="Close"
            icon="x"
            iconOnly
            size="sm"
            variant="ghost"
            title="Keep it as a command"
            onClick={() => {
              setClosed(true);
              if (!id) return;
              try {
                globalThis.localStorage?.setItem(CLOSED_KEY, JSON.stringify([...new Set([...closedHints(), id])].slice(-500)));
              } catch {
                // Not remembered: it shows again next time.
              }
            }}
          />
        </>
      }
    />
  );
}

/**
 * S-09: Sounds' row in the alerts list, after Big wins and before Catch-up. It has no switch of its own: Sounds' own
 * switch is the one, in Sounds.
 */
export function SoundsAlertGroup({ open }: { open: (route: string) => void }): ReactElement {
  const state = useTopic("sounds.state");
  const count = state?.sounds.length ?? null;
  return (
    <tbody className="alerts-group sn-alerts-group" data-testid="alerts-sounds-row">
      <tr className="alerts-group-head">
        <th scope="colgroup" colSpan={6} id="alerts-group-sounds">
          Sounds
        </th>
      </tr>
      <tr className={state && !state.settings.on ? "off" : undefined}>
        <td />
        <td>
          <b>
            <Icon name="volume" size="sm" /> Sound played
          </b>
          <div className="small muted alerts-summary">A viewer plays a sound. Set in Sounds.</div>
          {state && !state.settings.on && <div className="small alerts-game-off">Sounds are off</div>}
        </td>
        {/* One cell to the end, so the button never widens the alerts' narrow Test and Edit column. */}
        <td colSpan={4}>
          <div className="row sn-alerts-end">
            <span className="small sn-alerts-count">{count === null ? "" : count === 1 ? "1 sound" : `${count} sounds`}</span>
            <span className="spacer" />
            <Button label="Open Sounds" size="sm" onClick={() => open("#sounds/settings")} />
          </div>
        </td>
      </tr>
    </tbody>
  );
}

/** S-14's What plays, and S-15's What happens, for a sound's reward: "Plays the sound #bonk". */
export function RewardSoundCell({ sound }: { sound: NonNullable<Reward["happens"]["sound"]> }): ReactElement {
  return (
    <span className="sn-reward-cell">
      <Icon name="volume" size="sm" /> Plays the sound{" "}
      <a className="mono" href={soundRoute(sound.id)}>
        {`#${sound.name}`}
      </a>
    </span>
  );
}
