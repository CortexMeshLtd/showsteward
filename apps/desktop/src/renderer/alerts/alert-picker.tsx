/**
 * S-10's animation picker ("Choose an animation", docs/v2/mockups/studio.html #anim-picker), also
 * opened by S-11's Change and by S-13's Change (a command's animation: "The animation picker opens
 * here, as in the alert editor"). Tabs are the Core's animation groups; for an alert, Themed alert
 * sets shows each set's animation for that alert, and for a command every set's animations. Sets
 * that ship no animations yet keep their card, dimmed, and say so; groups with nothing in them yet
 * say so.
 */
import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { AlertsCatalogue, AnyAlertKey } from "@showsteward/protocol";
import { ArtThumb, Button, Dialog, EmptyState, Segmented, type IconName } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { LATER } from "../commands/commands-format.js";
import { Later } from "../commands/commands-ui.js";
import { artTone, secondsWords, SET_WORDS, type AnimationOption } from "./alerts-format.js";

export interface AnimationPickerProps {
  catalogue: AlertsCatalogue;
  /** The alert it is for; null for a command (every animation is offered). */
  type: AnyAlertKey | null;
  /** The animation in use now ("" for none). */
  current: string;
  onPick: (id: string) => void;
  onClose: () => void;
}

interface Card {
  key: string;
  name: string;
  words: string;
  option: AnimationOption | null;
  set: string | null;
}

/** What the Themed alert sets tab shows: each set's animation for this alert (or its place, dimmed), then the sets' others for it. */
function setCards(catalogue: AlertsCatalogue, type: AnyAlertKey | null, label: string, inGroup: readonly AnimationOption[]): Card[] {
  if (type === null) {
    // A command: every set's animations, then each set that ships none yet, dimmed.
    const cards: Card[] = inGroup.map((a) => ({ key: a.id, name: a.name, words: secondsWords(a.durationMs), option: a, set: a.set }));
    for (const set of catalogue.sets)
      if (!set.available) cards.push({ key: `set-${set.id}`, name: set.name, words: SET_WORDS[set.id] ?? "", option: null, set: set.id });
    return cards;
  }
  const mine = inGroup.filter((a) => a.forAlert === type || a.forAlert === null);
  const cards: Card[] = [];
  const used = new Set<string>();
  for (const set of catalogue.sets) {
    const option = mine.find((a) => a.set === set.id && a.forAlert === type);
    if (option) {
      cards.push({ key: option.id, name: option.name, words: secondsWords(option.durationMs), option, set: set.id });
      used.add(option.id);
    } else if (!set.available) {
      cards.push({ key: `set-${set.id}`, name: `${set.name} · ${label}`, words: SET_WORDS[set.id] ?? "", option: null, set: set.id });
    }
  }
  for (const option of mine)
    if (!used.has(option.id)) cards.push({ key: option.id, name: option.name, words: secondsWords(option.durationMs), option, set: option.set });
  return cards;
}

export function AnimationPicker({ catalogue: given, type, current, onPick, onClose }: AnimationPickerProps): ReactElement {
  const bridge = useBridge();
  // Read again on opening, so "Mine" lists animations made in Animation Studio since the screen loaded.
  const [fresh, setFresh] = useState<AlertsCatalogue | null>(null);
  useEffect(() => {
    let live = true;
    bridge.request("alerts.catalogue", {}).then(
      (c) => live && setFresh(c),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge]);
  const catalogue = fresh ?? given;
  const titleId = `alerts-picker-${useId()}`;
  const dialog = useRef<HTMLDialogElement>(null);
  const info = type === null ? undefined : catalogue.types.find((t) => t.key === type);
  /** A card's art: the alert's icon, or for a command each animation's own alert's icon. */
  const iconOf = (option: AnimationOption | null): IconName => {
    if (option?.forAlert === null) return "sparkle";
    if (info) return info.icon;
    return catalogue.types.find((t) => t.key === option?.forAlert)?.icon ?? "sparkle";
  };
  const groups = catalogue.groups;
  // A command with no animation yet opens on the first group that has some.
  const start = Math.max(
    0,
    groups.findIndex((g) => g.animations.some((a) => a.id === current)),
    current ? -1 : groups.findIndex((g) => g.animations.length > 0),
  );
  const [tab, setTab] = useState(start);
  const [chosen, setChosen] = useState(current);
  const group = groups[tab];

  let body: ReactNode = null;
  if (group) {
    const cards: Card[] =
      group.id === "alert-sets"
        ? setCards(catalogue, type, info?.label ?? "", group.animations)
        : group.animations.map((a) => ({ key: a.id, name: a.name, words: secondsWords(a.durationMs), option: a, set: a.set }));
    if (cards.length === 0) {
      body =
        group.id === "mine" ? (
          <EmptyState
            icon="film"
            title="Nothing of your own yet"
            text="Animations you make or import appear here."
            action={<Button label="Open Animation Studio" size="sm" onClick={() => void bridge.windows.open("studio", "#animations")} />}
          />
        ) : (
          <EmptyState icon="film" title={`No ${group.label.toLowerCase()} yet`} text={`${group.label} ${LATER}.`} />
        );
    } else {
      body = (
        <div className="grid g3 alerts-picks">
          {cards.map((card) => {
            const fallback = type ?? card.option?.forAlert ?? "follow";
            const art = (
              <ArtThumb icon={iconOf(card.option)} tone={artTone(card.option ?? { set: card.set, forAlert: type }, fallback)} width="wide" iconSize="lg" />
            );
            if (!card.option) {
              return (
                <Later asWritten key={card.key} what={`The ${card.name.split(" · ")[0] ?? ""} set`}>
                  <button className="card pick alerts-pick" type="button" aria-pressed="false">
                    {art}
                    <b className="small">{card.name}</b> <span className="small dim">{card.words}</span>
                  </button>
                </Later>
              );
            }
            const id = card.option.id;
            return (
              <button
                key={card.key}
                className={chosen === id ? "card pick alerts-pick on" : "card pick alerts-pick"}
                type="button"
                aria-pressed={chosen === id}
                onClick={() => setChosen(id)}
                onDoubleClick={() => dialog.current?.close(id)}
              >
                {art}
                <b className="small">{card.name}</b> <span className="small dim">{id === current ? "In use" : card.words}</span>
                {card.set === "clean" && <span className="small dim alerts-see-through">See-through: the game shows behind it</span>}
              </button>
            );
          })}
        </div>
      );
    }
  }

  return (
    <Dialog
      ref={dialog}
      className="dialog wide alerts-picker"
      labelledBy={titleId}
      onClose={(value) => {
        if (value && value !== current) onPick(value);
        onClose();
      }}
    >
      <div className="row">
        <h2 className="grow" id={titleId}>
          Choose an animation
        </h2>
        <Button label="Close" icon="x" iconOnly variant="ghost" size="sm" onClick={() => dialog.current?.close("")} />
      </div>
      <div className="row">
        <Segmented label="Animation groups" value={tab} onChange={setTab} options={groups.map((g) => ({ label: g.label }))} />
      </div>
      {body}
      <div className="row end">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("")} />
        <Button label="Use this one" variant="primary" disabled={!chosen} onClick={() => dialog.current?.close(chosen)} />
      </div>
    </Dialog>
  );
}
