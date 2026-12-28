/**
 * S-O83 Import a game (decision 78): the file checked and shown before anything is added, or why it can't be. The Core
 * alone reads the file. The game's name and a scene for each layout are chosen here; its theme's HTML is opened one at a
 * time as in a theme's own import (theme-import-looks.tsx), and only what was kept is named, by the hash of what was on show.
 */
import { useId, useRef, useState, type ReactElement } from "react";
import { GAME_LAYOUT_LIMITS, gameLayoutNameProblem, type ArrivedLookInfo, type GameFileInspection, type GameLayoutsState } from "@showsteward/protocol";
import { Banner, Button, buttonClass, Chip, Dialog, Icon, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { ErrorLine, invalidProps } from "../commands/commands-ui.js";
import { leftOutText, lookTheme, withoutWords, type Stays } from "../widget-looks/arriving-format.js";
import { addsWords, gameFileLine, htmlCard, sameGame, sceneChoices, sceneHint, takenWords } from "./game-files-format.js";
import type { GameLayoutsData } from "./game-layouts-data.js";
import { ArrivingLooks, openedLook, standingOf, useLookSteps } from "./theme-import-looks.js";
import { refusedFileLine } from "./theme-share-format.js";
import { DialogBody, FileCard, useMainButton } from "./theme-share-parts.js";
import { notAdded, useFileCheck, type FileToCheck } from "./use-file-check.js";
import { useMedia } from "./use-media.js";

const NO_LOOKS: readonly ArrivedLookInfo[] = [];
/** The new theme replaces none, so nothing of the streamer's stays in its place. */
const NONE_STAYS: Stays = new Set();
/** "Choose later" in a scene's list. No scene's id is empty. */
const LATER = "";

export function ImportGameDialog({
  chosen,
  games,
  settle,
  onChooseAgain,
  onClose,
}: {
  chosen: FileToCheck;
  games: GameLayoutsState["games"];
  settle: GameLayoutsData["settle"];
  onChooseAgain: () => void;
  onClose: () => void;
}): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  /** Each layout's scene, by its uuid, in the file's order; null for "Choose later". */
  const [picked, setPicked] = useState<readonly (string | null)[]>([]);
  // Nothing is wrong with a name until it has been tried.
  const [tried, setTried] = useState(false);
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const small = useMedia("(max-width: 800px), (max-height: 600px)");
  const { shown, checking, check } = useFileCheck<GameFileInspection>(chosen, {
    ask: (path) => bridge.request("gameLayouts.inspect", { path }),
    onAnswer: ({ file, inspection }, before) => {
      const same = before?.file.path === file.path;
      steps.arrived(inspection.ok ? (inspection.theme?.looks ?? NO_LOOKS) : undefined, same);
      setFailed(null);
      // "Check again" keeps what was typed and chosen.
      if (!inspection.ok || (same && sameGame(before.inspection, inspection))) return;
      setName(inspection.suggested);
      setPicked(inspection.layouts.map((l) => l.match?.uuid ?? null));
      setTried(false);
    },
    onNothing: onClose,
  });
  const good = shown?.inspection.ok ? shown.inspection : null;
  const looks = good?.theme?.looks ?? NO_LOOKS;
  const steps = useLookSteps(dialog, looks);
  const { answers, waiting, kept, unfit, show } = steps;
  const slow = checking?.slow ? checking.file : null;
  const main = useMainButton(slow ?? `${shown?.file.path} ${steps.views}`);
  const wrong = tried ? gameLayoutNameProblem(name, games) : null;

  const undo = async (id: string, called: string): Promise<void> => {
    try {
      const result = await bridge.request("gameLayouts.undoImport", { id });
      if (result.ok)
        toaster.show({
          kind: "done",
          title: `${called} taken out`,
          text: result.kept.length > 0 ? result.kept.join(" ") : "Everything is as it was before the file.",
        });
      else toaster.show({ kind: "problem", title: `${called} wasn't taken out`, text: result.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: `${called} wasn't taken out`, text: failureText(err, "change") });
    }
  };

  /** Only the HTML kept goes with it. */
  const add = async (withHtml = true): Promise<void> => {
    if (!shown || !good || adding || checking) return;
    if (gameLayoutNameProblem(name, games)) {
      setTried(true);
      nameBox.current?.focus();
      return;
    }
    setAdding(true);
    setFailed(null);
    try {
      const result = await settle(
        bridge.request("gameLayouts.import", {
          path: shown.file.path,
          hash: good.hash,
          name: name.trim(),
          scenes: picked.map((uuid) => good.scenes.find((s) => s.uuid === uuid) ?? null),
          looks: withHtml ? kept.flatMap(({ hash }) => (hash ? [hash] : [])) : [],
        }),
      );
      const said = [result.problem, leftOutText(result.leftOut)].filter(Boolean).join(" ");
      toaster.show({
        kind: result.problem ? "warning" : "done",
        title: `${result.name} added${withoutWords(result.leftOut.length, looks.length)}. Pick it on the Dashboard to use it.`,
        ...(said ? { text: said } : {}),
        lifetimeMs: 10_000,
        action: { label: "Undo", run: () => void undo(result.id, result.name) },
      });
      dialog.current?.close("added");
    } catch (err) {
      setFailed(notAdded(err));
      setAdding(false);
      steps.leave();
    }
  };

  if (!slow && !shown) return null;
  const close = (): void => dialog.current?.close("cancel");
  const frame = (
    { title, count = null, describedBy, step = false }: { title: string; count?: string | null; describedBy?: string | undefined; step?: boolean },
    middle: ReactElement,
    foot: ReactElement,
  ): ReactElement => (
    <Dialog
      ref={dialog}
      className={`dialog tsh ${step ? "wide lks-step" : "gf-dialog"}`}
      labelledBy={`${ids}-title`}
      describedBy={describedBy}
      onClose={onClose}
    >
      <div className="row">
        <h2 id={`${ids}-title`} className="grow">
          {title}
        </h2>
        {count && <Chip>{count}</Chip>}
      </div>
      {/* From its top each time: another widget, or back at the game. */}
      <DialogBody key={steps.views} label={step ? "About this HTML" : "About this game"}>
        {middle}
      </DialogBody>
      {foot}
    </Dialog>
  );
  const note = (
    <span className="small muted grow" id={`${ids}-note`}>
      Nothing changes on stream until you pick it on the Dashboard.
    </span>
  );
  const chooseAnother = <Button label="Choose another" size="sm" disabled={adding} onClick={onChooseAgain} />;

  if (slow || !shown) {
    const file = slow!;
    return frame(
      { title: "Import a game" },
      <>
        <FileCard kind="file" name={file.name} line={refusedFileLine(file.path)}>
          {chooseAnother}
        </FileCard>
        <div className="tsh-checks" role="status">
          <div>
            <span className="spinner sm" aria-hidden="true" /> Checking the file
          </div>
        </div>
      </>,
      <div className="row end">
        {note}
        <Button label="Cancel" variant="ghost" ref={main} onClick={close} />
        <Button label="Add game" variant="primary" disabled />
      </div>,
    );
  }

  const { file, inspection } = shown;
  if (!inspection.ok) {
    const { refusal } = inspection;
    return frame(
      { title: "That game can't be added", describedBy: `${ids}-why` },
      <div id={`${ids}-why`} role="alert">
        <Banner tone="bad" title={refusal.title} text={refusal.text} asWritten />
      </div>,
      <div className="row end">
        <Button label="Close" variant="ghost" onClick={close} />
        {refusal.kind === "newer" ? (
          <a className={buttonClass({ variant: "primary" })} href="#about" ref={main} onClick={close}>
            Check for an update
          </a>
        ) : (
          <Button label="Choose another file…" variant="primary" busy={checking !== null} ref={main} onClick={onChooseAgain} />
        )}
      </div>,
    );
  }

  const { theme } = inspection;
  const parts = theme?.parts ?? null;
  const opened =
    theme &&
    parts &&
    openedLook(steps, {
      ids,
      file: { name: inspection.file.name, kind: "file" },
      theme: { look: theme.look, parts, font: theme.font },
      main,
      again: { busy: checking !== null, run: () => void check(file) },
      done: <Button label="Back to the game" variant="primary" ref={main} onClick={() => show(null)} />,
    });
  if (opened) return frame({ ...opened, step: true }, opened.middle, opened.foot);

  const pick = (at: number, uuid: string): void => setPicked(picked.map((p, i) => (i === at ? (uuid === LATER ? null : uuid) : p)));
  const card = looks.length > 0 ? htmlCard(looks, waiting.length, kept.length) : null;
  const adds = addsWords(inspection.adds);
  const busy = adding || checking !== null;
  return frame(
    { title: "Import a game", describedBy: `${ids}-note` },
    <>
      <FileCard kind="file" name={inspection.file.name} line={gameFileLine(inspection)}>
        {chooseAnother}
      </FileCard>
      <div className="field">
        <label htmlFor={`${ids}-name`}>Game</label>
        <input
          ref={nameBox}
          id={`${ids}-name`}
          className="input"
          value={name}
          maxLength={GAME_LAYOUT_LIMITS.name}
          autoComplete="off"
          {...invalidProps(`${ids}-wrong`, wrong, inspection.taken === null ? undefined : `${ids}-taken`)}
          onChange={(e) => setName(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.repeat && waiting.length === 0) void add();
          }}
        />
        <ErrorLine id={`${ids}-wrong`} text={wrong} />
        {inspection.taken !== null && (
          <span className="small muted" id={`${ids}-taken`}>
            {takenWords(inspection.taken)}
          </span>
        )}
      </div>
      <div role="group" aria-labelledby={`${ids}-scenes`}>
        <span className="label" id={`${ids}-scenes`}>
          Where each layout shows
        </span>
        {inspection.layouts.map((layout, at) => (
          <div key={at} className="gf-scene">
            <span title={layout.name}>{layout.name}</span>
            <Icon name="right" size="sm" />
            <select
              className="select"
              aria-label={`Scene for ${layout.name}`}
              aria-describedby={`${ids}-scene-${at}`}
              value={picked[at] ?? LATER}
              onChange={(e) => pick(at, e.currentTarget.value)}
            >
              {sceneChoices(inspection.scenes, inspection.layouts, picked, at).map((s) => (
                <option key={s.uuid} value={s.uuid} disabled={s.taken}>
                  {s.label}
                </option>
              ))}
              <option value={LATER}>Choose later</option>
            </select>
            <span className="gf-hint" id={`${ids}-scene-${at}`}>
              {sceneHint(layout, inspection.scenes)}
            </span>
          </div>
        ))}
      </div>
      {inspection.scenes.length === 0 && (
        <p className="small muted">Your scenes aren&apos;t known yet. Connect to OBS and import it again, or choose them later in Overlay layouts.</p>
      )}
      {card && (
        <div className="card">
          <div className="row">
            <Icon name="terminal" className={waiting.length > 0 ? "ot-warn" : "ot-good"} />
            <div className="grow">
              <b>{card.title}</b>
              <div className="small muted">{card.text}</div>
            </div>
            {waiting.length > 0 && (
              <Button
                label={looks.length === 1 ? "Look at it" : "Look at them"}
                size="sm"
                ref={main}
                onClick={() => show({ view: "look", at: looks.indexOf(waiting[0]!) })}
              />
            )}
          </div>
        </div>
      )}
      {/* Once one has been looked at, or can't come in: each by its name, with what was said of it. */}
      {theme && parts && (waiting.length + unfit.length < looks.length || unfit.length > 0) && (
        <ArrivingLooks
          looks={looks}
          answers={answers}
          stays={NONE_STAYS}
          theme={lookTheme({ look: theme.look, parts, knobs: theme.knobs })}
          small={small}
          onOpen={(at) => show({ view: standingOf(looks[at]!, answers) === "bad" ? "wrong" : "look", at })}
          onLeave={close}
        />
      )}
      {adds && (
        <div className="tsh-list">
          <div>
            <Icon name="flag" size="sm" />
            <span>{adds}</span>
          </div>
        </div>
      )}
      {failed && (
        <div role="alert">
          <Banner tone="bad" title="The game wasn't added" text={failed} asWritten />
        </div>
      )}
    </>,
    <div className="row end">
      {note}
      <Button label="Cancel" variant="ghost" onClick={close} />
      {waiting.length > 0 ? (
        <>
          <Button label="Add without the HTML" busy={busy} onClick={() => void add(false)} />
          <Button label="Add game" variant="primary" disabled />
        </>
      ) : (
        <Button label="Add game" variant="primary" busy={busy} ref={main} onClick={() => void add()} />
      )}
    </div>,
  );
}
