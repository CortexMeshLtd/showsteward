/**
 * A mod's lines in Activity (decision record 64), in All and in the Mod tab:
 *
 * - D-50: a change from the mod view. The mod's name in the cyan of links, the Core's words, "· mod view" (or "· mod
 *   view, on Twitch as PixelWarden"). Undo where it can be put back (`modView.undo`): "Put back as it was", or the Core's
 *   reason it can't, with "Open the wheel" for a wheel changed again since. Otherwise the line's own button: Open (a
 *   raid suggestion opens the raid box, D-52; a note, the viewer's card; a wheel, the wheel), Turn off (shield mode),
 *   Choose (a clash left for later, D-51). Undone, it goes grey with "· undone".
 * - D-51: the changes one mod prepared while ShowSteward was closed, made at the start: one line, with Hide and Show
 *   for each change and its own Undo. A dropped change and a clash are lines of the same amber look.
 *
 * The words are the Core's (they name the mod in a held line themselves); a mod's words only ever go in as text.
 */
import { memo, useState, type ReactElement } from "react";
import type { ActivityEntry, ActivityWord, RegularWho } from "@showsteward/protocol";
import { Button, Icon, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { useAllowOnTwitch } from "../chat/chat-tools.js";
import { timeOfDay, type TimeStyle } from "../clock.js";
import { chooseClash } from "./clash-question.js";
import { heldWords, modLineLook, openRoute, refusalWords, wordsAfterName } from "./dash-format.js";
import { suggestionAsk, type RaidAsk } from "./raid-suggestions.js";
import { whyNot } from "../shell/why-not.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";
/** Viewers (S-46), where a note is when no card can be opened here. */
const VIEWERS_ROUTE = "#regulars";

function Words({ words }: { words: readonly ActivityWord[] }): ReactElement {
  return <>{words.map((w, i) => (w.bold ? <b key={i}>{w.text}</b> : <span key={i}>{w.text}</span>))}</>;
}

/** Undo for one change: the Core's answer, in a toast. */
function useUndo(entry: ActivityEntry): (undoId: string) => Promise<void> {
  const bridge = useBridge();
  const toaster = useToaster();
  return async (undoId) => {
    try {
      const answer = await bridge.request("modView.undo", { undoId });
      if (answer.ok) return void toaster.show({ kind: "done", title: "Put back as it was" });
      const words = refusalWords(answer.message);
      const wheel = entry.mod?.open === "wheel" ? openRoute("wheel", entry.mod.target) : null;
      toaster.show({
        kind: "info",
        title: words.title,
        ...(words.text ? { text: words.text } : {}),
        ...(wheel ? { action: { label: "Open the wheel", run: () => void bridge.windows.open("studio", wheel).catch(() => undefined) } } : {}),
      });
    } catch (err) {
      toaster.show({ kind: "problem", title: "That wasn't put back", text: whyNot(err, NO_ANSWER) });
    }
  };
}

export interface ModActivityLineProps {
  entry: ActivityEntry;
  /** S-02's Clock and Language: the line is drawn again when either changes. */
  clock: TimeStyle;
  offline: boolean;
  /** D-48's card, as Activity opens it. */
  onCard: (who: RegularWho) => void;
  /** D-52's raid box on a channel. */
  onRaid: (ask: RaidAsk) => void;
}

export const ModActivityLine = memo(function ModActivityLine({ entry, offline, onCard, onRaid }: ModActivityLineProps): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const allow = useAllowOnTwitch();
  const state = useTopic("modView.state");
  const undo = useUndo(entry);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(true);
  const look = modLineLook(entry);
  if (!look) return null;
  const items = entry.mod?.items ?? [];

  const run = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };

  const press = (): void => {
    const button = look.button;
    if (!button) return;
    if (button.kind === "undo") return void run(() => undo(button.undoId));
    switch (button.open) {
      case "raid": {
        const ask = suggestionAsk(state, button.target);
        if (ask) onRaid(ask);
        else toaster.show({ kind: "info", title: "That suggestion has gone", text: "A suggestion goes after 15 minutes, or when the channel goes offline." });
        return;
      }
      case "note":
        if (entry.person) onCard(entry.person);
        else void bridge.windows.open("studio", VIEWERS_ROUTE).catch(() => undefined);
        return;
      case "wheel":
        void bridge.windows.open("studio", openRoute("wheel", button.target) ?? VIEWERS_ROUTE).catch(() => undefined);
        return;
      case "clash":
        if (button.target) chooseClash(button.target);
        return;
      case "shield-off":
        void run(async () => {
          try {
            const result = await bridge.request("shield.set", { on: false });
            if (result.ok) return void toaster.show({ kind: "done", title: result.done });
            const { feature } = result;
            toaster.show({
              kind: "problem",
              title: "Shield mode is still on",
              text: result.reason,
              ...(feature ? { action: { label: "Allow on Twitch", run: () => void allow(feature) } } : {}),
            });
          } catch (err) {
            toaster.show({ kind: "problem", title: "Shield mode is still on", text: whyNot(err, NO_ANSWER) });
          }
        });
        return;
    }
  };

  const label = look.button?.kind === "undo" ? "Undo" : (look.button?.label ?? "");
  const opensStudio = look.button?.kind === "open" && (look.button.open === "wheel" || (look.button.open === "note" && !entry.person));
  const classes = ["ev", look.kind === "held" ? "mvd-held" : "mvd-mod", look.undone ? "mvd-undone" : ""].filter(Boolean).join(" ");

  return (
    <>
      <li className={classes} data-group={entry.group} data-id={entry.id}>
        <time className="num" dateTime={new Date(entry.at).toISOString()}>
          {timeOfDay(entry.at)}
        </time>
        <Icon name={entry.icon} size="sm" />
        <div className="grow">
          {look.who && (
            <>
              <span className="mvd-who">{look.who}</span>{" "}
            </>
          )}
          <Words words={wordsAfterName(entry.words, look.who)} />
          {look.undone ? <span className="small"> · undone</span> : look.how && <span className="small dim"> · {look.how}</span>}
          {entry.detail && <div className="muted small">{entry.detail}</div>}
        </div>
        {items.length > 0 && <Button label={open ? "Hide" : "Show"} variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((o) => !o)} />}
        {look.button && (
          <Button
            label={label}
            asWritten
            variant={look.button.kind === "open" && look.button.open === "clash" ? "default" : "ghost"}
            size="sm"
            busy={busy}
            disabled={offline && !opensStudio}
            onClick={press}
          />
        )}
      </li>
      {items.length > 0 && open && (
        <li className="mvd-held-items">
          <ul>
            {items.map((item, i) => (
              <HeldItem key={item.undoId ?? `${entry.id}-${i}`} entry={entry} item={item} offline={offline} />
            ))}
          </ul>
        </li>
      )}
    </>
  );
});

type HeldChange = NonNullable<NonNullable<ActivityEntry["mod"]>["items"]>[number];

function HeldItem({ entry, item, offline }: { entry: ActivityEntry; item: HeldChange; offline: boolean }): ReactElement {
  const undo = useUndo(entry);
  const [busy, setBusy] = useState(false);
  return (
    <li className={item.undone ? "row mvd-undone" : "row"}>
      <span className="grow">
        <Words words={item.words} /> <span className="dim">· {item.undone ? "undone" : heldWords(item.heldAt)}</span>
      </span>
      {!item.undone && item.undoId !== null && (
        <Button
          label="Undo"
          variant="ghost"
          size="sm"
          busy={busy}
          disabled={offline}
          onClick={() => {
            const id = item.undoId;
            if (id === null) return;
            setBusy(true);
            void undo(id).finally(() => setBusy(false));
          }}
        />
      )}
    </li>
  );
}
