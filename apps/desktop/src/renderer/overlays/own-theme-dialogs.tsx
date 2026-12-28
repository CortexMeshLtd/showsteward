/**
 * The dialogs around themes of the streamer's own (decision 37): S-O08 New theme and S-O11 Delete a
 * theme. Each is mounted while it is open; the Overlay themes page (themes-view.tsx) opens them, and
 * those for sharing a theme: theme-export-dialogs.tsx, theme-import-dialog.tsx and theme-page-dialogs.tsx.
 */
import { useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import {
  type LookType,
  looksOfTheme,
  NEW_LOOK_WIDGETS,
  overlayTheme,
  overlayThemeTweak,
  scratchThemeParts,
  type OverlayThemeId,
  type OverlayThemeSettings,
  type OwnTheme,
} from "@showsteward/protocol";
import { autofocus, Banner, Button, Dialog, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { LookPicture } from "../widget-looks/look-picture.js";
import { laidLooks, type ThemeLooksShown } from "../widget-looks/look-rows.js";
import { ThemeGames, themesShown, useGameShown } from "./theme-games.js";
import { SampleAlert, SampleChat, SampleNowPlaying, SAMPLE_LINES, ThemeStage, type ThemeLook } from "./overlay-preview.js";
import { deleteFreeBody, deleteInUseBody, draftLook, nameProblem, startName, startOf, switchChoices, type StartChoice } from "./own-themes-format.js";

/** The look a theme of their own draws in on a small stage. */
export const ownLook = (theme: Pick<OwnTheme, "look" | "alertSet" | "parts" | "knobs" | "picture" | "font">): ThemeLook => ({
  theme: { look: theme.look, accent: null, font: "theme", own: draftLook(theme) },
  alertSet: theme.alertSet,
});

/** The look a built-in theme draws in, with the accent and font set on its card. */
export const builtInLook = (settings: OverlayThemeSettings | null, id: OverlayThemeId): ThemeLook => ({
  theme: { look: id, ...(settings ? overlayThemeTweak(settings, id) : { accent: null, font: "theme" }) },
});

/** "Start from scratch" (S-O08), and S-O47's "Plain". */
export const SCRATCH_LOOK: ThemeLook = {
  theme: { look: "marquee", accent: null, font: "theme", own: { parts: scratchThemeParts(), picture: null, font: null } },
  // As the Core makes one (own-themes.ts startFrom).
  alertSet: "clean",
};

/** Where two widgets go that the alert, the chat lines and now playing leave room for: at the right, then at the left. */
const freePlace = (type: LookType, i: number): readonly [x: number, y: number] => [i === 0 ? Math.max(0, 1872 - NEW_LOOK_WIDGETS[type].width) : 48, 500];

/** The S-O01 card's stage: an alert, two chat lines and now playing. `looks`: with the HTML the theme has for its widgets (S-O52, S-O76). */
export function ThemeCardStage({ look, label, looks }: { look: ThemeLook; label: string; looks?: ThemeLooksShown | undefined }): ReactElement {
  const laid = laidLooks(looks);
  return (
    <ThemeStage look={look} label={label}>
      {looks?.frames.alert ? (
        <div className="lks-lay" aria-hidden="true">
          <LookPicture type="alert" frame={looks.frames.alert} widget={null} theme={looks.theme} label="alert" small whole={[0, 0]} />
        </div>
      ) : (
        <SampleAlert />
      )}
      <SampleChat lines={[SAMPLE_LINES[1]!, SAMPLE_LINES[4]!]} props={{ showBadges: false }} />
      <SampleNowPlaying />
      {laid.map(({ type, frame }, i) => (
        <div key={type} className="lks-lay" aria-hidden="true">
          <LookPicture type={type} frame={frame} widget={null} theme={looks!.theme} label={type} small whole={freePlace(type, i)} />
        </div>
      ))}
    </ThemeStage>
  );
}

// ---------------------------------------------------------------- S-O08 New theme

interface StartCard {
  key: string;
  choice: StartChoice;
  title: string;
  line: string;
}

export function NewThemeDialog({
  own,
  settings,
  onClose,
  onCreated,
}: {
  own: readonly OwnTheme[];
  settings: OverlayThemeSettings | null;
  onClose: () => void;
  onCreated: (theme: OwnTheme) => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState<StartChoice>({ kind: "scratch" });
  const [ownId, setOwnId] = useState<string | null>(own[0]?.id ?? null);
  const ownName = own.find((t) => t.id === ownId)?.name ?? null;
  const [name, setName] = useState(() => startName({ kind: "scratch" }, ownName));
  const [named, setNamed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const problem = nameProblem(name, own);
  const [games, setGames] = useGameShown(settings?.theme);

  const cards: StartCard[] = [
    { key: "scratch", choice: { kind: "scratch" }, title: "Start from scratch", line: "Plain dark cards, white text, the System font" },
    ...themesShown(games).map((id) => ({
      key: id,
      choice: { kind: "built-in" as const, id },
      title: `A copy of ${overlayTheme(id).name}`,
      line: "With your accent and font changes",
    })),
    ...(own.length > 0 ? [{ key: "own", choice: { kind: "own" } as StartChoice, title: "A copy of one of yours", line: "" }] : []),
  ];
  const keyOf = (c: StartChoice): string => (c.kind === "built-in" ? c.id : c.kind);
  const chosen = cards.findIndex((c) => c.key === keyOf(choice));

  const pick = (next: StartChoice, nextOwn = ownId): void => {
    setChoice(next);
    if (!named) setName(startName(next, own.find((t) => t.id === nextOwn)?.name ?? null));
  };

  const create = async (): Promise<void> => {
    const from = startOf(choice, ownId);
    if (problem || !from || busy) return;
    setBusy(true);
    setFailed(null);
    try {
      const theme = await bridge.request("overlayThemes.create", { name: name.trim(), from });
      toaster.show({ kind: "done", title: `${theme.name} created` });
      onCreated(theme);
      dialog.current?.close("created");
    } catch (err) {
      setFailed(failureText(err, "save"));
      setBusy(false);
    }
  };

  const cardKeys = (event: KeyboardEvent<HTMLDivElement>, index: number): void => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (step !== 0) {
      event.preventDefault();
      const next = (index + step + cards.length) % cards.length;
      const el = event.currentTarget.parentElement?.children[next] as HTMLElement | undefined;
      el?.focus();
      return;
    }
    if ((event.key === " " || event.key === "Enter") && event.target === event.currentTarget) {
      event.preventDefault();
      if (event.key === " ") pick(cards[index]!.choice);
      else void create();
    }
  };

  const lookOf = (card: StartCard): ThemeLook => {
    if (card.choice.kind === "scratch") return SCRATCH_LOOK;
    if (card.choice.kind === "built-in") return builtInLook(settings, card.choice.id);
    const theme = own.find((t) => t.id === ownId) ?? own[0];
    return theme ? ownLook(theme) : SCRATCH_LOOK;
  };

  return (
    <Dialog ref={dialog} className="dialog wide ot-new" labelledBy={`${ids}-title`} describedBy={`${ids}-body`} onClose={onClose}>
      <h2 id={`${ids}-title`}>New theme</h2>
      <p id={`${ids}-body`}>Pick where to start. You change your own copy; the built-in themes stay as they are.</p>
      <div className="field">
        <label htmlFor={`${ids}-name`}>Name</label>
        <input
          id={`${ids}-name`}
          className="input ot-name"
          value={name}
          ref={autofocus}
          maxLength={60}
          aria-invalid={problem !== null && name.trim() !== ""}
          aria-describedby={problem ? `${ids}-problem` : undefined}
          onChange={(e) => {
            setName(e.currentTarget.value);
            setNamed(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void create();
            }
          }}
        />
        {problem && name.trim() !== "" && (
          <span className="error" id={`${ids}-problem`}>
            {problem}
          </span>
        )}
      </div>
      <div className="field">
        <span className="label" id={`${ids}-from`}>
          Start from
        </span>
        <ThemeGames
          value={games}
          onChange={(game) => {
            setGames(game);
            // The one that was picked is no longer on show.
            if (choice.kind === "built-in") pick({ kind: "built-in", id: themesShown(game)[0]! });
          }}
        />
        <div className="grid g3 ot-start-grid" role="radiogroup" aria-labelledby={`${ids}-from`}>
          {cards.map((card, i) => (
            <div
              key={card.key}
              className={`card pick ot-start${i === chosen ? " on" : ""}`}
              role="radio"
              aria-checked={i === chosen}
              tabIndex={i === (chosen < 0 ? 0 : chosen) ? 0 : -1}
              onClick={() => pick(card.choice)}
              onKeyDown={(e) => cardKeys(e, i)}
            >
              <ThemeStage look={lookOf(card)} label={card.title}>
                <SampleAlert />
              </ThemeStage>
              <b>{card.title}</b>
              {card.choice.kind === "own" ? (
                <select
                  className="select ot-own-pick"
                  aria-label="Which of your themes"
                  title={ownName ?? undefined}
                  value={ownId ?? ""}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const id = e.currentTarget.value;
                    setOwnId(id);
                    pick({ kind: "own" }, id);
                  }}
                >
                  {own.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span>{card.line}</span>
              )}
            </div>
          ))}
        </div>
      </div>
      {failed && <Banner tone="bad" title="The theme wasn't made" text={failed} asWritten />}
      <div className="row">
        <span className="small muted">It opens in the theme editor. Your overlay doesn't change until you use it.</span>
        <span className="spacer" />
        <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
          Cancel
        </button>
        <Button label="Create and edit" variant="primary" busy={busy} disabled={problem !== null} onClick={() => void create()} />
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- S-O11 Delete a theme

export function DeleteThemeDialog({
  theme,
  inUse,
  own,
  onClose,
  onExportFirst,
  onDeleted,
}: {
  theme: OwnTheme;
  inUse: boolean;
  own: readonly OwnTheme[];
  onClose: () => void;
  onExportFirst: () => void;
  onDeleted: (settings: OverlayThemeSettings, switchedTo: string | null) => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const choices = switchChoices(own, theme.id);
  const [switchTo, setSwitchTo] = useState(choices[0]?.id ?? "clean");
  const [busy, setBusy] = useState(false);
  const switchName = choices.find((c) => c.id === switchTo)?.name ?? "Clean";
  const remove = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const settings = await bridge.request("overlayThemes.remove", { id: theme.id, switchTo: inUse ? switchTo : null });
      toaster.show({
        kind: "done",
        title: inUse ? `Your overlay now uses ${switchName}. ${theme.name} deleted.` : `${theme.name} deleted`,
      });
      onDeleted(settings, inUse ? switchTo : null);
      dialog.current?.close("deleted");
    } catch (err) {
      toaster.show({ kind: "problem", title: `${theme.name} wasn't deleted`, text: failureText(err, "delete") });
      setBusy(false);
    }
  };

  return (
    <Dialog ref={dialog} question className="dialog ot-delete" labelledBy={`${ids}-title`} describedBy={`${ids}-body`} onClose={onClose}>
      <h2 id={`${ids}-title`}>Delete {theme.name}?</h2>
      <p id={`${ids}-body`}>{inUse ? deleteInUseBody(theme) : deleteFreeBody(theme)}</p>
      {inUse && (
        <>
          <div className="field">
            <label htmlFor={`${ids}-switch`}>Switch your overlay to</label>
            <select id={`${ids}-switch`} className="select ot-switch" value={switchTo} onChange={(e) => setSwitchTo(e.currentTarget.value)}>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <p className="small">To keep a copy, export it first.</p>
        </>
      )}
      {looksOfTheme(theme).length > 0 && <p className="small">The HTML it has for your widgets and alerts is deleted with it.</p>}
      <div className="row">
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            dialog.current?.close("export");
            onExportFirst();
          }}
        >
          Export first
        </button>
        <span className="spacer" />
        <button type="button" className="btn ghost" ref={autofocus} onClick={() => dialog.current?.close("keep")}>
          Keep it
        </button>
        <Button
          label={inUse ? `Switch to ${switchName} and delete` : "Delete"}
          asWritten
          icon={inUse ? undefined : "trash"}
          variant="danger"
          busy={busy}
          onClick={() => void remove()}
        />
      </div>
    </Dialog>
  );
}
