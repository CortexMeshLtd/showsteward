/**
 * S-O38, from "Start from something else" in the theme editor (S-O78): HTML from a file somebody shared. It is checked by the
 * Core, drawn and looked at, and only then becomes the draft of the place it was chosen for: "Use it" names the hash of what
 * is on show, so nothing else can come in, and nothing goes on stream before the theme is saved. One that can't be used says
 * why by line, and can be opened in the editor all the same. HeldLookDialog is the same screen for HTML that came with a
 * set-up file or a backup, which is there already and waits to be looked at.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  lookPlaceType,
  type ArrivedLookInfo,
  type LookDetail,
  type LookFileInspection,
  type LookHome,
  type LookSummary,
  type PlayerTheme,
} from "@showsteward/protocol";
import { Banner, Button, buttonClass, Dialog, useConfirm, useToaster } from "@showsteward/ui";
import type { PickedFile } from "../../bridge/api.js";
import { bytesWords } from "../assets/assets-format.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { LOOK_KIND_WORDS } from "../overlays/look-routes.js";
import { problemPlace } from "../overlays/looks-format.js";
import { fromWords } from "../overlays/own-themes-format.js";
import { DialogBody, useMainButton } from "../overlays/theme-share-parts.js";
import { drawnState, forKind, notAllowed, saysWords, type Drawn } from "./arriving-format.js";
import { LookAtIt, LookCard, LookProblems, type LookedAt } from "./look-at-it.js";

const SLOW_AFTER_MS = 1000;

/** What there is to look at in one that passed; null for any other. */
export const lookedAt = (look: ArrivedLookInfo): LookedAt | null =>
  look.type && look.frame && look.html && look.css
    ? { type: look.type, name: look.name, frame: look.frame, bytes: look.bytes, files: look.files, html: look.html, css: look.css }
    : null;

const NOT_DRAWN: Drawn = drawnState(null);

