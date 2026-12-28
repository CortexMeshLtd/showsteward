/**
 * The alert editor, simple view: mock-up S-10 (docs/v2/mockups/studio.html, section "S-10 alert
 * editor"). Crumbs, name and On switch; Animation, Message, Sound, How long it stays, variations
 * and Advanced on the left; Preview (the real player), Play, Test in OBS and the sample viewer on
 * the right; save state, Reset to built-in and Done along the bottom. Changes save by themselves;
 * the Core checks every value and its words are shown as they are.
 *
 * Decision 62 (mock-up docs/v2/audit/mockups/alerts-editor-frame.html): Main line and Second line are
 * text boxes that grow, each with a fit guide worked out from what the preview's card did with the
 * sample's words, and an amber note under the preview names a line the card cut or made too small
 * (UX-062). Amount variations show as one line under the animation (UX-124) and as one "Variations"
 * check in Advanced (UX-065).
 *
 * The Sound row (sound-picker.tsx, shared with the command editor) takes a file from the media
 * library or a new one (the asset picker), and "Listen" plays it in the window. "Edit in Animation
 * Studio" opens the streamer's own animation in the Studio, or copies a built-in and switches the
 * alert to the copy (edit-in-studio.ts). Advanced's "Add a trigger / check / action" and "Open in
 * the rule editor" save what is waiting, then open the alert's rule in the rule editor (S-17).
 *
 * "How it looks" (S-O77, alert-looks/alert-look-part.tsx, decision 76) says where the card the words sit on comes from, and
 * opens the theme editor on it. An animation with a card has the time line under its preview in place of Play.
 *
 * "Read aloud" (decision record 40, mock-up "S-10-read") sits under Sound, off to start with: it
 * reads after the animation, before the next alert, with "Only for at least N" for alerts with an
 * amount; the preview then shows "Then read:".
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { alertPlays, defaultReadAloudStep, type Alert, type AlertPreview, type AlertReadAloud, type LookSummary, type Rule } from "@showsteward/protocol";
import { Banner, Button, Chip, EditorFooter, Icon, InsertChips, PageHeader, Segmented, SettingRow, Switch, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { failureText, insertAt, readNumber, savedText } from "../commands/commands-format.js";
import { gameCurrencyName } from "../points/points-format.js";
import { PlayButton, PreviewStage } from "./alert-preview.js";
import { AnimationPicker } from "./alert-picker.js";
import { AlertLookFailed } from "../alert-looks/alert-look-failed.js";
import { AlertLooksCard, LookedAlert } from "../alert-looks/alert-look-part.js";
import { leavesOut, lookById, showing } from "../alert-looks/alert-looks-format.js";
import { AlertArt } from "./alert-art.js";
import { TimeLine, useAlertClock } from "../alert-looks/time-line.js";
import { useLookSource } from "../overlays/widget-looks.js";
import { openInStudio, useEditInStudio } from "./edit-in-studio.js";
import { openRuleEditor, ruleRoute, type RuleAdd } from "../rules/rule-routes.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { useFormSaver } from "../shell/form-saver.js";
import { ChangedElsewhere, clashReason } from "../shell/newer-version.js";
import { SoundPicker } from "./sound-picker.js";
import {
  animationFacts,
  fitGuide,
  fitNotes,
  hasViewerWords,
  missingAnimation,
  playBlocked,
  readSample,
  ruleBlocks,
  sampleFields,
  sampleLayout,
  several,
  secondLineHelp,
  secondsWords,
  sharesDonationCard,
  soundChoice,
  soundOf,
  swapLines,
  variationsHeading,
  variationsLine,
  variationsSummary,
  type LineFit,
  type PreviewStatus,
  type SampleField,
} from "./alerts-format.js";
import { alertLabel, animationById } from "./alerts-list.js";
import type { AlertsData, AlertsMemory, AlertsReady } from "./alerts-view.js";
import { alertHasMessage, amountUnit } from "../read-aloud/read-aloud-format.js";
import { Readout, sampleText, useCleanedUp } from "../read-aloud/read-aloud-preview.js";
import { ReadAloudStepCard, useReadAloud } from "../read-aloud/read-aloud-step.js";

const NO_LOOKS: readonly LookSummary[] = [];
const AUTOSAVE_MS = 600;
const PREVIEW_MS = 250;

/** The form's values, as the Core takes them. */
interface Values {
  animation: string;
  mainLine: string;
  secondLine: string;
  showMessage: boolean;
  sound: string;
  volume: number;
  durationMode: "animation" | "fixed";
  seconds: string;
  /** S-10 "Read aloud"; null when it is off. */
  readAloud: AlertReadAloud | null;
  /** "Only for at least", as typed; empty for any amount. */
  minAmount: string;
  /** Big heist's "Only for" (S-10-wins), the points taken home as typed; empty for the other alerts. */
  onlyFor: string;
}

const valuesOf = (alert: Alert): Values => ({
  animation: alert.animation,
  mainLine: alert.mainLine,
  secondLine: alert.secondLine,
  showMessage: alert.showMessage,
  sound: soundChoice(alert.sound),
  volume: Math.round(alert.volume * 100),
  durationMode: alert.duration.mode,
  seconds: alert.duration.mode === "fixed" ? String(alert.duration.ms / 1000) : "",
  readAloud: alert.readAloud ?? null,
  minAmount: alert.readAloud?.minAmount == null ? "" : String(alert.readAloud.minAmount),
  onlyFor: alert.onlyFor == null ? "" : String(alert.onlyFor),
});

