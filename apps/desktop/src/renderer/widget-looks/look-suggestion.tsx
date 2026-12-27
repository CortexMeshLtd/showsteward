/**
 * S-O36: the HTML an assistant suggests for a widget or an alert in one of the streamer's themes, before anything of it can
 * go on stream: what is there now and what is suggested side by side, in that theme and with the same made-up values, what
 * the checks say, and every line that changes.
 *
 * Every word of the assistant's (its name, the note and the code itself) is drawn as plain text. An answer names exactly
 * what is on show here, so one sent since, or HTML changed since, is never answered unseen.
 *
 * It stands by itself: it needs a suggestion's id and, to draw, the Studio's own preview (./look-picture.tsx).
 */
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactElement } from "react";
import type { LookDetail, LookSuggestionDetail, LookSuggestionResult, PlayerTheme } from "@showsteward/protocol";
import { autofocus, Banner, Button, Chip, Dialog, Icon, Segmented, spelt, useConfirm, useToaster } from "@showsteward/ui";
import { unseenRow } from "../alert-looks/alert-looks-format.js";
import { useBridge, useTopic } from "../bridge.js";
import type { PreviewedItem } from "../overlays/look-preview.js";
import { drawnAsAll, undrawnWords } from "../overlays/looks-format.js";
import { AlertsCompared } from "./alerts-compared.js";
import { lookTheme } from "./arriving-format.js";
import { LookPicture } from "./look-picture.js";
import type { LookPreview, LookSample } from "./look-preview.js";
import { changedTab, checkWords, diffLines, nowDrawn, SAMPLES_FOR, suggestionTitle, whereText } from "./suggestion-format.js";

export interface LookSuggestionProps {
  id: string;
  onClose: () => void;
  /** Draws HTML in its closed frame. Default: the Studio's own. */
  Preview?: LookPreview;
  /** Goes to where it is in the theme editor (S-O75). */
  openEditor: (look: LookDetail) => void;
}

const CODE = ["html", "css"] as const;
const errorText = (err: unknown): string => (err instanceof Error ? err.message : "ShowSteward could not do that.");