export function ImportLookDialog({
  chosen,
  home,
  name,
  theme,
  onChooseAgain,
  onClose,
  onIn,
}: {
  /** The same file again is a new one of these. */
  chosen: { readonly file: PickedFile };
  /** Where it goes. */
  home: LookHome;
  /** What that is called: "Goal bar", "Goal bar: Nether fund". */
  name: string;
  /** What it is drawn in: the theme as it is in the editor. Left out: the theme in use. */
  theme?: PlayerTheme | undefined;
  onChooseAgain: () => void;
  onClose: () => void;
  /** It is the place's draft now. */
  onIn: (look: LookDetail) => void;
}): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [shown, setShown] = useState<{ file: PickedFile; inspection: LookFileInspection } | null>(null);
  const [slow, setSlow] = useState<PickedFile | null>(null);
  const [drawn, setDrawn] = useState<Drawn>(NOT_DRAWN);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const latest = useRef(0);
  const before = useRef<LookFileInspection | null>(null);
  const closing = useRef(onClose);
  closing.current = onClose;

  const check = useCallback(
    async (file: PickedFile): Promise<void> => {
      const mine = ++latest.current;
      const wait = setTimeout(() => mine === latest.current && setSlow(file), SLOW_AFTER_MS);
      try {
        const inspection = await bridge.request("widgetLooks.inspectFile", { path: file.path });
        if (mine !== latest.current) return;
        before.current = inspection;
        setDrawn(NOT_DRAWN);
        setFailed(null);
        setShown({ file, inspection });
      } catch (err) {
        if (mine !== latest.current) return;
        toaster.show({
          kind: "problem",
          title: "The file couldn't be checked",
          text: failureText(err, "change"),
        });
        if (!before.current) closing.current();
      } finally {
        clearTimeout(wait);
        if (mine === latest.current) setSlow(null);
      }
    },
    [bridge, toaster],
  );
  useEffect(() => {
    const counter = latest;
    void check(chosen.file);
    return () => void counter.current++;
  }, [check, chosen]);
  const main = useMainButton(slow ?? shown);

  if (!slow && !shown) return null;
  const close = (): void => dialog.current?.close("cancel");
  const frame = (middle: ReactNode, foot: ReactNode): ReactElement => (
    <Dialog ref={dialog} className="dialog wide tsh lks-look" labelledBy={`${ids}-title`} describedBy={`${ids}-note`} onClose={onClose}>
      <h2 id={`${ids}-title`}>Start {name} from a file</h2>
      <DialogBody label="About this file">{middle}</DialogBody>
      <div className="row end">{foot}</div>
    </Dialog>
  );
  const chooseAgain = <Button label="Choose a different file" size="sm" onClick={onChooseAgain} />;

  if (slow || !shown)
    return frame(
      <>
        <LookCard title={slow!.name} mono line={`From ${fromWords(slow!.path)}`} />
        <p className="row" role="status">
          <span className="spinner sm" aria-hidden="true" /> Checking what is in it
        </p>
      </>,
      <button type="button" className="btn ghost" ref={main} onClick={close}>
        Cancel
      </button>,
    );

  const { file, inspection } = shown;
  const from = fromWords(file.path);
  if (!inspection.ok)
    return frame(
      <>
        <LookCard title={inspection.file.name} mono bad line={`${bytesWords(inspection.file.bytes)} · from ${from}`} />
        <div role="alert" id={`${ids}-note`}>
          <Banner tone="bad" title={inspection.title} text={inspection.reason} asWritten />
        </div>
      </>,
      <>
        <Button label="Close" variant="ghost" onClick={close} />
        {inspection.newer ? (
          <a className={buttonClass({ variant: "primary" })} href="#about" ref={main} onClick={close}>
            Check for an update
          </a>
        ) : (
          <Button label="Choose a different file" variant="primary" ref={main} onClick={onChooseAgain} />
        )}
      </>,
    );

  const { look } = inspection;
  const line = `${bytesWords(inspection.file.bytes)} · ${forKind(look)} · from ${from}`;

  const use = async (withProblems: boolean): Promise<void> => {
    if (busy || !look.hash) return;
    setBusy(true);
    setFailed(null);
    try {
      const result = await bridge.request("widgetLooks.importFile", { path: file.path, hash: look.hash, home, withProblems });
      if (!result.ok) {
        setFailed(result.reason);
        // Another file than the one on show: it is shown before anything can be said to it.
        if (result.why === "stale") void check(file);
        return setBusy(false);
      }
      dialog.current?.close("used");
      onIn(result.look);
    } catch (err) {
      setFailed(failureText(err, "change"));
      setBusy(false);
    }
  };
  const problem = failed && (
    <div role="alert">
      <Banner tone="bad" title="It wasn't used" text={failed} asWritten />
    </div>
  );

  if (look.state === "newer")
    return frame(
      <>
        <LookCard title={look.name} line={line}>
          {chooseAgain}
        </LookCard>
        <div role="alert" id={`${ids}-note`}>
          <Banner
            tone="warn"
            title="It can't be used yet"
            text={`It is ${forKind(look)}, and was made by a newer ShowSteward. Nothing was changed. Update ShowSteward, then choose the file again.`}
            asWritten
          />
        </div>
      </>,
      <>
        <Button label="Close" variant="ghost" onClick={close} />
        <a className={buttonClass({ variant: "primary" })} href="#about" ref={main} onClick={close}>
          Check for an update
        </a>
      </>,
    );

  const wanted = lookPlaceType(home.place);
  if (look.type !== null && look.type !== wanted)
    return frame(
      <>
        <LookCard title={look.name} bad line={line} />
        <div role="alert" id={`${ids}-note`}>
          <Banner
            tone="bad"
            title={`This file is ${forKind(look)}`}
            text={`You are starting ${LOOK_KIND_WORDS[wanted].many} from it. Nothing was changed. To use it, open ${LOOK_KIND_WORDS[look.type].one} in the theme and choose the file there.`}
            asWritten
          />
        </div>
      </>,
      <>
        <Button label="Close" variant="ghost" onClick={close} />
        <Button label="Choose a different file" variant="primary" ref={main} onClick={onChooseAgain} />
      </>,
    );

  const at = lookedAt(look);
  if (look.state === "problems" || !at)
    return frame(
      <>
        <LookCard title={look.name || inspection.file.name} bad line={line} />
        <div role="alert" id={`${ids}-note`}>
          <Banner
            tone="bad"
            icon="shield"
            title="It can't be used as it is"
            text={`${notAllowed(look.errors, look.type)} Nothing was changed. Ask whoever made it for a version without ${look.errors === 1 ? "it" : "them"}, or open it in the editor and take ${look.errors === 1 ? "it" : "them"} out.`}
            asWritten
          />
        </div>
        <LookProblems
          problems={look.problems}
          more={Math.max(0, look.errors - look.problems.filter((p) => p.severity === "error").length)}
          where={(p) => (p.within ? problemPlace({ where: p.within.part, line: p.within.line }) : `Line ${p.line}`)}
        />
        {problem}
      </>,
      <>
        <Button label="Close" variant="ghost" onClick={close} />
        {look.hash && look.type ? (
          <Button label="Open in the editor" icon="edit" variant="primary" busy={busy} ref={main} onClick={() => void use(true)} />
        ) : (
          <Button label="Choose a different file" variant="primary" ref={main} onClick={onChooseAgain} />
        )}
      </>,
    );

  return frame(
    <>
      <LookCard title={look.name} line={line}>
        {chooseAgain}
      </LookCard>
      <LookAtIt key={at.frame.look} look={at} theme={theme} fold onDrawn={setDrawn} />
      {problem}
    </>,
    <>
      <span className="small muted grow" id={`${ids}-note`} aria-live="polite">
        {drawn.cant
          ? "It can't be used: it has to be drawn, and quickly, before it goes near your stream."
          : "It takes the place of what is in the editor. Undo brings that back, and your stream doesn't change until you save the theme."}
      </span>
      <Button label="Cancel" variant="ghost" onClick={close} />
      {drawn.cant ? (
        <Button label="Choose a different file" variant="primary" ref={main} onClick={onChooseAgain} />
      ) : (
        <Button label="Use it" variant="primary" busy={busy || !drawn.seen} ref={main} onClick={() => void use(false)} />
      )}
    </>,
  );
}

