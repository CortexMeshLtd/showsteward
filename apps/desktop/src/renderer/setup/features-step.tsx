/** What would you like on your stream? (mock-up W-29, decision 85): the Studio's menu starts with what is picked here. */
import { useId, useState, type ReactElement } from "react";
import { FEATURE_GROUPS } from "@showsteward/protocol";
import { Button, Icon, useBusy, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { errorWords } from "../connections/twitch-shared.js";
import { cardsChanged, cardsShown, GROUP_LOOK } from "../studio/features-format.js";
import { SetupFrame } from "./setup-frame.js";

export function FeaturesStep({
  connection,
  onBack,
  onContinue,
}: {
  connection: ConnectionState | null;
  onBack: () => void;
  onContinue: () => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const textId = useId();
  const state = useTopic("features.state");
  // The cards pressed here; the rest say what the menu has now.
  const [pressed, setPressed] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [busy, run] = useBusy();
  const now = state && cardsShown(state.shown);
  const ready = connection === "connected" && now !== null;

  const carryOn = async (): Promise<void> => {
    const change = cardsChanged(now!, pressed);
    try {
      if (change.show.length + change.hide.length > 0) await bridge.request("features.set", change);
    } catch (err) {
      toaster.show({ kind: "problem", title: "Your choices were not saved", text: errorWords(err) });
      return;
    }
    onContinue();
  };

  return (
    <SetupFrame
      step={null}
      heading="What would you like on your stream?"
      lead="Alerts, chat commands and your overlay are always there. Pick anything else you fancy. You can change this whenever you like."
      onBack={onBack}
      primary={<Button label="Continue" variant="primary" disabled={!ready} busy={busy} onClick={() => void run(carryOn)} />}
    >
      <div className="setup-likes" role="group" aria-label="What you would like">
        {FEATURE_GROUPS.map(({ id, name, line }) => (
          <label key={id} className="card pick" data-choice={id}>
            <input
              type="checkbox"
              className="sr-only"
              checked={pressed.get(id) ?? now?.has(id) ?? false}
              disabled={!ready}
              aria-label={name}
              aria-describedby={`${textId}-${id}`}
              onChange={(event) => setPressed(new Map(pressed).set(id, event.currentTarget.checked))}
            />
            <Icon name={GROUP_LOOK[id]!} />
            <span className="grow">
              <b>{name}</b>
              <span className="muted small" id={`${textId}-${id}`}>
                {line}
              </span>
            </span>
            <span className="setup-like-tick" aria-hidden="true">
              <Icon name="check" size="sm" />
            </span>
          </label>
        ))}
      </div>
      <p className="small dim">Not sure? Leave it as it is.</p>
    </SetupFrame>
  );
}