/** What this form edits is the same in both, so neither changes the other. */
const sameForm = (a: Alert, b: Alert): boolean => a.editable === b.editable && JSON.stringify(valuesOf(a)) === JSON.stringify(valuesOf(b));

/** What "Listen" is playing, in the window's sound player. */
const LISTEN_KEY = "alert-editor-listen";

const navigate = (hash: string): void => {
  location.hash = hash;
};

function Sect({ heading, children }: { heading?: string; children: ReactNode }): ReactElement {
  return (
    <div className="sect">
      {heading && <h2 className="sec-title">{heading}</h2>}
      {children}
    </div>
  );
}

/** A line is one line on the card: Enter does not start another, and pasted line breaks become spaces. */
const oneLine = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
  if (event.key === "Enter") event.preventDefault();
};
const flat = (text: string): string => text.replace(/\s*[\r\n]+\s*/g, " ");

/** The main line's fit guide (UX-062): a short bar of how full the card is, and the words; amber when the card had to shrink or cut it. */
function FitLine({ id, guide, fit, typed }: { id: string; guide: { text: string; warn: boolean }; fit: LineFit | undefined; typed: number }): ReactElement {
  const full = fit?.fits ? Math.min(100, Math.round((typed / fit.fits) * 100)) : null;
  return (
    <span className={guide.warn ? "help alerts-fit warn" : "help alerts-fit"} id={id}>
      {full !== null && (
        <span className="alerts-fit-bar" aria-hidden="true">
          <i style={{ width: `${full}%` }} />
        </span>
      )}
      <span>{guide.text}</span>
    </span>
  );
}

/** "10 variations for bigger cheers, from …" with its count in bold, as S-10's mock-up draws it. */
function VariationsWords({ text }: { text: string }): ReactElement {
  const [, count = "", rest = text] = /^(\d[\d,]* variations?)(.*)$/.exec(text) ?? [];
  return (
    <span className="grow small">
      {count && <b>{count}</b>}
      {rest}
    </span>
  );
}

export function AlertEditor({ id, alerts, memory }: { id: string; alerts: AlertsData; memory: AlertsMemory }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [alert, setAlert] = useState<Alert | null>(null);
  const [data, setData] = useState<AlertsReady | null>(alerts.data());
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const [got] = await Promise.all([bridge.request("alerts.get", { id }), alerts.data() ? null : alerts.load()]);
        if (!current) return;
        setData(alerts.data());
        setAlert(got);
      } catch (err) {
        if (!current) return;
        const code = typeof err === "object" && err !== null && "code" in err ? String(err.code) : "";
        if (code === "bad_request" || code === "not_found") {
          toaster.show({ kind: "problem", title: "That alert no longer exists" });
          navigate("#alerts");
          return;
        }
        setFailed(failureText(err, "change"));
      }
    })();
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads the alert once for each one opened: again would throw away what is being edited
  }, [id]);
  // The catalogue read again (the window came back from the Studio): the animation's name follows it.
  useEffect(() => {
    if (alerts.state.kind === "ready") setData(alerts.state.data);
  }, [alerts.state]);

  if (failed) {
    return (
      <section className="alerts-page" aria-labelledby="alert-failed-title">
        <PageHeader title="Alert" headingId="alert-failed-title" crumbs={studioCrumbs("alerts", { label: "Alert" })} />
        <Banner
          tone="warn"
          title="This alert could not be loaded"
          text={failed}
          asWritten
          actions={
            <a className="btn sm" href="#alerts">
              Back to Alerts
            </a>
          }
        />
      </section>
    );
  }
  if (!alert || !data) {
    return (
      <section className="alerts-page" aria-label="Alert">
        <div className="empty">
          <span className="spinner" aria-hidden="true" />
          <p>Loading the alert…</p>
        </div>
      </section>
    );
  }
  return <EditorForm initial={alert} data={data} memory={memory} reload={alerts.load} refresh={alerts.refresh} />;
}