export function LookSuggestion({ id, onClose, Preview = LookPicture, openEditor }: LookSuggestionProps): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirm, confirmDialog] = useConfirm();
  const waiting = useTopic("lookSuggestions.state");
  const looks = useTopic("widgetLooks.state");
  /** What is on show: it changes only when the streamer asks for the newer one, or an answer says it is out of date. */
  const [shown, setShown] = useState<LookSuggestionDetail | "loading" | "gone">("loading");
  /** The theme it is for, to draw both in. */
  const [theme, setTheme] = useState<PlayerTheme | undefined>();
  /** Why the last answer was not taken. */
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The tab that was pressed; null for the one with something in it. */
  const [tab, setTab] = useState<number | null>(null);
  const [sample, setSample] = useState<{ sample: LookSample; turn: number }>({ sample: "usual", turn: 0 });
  /** An alert's: how the preview draws it, as every kind of alert. */
  const [drawn, setDrawn] = useState<PreviewedItem["drawn"]>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const [{ suggestion }, own] = await Promise.all([
        bridge.request("lookSuggestions.get", { id }),
        // Without it they are drawn in the theme in use, and can still be answered.
        bridge.request("overlayThemes.list", {}).catch(() => null),
      ]);
      const its = own?.themes.find((t) => t.id === suggestion?.home.theme);
      setTheme(its && lookTheme({ ...its, picture: its.picture?.asset ?? null }));
      setShown(suggestion ?? "gone");
      setRefused(null);
    } catch (err) {
      setShown("gone");
      setRefused(errorText(err));
    }
  }, [bridge, id]);
  useEffect(() => void load(), [load]);

  const s = typeof shown === "string" ? null : shown;
  const inList = waiting?.waiting.find((w) => w.id === id);
  const answeredElsewhere = s !== null && waiting !== null && !inList && !busy;
  const newer = s !== null && inList !== undefined && inList.hash !== s.hash;
  const code = useMemo(() => tab ?? changedTab(s?.now ?? null, s?.content ?? null), [s, tab]);
  const lines = useMemo(() => {
    if (!s) return [];
    const key = CODE[code]!;
    return diffLines(s.now[key], s.content[key]);
  }, [s, code]);

  if (shown === "loading") return null;
  if (!s)
    return (
      <Dialog ref={dialog} labelledBy={`${ids}-gone`} onClose={onClose}>
        <h2 id={`${ids}-gone`}>This suggestion isn't waiting any more</h2>
        <p>{refused ?? "It was answered already, or its theme, its widget or its assistant has been removed."}</p>
        <div className="row end">
          <Button label="Close" ref={autofocus} onClick={() => dialog.current?.close("close")} />
        </div>
      </Dialog>
    );

  const { assistant, name, themeName, current, check, content } = s;
  const revision = current?.revision ?? null;
  const forAlerts = s.type === "alert";
  const inUse = looks?.theme.id === s.home.theme;
  const onStream = s.usedBy.length > 0 || (forAlerts && inUse);
  const [widget = null] = s.usedBy;
  const own = current?.named && !current.held && current.passes ? { look: current.id, hash: current.hash } : null;
  const now = own ?? nowDrawn(s.home, looks?.looks ?? []);
  const words = checkWords(check);
  const closed = answeredElsewhere || newer;
  const failed = forAlerts ? undrawnWords(drawn) : null;
  const unseen = forAlerts ? unseenRow(drawn?.alerts?.blank ?? []) : null;
  // Said above already where it doesn't pass the checks, and then it isn't drawn.
  const trying = forAlerts && check.ok && failed === null && !drawnAsAll("alert", drawn);

  /** One answer at a time; what it says is shown here when it was not taken. */
  const answer = async (ask: () => Promise<LookSuggestionResult>, done: (result: Extract<LookSuggestionResult, { ok: true }>) => void): Promise<void> => {
    setBusy(true);
    setRefused(null);
    try {
      const result = await ask();
      if (result.ok) {
        done(result);
        dialog.current?.close("done");
        return;
      }
      if (!result.suggestion) setShown("gone");
      // A newer one waits to be asked for; how it is now is shown at once.
      else if (result.why !== "newer") setShown(result.suggestion);
      setRefused(result.reason);
    } catch (err) {
      setRefused(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const undo = `Undo is in AI assistants${current?.named ? " and in Versions" : ""}.`;
  const use = (): Promise<void> =>
    answer(
      () => bridge.request("lookSuggestions.use", { id, hash: s.hash, revision }),
      ({ look }) =>
        toaster.show({
          kind: "done",
          title: onStream
            ? `On stream ${forAlerts ? "from the next alert" : s.type === "sound-alert" ? "from the next sound" : "now"}`
            : `${themeName} has it now`,
          text: onStream ? `It is version ${look.version} in ${themeName}. ${undo}` : `It goes on stream when a widget has it in the theme you use. ${undo}`,
          action: { label: "Open in the editor", run: () => openEditor(look) },
        }),
    );

  const keep = async (): Promise<void> => {
    let replaceDraft = false;
    if (current?.draft) {
      replaceDraft = await confirm({
        title: spelt`Replace your changes to ${name}?`,
        body: spelt`You have changed its HTML in ${themeName} and not saved it yet. This would take the place of your changes, and they can't be brought back.`,
        confirmLabel: "Replace my changes",
        cancelLabel: "Keep my changes",
      });
      if (!replaceDraft) return;
    }
    await answer(
      () => bridge.request("lookSuggestions.keep", { id, hash: s.hash, revision, ...(replaceDraft ? { replaceDraft } : {}) }),
      ({ look }) => openEditor(look),
    );
  };

  const turnDown = async (): Promise<void> => {
    setBusy(true);
    setRefused(null);
    try {
      const done = await bridge.request("lookSuggestions.turnDown", { id, hash: s.hash });
      if (done.ok) {
        toaster.show({ kind: "done", title: "Not used, and nothing changed", text: `${assistant.name} is told when it next asks.` });
        dialog.current?.close("done");
      } else if (!done.suggestion) setShown("gone");
    } catch (err) {
      setRefused(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const chip = (
    <Chip tone={words.chip.tone} icon={words.chip.tone === "good" ? "check" : "alert"}>
      {words.chip.text}
    </Chip>
  );
  const useTitle = newer ? "Look at the newer one first" : undefined;
  const nowTitle = onStream ? "On stream now" : "As it is now";

  return (
    <Dialog ref={dialog} size="xwide" question className="dialog look-sug" labelledBy={`${ids}-title`} describedBy={`${ids}-where`} onClose={onClose}>
      <div className="row look-sug-head">
        <Icon name="sparkle" size="lg" />
        <div className="grow">
          <h2 id={`${ids}-title`}>{suggestionTitle(s)}</h2>
          <p className="small" id={`${ids}-where`}>
            {whereText(s, Date.now(), { inUse, alerts: current?.alerts })}
          </p>
        </div>
        <Chip icon="lock">Your stream hasn't changed</Chip>
      </div>
      <div className="look-sug-body">
        {s.note && (
          <div className="look-said">
            <span className="small dim">In the assistant's own words</span>
            <p>“{s.note}”</p>
          </div>
        )}
        <div role="status" className="look-sug-news">
          {newer && (
            <Banner
              tone="warn"
              icon="refresh"
              title={`${assistant.name} has just sent a newer version of this`}
              text="What you see below is still the one you were looking at. Look at the newer one before you decide."
              asWritten
              actions={<Button label="Show the newer one" size="sm" onClick={() => void load()} />}
            />
          )}
          {answeredElsewhere && (
            <Banner tone="info" title="This isn't waiting any more" text="It was answered in another window, or its theme or its assistant was removed." />
          )}
          {refused && !newer && <Banner tone="warn" title="Not done" text={refused} asWritten />}
          {s.changedSince && !refused && (
            <Banner
              tone="info"
              title={`${name} has changed since this was suggested`}
              text="It is compared with the HTML as it is now. Using it puts the assistant's in its place."
              asWritten
            />
          )}
        </div>
        {forAlerts ? (
          <AlertsCompared
            place={s.home.place}
            now={now ? { id: now.look, hash: now.hash } : "built-in"}
            suggested={{ id: s.id, hash: s.hash }}
            name={name}
            nowTitle={nowTitle}
            theme={theme}
            onDrawn={setDrawn}
          >
            {chip}
          </AlertsCompared>
        ) : (
          <>
            <div className="look-cmp">
              <div className="col">
                <h3 className="ovs-cap">{nowTitle}</h3>
                <div className="look-stage">
                  <Preview type={s.type} frame={now} widget={widget} theme={theme} {...sample} label={`${name}, ${nowTitle.toLowerCase()}`} />
                </div>
              </div>
              <div className="col">
                <h3 className="ovs-cap">Suggested</h3>
                <div className="look-stage">
                  <Preview type={s.type} frame={{ look: s.id, hash: s.hash }} widget={widget} theme={theme} {...sample} label={`${name}, as suggested`} />
                </div>
              </div>
            </div>
            <div className="row wrap look-try">
              <span className="label">Try on both</span>
              {SAMPLES_FOR[s.type].map((t) => (
                <Button key={t.sample} label={t.label} icon={t.icon} size="sm" onClick={() => setSample((was) => ({ sample: t.sample, turn: was.turn + 1 }))} />
              ))}
              <span className="spacer" />
              {chip}
            </div>
          </>
        )}
        {check.ok && failed && <Banner tone="bad" title="This can't be used" text={`${failed}.`} />}
        {check.ok && unseen && <Banner tone="warn" title={unseen.title} text={`${unseen.text}.`} />}
        {words.banner && <Banner tone={words.banner.tone} title={words.banner.title} text={words.banner.text} asWritten />}
        <div className="row">
          <h3 className="ovs-cap grow">What changes in the code</h3>
          <Segmented label="Code" options={[{ label: "HTML" }, { label: "CSS" }]} value={code} onChange={setTab} />
        </div>
        <div className="look-diff" tabIndex={0} role="region" aria-label="Lines that change">
          <div>
            {lines.length === 0 ? (
              <span className="d gap">Nothing is different here</span>
            ) : (
              lines.map((l, n) => (
                <Fragment key={n}>
                  {l.kind === "gap" ? (
                    <span className="d gap">…</span>
                  ) : (
                    <span className={l.kind === "same" ? "d" : `d ${l.kind}`}>
                      {l.kind !== "same" && <span className="sr-only">{l.kind === "add" ? "Added: " : "Taken out: "}</span>}
                      {l.text || " "}
                    </span>
                  )}
                </Fragment>
              ))
            )}
          </div>
        </div>
        {content.files.length > 0 && <p className="small muted">Pictures and fonts from your media library: {content.files.map((f) => f.name).join(", ")}</p>}
      </div>
      <div className="row end look-sug-foot">
        <Button
          label="Open in the editor"
          icon="edit"
          variant="ghost"
          title="Keeps it as unsaved changes in the theme. Your stream doesn't change"
          disabled={busy || closed || (current?.held ?? false)}
          onClick={() => void keep()}
        />
        <span className="spacer" />
        <Button label="Don't use it" variant="ghost" disabled={busy || closed} onClick={() => void turnDown()} />
        <Button label="Decide later" ref={autofocus} onClick={() => dialog.current?.close("later")} />
        <Button
          label={onStream ? "Use on stream" : `Use it in ${themeName}`}
          asWritten
          variant="primary"
          busy={busy}
          disabled={closed || !check.ok || trying || failed !== null || (current?.held ?? false)}
          title={useTitle ?? (trying ? "Drawing it as every kind of alert first" : undefined)}
          onClick={() => void use()}
        />
      </div>
      {confirmDialog}
    </Dialog>
  );
}
