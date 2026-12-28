/**
 * S-O78 "Start from something else": the HTML of another theme of theirs, the built-in one, one with almost nothing in it, or
 * a file. It takes the place of what is in the editor, and is one step to undo.
 */
import { useId, useRef, useState, type ReactElement } from "react";
import { lookPlaceType, type LookContent, type LookHome, type LookSource, type LookSummary, type PlayerTheme } from "@showsteward/protocol";
import { Button, Dialog, Icon } from "@showsteward/ui";
import { ALERT_WIDGET, CHEER } from "../alert-looks/alert-stage.js";
import { STILL } from "../alert-looks/alert-view.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { LookStage } from "./look-preview.js";
import { LOOK_KIND_WORDS } from "./look-routes.js";
import type { PreviewedWidget } from "./theme-html-tab.js";
import { ThemeGames, useGameShown } from "./theme-games.js";
import { startCards } from "./theme-start-format.js";

export function StartFromDialog({
  home,
  widget,
  theme,
  themeName,
  one,
  looks,
  onClose,
  onStart,
  onFile,
}: {
  home: LookHome;
  /** What the pictures show; null for an alert. */
  widget: PreviewedWidget | null;
  theme: PlayerTheme;
  themeName: string;
  /** "Nether fund", for one of them; null for the kind. */
  one: string | null;
  looks: readonly LookSummary[];
  onClose: () => void;
  onStart: (content: LookContent, from: LookSource, title: string) => void;
  onFile: () => void;
}): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [games, setGames] = useGameShown(theme.look);
  const all = startCards(home, looks);
  const cards = all.filter((c) => c.game === undefined || c.game === games);
  const [chosen, setChosen] = useState(cards[0]!.key);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const card = cards.find((c) => c.key === chosen) ?? cards[0]!;
  const type = lookPlaceType(home.place);
  const what = one ?? LOOK_KIND_WORDS[type][type === "alert" ? "many" : "each"];

  const use = async (): Promise<void> => {
    if (busy) return;
    if (card.start.kind === "file") {
      dialog.current?.close("file");
      return onFile();
    }
    setBusy(true);
    setFailed(null);
    try {
      const result = await bridge.request("widgetLooks.source", { ...home, from: card.start });
      if (result.ok) {
        dialog.current?.close("used");
        return onStart(result.content, card.start, card.title);
      }
      setFailed(result.reason);
    } catch (err) {
      setFailed(failureText(err, "change"));
    }
    setBusy(false);
  };

  return (
    <Dialog ref={dialog} className="dialog te-start" size="wide" labelledBy={`${ids}-title`} describedBy={`${ids}-note`} onClose={onClose}>
      <h2 id={`${ids}-title`}>
        Start {one === null && "the "}
        {what} from…
      </h2>
      {all.some((c) => c.game) && (
        <ThemeGames
          value={games}
          onChange={(game) => {
            setGames(game);
            // The one that was picked is no longer on show.
            if (card.game) setChosen(all.find((c) => c.game === game)!.key);
          }}
        />
      )}
      <div className="te-starts" role="radiogroup" aria-labelledby={`${ids}-title`}>
        {cards.map((c) => (
          <label key={c.key} className={`card pick te-start-card${c.key === card.key ? " on" : ""}`}>
            <input
              type="radio"
              className="sr-only"
              name={`${ids}-from`}
              checked={c.key === card.key}
              onChange={() => setChosen(c.key)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                event.preventDefault();
                void use();
              }}
            />
            {c.look &&
              (widget ? (
                <LookStage layout={widget.layout} widget={widget} look={c.look} theme={theme} label={c.title} small className="te-start-stage" />
              ) : (
                <LookStage
                  widget={ALERT_WIDGET}
                  look={c.look}
                  alert={{ ...STILL, ...CHEER, ...(c.animation ? { animation: c.animation } : {}) }}
                  theme={theme}
                  label={c.title}
                  small
                  className="te-start-stage"
                />
              ))}
            <span className="row">
              {c.icon && <Icon name={c.icon} />}
              <b translate="no">{c.title}</b>
            </span>
            <span className="small muted">{c.text}</span>
          </label>
        ))}
      </div>
      <p className="small muted" id={`${ids}-note`}>
        This replaces{" "}
        {one === null ? (
          <>
            <span translate="no">{themeName}</span>'s {what}
          </>
        ) : (
          <>
            the HTML of <span translate="no">{one}</span> in <span translate="no">{themeName}</span>
          </>
        )}
        . Undo brings it back.
      </p>
      {failed && (
        <p className="error" role="alert">
          {failed}
        </p>
      )}
      <div className="row end">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("cancel")} />
        <Button label="Use this one" variant="primary" busy={busy} onClick={() => void use()} />
      </div>
    </Dialog>
  );
}