/** HTML that came in a set-up file or a backup: it stays off, and can't be changed, until it has been looked at here and kept. */
export function HeldLookDialog({
  id,
  theme,
  onClose,
  onKept,
  fallbackFocus,
}: {
  id: string;
  /** What it is drawn in: its theme. Left out: the theme in use. */
  theme?: PlayerTheme | undefined;
  onClose: () => void;
  onKept?: ((look: LookDetail) => void) | undefined;
  fallbackFocus?: () => HTMLElement | null;
}): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [look, setLook] = useState<LookDetail | null>(null);
  const inUse = useTopic("widgetLooks.state")?.theme.id;
  const [drawn, setDrawn] = useState<Drawn>(NOT_DRAWN);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const closing = useRef(onClose);
  closing.current = onClose;

  const load = useCallback(async (): Promise<void> => {
    try {
      setLook(await bridge.request("widgetLooks.get", { id }));
      setDrawn(NOT_DRAWN);
    } catch (err) {
      toaster.show({ kind: "problem", title: "It couldn't be opened", text: failureText(err, "change") });
      closing.current();
    }
  }, [bridge, toaster, id]);
  useEffect(() => void load(), [load]);
  const main = useMainButton(look?.hash);
  if (!look) return null;

  const { name, themeName, type, current, check } = look;
  const files = current.files.map((f) => ({ name: f.name, kind: /\.(ttf|otf|woff2?)$/i.test(f.name) ? ("font" as const) : ("picture" as const) }));
  const errors = check.problems.filter((p) => p.severity === "error");
  const close = (): void => dialog.current?.close("cancel");

  const keep = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    try {
      const result = await bridge.request("widgetLooks.accept", { id, revision: look.revision, hash: current.hash });
      if (result.ok) {
        toaster.show({
          kind: "done",
          title: `${name} is kept`,
          text: result.look.usedBy.length > 0 || result.look.alerts ? "It is on your stream." : `It is there whenever you use ${themeName}.`,
        });
        dialog.current?.close("kept");
        onKept?.(result.look);
        return;
      }
      setFailed(result.reason);
      if (result.why === "stale" && result.look) {
        setLook(result.look);
        setDrawn(NOT_DRAWN);
      }
    } catch (err) {
      setFailed(failureText(err, "change"));
    }
    setBusy(false);
  };
  return (
    <Dialog
      ref={dialog}
      className="dialog wide tsh lks-step"
      labelledBy={`${ids}-title`}
      describedBy={`${ids}-note`}
      {...(fallbackFocus ? { fallbackFocus } : {})}
      onClose={onClose}
    >
      <h2 id={`${ids}-title`}>{check.ok ? `Look at ${name}` : `What's wrong with ${name}`}</h2>
      <DialogBody label="About this HTML">
        <LookCard title={name} bad={!check.ok} line={`${bytesWords(check.bytes)} · in ${themeName} · from a set-up file or a backup`} />
        {check.ok ? (
          <LookAtIt
            key={current.hash}
            look={{
              type,
              name,
              frame: { look: id, hash: current.hash },
              bytes: check.bytes,
              files,
              html: { line: 1, text: current.html },
              css: { line: 1, text: current.css },
            }}
            theme={theme}
            onDrawn={setDrawn}
          />
        ) : (
          <>
            <Banner tone="bad" icon="shield" title="It can't be used as it is" text={`${notAllowed(errors.length, type)} It stays off.`} asWritten />
            <LookProblems
              problems={check.problems.map((p) => ({
                line: p.line,
                within: { part: p.where, line: p.line },
                severity: p.severity,
                short: p.short,
                text: p.text,
                source: "",
              }))}
              more={0}
              where={(p) => problemPlace({ where: p.within!.part, line: p.line })}
            />
          </>
        )}
        {failed && (
          <div role="alert">
            <Banner tone="bad" title="Not done" text={failed} asWritten />
          </div>
        )}
      </DialogBody>
      <div className="row end">
        <span className="small muted grow" id={`${ids}-note`}>
          {!check.ok
            ? "It stays off."
            : drawn.cant
              ? "It can't be used: it has to be drawn, and quickly, before it goes near your stream."
              : inUse === look.home.theme
                ? "It goes on your stream as soon as you keep it."
                : `Your stream doesn't change until you use ${themeName}.`}
        </span>
        {check.ok && !drawn.cant ? (
          <>
            <Button label="Not now" onClick={close} />
            <Button label="Keep it" variant="primary" busy={busy || !drawn.seen} ref={main} onClick={() => void keep()} />
          </>
        ) : (
          <Button label="Close" variant="primary" ref={main} onClick={close} />
        )}
      </div>
    </Dialog>
  );
}