function EditorForm({
  initial,
  data,
  memory,
  reload,
  refresh,
}: {
  initial: Alert;
  data: AlertsReady;
  memory: AlertsMemory;
  reload: () => Promise<void>;
  refresh: () => Promise<void>;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const editInStudio = useEditInStudio();
  const uid = useId();
  const ids = {
    title: `alert-ed-title-${uid}`,
    facts: `alert-anim-facts-${uid}`,
    main: `alert-main-${uid}`,
    second: `alert-second-${uid}`,
    secondHelp: `alert-second-help-${uid}`,
    mainHelp: `alert-main-help-${uid}`,
    sound: `alert-sound-${uid}`,
    seconds: `alert-seconds-${uid}`,
    advanced: `alert-adv-${uid}`,
  };
  const { catalogue } = data;
  const info = catalogue.types.find((t) => t.key === initial.type);
  const id = initial.id;
  // Decision record 60: Big heist's words name the heist's currency, as the streamer called it (S-51).
  const pointsState = useTopic("points.state");
  const gamesState = useTopic("games.state");
  const heistPoints = gameCurrencyName(pointsState, gamesState, "heist");
  const heistPointsRef = useRef(heistPoints);
  heistPointsRef.current = heistPoints;

  const [values, setValues] = useState<Values>(() => valuesOf(initial));
  const [enabled, setEnabled] = useState(initial.enabled);

  const [, setTick] = useState(0);
  const [advanced, setAdvanced] = useState(false);
  const [picker, setPicker] = useState(false);
  const [backdrop, setBackdrop] = useState<"game" | "plain">("game");
  const [preview, setPreview] = useState<AlertPreview | null>(null);
  const [previewNote, setPreviewNote] = useState<string | null>(null);
  const [playCount, setPlayCount] = useState(0);
  const [stageStatus, setStageStatus] = useState<PreviewStatus>("loading");
  /** How the preview's card fits the lines, as it will on stream (UX-062). */
  const [fits, setFits] = useState<LineFit[]>([]);
  const [sample, setSampleState] = useState<Record<string, string>>(
    () => memory.samples.get(id) ?? Object.fromEntries(sampleFields(info?.sample ?? {}, initial.type).map((f) => [f.key, f.value])),
  );
  const [doneBusy, setDoneBusy] = useState(false);
  const readAloudState = useReadAloud();
  const looks = useTopic("alertLooks.state");
  const allLooks = useTopic("widgetLooks.state")?.looks ?? NO_LOOKS;
  const clock = useAlertClock();

  const latest = useRef(values);
  latest.current = values;
  const sampleRef = useRef(sample);
  sampleRef.current = sample;
  const previewTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const titleEl = useRef<HTMLHeadingElement>(null);
  const problemEl = useRef<HTMLDivElement>(null);
  const mainBox = useRef<HTMLTextAreaElement>(null);
  const secondBox = useRef<HTMLTextAreaElement>(null);
  const lastLine = useRef<"main" | "second">("main");
  const [caret, setCaret] = useState<{ box: "main" | "second"; at: number } | null>(null);
  useLayoutEffect(() => {
    if (!caret) return;
    const box = caret.box === "main" ? mainBox.current : secondBox.current;
    box?.focus();
    box?.setSelectionRange(caret.at, caret.at);
  }, [caret]);

  /** The alert is the one it was opened as, or saved as last: what a save is made from. */
  const { saver, checkNewer } = useFormSaver<Alert>(bridge, {
    delayMs: AUTOSAVE_MS,
    opened: initial,
    clash: clashReason("alert"),
    stamp: (a) => a.updated,
    same: sameForm,
    readOnly: (a) => a?.editable === false,
    read: () => bridge.request("alerts.get", { id }),
    send: (from) => {
      const v = latest.current;
      let readAloud = v.readAloud;
      if (readAloud) {
        const min = v.minAmount.trim() === "" ? null : Number(v.minAmount.trim());
        if (min !== null && !(Number.isFinite(min) && min >= 0))
          return { why: 'Read aloud: enter the amount after "at least" as 0 or more, using digits only, or leave it empty for any.' };
        readAloud = { ...readAloud, minAmount: min };
      }
      // Lesson 5: "Only for" goes back only when it was changed from the value it started at.
      let onlyFor: number | undefined;
      const least = info?.onlyFor?.min;
      if (least !== undefined && v.onlyFor.trim() !== valuesOf(from ?? initial).onlyFor) {
        const n = Number(v.onlyFor.replace(/[,\s]/g, ""));
        if (v.onlyFor.trim() === "" || !Number.isInteger(n) || n < least)
          return {
            why: `Only for: enter the ${heistPointsRef.current} taken home as a whole number, ${least.toLocaleString("en-GB")} or more, using digits only.`,
          };
        onlyFor = n;
      }
      const sound = soundOf(v.sound);
      let duration: Alert["duration"] = { mode: "animation" };
      if (v.durationMode === "fixed") {
        const s = readNumber(v.seconds, "a number of seconds");
        if (!s.ok) return { why: s.error };
        duration = { mode: "fixed", ms: Math.round(s.value * 1000) };
      }
      return bridge.request("alerts.save", {
        alert: {
          id,
          animation: v.animation,
          mainLine: v.mainLine,
          secondLine: v.secondLine,
          showMessage: v.showMessage,
          ...(sound ? { sound } : {}),
          volume: v.volume / 100,
          duration,
          readAloud,
          ...(onlyFor === undefined ? {} : { onlyFor }),
        },
        ...(from?.updated === undefined ? {} : { readAt: from.updated }),
      });
    },
    saved: () => {
      void reload();
      previewSoon();
    },
    show: (version) => {
      latest.current = valuesOf(version);
      setValues(latest.current);
      setEnabled(version.enabled);
      previewSoon();
    },
    adopt: (version) => {
      setEnabled(version.enabled);
      previewSoon();
    },
  });
  const alert = saver.version ?? initial;
  const { state: saveState, problem, clash } = saver;

  const editable = alert.editable;
  const option = animationById(data, values.animation);
  const groupLabel = catalogue.groups.find((g) => g.id === option?.group)?.label;
  const label = alertLabel(alert, info);

  // The card it has now. With HTML of the streamer's own, the preview is that, and a line says where its words go in it.
  const now = looks?.alerts.find((a) => a.id === id);
  const drawn = now?.hasCard ? showing(allLooks, now.now) : "built-in";
  const look = typeof drawn === "object" ? lookById(allLooks, drawn.id) : null;
  const lookSource = useLookSource(look);

  // ---------- preview ----------
  async function refreshPreview(): Promise<void> {
    try {
      const next = await bridge.request("alerts.preview", { id, sample: readSample(sampleRef.current) });
      if (saver.left) return;
      setPreview(next);
      setPreviewNote(null);
    } catch (err) {
      if (saver.left) return;
      setPreview(null);
      setPreviewNote(failureText(err, "change"));
    }
  }
  const previewSoon = (): void => {
    clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(() => void refreshPreview(), PREVIEW_MS);
  };
  useEffect(() => {
    void refreshPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the first preview; each change asks for its own
  }, []);

  // ---------- saving ----------
  function changed(next: Partial<Values>, now = false): void {
    latest.current = { ...latest.current, ...next };
    setValues(latest.current);
    saver.changed(now);
  }

  /** Saves what was typed here over the newer version. */
  async function keepMine(): Promise<void> {
    if (!(await saver.keepMine())) problemEl.current?.focus();
  }

  /** Saves for a button that was pressed: when it can't, the note in red is gone to. */
  async function save(): Promise<boolean> {
    const ok = await saver.save(true);
    if (!ok) problemEl.current?.focus();
    return ok;
  }

  // Leaving saves what is waiting, and asks only when that can't be done.
  useLeaveGuard({
    name: () => `the ${label} alert`,
    dirty: saver.dirty,
    quiet: true,
    save: async () => (await saver.save(false)) || saver.why,
  });

  useEffect(() => {
    const tick = setInterval(() => {
      if (saver.savedAt !== null && !saver.edited() && !saver.busy()) setTick((n) => n + 1);
    }, 15_000);
    return () => clearInterval(tick);
  }, [saver]);

  useEffect(() => () => clearTimeout(previewTimer.current), []);

  useLayoutEffect(() => {
    titleEl.current?.focus({ preventScroll: true });
  }, []);

  async function setOn(on: boolean): Promise<void> {
    setEnabled(on);
    try {
      const saved = await bridge.request("alerts.setEnabled", { id, enabled: on });
      if (saver.busy()) checkNewer(true);
      else saver.seen(saved);
      void reload();
    } catch (err) {
      setEnabled(!on);
      toaster.show({
        kind: "problem",
        title: on ? `Could not switch the ${label} alert on` : `Could not switch the ${label} alert off`,
        text: failureText(err, "change"),
      });
    }
  }

  async function reset(): Promise<void> {
    // What waits is saved first, so Undo brings it back as well. What can't be saved goes with the reset.
    if (saver.dirty() && !saver.clash) await saver.save(false);
    await saver.settle();
    try {
      // The whole rule, so Undo also brings back the variations and anything made in the rule editor.
      const { rule: before } = await bridge.request("rules.get", { id });
      const saved = await bridge.request("alerts.reset", { id });
      saver.take(saved);
      toaster.show({
        kind: "done",
        title: `${saved.name} put back to how it came`,
        action: { label: "Undo", run: () => void undoReset(before) },
      });
      void reload();
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not reset the ${label} alert`, text: failureText(err, "change") });
      // What was waiting still is.
      saver.soon();
    }
  }

  async function undoReset(before: Rule): Promise<void> {
    try {
      await bridge.request("rules.save", { rule: { ...before, enabled: (saver.version ?? before).enabled } });
      if (!saver.left) saver.take(await bridge.request("alerts.get", { id }));
      toaster.show({ kind: "done", title: `${before.name} is back as you had it` });
      void reload();
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not bring back the ${label} alert`, text: failureText(err, "change") });
    }
  }

  async function test(): Promise<void> {
    try {
      const result = await bridge.request("alerts.test", { id, sample: readSample(sampleRef.current) });
      if (result.played.length) toaster.show({ kind: "done", title: `Test ${label.toLowerCase()} sent to your overlay in OBS`, text: result.message });
      else toaster.show({ kind: "warning", title: `The ${label} alert was not tested`, text: result.message });
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not test the ${label} alert`, text: failureText(err, "change") });
    }
  }

  /** Saves what is waiting, then opens this alert's rule in the rule editor, at "Add ..." if asked. */
  async function openRules(add: RuleAdd | null = null): Promise<void> {
    const ok = await save();
    if (ok) await openRuleEditor(bridge.windows, ruleRoute(id, add));
  }

  async function finish(): Promise<void> {
    setDoneBusy(true);
    const ok = await save();
    setDoneBusy(false);
    if (ok) navigate("#alerts");
  }

  function setSample(key: string, value: string): void {
    const next = { ...sampleRef.current, [key]: value };
    sampleRef.current = next;
    setSampleState(next);
    memory.samples.set(id, next);
    previewSoon();
  }

  // A line typed into is saved on leaving it, at once.
  const focusValues = useRef(new WeakMap<Element, string>());
  const commit = {
    onFocus: (event: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => focusValues.current.set(event.currentTarget, event.currentTarget.value),
    onBlur: (event: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (focusValues.current.get(event.currentTarget) !== event.currentTarget.value) saver.soon();
    },
  };

  // ---------- pieces ----------
  const statusText =
    saveState === "saving" || saveState === "pending"
      ? "Saving…"
      : saveState === "failed"
        ? "Not saved: see the note in red above"
        : saver.savedAt !== null
          ? savedText(saver.savedAt, Date.now())
          : "All changes saved";

  const head = (
    <div className="cmd-ed-head">
      <PageHeader
        crumbs={studioCrumbs("alerts", { label, asWritten: true })}
        title={
          <>
            {info && <Icon name={info.icon} size="lg" />} {alert.name}
          </>
        }
        headingId={ids.title}
        headingRef={titleEl}
        lead={info ? <>{alertPlays(info, heistPoints)}</> : null}
        actions={<Switch label="Alert on" words on={enabled} onChange={(on) => void setOn(on)} />}
      />
      {alert.problem && <Banner tone="warn" title="This alert cannot play yet" text={alert.problem} asWritten className="alerts-banner" />}
      {!editable && (
        <Banner
          tone="warn"
          title="Changed in the rule editor"
          text="This alert was changed in the rule editor in a way this form cannot show, so it cannot be changed here. Reset to built-in makes it a plain alert again."
          className="alerts-banner"
          actions={<Button label="Open in the rule editor" size="sm" onClick={() => void openRules()} />}
        />
      )}
      <AlertLookFailed state={looks} looks={allLooks} alert={id} type={alert.type} onTest={() => void test()} />
      {clash && <ChangedElsewhere what="alert" onShow={() => saver.take(clash)} onKeep={clash.editable ? () => void keepMine() : null} />}
    </div>
  );

  // A chip keeps the focus (and the caret) in the line last typed in: its press does not take the focus.
  const chips = (
    <div className="alerts-vars" onMouseDown={(event) => (event.target as Element).closest(".var") && event.preventDefault()}>
      <InsertChips
        first={5}
        lead="Insert"
        values={(info?.variables ?? []).map((v) => ({ token: `{${v.name}}`, help: v.description }))}
        onInsert={(token) => {
          const which = lastLine.current;
          const box = which === "main" ? mainBox.current : secondBox.current;
          const text = which === "main" ? values.mainLine : values.secondLine;
          const next = insertAt(text, box?.selectionStart ?? null, box?.selectionEnd ?? null, token);
          changed(which === "main" ? { mainLine: next.value } : { secondLine: next.value });
          setCaret({ box: which, at: next.caret });
        }}
      />
    </div>
  );

  // The fit guide under each line, and the amber notes under the preview, from what the preview's card
  // did with the sample's words (UX-062).
  const setName = catalogue.sets.find((s) => s.id === option?.set)?.name;
  const card = setName ? `the ${setName} card` : "the card";
  /** With HTML of the streamer's own there is no built-in card to fit: how the line is written in the HTML, or that it isn't in there. */
  const inLook = (line: "main" | "second", written: string): { text: string; warn: boolean } =>
    look && leavesOut(lookSource?.html ?? null, line, written)
      ? { text: `Your HTML doesn't show this line: there is no {${line}} in it.`, warn: true }
      : { text: `${written.length} characters. Shows as {${line}} in your HTML.`, warn: false };
  const mainFit = look ? undefined : fits.find((f) => f.line === "main");
  const mainGuide = look ? inLook("main", values.mainLine) : fitGuide("main", values.mainLine, mainFit, card);
  const secondGuide = look
    ? inLook("second", values.secondLine)
    : fitGuide(
        "second",
        values.secondLine,
        fits.find((f) => f.line === "second"),
        card,
      );
  const notes = look ? [] : fitNotes(fits);

  const basis = info?.variationBy ?? null;
  // Amount variations show as one line under the animation (UX-124); with none yet, or per reward, they
  // keep their own section further down.
  const amountBasis = basis !== null && basis !== "per-reward" && alert.variations.length > 0 ? basis : null;
  const variationsSect =
    basis === null || amountBasis !== null ? null : basis === "per-reward" ? (
      <Sect>
        <div className="row">
          <div className="grow">
            <h2 className="sec-title">{variationsHeading(alert.type, basis)}</h2>
            <p className="small muted">Each reward can have its own animation, set on the Channel rewards screen.</p>
          </div>
          <Button label="Set per reward" size="sm" onClick={() => void openInStudio(bridge, "#rewards").catch(() => undefined)} />
        </div>
      </Sect>
    ) : (
      <Sect>
        <div className="row">
          <div className="grow">
            <h2 className="sec-title">{variationsHeading(alert.type, basis)}</h2>
            <p className="small muted">{variationsSummary(alert.type, basis, alert.variations, alert.currency)}</p>
          </div>
          <a className="btn sm" href={`#alerts/${encodeURIComponent(id)}/variations`}>
            Edit variations
          </a>
        </div>
      </Sect>
    );

  const blocks = info
    ? ruleBlocks(info, {
        animationName: option?.name ?? missingAnimation(values.animation).name,
        withSound: values.sound === "none" ? false : values.sound === "animation" ? Boolean(option?.sound) : true,
        variations: alert.variations,
        currency: alert.currency,
        onlyFor: alert.onlyFor,
        points: heistPoints,
      })
    : null;
  const block = (b: { title: string; detail: string | null; variations?: true }, key: string, n?: number): ReactElement => (
    <div className="blk" key={key}>
      {n !== undefined && <span className="n">{String(n)}</span>}
      <div className="grow">
        <b>{b.title}</b>
        {b.detail && <div className="small muted">{b.detail}</div>}
        {b.variations && (
          <a className="small alerts-blk-link" href={`#alerts/${encodeURIComponent(id)}/variations`}>
            Edit variations
          </a>
        )}
      </div>
    </div>
  );
  const ruleCol = (icon: "zap" | "filter" | "play", heading: string, content: ReactNode, add: string, kind: RuleAdd): ReactElement => (
    <div className="rule-col">
      <div className="row">
        <Icon name={icon} size="sm" />
        <h3>{heading}</h3>
      </div>
      {content}
      <Button label={add} icon="plus" variant="ghost" size="sm" onClick={() => void openRules(kind)} />
    </div>
  );

  const fixed = values.durationMode === "fixed";
  // ---------- Read aloud (decision record 40) ----------
  const ra = values.readAloud;
  const variableNames = (info?.variables ?? []).map((v) => v.name);
  const hasMessage = alertHasMessage(variableNames);
  const unit = amountUnit(alert.type, alert.currency);
  // One setting row with its switch, and what it opens under it: one "Read aloud" title (ALR-05, ALR-15).
  const readAloudSect = (
    <div className="sect ra-alert">
      <SettingRow
        title="Read aloud"
        text="Reads after the animation, before the next alert"
        className="ra-only"
        control={(names) => (
          <span className="row alerts-ra-control">
            {ra && <Chip icon="tv">Viewers hear it</Chip>}
            <Switch
              {...names}
              on={ra !== null}
              disabled={!editable}
              onChange={(on) =>
                changed(
                  {
                    readAloud: on
                      ? {
                          ...defaultReadAloudStep(readAloudState?.settings),
                          read: hasMessage ? "message" : "words",
                          text: hasMessage ? "" : values.mainLine,
                          minAmount: null,
                        }
                      : null,
                    minAmount: "",
                  },
                  true,
                )
              }
            />
          </span>
        )}
        more={
          ra && (
            <>
              {unit && (
                <SettingRow
                  title="Only for"
                  text={`Smaller ${several(alert.type)} play the alert without reading`}
                  className="ra-only"
                  control={(names) => (
                    <span className="row alerts-only-for">
                      <span className="small muted">at least</span>
                      <input
                        {...names}
                        id={`${uid}-ra-min`}
                        className="input num ra-num-box"
                        type="text"
                        inputMode="decimal"
                        placeholder="any"
                        disabled={!editable}
                        value={values.minAmount}
                        onChange={(event) => changed({ minAmount: event.currentTarget.value })}
                      />
                      <span className="small muted">{unit}</span>
                    </span>
                  )}
                />
              )}
              <ReadAloudStepCard
                titled={false}
                step={ra}
                state={readAloudState}
                messageLabel="Their message"
                messageToken="{message}"
                wordsStart={values.mainLine}
                variables={(variableNames.length ? variableNames : ["user"])
                  .filter((v) => !(v === "bits" && variableNames.includes("amount")))
                  .map((v) => `{${v}}`)}
                noMessage={hasMessage ? undefined : "This alert has no message of the viewer's to read."}
                disabled={!editable}
                onChange={(next, now) => changed({ readAloud: { ...next, minAmount: ra.minAmount } }, now)}
              />
            </>
          )
        }
      />
    </div>
  );

  const main = (
    <fieldset className="alerts-form" disabled={!editable}>
      <legend className="sr-only">{alert.name}</legend>
      <div ref={problemEl} className="cmd-problem" role="alert" tabIndex={-1}>
        {problem && <p className="error">{problem}</p>}
      </div>
      <Sect heading="Animation">
        <div className="card row alerts-anim-card">
          <AlertArt animation={option} alert={alert.type} look={drawn} icon={info?.icon ?? "film"} width={128} iconSize="lg" />
          <div className="grow">
            <b>{option?.name ?? missingAnimation(values.animation).name}</b>
            <div className="small muted" id={ids.facts}>
              {animationFacts(option, groupLabel, values.animation)}
            </div>
            {sharesDonationCard(alert.type, option) && <div className="small dim alerts-anim-note">The same card as Donation, with its own words.</div>}
          </div>
          <div className="col alerts-anim-actions">
            <Button label="Change" size="sm" onClick={() => setPicker(true)} />
            <Button
              label="Edit in Animation Studio"
              variant="ghost"
              size="sm"
              title={
                option
                  ? option.builtIn
                    ? "Makes your own copy to edit"
                    : "Opens it in Animation Studio"
                  : "There is no animation here to edit. Press Change to pick another."
              }
              aria-disabled={option ? undefined : "true"}
              aria-describedby={option ? undefined : ids.facts}
              onClick={() =>
                option &&
                void editInStudio({
                  id: values.animation,
                  option,
                  what: "alert",
                  lane: "alerts",
                  ownSoundVolume: values.sound === "animation" ? values.volume / 100 : null,
                  use: (copy) => changed({ animation: copy }, true),
                  refresh,
                })
              }
            />
          </div>
        </div>
        {amountBasis && (
          <div className="row alerts-var-line">
            <Icon name="layers" size="sm" />
            <VariationsWords text={variationsLine(alert.type, amountBasis, alert.variations, alert.currency)} />
            <a className="btn sm" href={`#alerts/${encodeURIComponent(id)}/variations`}>
              Edit variations
            </a>
          </div>
        )}
      </Sect>
      {looks && (
        <AlertLooksCard
          state={looks}
          looks={allLooks}
          alert={alert}
          label={label}
          animation={option?.name ?? missingAnimation(values.animation).name}
          disabled={!editable}
          before={async () => void (saver.dirty() && !saver.clash && (await saver.save(false)))}
        />
      )}
      <Sect heading="Message">
        <div className="field">
          <label htmlFor={ids.main}>Main line</label>
          <textarea
            ref={mainBox}
            className="input var-text-box alerts-line-box"
            id={ids.main}
            rows={2}
            autoComplete="off"
            maxLength={catalogue.limits.maxLineLength}
            aria-describedby={ids.mainHelp}
            value={values.mainLine}
            onKeyDown={oneLine}
            onFocus={(event) => {
              lastLine.current = "main";
              commit.onFocus(event);
            }}
            onBlur={commit.onBlur}
            onChange={(event) => changed({ mainLine: flat(event.currentTarget.value) })}
          />
          <FitLine id={ids.mainHelp} guide={mainGuide} fit={mainFit} typed={values.mainLine.length} />
        </div>
        <div className="field">
          <label htmlFor={ids.second}>Second line</label>
          <textarea
            ref={secondBox}
            className="input var-text-box alerts-line-box"
            id={ids.second}
            rows={2}
            autoComplete="off"
            maxLength={catalogue.limits.maxLineLength}
            aria-describedby={ids.secondHelp}
            value={values.secondLine}
            onKeyDown={oneLine}
            onFocus={(event) => {
              lastLine.current = "second";
              commit.onFocus(event);
            }}
            onBlur={commit.onBlur}
            onChange={(event) => changed({ secondLine: flat(event.currentTarget.value) })}
          />
          <span className={secondGuide.warn ? "help alerts-fit warn" : "help alerts-fit"} id={ids.secondHelp}>
            {[secondLineHelp(alert.type), secondGuide.text].filter(Boolean).join(" ")}
          </span>
        </div>
        {chips}
        {info && hasViewerWords(info.variables) && (
          <SettingRow
            toggles
            title="Show what the viewer wrote"
            text="When off, the alert plays with the name and amount only."
            control={(names) => <Switch {...names} on={values.showMessage} onChange={(on) => changed({ showMessage: on }, true)} />}
          />
        )}
      </Sect>
      {info?.onlyFor && (
        <Sect>
          <SettingRow
            title="Only for"
            text="Smaller heists are said in chat without an alert"
            control={(names) => (
              <span className="row alerts-only-for">
                <span className="small muted">at least</span>
                <input
                  id={`${uid}-only-for`}
                  className="input num ra-num-box"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  aria-label={`Fewest ${heistPoints} taken home`}
                  aria-describedby={names["aria-describedby"]}
                  value={values.onlyFor}
                  onChange={(event) => changed({ onlyFor: event.currentTarget.value })}
                />
                <span className="small muted">{heistPoints} taken home</span>
              </span>
            )}
          />
        </Sect>
      )}
      <Sect heading="Sound">
        <SoundPicker
          catalogue={catalogue}
          option={option}
          value={values.sound}
          volume={values.volume}
          id={ids.sound}
          listenKey={LISTEN_KEY}
          onChoose={(sound) => changed({ sound }, true)}
          onVolume={(volume) => changed({ volume })}
        />
        <p className="small dim">Music lowers itself while the alert plays, then comes back.</p>
        {!catalogue.soundFile.available && catalogue.soundFile.reason && <p className="small dim">{catalogue.soundFile.reason}</p>}
      </Sect>
      {alert.type !== "catch-up" && readAloudSect}
      <Sect heading="How long it stays">
        <div className="row">
          <Segmented
            label="How long it stays"
            value={fixed ? 1 : 0}
            onChange={(index) => {
              const toFixed = index === 1;
              changed(
                {
                  durationMode: toFixed ? "fixed" : "animation",
                  seconds: toFixed && !values.seconds ? String(Math.round((option?.durationMs ?? 6000) / 1000)) : values.seconds,
                },
                true,
              );
            }}
            options={[
              { label: "As long as the animation" },
              {
                label: "Set a time",
                ...(option && !option.lengthAdjustable
                  ? { unavailable: true, className: "is-later", tooltip: `"${option.name}" always plays for its own length.`, asWritten: true }
                  : {}),
              },
            ]}
          />
          {fixed ? (
            <>
              <input
                className="input num cmd-num"
                id={ids.seconds}
                type="text"
                inputMode="decimal"
                aria-label="Seconds it stays"
                autoComplete="off"
                value={values.seconds}
                onChange={(event) => changed({ seconds: event.currentTarget.value })}
                {...commit}
              />
              <span className="small muted">seconds</span>
            </>
          ) : (
            <span className="small muted num">{option ? secondsWords(option.durationMs) : ""}</span>
          )}
        </div>
        {/* S-O03: an alert with no time of its own takes the one its layout's Alerts widget sets (alertLengthMs). */}
        {!fixed && option?.lengthAdjustable && <p className="small dim">Unless the Alerts widget in your layout sets a time for it, in Widgets.</p>}
      </Sect>
      {variationsSect}
      <Sect>
        <button className="btn ghost cmd-adv-toggle" type="button" aria-expanded={advanced} aria-controls={ids.advanced} onClick={() => setAdvanced(!advanced)}>
          <Icon name="sliders" size="sm" />
          <span>Advanced</span>
          <Icon name="down" size="sm" />
        </button>
        <div className="col" id={ids.advanced} hidden={!advanced}>
          {advanced && blocks && (
            <>
              <p className="small muted">
                Every alert is a rule: Triggers start it, Checks decide whether it should run, Actions are what happens. The form above fills these in for you.
                Change them here only if you want something the form can't do.
              </p>
              <div className="rule">
                {ruleCol(
                  "zap",
                  "Triggers",
                  blocks.triggers.map((b, i) => block(b, `t${i}`)),
                  "Add a trigger",
                  "trigger",
                )}
                {ruleCol(
                  "filter",
                  "Checks",
                  blocks.checks.length ? blocks.checks.map((b, i) => block(b, `c${i}`)) : <p className="small dim">None: it plays every time.</p>,
                  "Add a check",
                  "check",
                )}
                {ruleCol(
                  "play",
                  "Actions",
                  blocks.actions.map((b, i) => block(b, `a${i}`, i + 1)),
                  "Add an action",
                  "action",
                )}
              </div>
              <div className="row">
                <Button label="Open in the rule editor" size="sm" onClick={() => void openRules()} />
                <span className="small dim">For delays, extra chat messages, OBS scene changes and more.</span>
              </div>
            </>
          )}
        </div>
      </Sect>
    </fieldset>
  );

  const samples = sampleLayout(sampleFields(info?.sample ?? {}, alert.type), alert.type);
  const sampleBox = (f: SampleField): ReactElement => (
    <div className="field" key={f.key}>
      <label htmlFor={`${uid}-sample-${f.key}`}>{f.label}</label>
      <input
        className={f.numeric ? "input num" : "input"}
        id={`${uid}-sample-${f.key}`}
        type="text"
        inputMode={f.numeric ? "decimal" : undefined}
        autoComplete="off"
        value={sample[f.key] ?? ""}
        onChange={(event) => setSample(f.key, event.currentTarget.value)}
      />
    </div>
  );

  // An animation with a card has a time line under it; a video, or a preview there is none of, has Play.
  const timeLine = now?.hasCard === true && preview !== null && previewNote === null && stageStatus !== "missing";
  const thenRead = useCleanedUp(values.readAloud ? sampleText(values.readAloud, sample, "message") : "", alert.type === "cheer");
  const aside = (
    <aside className="ed-side" aria-label="Preview">
      <div className="row">
        <h2 className="grow sec-title">Preview</h2>
        {!look && (
          <Segmented
            label="Preview background"
            value={backdrop === "game" ? 0 : 1}
            onChange={(i) => setBackdrop(i === 0 ? "game" : "plain")}
            options={[{ label: "On game" }, { label: "Plain" }]}
          />
        )}
      </div>
      {look ? (
        <LookedAlert state={looks!} looks={allLooks} alert={alert} label={label} clock={clock} />
      ) : (
        <>
          <PreviewStage
            preview={preview}
            backdrop={backdrop}
            playCount={playCount}
            note={previewNote}
            onStatus={setStageStatus}
            onFit={setFits}
            {...(timeLine ? { clock } : {})}
          />
          {timeLine && <TimeLine clock={clock} />}
        </>
      )}
      {notes.map((n) => (
        <Banner key={n.title} tone="warn" title={n.title} text={n.text} asWritten className="alerts-fit-note" />
      ))}
      {ra && <Readout lead="Then read:" said={thenRead} />}
      {ra && alert.type === "cheer" && <p className="small dim">The cheer itself ("Cheer500") is never read out.</p>}
      <div className="row">
        {!look && !timeLine && (
          <PlayButton why={playBlocked({ preview: preview !== null, note: previewNote, status: stageStatus })} onPlay={() => setPlayCount((n) => n + 1)} />
        )}
        <Button label="Test in OBS" icon="tv" onClick={() => void test()} />
      </div>
      <div className="card col alerts-sample">
        <h3 className="alerts-sample-title">{samples.heading}</h3>
        {samples.pairs.length > 0 && <div className="grid cmd-g2">{samples.pairs.map(sampleBox)}</div>}
        {samples.whole.map(sampleBox)}
        <p className="small dim">
          {look && "For Test in OBS: the preview above has a made-up viewer. "}Tests play on your overlay only. Nothing is sent to Twitch.
        </p>
      </div>
    </aside>
  );

  return (
    <section className="cmd-editor alerts-editor" aria-labelledby={ids.title}>
      <div className="cmd-ed-body">
        {head}
        <div className="ed">
          {main}
          {aside}
        </div>
      </div>
      <EditorFooter
        status={statusText}
        tone={saveState === "failed" ? "bad" : saveState === "saved" || saveState === "idle" ? "saved" : "quiet"}
        secondary={<Button label="Reset to built-in" variant="ghost" onClick={() => void reset()} />}
        primary={<Button label="Done" variant="primary" busy={doneBusy} onClick={() => void finish()} />}
      />
      {picker && (
        <AnimationPicker
          catalogue={catalogue}
          type={alert.type}
          current={values.animation}
          onClose={() => setPicker(false)}
          onPick={(next) => {
            const to = animationById(data, next);
            if (!to) return;
            const lines = swapLines({ main: values.mainLine, second: values.secondLine }, option, to);
            changed(
              {
                animation: next,
                mainLine: lines.main,
                secondLine: lines.second,
                ...(values.durationMode === "fixed" && !to.lengthAdjustable ? { durationMode: "animation" as const } : {}),
              },
              true,
            );
          }}
        />
      )}
    </section>
  );
}
