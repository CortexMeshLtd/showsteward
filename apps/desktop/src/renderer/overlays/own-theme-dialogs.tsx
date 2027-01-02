/**
 * A theme's picture (S-O01), and the dialogs around themes of the streamer's own (decision 37): S-O08 New theme and S-O11
 * Delete a theme. Each is mounted while it is open; the Themes page (themes-view.tsx) opens them, and those for sharing a theme: theme-export-dialogs.tsx, theme-import-dialog.tsx and theme-page-dialogs.tsx.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement, type Ref } from "react";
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
import { autofocus, Banner, Button, Dialog, Icon, useToaster, type IconName } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { useAnimations } from "../animations/animations-data.js";
import { failureText } from "../commands/commands-format.js";
import { LookPicture } from "../widget-looks/look-picture.js";
import { laidLooks, type ThemeLooksShown } from "../widget-looks/look-rows.js";
import { ThemeGames, themesShown, useGameShown } from "./theme-games.js";
import { SampleAlert, SampleChat, SampleGoal, SampleNowPlaying, SAMPLE_LINES, ThemeStage, type ThemeLook } from "./overlay-preview.js";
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

/** S-O47's "Plain", and what "Start from nothing" (S-O08) makes. */
export const SCRATCH_LOOK: ThemeLook = {
  theme: { look: "marquee", accent: null, font: "theme", own: { parts: scratchThemeParts(), picture: null, font: null } },
  // As the Core makes one (own-themes.ts startFrom).
  alertSet: "clean",
};

/** Where two widgets go that the alert, the chat lines and now playing leave room for: at the right, then at the left. */
const freePlace = (type: LookType, i: number): readonly [x: number, y: number] => [i === 0 ? Math.max(0, 1872 - NEW_LOOK_WIDGETS[type].width) : 48, 500];

/** The S-O01 card's stage: an alert, two chat lines, a goal and now playing. `looks`: with the HTML the theme has for its widgets (S-O52, S-O76). */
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
      {!looks?.frames.goal && <SampleGoal />}
      {laid.map(({ type, frame }, i) => (
        <div key={type} className="lks-lay" aria-hidden="true">
          <LookPicture type={type} frame={frame} widget={null} theme={looks!.theme} label={type} small whole={freePlace(type, i)} />
        </div>
      ))}
    </ThemeStage>
  );
}

// ---------------------------------------------------------------- S-O08 New theme

type CopyChoice = Exclude<StartChoice, { kind: "scratch" }>;

interface StartCard {
  key: string;
  choice: CopyChoice;
  title: string;
}

/**
 * The one way in to a theme of your own (decision 99): a name, then a copy of a theme, a plain one, a file somebody sent, or a
 * web page to change in a text editor. "Start from one of these" is a second step, which asks which.
 */