/** Saves a widget's HTML as a file in the exports folder (S-O38), after the one thing worth asking: the channel's name in it. */
export function useLookExport(): [run: (look: Pick<LookSummary, "id" | "name">) => Promise<void>, dialog: ReactNode] {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const run = async ({ id, name }: Pick<LookSummary, "id" | "name">): Promise<void> => {
    const title = `${name} wasn't saved as a file`;
    try {
      const check = await bridge.request("widgetLooks.exportCheck", { id });
      if (!check) return void toaster.show({ kind: "problem", title, text: "It isn't there any more. It may have been deleted in another window." });
      if (check.why !== null) return void toaster.show({ kind: "problem", title, text: check.why });
      const said = saysWords(check);
      const heading = `Your channel name is in the HTML of ${name}`;
      if (said && !(await confirm({ title: heading, body: said, confirmLabel: "Save it anyway", icon: "upload", tone: "primary" }))) return;
      const { result, fileName, folder, file } = await bridge.looks.exportFile(id);
      if (!result.saved) return void toaster.show({ kind: "problem", title: result.title, text: result.reason });
      toaster.show({
        kind: "done",
        title: `Saved as ${fileName}`,
        text: `It is in ${folder}, ${bytesWords(result.bytes)}.`,
        lifetimeMs: 10_000,
        action: { label: "Show in folder", run: () => void bridge.looks.showFile(file ?? undefined) },
      });
    } catch (err) {
      toaster.show({ kind: "problem", title, text: failureText(err, "save") });
    }
  };
  return [run, confirmDialog];
}
