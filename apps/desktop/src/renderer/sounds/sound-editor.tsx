/**
 * S-57, adding and changing a sound (decision record 66), built to the approved mock-up (docs/v2/mockups/studio.html,
 * S-57): the sound or video and the part that plays, its volume, its name and how chat plays it, a channel point
 * reward (off at first), the small alert, where a video shows, and beside them a preview with Play and Test in OBS.
 *
 *   #sounds/new    the file first ("Add a sound": the media library or a file on this PC), then the editor; nothing
 *                  is saved until Add. Opened from S-13's "Make it a sound" filled in from the command, which the
 *                  Core deletes once the sound is saved (`fromCommand`).
 *   #sounds/<id>   one sound: changes save as they are made (`sounds.save`, one at a time, each made to what the Core
 *                  has by then, lesson 48), words and numbers as their box is left. A reward of its own is made on
 *                  Twitch when "Make the reward on Twitch" is pressed (`sounds.sendReward`), so nothing half-made
 *                  shows to viewers; from then on its changes go there by themselves.
 *
 * The name is checked as it is typed (`sounds.checkName`); a refusal says why in the Core's words, with "open #x",
 * the command's "!x" and the name that would work as links. A file's limits come from `sounds.fileFacts`: one too
 * big or with no sound is refused, one too long has its first part chosen.
 */
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import {
  assetPath,
  SOUND_ALERT_WORDS,
  SOUNDS_LIMITS,
  soundRewardTitle,
  type RewardsPage,
  type Sound,
  type SoundFileFacts,
  type SoundInput,
  type SoundsNameCheck,
  type SoundsState,
} from "@showsteward/protocol";
import { Banner, Button, Chip, Crumbs, Dialog, EditorFooter, Icon, Segmented, Slider, Stage, Switch, useConfirm, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { timeOfDay } from "../clock.js";
import { useBridge, useTopic } from "../bridge.js";
import { AssetPicker } from "../assets/asset-picker.js";
import { importAndWait } from "../assets/assets-data.js";
import { bytesWords, importChip } from "../assets/assets-format.js";
import { useSoundPlayer } from "../assets/media.js";
import { barsFor, peaksBetween, useWave, WaveBars } from "../assets/wave.js";
import { ErrorLine, invalidProps } from "../commands/commands-ui.js";
import { possessive } from "../overlays/layouts-format.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { createChangeQueue, type ChangeQueue } from "../shell/change-queue.js";
import { useSavedText } from "../shell/saved-text.js";
import { VarText } from "../shell/var-text.js";
import { SoundPart } from "./sound-part.js";
import { clearPendingSound, pendingSound, type PendingSound } from "./sounds-draft.js";
import {
  charactersLine,
  chatNote,
  countProblem,
  deleteQuestion,
  editorStatus,
  factsLine,
  fileParts,
  FIRST_CURRENCY,
  newSound,
  playedLine,
  playsLine,
  problemParts,
  readCount,
  renamed,
  rewardsInUseLine,
  TWITCH_REWARDS,
  typedName,
} from "./sounds-format.js";
import { SmallAlertNow, SoundAlertLook, useSoundAlertHtml, VideoBox } from "./sounds-preview.js";
import { ALERT_WORD_HELP } from "./sounds-settings.js";
import { isTextBox } from "../shell/typing.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { useSoundsRun } from "./sounds-view.js";
import { whyNot } from "../shell/why-not.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";
const SAMPLE_VIEWER = "mossy_owl";
const NAME_CHECK_MS = 250;
/** After a change, in case another follows, before the reward goes to Twitch again. */
const REWARD_AFTER_MS = 800;

/** What sounds.save takes: the sound without when it was added. */
function inputOf(sound: Sound | SoundInput): SoundInput {
  const { addedAt: _added, ...rest } = sound as Sound;
  return rest;
}

type Apply = (s: SoundInput) => SoundInput;

export function SoundEditor({ id, state, connection }: { id: string | null; state: SoundsState | null; connection: ConnectionState | null }): ReactElement {
  if (!state)
    return (
      <EditorFrame name={id ? "Sound" : "New sound"}>
        <p className="muted">{connection !== "connected" ? "This sound shows here once ShowSteward's background service is running." : "Loading…"}</p>
      </EditorFrame>
    );
  if (id === null) return <NewSound state={state} connection={connection} />;
  const view = state.sounds.find((v) => v.sound.id === id);
  // Only a good answer without it says it has gone (lesson 4).
  if (!view)
    return (
      <EditorFrame name="Sound">
        <Banner tone="info" title="This sound isn't here any more" text="It was deleted, perhaps in another window." />
      </EditorFrame>
    );
  return <EditSound key={id} id={id} state={state} connection={connection} />;
}

/** The page's frame before there is a sound to show. */
function EditorFrame({ name, children }: { name: string; children: ReactNode }): ReactElement {
  return (
    <section className="cmd-editor sn-editor" aria-labelledby="sound-title">
      <div className="cmd-ed-body">
        <Crumbs trail={studioCrumbs("sounds", { label: name })} />
        <div className="content-head page-head sn-ed-head">
          <h1 id="sound-title" tabIndex={-1}>
            {name}
          </h1>
        </div>
        {children}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- changing a sound

function EditSound({ id, state, connection }: { id: string; state: SoundsState; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const run = useSoundsRun();
  const [confirm, confirmDialog] = useConfirm();
  const offline = connection !== "connected";
  const view = state.sounds.find((v) => v.sound.id === id)!;
  const [shown, setShown] = useState<Sound>(view.sound);
  const queue = useRef<ChangeQueue<Sound> | null>(null);
  queue.current ??= createChangeQueue<Sound>(setShown);
  useEffect(() => queue.current!.follow(view.sound), [view.sound]);
  const [saving, setSaving] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const problemRef = useRef<string | null>(null);
  const last = useRef<Promise<unknown>>(Promise.resolve());
  const [rewardSent, setRewardSent] = useState(view.rewardSent);
  /** The same, as it is now and not as it was drawn. */
  const sentRef = useRef(view.rewardSent);
  const markSent = (sent: boolean): void => {
    sentRef.current = sent;
    setRewardSent(sent);
  };
  useEffect(() => markSent(view.rewardSent), [view.rewardSent]);
  const [sending, setSending] = useState(false);
  const sendingNow = useRef<Promise<void> | null>(null);
  const sendTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(sendTimer.current ?? undefined), []);
  const gone = useRef(false);

  const report = (p: string | null): void => {
    problemRef.current = p;
    setProblem(p);
  };
  const change = (apply: Apply): Promise<string | null> => {
    setSaving((n) => n + 1);
    let refused: string | null = null;
    const done = queue
      .current!.change(
        (s) => ({ ...s, ...apply(s) }),
        async (core) => {
          const result = await bridge.request("sounds.save", { sound: inputOf({ ...core, ...apply(core) }) });
          const fresh = result.state.sounds.find((v) => v.sound.id === id);
          if (fresh) markSent(fresh.rewardSent);
          if (!result.ok) refused = result.reason;
          return fresh?.sound ?? core;
        },
      )
      .then((p) => {
        const out = refused ?? p;
        report(out);
        setSaving((n) => n - 1);
        if (out === null) sendSoon();
        return out;
      });
    last.current = done;
    return done;
  };

  /** A reward already on Twitch follows the sound; one that isn't there yet waits to be made. */
  const sendSoon = (): void => {
    clearTimeout(sendTimer.current ?? undefined);
    const { reward } = queue.current!.now() ?? shown;
    sendTimer.current = reward.on && reward.id !== null && !sentRef.current ? setTimeout(() => void sendReward(), REWARD_AFTER_MS) : null;
  };
  const sendReward = async (): Promise<void> => {
    clearTimeout(sendTimer.current ?? undefined);
    sendTimer.current = null;
    while (sendingNow.current) await sendingNow.current;
    sendingNow.current = (async () => {
      setSending(true);
      try {
        // As saved, once what is on its way has been.
        await last.current;
        if (problemRef.current) return;
        const result = await bridge.request("sounds.sendReward", { id });
        const fresh = result.state.sounds.find((v) => v.sound.id === id);
        markSent(fresh?.rewardSent ?? false);
        if (!result.ok) return report(result.reason);
        if (result.message) toaster.show({ kind: "done", title: result.message });
      } catch (err) {
        report(whyNot(err, NO_ANSWER));
      } finally {
        setSending(false);
      }
    })();
    await sendingNow.current;
    sendingNow.current = null;
  };

  useLeaveGuard({
    name: () => `#${shown.name}`,
    dirty: () => !gone.current && (problemRef.current !== null || sendTimer.current !== null || sendingNow.current !== null),
    save: async () => {
      await last.current;
      if (sendTimer.current) await sendReward();
      else await sendingNow.current;
      return problemRef.current ?? true;
    },
    discard: () => report(null),
    quiet: true,
  });

  const remove = async (): Promise<void> => {
    const ok = await confirm({ ...deleteQuestion(shown), confirmLabel: "Delete", cancelLabel: "Keep it", tone: "danger" });
    if (!ok) return;
    const result = await run(() => bridge.request("sounds.remove", { id }), "Not deleted");
    if (result?.ok) {
      gone.current = true;
      location.hash = "#sounds";
    }
  };

  const status = editorStatus({ saving: saving > 0, problem, rewardOn: shown.reward.on, rewardSent });
  return (
    <SoundForm
      id={id}
      sound={shown}
      live
      state={state}
      offline={offline}
      rewardSent={rewardSent}
      played={playedLine(view.plays, view.last, (at) => timeOfDay(at))}
      problemLine={view.problem}
      fromCommand={null}
      change={change}
      footer={
        <EditorFooter
          start={
            <>
              <Button label="Delete" icon="trash" variant="danger" size="sm" disabled={offline} onClick={() => void remove()} />
              <Button
                label="Duplicate"
                icon="copy"
                variant="ghost"
                size="sm"
                disabled={offline}
                onClick={() => void run(() => bridge.request("sounds.duplicate", { id }), "Not duplicated")}
              />
            </>
          }
          status={sending ? "Sending the reward to Twitch…" : <>{status.text}</>}
          tone={sending ? "quiet" : status.tone}
          primary={
            shown.reward.on &&
            !rewardSent && (
              <Button
                label={shown.reward.id === null ? "Make the reward on Twitch" : "Send the reward again"}
                variant="primary"
                disabled={offline}
                busy={sending}
                onClick={() => (report(null), void sendReward())}
              />
            )
          }
        />
      }
      extra={confirmDialog}
    />
  );
}

// ---------------------------------------------------------------- adding a sound

function NewSound({ state, connection }: { state: SoundsState; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const points = useTopic("points.state");
  const offline = connection !== "connected";
  const [start] = useState<PendingSound>(pendingSound);
  const [draft, setDraft] = useState<SoundInput | null>(null);
  const draftRef = useRef<SoundInput | null>(null);
  const [asking, setAsking] = useState<string | null>(start.asset ?? null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const added = useRef(false);
  const dropped = useRef(false);
  const blocked = useRef<string | null>(null);
  /** Why Add must wait, shown on it; the ref is for add itself. */
  const [blockedWhy, setBlockedWhy] = useState<string | null>(null);
  const onBlocked = useCallback((why: string | null): void => {
    blocked.current = why;
    setBlockedWhy(why);
  }, []);
  const currency = points?.currencies[0]?.id ?? FIRST_CURRENCY;

  // A command's sound: its file is known, so the editor opens straight away.
  useEffect(() => {
    if (!asking) return;
    let live = true;
    bridge.request("sounds.fileFacts", { asset: asking }).then(
      (facts) => {
        if (!live) return;
        const next = newSound(facts, state.settings, currency, start.start);
        draftRef.current = next;
        setDraft(next);
        setAsking(null);
      },
      () => live && (setProblem("That file could not be read. Choose another."), setAsking(null)),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the settings and currency as they are when the file is chosen
  }, [bridge, asking]);

  const change = (apply: Apply): Promise<string | null> => {
    const now = draftRef.current;
    if (!now) return Promise.resolve(null);
    const next = apply(now);
    draftRef.current = next;
    setDraft(next);
    return Promise.resolve(null);
  };

  const add = async (): Promise<true | string> => {
    const sound = draftRef.current;
    if (!sound) return "Choose a file first.";
    if (blocked.current) return blocked.current;
    setBusy(true);
    setProblem(null);
    try {
      const result = await bridge.request("sounds.save", { sound, ...(start.fromCommand ? { fromCommand: start.fromCommand } : {}) });
      if (!result.ok) {
        setProblem(result.reason);
        return result.reason;
      }
      added.current = true;
      clearPendingSound();
      if (sound.reward.on && result.id) {
        const sent = await bridge.request("sounds.sendReward", { id: result.id }).catch(() => null);
        if (!sent?.ok)
          toaster.show({
            kind: "problem",
            title: `#${sound.name} was added, but its reward isn't on Twitch yet`,
            text: sent && !sent.ok ? sent.reason : NO_ANSWER,
          });
      }
      toaster.show({ kind: "done", title: result.message || `#${sound.name} added` });
      location.hash = "#sounds";
      return true;
    } catch (err) {
      setProblem(whyNot(err, NO_ANSWER));
      return whyNot(err, NO_ANSWER);
    } finally {
      setBusy(false);
    }
  };

  useLeaveGuard({
    name: () => `the new sound #${draftRef.current?.name ?? ""}`,
    dirty: () => draftRef.current !== null && !added.current && !dropped.current,
    save: add,
    discard: () => clearPendingSound(),
    about: () => "It isn't added until you press Add.",
  });

  const cancel = (): void => {
    dropped.current = true;
    clearPendingSound();
    location.hash = "#sounds";
  };

  if (!draft)
    return (
      <EditorFrame name="Add a sound">
        {asking ? (
          <p className="muted">Reading the file…</p>
        ) : (
          <>
            {problem && <p className="error">{problem}</p>}
            <FileChooser first onChosen={(asset) => (setProblem(null), setAsking(asset))} onCancel={cancel} />
          </>
        )}
      </EditorFrame>
    );

  return (
    <SoundForm
      id={null}
      sound={draft}
      live={false}
      state={state}
      offline={offline}
      rewardSent={false}
      played={null}
      problemLine={null}
      fromCommand={start.fromCommand ?? null}
      change={change}
      onBlocked={onBlocked}
      footer={
        <EditorFooter
          status={problem ? <>{`Not added: ${problem}`}</> : start.fromCommand ? "Not added yet. The command is deleted once it is." : "Not added yet"}
          tone={problem ? "bad" : "quiet"}
          primary={
            <Button
              label="Add"
              variant="primary"
              busy={busy}
              disabled={offline || blockedWhy !== null}
              title={blockedWhy ?? undefined}
              onClick={() => void add()}
            />
          }
        />
      }
    />
  );
}

// ---------------------------------------------------------------- choosing the file

/**
 * "Add a sound: first, the file" (first) or Change's "Choose a sound or a short video": the media library (sounds,
 * videos and ShowSteward's own) or a file on this PC, which goes into the media library first, as every file does.
 */
function FileChooser({ first, onChosen, onCancel }: { first: boolean; onChosen: (asset: string) => void; onCancel: () => void }): ReactElement {
  const bridge = useBridge();
  const dialog = useRef<HTMLDialogElement>(null);
  const ids = useId();
  const [library, setLibrary] = useState(false);
  const [working, setWorking] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const chosen = useRef<string | null>(null);

  const fromPc = async (): Promise<void> => {
    if (working) return;
    setProblem(null);
    try {
      const [file] = await bridge.files.pick("media");
      if (!file) return;
      setWorking(`${file.name}: adding it to your media library…`);
      const result = await importAndWait(bridge, file, (job) => setWorking(`${file.name}: ${importChip(job).text}`));
      if (!result.added) return setProblem(`${file.name} was not added. ${result.reason}`);
      if (result.asset.kind !== "sound" && result.asset.kind !== "video")
        return setProblem(`${file.name} was added to your media library, but it is not a sound or a video.`);
      chosen.current = result.asset.id;
      dialog.current?.close("chosen");
    } catch (err) {
      setProblem(err instanceof Error ? err.message : NO_ANSWER);
    } finally {
      setWorking(null);
    }
  };

  return (
    <>
      <Dialog
        ref={dialog}
        className="dialog sn-add"
        size="wide"
        labelledBy={`${ids}-title`}
        onClose={() => {
          if (chosen.current) onChosen(chosen.current);
          else if (!library) onCancel();
        }}
      >
        {first ? (
          <>
            <h2 id={`${ids}-title`}>Add a sound</h2>
            <p>Choose a sound, or a short video with sound.</p>
            <div className="grid g2 sn-picks">
              <button type="button" className="card pick col sn-pick" onClick={() => setLibrary(true)}>
                <Icon name="folder" size="lg" />
                <b>From your media library</b>
                <span className="small muted">Your sounds and videos, and ShowSteward's own</span>
              </button>
              <button type="button" className="card pick col sn-pick" disabled={working !== null} onClick={() => void fromPc()}>
                <Icon name="upload" size="lg" />
                <b>A file on this PC</b>
                <span className="small muted">MP3, WAV, OGG, MP4, WebM and more</span>
              </button>
            </div>
            <p className="small dim sn-limits">
              A sound plays up to 30 seconds and can be up to 10 MB. A video plays up to 15 seconds and can be up to 50 MB, at most 1920 × 1080.
            </p>
          </>
        ) : (
          <>
            <div className="row">
              <h2 className="grow" id={`${ids}-title`}>
                Choose a sound or a short video
              </h2>
              <Button label="Close" icon="x" iconOnly variant="ghost" size="sm" onClick={() => dialog.current?.close("")} />
            </div>
            <p className="muted">From your media library, or a file on this PC. A file from this PC is added to your media library first.</p>
          </>
        )}
        {(working || problem) && (
          <p className={problem ? "error" : "small muted"} role="status">
            {problem ?? working}
          </p>
        )}
        <div className="row end">
          <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("")} />
          {!first && (
            <>
              <Button label="A file on this PC…" icon="folder" busy={working !== null} onClick={() => void fromPc()} />
              <Button label="From your media library" variant="primary" onClick={() => setLibrary(true)} />
            </>
          )}
        </div>
      </Dialog>
      {library && (
        <AssetPicker
          kind="sound-or-video"
          current={null}
          onClose={() => setLibrary(false)}
          onPick={(asset) => {
            chosen.current = asset.id;
            dialog.current?.close("chosen");
          }}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------- the form both share

interface SoundFormProps {
  id: string | null;
  sound: SoundInput;
  /** Changing a sound: every change saves; adding one, nothing does until Add. */
  live: boolean;
  state: SoundsState;
  offline: boolean;
  rewardSent: boolean;
  /** "Played 233 times. Last by mossy_owl at 20:38."; null for a new sound. */
  played: string | null;
  /** Why it can't be played now. */
  problemLine: string | null;
  /** S-13: the command this sound is made from, whose own name doesn't count as a clash. */
  fromCommand: string | null;
  change: (apply: Apply) => Promise<string | null>;
  /** Adding: why Add must wait (the name, a box, the file), or null. */
  onBlocked?: (why: string | null) => void;
  footer: ReactElement;
  extra?: ReactNode;
}

function SoundForm({
  id,
  sound,
  live,
  state,
  offline,
  rewardSent,
  played,
  problemLine,
  fromCommand,
  change,
  onBlocked,
  footer,
  extra,
}: SoundFormProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const player = useSoundPlayer();
  const points = useTopic("points.state");
  const ids = useId();
  const [rewards, setRewards] = useState<RewardsPage | null>(null);
  const [facts, setFacts] = useState<SoundFileFacts | null>(null);
  /** The file just chosen with Change, for its "too long" or "can't be used" banner. */
  const [chosen, setChosen] = useState<SoundFileFacts | null>(null);
  const [changing, setChanging] = useState(false);
  const [backdrop, setBackdrop] = useState<"game" | "plain">("game");
  const [testing, setTesting] = useState(false);
  const html = useSoundAlertHtml();
  const [boxProblems, setBoxProblems] = useState<Record<string, string | null>>({});
  const name = useNameBox({ sound, id, live, fromCommand, change });
  // The page starts at its heading, for a screen reader (as the other editors do).
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  const set = (apply: Apply): void =>
    void change(apply).then((problem) => problem && live && toaster.show({ kind: "problem", title: "Not saved", text: problem }));

  // What Twitch has (S-57 "13 of your 50 rewards are in use", or why a reward can't be had), read once.
  useEffect(() => {
    let current = true;
    bridge.request("rewards.list", {}).then(
      (page) => current && setRewards(page),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [bridge]);

  // The file's facts, for the line under its name.
  useEffect(() => {
    let current = true;
    bridge.request("sounds.fileFacts", { asset: sound.asset }).then(
      (f) => current && setFacts(f),
      () => current && setFacts(null),
    );
    return () => {
      current = false;
    };
  }, [bridge, sound.asset]);

  const refused = chosen?.refused ?? (facts?.asset === sound.asset ? facts.refused : null);
  const why =
    name.problem ??
    (name.checking ? "The name is still being checked." : null) ??
    Object.values(boxProblems).find((p) => p) ??
    (refused ? refused.title : null);
  useEffect(() => onBlocked?.(why), [onBlocked, why]);
  const boxProblem = (key: string) => (p: string | null) => setBoxProblems((now) => (now[key] === p ? now : { ...now, [key]: p }));

  const pickFile = async (asset: string): Promise<void> => {
    try {
      const f = await bridge.request("sounds.fileFacts", { asset });
      setChosen(f);
      if (!f.refused) set((s) => ({ ...s, ...fileParts(f) }));
    } catch (err) {
      toaster.show({ kind: "problem", title: "That file could not be read", text: whyNot(err, NO_ANSWER) });
    }
  };

  const key = `edit:${id ?? "new"}`;
  const playing = player.playing === key;
  const listen = (): void => player.toggle(key, assetPath(sound.asset), sound.volumePercent / 100, { startMs: sound.startMs, endMs: sound.endMs });
  const test = async (): Promise<void> => {
    if (!id) return;
    setTesting(true);
    try {
      const result = await bridge.request("sounds.test", { id });
      toaster.show(result.ok ? { kind: "done", title: result.message } : { kind: "problem", title: `#${sound.name} did not play`, text: result.message });
    } catch (err) {
      toaster.show({ kind: "problem", title: `#${sound.name} did not play`, text: whyNot(err, NO_ANSWER) });
    } finally {
      setTesting(false);
    }
  };

  const video = sound.kind === "video";
  const currencies = points?.currencies ?? [];
  const pointsOff = points !== null && !points.on;
  const rewardBlock =
    rewards?.status === "not-affiliate"
      ? { text: "Channel point rewards need Twitch Affiliate or Partner.", why: true }
      : rewards?.status === "ready" && !sound.reward.on && sound.reward.id === null && rewards.rewards.length >= TWITCH_REWARDS
        ? { text: `All ${TWITCH_REWARDS} of your rewards are in use on Twitch. Delete one in Channel rewards to make room.`, why: false }
        : null;
  const usual = sound.alert.text === state.settings.alert.text;
  const onAir = state.layouts.find((l) => l.onAir) ?? null;

  const head = (
    <>
      <Crumbs trail={studioCrumbs("sounds", { label: id ? `#${sound.name}` : "New sound", asWritten: true })} />
      <div className="content-head page-head sn-ed-head">
        <div className="grow">
          <h1 id="sound-title" tabIndex={-1} className="mono" ref={heading}>
            {`#${sound.name}`}
          </h1>
        </div>
        <div className="page-actions">
          {played && <span className="small muted">{played}</span>}
          {!id && <span className="small muted">Not added yet</span>}
          <Switch label="Sound on" words on={sound.on} disabled={offline} onChange={(on) => set((s) => ({ ...s, on }))} />
        </div>
      </div>
      {problemLine && <Banner tone="warn" className="sn-banner" title="This sound can't play now" text={problemLine} asWritten />}
    </>
  );

  const fileSect = (
    <div className="sect">
      <h3>The sound or video</h3>
      <div className="card row sn-file">
        {video ? (
          <video
            className="sn-file-vid"
            src={`${assetPath(sound.asset)}#t=${(sound.startMs / 1000).toFixed(1)}`}
            muted
            playsInline
            preload="metadata"
            aria-hidden="true"
          />
        ) : (
          <FileWave asset={sound.asset} startMs={sound.startMs} endMs={sound.endMs} />
        )}
        <div className="grow sn-file-text">
          <b className="truncate">{sound.fileName}</b>
          <div className="small muted">{facts && facts.asset === sound.asset ? factsLine(facts, bytesWords) : video ? "Video with sound" : "Sound"}</div>
          <div className="small dim sn-file-where">{sound.asset.startsWith("starter-") ? "Comes with ShowSteward" : "In your media library"}</div>
        </div>
        <div className="col sn-file-acts">
          <Button label="Change" size="sm" disabled={offline} onClick={() => setChanging(true)} />
          <Button label={playing ? "Stop" : "Play here"} icon={playing ? "pause" : "play"} size="sm" variant="ghost" onClick={listen} />
        </div>
      </div>
      {chosen?.trimmed && !chosen.refused && (
        <Banner tone="info" icon="clock" className="sn-banner" title={chosen.trimmed.title} text={chosen.trimmed.text} asWritten />
      )}
      {refused && (
        <Banner
          tone="warn"
          className="sn-banner"
          title={refused.title}
          text={refused.text}
          asWritten
          actions={<Button label="Choose another" size="sm" onClick={() => setChanging(true)} />}
        />
      )}
      <div className="field">
        <label id={`${ids}-part`}>The part that plays</label>
        <div role="group" aria-labelledby={`${ids}-part`}>
          <SoundPart
            asset={sound.asset}
            kind={sound.kind}
            fileMs={sound.fileMs}
            part={{ startMs: sound.startMs, endMs: sound.endMs }}
            disabled={offline && live}
            onChange={(part) => set((s) => ({ ...s, ...part }))}
          />
        </div>
        <span className="help">{`Drag the handles to leave out silence or a slow start. A video plays up to ${SOUNDS_LIMITS.videoMs / 1000} seconds, a sound up to ${SOUNDS_LIMITS.soundMs / 1000}. The file itself isn't changed.`}</span>
      </div>
      <VolumeField value={sound.volumePercent} disabled={offline && live} save={(volumePercent) => set((s) => ({ ...s, volumePercent }))} />
    </div>
  );

  const chatSect = (
    <div className="sect">
      <h3>In chat</h3>
      <div className="field">
        <label htmlFor={`${ids}-name`}>Name</label>
        <div className={name.problem ? "sn-hashin bad" : name.ok ? "sn-hashin ok" : "sn-hashin"}>
          <span aria-hidden="true">#</span>
          <input
            id={`${ids}-name`}
            aria-label="Name, without the #"
            autoComplete="off"
            spellCheck="false"
            maxLength={SOUNDS_LIMITS.name + 10}
            disabled={offline && live}
            value={name.text}
            onChange={(e) => name.type(e.currentTarget.value)}
            onBlur={name.blur}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), name.blur())}
            {...invalidProps(`${ids}-name-err`, name.problem, `${ids}-name-help`)}
          />
        </div>
        {name.problem ? (
          <span className="sn-err" id={`${ids}-name-err`}>
            <Icon name="alert" size="sm" />
            <span>
              {problemParts(name.problem, name.ways).map((p, i) =>
                "href" in p ? (
                  <a key={i} href={p.href}>
                    {p.text}
                  </a>
                ) : "suggest" in p ? (
                  <button key={i} type="button" className="linklike sn-suggest" onClick={() => name.type(p.suggest)}>
                    {p.text}
                  </button>
                ) : (
                  <span key={i}>{p.text}</span>
                ),
              )}
            </span>
          </span>
        ) : (
          <span className="help" id={`${ids}-name-help`}>
            Letters, numbers and dashes, up to 25. Viewers type it at the start of a message: <span className="mono">{`#${sound.name}`}</span>.
          </span>
        )}
      </div>
      <div className="row sn-swrow">
        <div className="grow">
          <b id={`${ids}-chat`}>{`Play it by typing #${sound.name}`}</b>
          <span className="small muted sn-swrow-text">Off, only its channel point reward plays it, and it isn't on the list #sounds links to.</span>
        </div>
        <Switch aria-labelledby={`${ids}-chat`} on={sound.chat} disabled={offline && live} onChange={(chat) => set((s) => ({ ...s, chat }))} />
      </div>
      <div className="card sn-runs">
        <div>
          <span className="sn-lab" id={`${ids}-wait`}>
            Wait between plays
          </span>
          <NumberBox
            live={live}
            value={sound.waitSeconds}
            min={0}
            max={SOUNDS_LIMITS.waitSeconds}
            what="The wait"
            label="Wait between plays, seconds"
            unit="seconds, for everyone"
            disabled={offline && live}
            onProblem={boxProblem("wait")}
            commit={(waitSeconds) => change((s) => ({ ...s, waitSeconds }))}
          />
        </div>
        <div>
          <span className="sn-lab">Costs points</span>
          <div className="row sn-line">
            <Switch
              label="Costs points"
              title={pointsOff ? "Viewer points are off" : undefined}
              on={sound.price.on}
              disabled={(offline && live) || pointsOff || !sound.chat}
              onChange={(on) => set((s) => ({ ...s, price: { ...s.price, on, currency: s.price.currency || currencies[0]?.id || FIRST_CURRENCY } }))}
            />
            <NumberBox
              live={live}
              value={sound.price.amount}
              min={1}
              max={SOUNDS_LIMITS.price}
              what="The price"
              label="Price"
              disabled={(offline && live) || !sound.price.on || pointsOff}
              onProblem={boxProblem("price")}
              commit={(amount) => change((s) => ({ ...s, price: { ...s.price, amount } }))}
            />
            <select
              className="select sn-currency"
              aria-label="Currency"
              value={sound.price.currency}
              disabled={(offline && live) || !sound.price.on || pointsOff}
              onChange={(e) => {
                const currency = e.currentTarget.value;
                set((s) => ({ ...s, price: { ...s.price, currency } }));
              }}
            >
              {!currencies.some((c) => c.id === sound.price.currency) && <option value={sound.price.currency}>Coins</option>}
              {currencies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          {pointsOff && <span className="small muted">Viewer points are off</span>}
        </div>
      </div>
      <p className="small dim sn-note">{chatNote(sound)}</p>
    </div>
  );

  const rewardOn = sound.reward.on;
  const rewardSect = (
    <div className="sect">
      <div className={rewardBlock && !rewardOn ? "row sn-swrow is-unavailable" : "row sn-swrow"}>
        <div className="grow">
          <b id={`${ids}-reward`}>A channel point reward for it</b>
          <span className="small muted sn-swrow-text">
            {rewardBlock && !rewardOn ? (
              <>
                {rewardBlock.text} {rewardBlock.why && <a href="#rewards">Why</a>}
              </>
            ) : rewardOn ? (
              "Viewers can spend channel points to play it, whatever its wait."
            ) : (
              `Off. Viewers play it by typing #${sound.name}.`
            )}
          </span>
        </div>
        <Switch
          aria-labelledby={`${ids}-reward`}
          on={rewardOn}
          disabled={(offline && live) || (rewardBlock !== null && !rewardOn)}
          title={rewardBlock && !rewardOn ? "Not available" : undefined}
          onChange={(on) => set((s) => ({ ...s, reward: { ...s.reward, on, title: s.reward.title || soundRewardTitle(s.name) } }))}
        />
      </div>
      {rewardOn && (
        <>
          <div className="grid g2 sn-reward-fields">
            <TextBox
              live={live}
              label="Reward name on Twitch"
              value={sound.reward.title}
              max={SOUNDS_LIMITS.rewardTitle}
              disabled={offline && live}
              check={(t) => (t.trim() ? null : "A reward needs a name.")}
              onProblem={boxProblem("rewardTitle")}
              help={(t) => charactersLine(t, SOUNDS_LIMITS.rewardTitle)}
              commit={(title) => change((s) => ({ ...s, reward: { ...s.reward, title: title.trim() } }))}
            />
            <div className="field">
              <span className="sn-label">Cost</span>
              <NumberBox
                live={live}
                value={sound.reward.cost}
                min={1}
                max={SOUNDS_LIMITS.rewardCost}
                what="The cost"
                label="Cost"
                unit="channel points"
                disabled={offline && live}
                onProblem={boxProblem("rewardCost")}
                commit={(cost) => change((s) => ({ ...s, reward: { ...s.reward, cost } }))}
              />
            </div>
          </div>
          <div className="row sn-reward-state">
            {rewardSent && sound.reward.id ? (
              <Chip tone="good" icon="check">
                On Twitch
              </Chip>
            ) : (
              <Chip tone="warn">Not on Twitch yet</Chip>
            )}
            <span className="small muted grow">
              {`Made by ShowSteward, so it can change it.${rewards?.status === "ready" ? ` ${rewardsInUseLine(rewards.rewards.length)}` : ""}`}
            </span>
            <a className="btn ghost sm" href={sound.reward.id ? `#rewards/${encodeURIComponent(sound.reward.id)}` : "#rewards"}>
              More in Channel rewards
            </a>
          </div>
          <p className="small dim sn-note">
            {spell(
              "Its colour, description, limits and Twitch's own cooldown are in Channel rewards. A redemption is marked done once the sound has played, and refunded if it can't play.",
            )}
          </p>
        </>
      )}
    </div>
  );

  const alertSect = (
    <div className="sect">
      <div className="row sn-swrow">
        <div className="grow">
          <b id={`${ids}-alert`}>Show the small alert</b>
          <span className="small muted sn-swrow-text">With the sound, in its turn. Off, only the sound (and the video) plays.</span>
        </div>
        <Switch
          aria-labelledby={`${ids}-alert`}
          on={sound.alert.on}
          disabled={offline && live}
          onChange={(on) => set((s) => ({ ...s, alert: { ...s.alert, on } }))}
        />
      </div>
      {sound.alert.on && (
        <AlertWords
          live={live}
          value={sound.alert.text}
          usual={state.settings.alert.text}
          isUsual={usual}
          disabled={offline && live}
          onProblem={boxProblem("alert")}
          commit={(text) => change((s) => ({ ...s, alert: { ...s.alert, text } }))}
        />
      )}
      {sound.alert.on && live && <SoundAlertLook html={html} disabled={offline} />}
    </div>
  );

  const videoSect = video && (
    <div className="sect">
      <h3>Where the video shows</h3>
      <div className="sn-lay">
        {state.layouts.length === 0 && <span className="small muted">You have no overlay layouts yet.</span>}
        {state.layouts.map((l) => (
          <div key={l.id}>
            <span className={l.onAir && l.widget ? "dot good" : "dot"} aria-hidden="true" />
            <b>{l.name}</b>
            <span className="s grow">{l.widget ? `In its Sounds widget, ${l.widget}` : "No Sounds widget, so only the sound plays"}</span>
            {l.onAir && <Chip tone="good">On air now</Chip>}
            {!l.widget && (
              <a className="btn ghost sm" href={`#overlay-layout/${encodeURIComponent(l.id)}`} aria-label={`Add a Sounds widget to ${l.name}`}>
                Add one
              </a>
            )}
          </div>
        ))}
      </div>
    </div>
  );

  const aside = (
    <aside className="ed-side sn-side-preview" aria-labelledby={`${ids}-preview`}>
      <div className="row">
        <h3 className="grow" id={`${ids}-preview`}>
          Preview
        </h3>
        <Segmented
          label="Behind the preview"
          value={backdrop === "game" ? 0 : 1}
          options={[{ label: "On game" }, { label: "Plain" }]}
          onChange={(i) => setBackdrop(i === 0 ? "game" : "plain")}
        />
      </div>
      <Stage className="sn-stage" backdrop={backdrop} label={`How #${sound.name} looks on stream`}>
        {sound.alert.on && (
          <SmallAlertNow html={html} place={state.settings.alert.place} text={sound.alert.text} user={SAMPLE_VIEWER} sound={`#${sound.name}`} />
        )}
        {video && (
          <VideoBox name={`#${sound.name}`} by={SAMPLE_VIEWER}>
            <PreviewVideo asset={sound.asset} startMs={sound.startMs} playing={playing} />
          </VideoBox>
        )}
      </Stage>
      <div className="row">
        <Button label={playing ? "Stop" : "Play"} icon={playing ? "pause" : "play"} onClick={listen} />
        <Button
          label="Test in OBS"
          icon="tv"
          busy={testing}
          disabled={!id || offline}
          title={id ? undefined : "Add it first, then test it on your overlay"}
          onClick={() => void test()}
        />
      </div>
      <div className="card sn-chatp">
        <div className="chat-line">
          <time className="chat-time">20:38</time>
          <div className="chat-body">
            <span className="chat-who sn-viewer">{SAMPLE_VIEWER}</span>: {`#${sound.name}`}
          </div>
        </div>
        <div className="sn-ra">
          <Icon name="volume" size="sm" />
          <span>{playsLine(sound, state.settings.alert.place, state.layouts)}</span>
        </div>
      </div>
      <p className="small dim">
        {onAir ? `The preview uses ${possessive(onAir.name)} layout. ` : ""}Test plays it at once on your overlay in OBS, skips the wait and costs nothing.
      </p>
    </aside>
  );

  return (
    <section className="cmd-editor sn-editor" aria-labelledby="sound-title">
      <div className="cmd-ed-body">
        {head}
        <div className="ed sn-ed">
          <div className="sn-ed-main">
            {fileSect}
            {chatSect}
            {rewardSect}
            {alertSect}
            {videoSect}
          </div>
          {aside}
        </div>
      </div>
      {footer}
      {changing && (
        <FileChooser
          first={false}
          onCancel={() => setChanging(false)}
          onChosen={(asset) => {
            setChanging(false);
            void pickFile(asset);
          }}
        />
      )}
      {extra}
    </section>
  );
}

// ---------------------------------------------------------------- the name, checked as it is typed

interface NameBox {
  text: string;
  /** Why the name can't be used, in the Core's words; null when it can (or is being checked). */
  problem: string | null;
  /** Checked and fine. */
  ok: boolean;
  /** Typed, and not checked yet. */
  checking: boolean;
  ways: { clash: { id: string; name: string } | null; command: string | null; suggest: string | null };
  type: (text: string) => void;
  blur: () => void;
}

function useNameBox({
  sound,
  id,
  live,
  fromCommand,
  change,
}: {
  sound: SoundInput;
  id: string | null;
  live: boolean;
  fromCommand: string | null;
  change: (apply: Apply) => Promise<string | null>;
}): NameBox {
  const bridge = useBridge();
  const state = useTopic("sounds.state");
  const [text, setText] = useState(sound.name);
  const [check, setCheck] = useState<{ name: string; result: SoundsNameCheck } | null>(null);
  const asked = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The name typing started from; null while not typing, so a rename from elsewhere shows. */
  const from = useRef<string | null>(null);
  const saved = useRef(sound.name);

  // Not being typed in: the box follows the Core (lesson 5).
  useEffect(() => {
    saved.current = sound.name;
    if (from.current === null) setText(sound.name);
  }, [sound.name]);

  /** `keep`: it is used once it is known to be fine. While a sound's name is being typed it is only checked, as chat plays the sound by it. */
  const ask = async (name: string, keep: boolean): Promise<string | null> => {
    const n = ++asked.current;
    try {
      const result = await bridge.request("sounds.checkName", { name, ...(id ? { id } : {}), ...(fromCommand ? { command: fromCommand } : {}) });
      if (n !== asked.current) return null;
      setCheck({ name, result });
      const fine = result.problem === null || (fromCommand !== null && result.command === fromCommand && result.clash === null);
      if (!fine) return result.problem;
      if (!keep) return null;
      if (live) from.current = null;
      return name === saved.current ? null : await change((s) => renamed(s, name));
    } catch (err) {
      return whyNot(err, NO_ANSWER);
    }
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  // A new sound's name, made from its file or its command, is checked before Add can be pressed.
  useEffect(() => {
    if (!live) void ask(sound.name, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the editor opens
  }, []);

  const name = typedName(text);
  const empty = name === "" ? "A sound needs a name: letters, numbers and dashes, up to 25." : null;
  const result = check && check.name === name ? check.result : null;
  const ignored = result !== null && fromCommand !== null && result.command === fromCommand && result.clash === null;
  const problem = empty ?? (result && !ignored ? result.problem : null);
  const clashName = result?.clash ? (state?.sounds.find((v) => v.sound.id === result.clash)?.sound.name ?? name) : null;

  useLeaveGuard({
    name: () => `the name #${typedName(text)}`,
    dirty: () => live && from.current !== null && typedName(text) !== saved.current,
    save: async () => problem ?? (typedName(text) === saved.current ? true : ((await ask(typedName(text), true)) ?? true)),
    discard: () => {
      from.current = null;
      setText(saved.current);
    },
    quiet: true,
  });

  return {
    text,
    problem,
    ok: result !== null && problem === null,
    checking: empty === null && result === null && (name !== saved.current || !live),
    ways: {
      clash: result?.clash && clashName ? { id: result.clash, name: clashName } : null,
      command: result?.command && !ignored ? result.command : null,
      suggest: result?.suggest ?? null,
    },
    type: (next) => {
      from.current ??= saved.current;
      setText(next);
      clearTimeout(timer.current);
      const n = typedName(next);
      if (n === "") return;
      timer.current = setTimeout(() => void ask(n, !live || !isTextBox(document.activeElement)), NAME_CHECK_MS);
    },
    blur: () => {
      clearTimeout(timer.current);
      const n = typedName(text);
      if (n !== "" && (from.current !== null || !(check && check.name === n))) void ask(n, true);
    },
  };
}

// ---------------------------------------------------------------- boxes that save themselves (changing) or fill the draft (adding)

/**
 * A box's text: changing a sound, it saves itself on Enter and as focus leaves (useSavedText);
 * adding one, each change goes straight into the draft. `commit` gets the text once it reads right.
 */
function useBox(
  live: boolean,
  value: string,
  read: (text: string) => string | null,
  commit: (text: string) => Promise<string | null>,
  name: string,
  onProblem?: (p: string | null) => void,
) {
  const saved = useSavedText(value, (text) => (read(text) !== null ? Promise.resolve(read(text)) : commit(text)), name);
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const report = useRef(onProblem);
  report.current = onProblem;
  const shownError = live ? saved.error : error;
  useEffect(() => report.current?.(shownError), [shownError]);
  if (live) return { value: saved.value, error: saved.error, set: saved.set, bind: saved.bind };
  const type = (text: string): void => {
    setTyped(text);
    const problem = read(text);
    setError(problem);
    if (problem === null) void commit(text);
  };
  return {
    value: typed ?? value,
    error,
    set: type,
    bind: {
      value: typed ?? value,
      onChange: (event: { currentTarget: { value: string } }) => type(event.currentTarget.value),
      onFocus: () => undefined,
      onBlur: () => undefined,
      onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => event.key === "Enter" && event.preventDefault(),
    },
  };
}

function NumberBox({
  live,
  value,
  min,
  max,
  what,
  label,
  unit,
  disabled,
  onProblem,
  commit,
}: {
  live: boolean;
  value: number;
  min: number;
  max: number;
  what: string;
  label: string;
  unit?: string;
  disabled: boolean;
  onProblem: (p: string | null) => void;
  commit: (n: number) => Promise<string | null>;
}): ReactElement {
  const ids = useId();
  const box = useBox(
    live,
    String(value),
    (t) => (readCount(t, min, max) === null ? countProblem(what, min, max) : null),
    (t) => commit(readCount(t, min, max)!),
    what.toLowerCase(),
    onProblem,
  );
  return (
    <>
      <div className="row sn-line">
        <input
          className="input num sn-num"
          inputMode="numeric"
          aria-label={label}
          disabled={disabled}
          {...box.bind}
          {...invalidProps(`${ids}-err`, box.error)}
        />
        {unit && <span className="small muted">{unit}</span>}
      </div>
      <ErrorLine id={`${ids}-err`} text={box.error} />
    </>
  );
}

function TextBox({
  live,
  label,
  value,
  max,
  disabled,
  check,
  onProblem,
  help,
  commit,
}: {
  live: boolean;
  label: string;
  value: string;
  max: number;
  disabled: boolean;
  check: (text: string) => string | null;
  onProblem: (p: string | null) => void;
  help: (text: string) => string;
  commit: (text: string) => Promise<string | null>;
}): ReactElement {
  const ids = useId();
  const box = useBox(live, value, check, commit, label.toLowerCase(), onProblem);
  return (
    <div className="field">
      <label htmlFor={`${ids}-box`}>{label}</label>
      <input id={`${ids}-box`} className="input" maxLength={max} disabled={disabled} {...box.bind} {...invalidProps(`${ids}-err`, box.error, `${ids}-help`)} />
      <ErrorLine id={`${ids}-err`} text={box.error} />
      <span className="help" id={`${ids}-help`}>
        {help(box.value)}
      </span>
    </div>
  );
}

/** "Its words" with the Insert chips and "Put back the usual words". */
function AlertWords({
  live,
  value,
  usual,
  isUsual,
  disabled,
  onProblem,
  commit,
}: {
  live: boolean;
  value: string;
  usual: string;
  isUsual: boolean;
  disabled: boolean;
  onProblem: (p: string | null) => void;
  commit: (text: string) => Promise<string | null>;
}): ReactElement {
  const ids = useId();
  const box = useBox(live, value, () => null, commit, "the small alert's words", onProblem);
  return (
    <div className="field">
      <label htmlFor={`${ids}-words`}>Its words</label>
      <VarText
        id={`${ids}-words`}
        rows={1}
        value={box.value}
        maxLength={SOUNDS_LIMITS.alertText}
        disabled={disabled}
        values={SOUND_ALERT_WORDS.map((w) => ({ token: `{${w}}`, help: ALERT_WORD_HELP[w] }))}
        onChange={(t) => box.set(t.replace(/\n/g, " "))}
        onFocus={box.bind.onFocus}
        onBlur={box.bind.onBlur}
        onKeyDown={(e) => box.bind.onKeyDown(e as unknown as KeyboardEvent<HTMLInputElement>)}
        aria-describedby={`${ids}-help`}
        between={
          <span className="help" id={`${ids}-help`}>
            {`${isUsual ? "The usual words, from Settings. " : ""}${charactersLine(box.value, SOUNDS_LIMITS.alertText)}.`}
          </span>
        }
      />
      <div className="row end">
        <Button label="Put back the usual words" size="sm" variant="ghost" disabled={disabled || box.value === usual} onClick={() => box.set(usual)} />
      </div>
    </div>
  );
}

/** "Volume": the sound's own, then the Mixer's Alert sounds volume. Saved a moment after the slider stops. */
function VolumeField({ value, disabled, save }: { value: number; disabled: boolean; save: (v: number) => void }): ReactElement {
  const ids = useId();
  const [moving, setMoving] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef<number | null>(null);
  const send = useRef(save);
  send.current = save;
  // A volume still waiting is sent when the editor goes, never dropped (lesson 3).
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (latest.current !== null) send.current(latest.current);
    },
    [],
  );
  const shown = moving ?? value;
  return (
    <div className="field">
      <label htmlFor={`${ids}-vol`}>Volume</label>
      <div className="row sn-volume">
        <Icon name="volume" className="dim" />
        <Slider
          id={`${ids}-vol`}
          className="slider accent sn-volume-slider"
          min={0}
          max={100}
          step={5}
          value={shown}
          disabled={disabled}
          onChange={(event) => {
            const v = Number(event.currentTarget.value);
            setMoving(v);
            latest.current = v;
            clearTimeout(timer.current);
            timer.current = setTimeout(() => {
              const now = latest.current;
              latest.current = null;
              setMoving(null);
              if (now !== null) send.current(now);
            }, 300);
          }}
        />
        <span className="num small sn-volume-text">{`${shown}%`}</span>
        <span className="small dim">then the Mixer's Alert sounds volume</span>
      </div>
    </div>
  );
}

/** The card's small waveform of the part that plays. */
function FileWave({ asset, startMs, endMs }: { asset: string; startMs: number; endMs: number }): ReactElement {
  const wave = useWave(asset);
  const ready = wave.kind === "ready" ? wave.wave : null;
  return (
    <div className="sn-file-wave" aria-hidden="true">
      {ready && <WaveBars peaks={peaksBetween(ready.envelope, startMs, Math.max(startMs + 1, endMs), barsFor(116))} height={24} loudest={ready.loudest} />}
    </div>
  );
}

/** The video in the preview's Sounds widget, playing without sound while it plays here. */
function PreviewVideo({ asset, startMs, playing }: { asset: string; startMs: number; playing: boolean }): ReactElement {
  const el = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = el.current;
    if (!v) return;
    v.currentTime = startMs / 1000;
    if (playing) void v.play().catch(() => undefined);
    else v.pause();
  }, [playing, startMs]);
  return <video ref={el} src={`${assetPath(asset)}#t=${(startMs / 1000).toFixed(1)}`} muted playsInline preload="metadata" aria-hidden="true" />;
}