export function NewThemeDialog({
  own,
  settings,
  onClose,
  onCreated,
  onFile,
  onByHand,
}: {
  own: readonly OwnTheme[];
  settings: OverlayThemeSettings | null;
  onClose: () => void;
  onCreated: (theme: OwnTheme) => void;
  /** "Open a file": the file window, then S-O45 in this one's place. */
  onFile: () => void;
  /** "Write it in a text editor instead" (S-O47), with the name typed here, if one was. */
  onByHand: (name: string | null) => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const plainName = startName({ kind: "scratch" }, null, own);
  /** The one to copy, once that is being asked. */
  const [choice, setChoice] = useState<CopyChoice | null>(null);
  const [ownId, setOwnId] = useState<string | null>(own[0]?.id ?? null);
  const ownName = own.find((t) => t.id === ownId)?.name ?? null;
  const [name, setName] = useState(plainName);
  const [named, setNamed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const problem = nameProblem(name, own);
  const [games, setGames] = useGameShown(settings?.theme);

  const cards: StartCard[] = [
    ...themesShown(games).map((id) => ({ key: id, choice: { kind: "built-in" as const, id }, title: `A copy of ${overlayTheme(id).name}` })),
    ...(own.length > 0 ? [{ key: "own", choice: { kind: "own" } as const, title: "A copy of one of yours" }] : []),
  ];
  const keyOf = (c: StartChoice | null): string | null => (c === null ? null : c.kind === "built-in" ? c.id : c.kind);
  const chosen = cards.findIndex((c) => c.key === keyOf(choice));

  const pick = (next: CopyChoice, nextOwn = ownId): void => {
    setChoice(next);
    if (!named) setName(startName(next, own.find((t) => t.id === nextOwn)?.name ?? null));
  };
  /** The second step, on the theme on stream when it is one of those shown. */
  const askWhich = (): void => {
    const shown = themesShown(games);
    pick({ kind: "built-in", id: shown.find((id) => id === settings?.theme) ?? shown[0]! });
  };
  const back = (): void => {
    setChoice(null);
    setFailed(null);
    if (!named) setName(plainName);
  };

  // The keyboard goes with the step: to the one picked, and back to the way that led there.
  const grid = useRef<HTMLDivElement>(null);
  const asking = choice !== null;
  const was = useRef(asking);
  useEffect(() => {
    if (was.current === asking) return;
    was.current = asking;
    if (asking) grid.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    else first.current?.focus();
  }, [asking]);

  const create = async (start: StartChoice): Promise<void> => {
    const from = startOf(start, ownId);
    if (busy) return;
    if (problem || !from) return nameBox.current?.focus();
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
      else if (choice) void create(choice);
    }
  };

  const lookOf = (card: StartCard): ThemeLook => {
    if (card.choice.kind === "built-in") return builtInLook(settings, card.choice.id);
    const theme = own.find((t) => t.id === ownId) ?? own[0];
    return theme ? ownLook(theme) : SCRATCH_LOOK;
  };
  const way = (icon: IconName, title: string, text: string, onClick: () => void, ref?: Ref<HTMLButtonElement>): ReactElement => (
    <button ref={ref} type="button" className="card pick ot-way" disabled={busy} onClick={onClick}>
      <Icon name={icon} />
      <b>{title}</b>
      <span>{text}</span>
    </button>
  );

  return (
    <Dialog ref={dialog} className="dialog wide ot-new" labelledBy={`${ids}-title`} describedBy={choice ? `${ids}-body` : undefined} onClose={onClose}>
      <h2 id={`${ids}-title`}>New theme</h2>
      {choice && <p id={`${ids}-body`}>Pick the one to copy. You change your own copy; the built-in themes stay as they are.</p>}
      <div className="field">
        <label htmlFor={`${ids}-name`}>Name</label>
        <input
          id={`${ids}-name`}
          className="input ot-name"
          value={name}
          ref={(el) => {
            nameBox.current = el;
            autofocus(el);
          }}
          maxLength={60}
          aria-invalid={problem !== null}
          aria-describedby={problem ? `${ids}-problem` : undefined}
          onChange={(e) => {
            setName(e.currentTarget.value);
            setNamed(true);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            // Before a way is picked there is nothing to make yet: on to the ways.
            if (choice) void create(choice);
            else first.current?.focus();
          }}
        />
        {problem && (
          <span className="error" id={`${ids}-problem`}>
            {problem}
          </span>
        )}
      </div>
      {!choice && (
        <div className="ot-ways">
          {way("copy", "Start from one of these", "Copies a theme, so you only change what you want.", askWhich, first)}
          {way("sparkle", "Start from nothing", "A plain theme that already works.", () => void create({ kind: "scratch" }))}
          {way("download", "Open a file", "A theme somebody sent you. You can also drop it on the window.", onFile)}
        </div>
      )}
      {choice && (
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
          <div className="grid g3 ot-start-grid" role="radiogroup" aria-labelledby={`${ids}-from`} ref={grid}>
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
                  <span>With your accent and font changes</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {failed && (
        <div role="alert">
          <Banner tone="bad" title="The theme wasn't made" text={failed} asWritten />
        </div>
      )}
      {choice ? (
        <div className="row">
          <Button label="Back" icon="left" variant="ghost" disabled={busy} onClick={back} />
          <span className="small muted grow">It opens so you can change it. Your stream doesn't change until you use it.</span>
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
          <Button label="Create" variant="primary" busy={busy} disabled={problem !== null} onClick={() => void create(choice)} />
        </div>
      ) : (
        <div className="row">
          <Button
            label="Write it in a text editor instead"
            icon="terminal"
            variant="ghost"
            size="sm"
            onClick={() => onByHand(named ? name.trim() || null : null)}
          />
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
        </div>
      )}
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
  const kept = (useAnimations().entries ?? []).filter((a) => !a.builtIn && a.folder === theme.id).length;
  const [withThem, setWithThem] = useState(false);
  const switchName = choices.find((c) => c.id === switchTo)?.name ?? "Clean";
  const remove = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const settings = await bridge.request("overlayThemes.remove", {
        id: theme.id,
        switchTo: inUse ? switchTo : null,
        animations: withThem ? "delete" : "base",
      });
      toaster.show({
        kind: "done",
        title: inUse ? `${switchName} is on your stream. ${theme.name} deleted.` : `${theme.name} deleted`,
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
            <label htmlFor={`${ids}-switch`}>Use this theme instead</label>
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
      {kept > 0 && (
        <label className="row small">
          <input type="checkbox" className="box" checked={withThem} onChange={(e) => setWithThem(e.currentTarget.checked)} />
          <span>
            Delete {kept === 1 ? "the animation" : `the ${kept} animations`} you keep in it too. Left alone, {kept === 1 ? "it goes" : "they go"} to Base
            animations.
          </span>
        </label>
      )}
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
