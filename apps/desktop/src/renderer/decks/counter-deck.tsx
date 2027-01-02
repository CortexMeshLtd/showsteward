/**
 * S-28's deck buttons for one counter: how many the web deck has and on which page, as the mock-up
 * words it ("1 deck button: "Deaths" on your Main page"), and "Add a deck button", which puts an Add
 * button on the phone deck's first page of buttons with room. Decision 62 (UX-125): it stays on the counter;
 * the card shows the new button, and the toast and the card offer "Edit deck layout" (S-22).
 */
import { useState, type ReactElement } from "react";
import { Button, Icon, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { addCounterButton, counterButtons, counterButtonsText } from "./decks-format.js";

export function CounterDeckButtons({
  counterId,
  name,
  count,
  step,
  disabled,
}: {
  counterId: string | null;
  name: string;
  count: string;
  step: string;
  disabled: boolean;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const deck = useTopic("deck.state");
  const [busy, setBusy] = useState(false);
  const found = counterId ? counterButtons(deck, counterId) : [];

  const editLayout = (): void => {
    window.location.hash = "#decks/layout";
  };

  const add = async (): Promise<void> => {
    if (!counterId || !deck) return;
    const next = addCounterButton(deck, counterId, name);
    if (!next) {
      toaster.show({
        kind: "warning",
        title: "No room for a deck button",
        text: "Your phone deck has no page of buttons with a free place. Make room in the deck layout.",
        action: { label: "Edit deck layout", run: editLayout },
      });
      return;
    }
    setBusy(true);
    try {
      await bridge.request("deck.set", { form: "phone", layout: next.layout });
      toaster.show({
        kind: "done",
        title: `Added to your ${next.page} page`,
        text: "Paired phones show it straight away.",
        action: { label: "Edit deck layout", run: editLayout },
      });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Could not add the deck button", text: failureText(err, "change") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="row top ctr-deck" data-deck-buttons={found.length}>
      <div className="ctr-key" aria-hidden="true">
        <Icon name="plus" />
        <span>
          {found[0]?.label ?? name} {count}
        </span>
      </div>
      <div className="col grow ctr-deck-text">
        <b>{counterButtonsText(found)}</b>
        <span className="small muted">A press adds {step} and the button shows the new count. Deck buttons can also take away, set or reset.</span>
        <div className="row">
          <Button label="Add a deck button" icon="plus" size="sm" disabled={disabled || !deck || busy} onClick={() => void add()} />
          {found.length > 0 && (
            <a className="btn ghost sm" href="#decks/layout">
              Edit deck layout
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
