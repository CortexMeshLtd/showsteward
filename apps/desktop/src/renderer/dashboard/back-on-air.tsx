/**
 * X-22 "Back on air" (decision 67, the owner's change): after any restore, from setup (W-28) or from Backups and moving (X-21),
 * Home shows this walk-through at the top until it is done or closed. The Core keeps it (`backups.afterRestore`), so
 * it is there after a restart and in every dashboard window.
 *
 *   1 Sign in again: Twitch first, then each other service the backup used; each opens its own page in the Studio
 *     (the places the streamer signs in anyway). Each ticks itself once it is signed in again (the Core watches each
 *     service's own state). Done (after Sign in, for each but Twitch) for what it can't see, and Later.
 *   2 OBS: connect, then each layout's overlay source checked, in every group of layouts (decision 77; asked again when
 *     the step opens, lesson 76) with the same judge as S-O02 and X-20, and Put back with what the app already has (X-20's
 *     fixes, S-O20's scenes, W-06's Add to OBS).
 *   3 What else needs a look: the Core's lines (held steps, AI keys, decks, music folders), and scheduled backups left off.
 *
 * Undo the restore asks first, then puts back the whole backup taken before it (the Core starts again, as a restore does).
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import type { BackupSignIn, ObsSourceCheck, ObsWindowState, OverlayLayoutsState, TwitchAuthState } from "@showsteward/protocol";
import { Button, Icon, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { errorWords } from "../connections/twitch-shared.js";
import { useGameLayouts } from "../overlays/game-layouts-data.js";
import { asGroup } from "../overlays/layouts-format.js";
import { SCHEDULED_BACKUPS_HASH } from "../app-pages/scheduled-backups-format.js";
import { useUndoRestore } from "../app-pages/whole-restore.js";
import {
  firstOpenStep,
  lookPlace,
  obsWalk,
  restoredWords,
  SIGN_IN_LOOK,
  signInsToMake,
  stepSettled,
  WALK_STEPS,
  type WalkStep,
} from "../app-pages/restore-format.js";

const STEP_WORDS: Readonly<Record<WalkStep, string>> = { "sign-ins": "Sign in again", obs: "OBS", look: "What else needs a look" };

export function BackOnAir({
  connection,
  auth,
  obs,
  layouts,
}: {
  connection: ConnectionState | null;
  auth: TwitchAuthState | null;
  obs: ObsWindowState | null;
  layouts: OverlayLayoutsState | null;
}): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const { undo, busy: undoing, dialog: confirmDialog } = useUndoRestore();
  const walk = useTopic("backups.afterRestore");
  const backups = useTopic("backups.state");
  const restore = walk?.restore ?? null;
  const [step, setStep] = useState<WalkStep | "done" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [check, setCheck] = useState<ObsSourceCheck | null>(null);
  const [layoutsNow, setLayoutsNow] = useState<OverlayLayoutsState | null>(null);
  const { state: groups } = useGameLayouts();
  /** The layouts of the groups not in use: the topic only has those in use. */
  const [others, setOthers] = useState<readonly OverlayLayoutsState[]>([]);
  const [pressed, setPressed] = useState<ReadonlySet<BackupSignIn>>(new Set());
  const connected = connection === "connected";
  const obsConnected = connected && obs?.status === "connected";
  // Scheduled backups never come back with a backup: off here, the last step says so.
  const scheduleOff = backups !== null && !backups.schedule.on;
  const backupsKnown = backups !== null;

  // The step to begin on: the first not settled, once the walk-through is known (again for a new restore, and once the
  // schedule is known).
  const restoreAt = restore?.at ?? null;
  const now = useRef({ restore, scheduleOff });
  now.current = { restore, scheduleOff };
  useEffect(() => {
    const { restore: r, scheduleOff: off } = now.current;
    setStep(r ? (firstOpenStep(r, off) ?? "done") : null);
  }, [restoreAt, backupsKnown]);

  const mark = useCallback(
    async (name: string, as: "done" | "later"): Promise<boolean> => {
      try {
        await bridge.request("backups.markAfterRestore", { step: name, as });
        return true;
      } catch (err) {
        toaster.show({ kind: "problem", title: "That could not be saved", text: errorWords(err) });
        return false;
      }
    },
    [bridge, toaster],
  );

  // Every service ticks itself once it is signed in again: the Core does it (backups.signedIn), so it is ticked
  // wherever the sign-in was made. Twitch shows as done here at once.
  const twitchIn = auth?.broadcaster.status === "signed-in";

  const groupsNow = useRef(groups);
  groupsNow.current = groups;
  const othersAsked = useRef(0);
  const readOthers = useCallback(async (): Promise<void> => {
    const n = ++othersAsked.current;
    const ids = (groupsNow.current?.groups ?? []).filter((g) => !g.inUse).map((g) => g.id);
    const read = await Promise.all(ids.map((group) => bridge.request("overlayLayouts.get", { group }).catch(() => null)));
    if (othersAsked.current === n) setOthers(read.filter((s) => s !== null));
  }, [bridge]);

  // The OBS step reads OBS afresh when it opens and when OBS connects (lesson 76).
  const checkObs = useCallback(async (): Promise<void> => {
    const [sources, state] = await Promise.all([
      bridge.request("obs.checkSources", {}).catch(() => null),
      bridge.request("overlayLayouts.get", {}).catch(() => null),
      readOthers(),
    ]);
    if (sources) setCheck(sources);
    if (state) setLayoutsNow(state);
  }, [bridge, readOthers]);
  useEffect(() => {
    if (step === "obs" && obsConnected) void checkObs();
  }, [step, obsConnected, checkObs]);
  // Read again whenever a topic says something changed.
  useEffect(() => {
    if (step === "obs" && obsConnected) void readOthers();
  }, [step, obsConnected, readOthers, groups, layouts]);
  // The topic's newer word wins over the answer read at the press.
  useEffect(() => setLayoutsNow(null), [layouts]);

  if (!restore || !connected || step === null) return confirmDialog ? <>{confirmDialog}</> : null;

  const signIns = signInsToMake(restore);
  const settled = (s: WalkStep): boolean => stepSettled(restore, s, scheduleOff);
  const isDone = (name: string): boolean => restore.done.includes(name) || (name === "twitch" && twitchIn);

  const close = async (): Promise<void> => {
    setBusy("close");
    try {
      await bridge.request("backups.closeAfterRestore", {});
    } catch (err) {
      toaster.show({ kind: "problem", title: "Back on air could not be closed", text: errorWords(err) });
    } finally {
      setBusy(null);
    }
  };

  const openStudio = (route: string): void => void bridge.windows.open("studio", route);

  /** Leaves a step: done when everything in it is, else left for later; then the next one not settled. */
  const leaveStep = async (from: WalkStep, as: "done" | "later"): Promise<void> => {
    if (!(await mark(from, as))) return;
    const after = WALK_STEPS.slice(WALK_STEPS.indexOf(from) + 1).find((s) => !settled(s));
    setStep(after ?? "done");
  };

  const inUse = layoutsNow ?? layouts;
  const walkObs = obsWalk(
    inUse && asGroup(inUse, groups, false),
    check,
    others.filter((o) => (o.group ?? null) !== (inUse?.group ?? null)).map((o) => asGroup(o, groups, true)),
  );
  const putBackCount = walkObs.putBack.fixes.length + walkObs.putBack.rescene.length + walkObs.putBack.legacy.length;
  const putBack = async (): Promise<void> => {
    setBusy("put-back");
    const problems: string[] = [];
    try {
      const { fixes, rescene, legacy } = walkObs.putBack;
      for (const f of fixes) {
        const r = await bridge.request("overlayLayouts.fix", f).catch((err: unknown) => ({ problem: errorWords(err) }));
        if (r.problem) problems.push(r.problem);
      }
      for (const r of rescene) {
        const done = await bridge.request("overlayLayouts.setScenes", r).catch((err: unknown) => ({ problem: errorWords(err) }));
        if (done.problem) problems.push(done.problem);
      }
      if (legacy.length > 0) {
        const done = await bridge.request("obs.ensureSources", { scenes: legacy }).catch((err: unknown) => ({ ok: false, error: errorWords(err) }));
        if (!done.ok && done.error) problems.push(done.error);
      }
      await checkObs();
      toaster.show(
        problems.length === 0 ? { kind: "done", title: "Put back in OBS" } : { kind: "problem", title: "OBS didn't take all of it", text: problems.join(" ") },
      );
    } finally {
      setBusy(null);
    }
  };

  const remaining = WALK_STEPS.filter((s) => !settled(s));
  return (
    <section className="panel boa" aria-labelledby="boa-title" data-testid="back-on-air">
      <div className="panel-head boa-head">
        <Icon name={step === "done" ? "check" : "history"} size="lg" />
        <div className="col grow boa-head-words">
          <h2 className="panel-title" id="boa-title">
            {step === "done" ? "You're back on air" : "Back on air"}
          </h2>
          <span className="small muted">
            {restoredWords(restore)}
            {step !== "done" && !restore.undo && " Three steps get your stream running again."}
          </span>
        </div>
        {restore.undoable && !restore.undo && (
          <Button label="Undo the restore" variant="ghost" size="sm" busy={undoing} data-testid="boa-undo" onClick={() => void undo()} />
        )}
        <Button
          label="Close Back on air"
          icon="x"
          iconOnly
          variant="ghost"
          size="sm"
          busy={busy === "close"}
          data-testid="boa-close"
          onClick={() => void close()}
        />
      </div>
      {step !== "done" && (
        <div className="boa-steps" role="group" aria-label="Steps">
          {WALK_STEPS.map((s, i) => (
            <button
              key={s}
              type="button"
              className={["boa-chip", s === step && "on", settled(s) && "done"].filter(Boolean).join(" ")}
              aria-current={s === step ? "step" : undefined}
              data-testid={`boa-chip-${s}`}
              onClick={() => setStep(s)}
            >
              {settled(s) ? <Icon name="check" size="sm" /> : <span className="n">{i + 1}</span>} {STEP_WORDS[s]}
            </button>
          ))}
        </div>
      )}

      {step === "sign-ins" && (
        <>
          <div className="list" role="list" aria-label={STEP_WORDS["sign-ins"]} data-testid="boa-sign-ins">
            {signIns.length === 0 && <p className="panel-body muted">The backup used no services that need signing in again.</p>}
            {signIns.map((s) => {
              const look = SIGN_IN_LOOK[s];
              const done = isDone(s);
              const later = restore.later.includes(s);
              return (
                <div className="item" role="listitem" key={s} data-testid={`boa-sign-in-${s}`}>
                  <Icon name={look.icon} size="sm" />
                  <div className="grow">
                    <div className="t">{look.name}</div>
                    <div className="s">
                      {done
                        ? "Signed in"
                        : later
                          ? `Left for later. ${look.how}`
                          : s === "twitch" && restore.channel
                            ? `${restore.channel}. ${look.how}`
                            : look.how}
                    </div>
                  </div>
                  {done ? (
                    <span className="chip good">
                      <Icon name="check" size="sm" /> Done
                    </span>
                  ) : (
                    <>
                      <Button
                        label="Sign in"
                        size="sm"
                        variant={s === signIns[0] ? "primary" : "default"}
                        onClick={() => {
                          setPressed((p) => new Set(p).add(s));
                          openStudio(look.route);
                        }}
                      />
                      {s !== "twitch" && pressed.has(s) && <Button label="Done" size="sm" onClick={() => void mark(s, "done")} />}
                      {!later && <Button label="Later" size="sm" variant="ghost" onClick={() => void mark(s, "later")} />}
                    </>
                  )}
                </div>
              );
            })}
          </div>
          <div className="boa-foot">
            <span className="small dim grow">Sign-ins and keys never go in a backup, so each is made again here.</span>
            <Button
              label="Next: OBS"
              variant="primary"
              data-testid="boa-next-obs"
              onClick={() => void leaveStep("sign-ins", signIns.every(isDone) ? "done" : "later")}
            />
          </div>
        </>
      )}

      {step === "obs" && (
        <>
          <div className="list" role="list" aria-label={STEP_WORDS.obs} data-testid="boa-obs">
            {!obsConnected ? (
              <div className="item">
                <Icon name="obs" size="sm" />
                <div className="grow">
                  <div className="t">OBS isn&apos;t connected</div>
                  <div className="s">Open OBS on this PC. ShowSteward finds it by itself, or you can type its address and password in Connections, OBS.</div>
                </div>
                <Button label="Connect to OBS" size="sm" variant="primary" onClick={() => openStudio("#obs")} />
              </div>
            ) : (
              <>
                <div className="item">
                  <Icon name="check" size="sm" />
                  <div className="grow">
                    <div className="t">Connected to OBS{obs?.version ? ` ${obs.version.obs}` : ""}</div>
                    <div className="s">{check ? "Checked just now" : "Checking…"}</div>
                  </div>
                  <Button label="Check again" size="sm" variant="ghost" onClick={() => void checkObs()} />
                </div>
                {walkObs.rows.map((r) => (
                  <div className="item" role="listitem" key={r.key} data-testid={`boa-obs-${r.key}`} data-ok={r.ok === null ? "unknown" : String(r.ok)}>
                    <Icon name={r.ok === true ? "check" : r.ok === false ? "alert" : "info"} size="sm" />
                    <div className="grow">
                      <div className="t">{r.name}</div>
                      <div className="s">{r.text}</div>
                    </div>
                  </div>
                ))}
                {walkObs.noScenes && (
                  <div className="item">
                    <Icon name="layers" size="sm" />
                    <div className="grow">
                      <div className="t">No scene shows ShowSteward&apos;s overlay yet</div>
                      <div className="s">Choose the scenes it goes in, as setup does.</div>
                    </div>
                    <Button label="Choose scenes" size="sm" onClick={() => openStudio("#obs")} />
                  </div>
                )}
              </>
            )}
          </div>
          <div className="boa-foot">
            <span className="small dim grow">Put back adds the same sources as setup&apos;s Add to OBS. Nothing of yours in OBS is moved or removed.</span>
            <Button label="Back" variant="ghost" onClick={() => setStep("sign-ins")} />
            {obsConnected && putBackCount > 0 && (
              <Button
                label={`Put back the ${walkObs.missing} missing`}
                icon="wand"
                variant="primary"
                busy={busy === "put-back"}
                data-testid="boa-put-back"
                onClick={() => void putBack()}
              />
            )}
            <Button
              label={obsConnected && walkObs.missing === 0 && !walkObs.noScenes ? "Next" : "Later"}
              variant={obsConnected && putBackCount > 0 ? "ghost" : "primary"}
              data-testid="boa-next-look"
              onClick={() => void leaveStep("obs", obsConnected && walkObs.missing === 0 && !walkObs.noScenes ? "done" : "later")}
            />
          </div>
        </>
      )}

      {step === "look" && (
        <>
          <div className="list" data-testid="boa-look">
            {restore.look.map((line) => {
              const place = lookPlace(line);
              return (
                <div className="item" key={line}>
                  <Icon name={place?.icon ?? "eye"} size="sm" />
                  <div className="grow">
                    <div className="t boa-wrap">{line}</div>
                  </div>
                  {place && <Button label={place.label} asWritten size="sm" onClick={() => openStudio(place.route)} />}
                </div>
              );
            })}
            {backups && !backups.schedule.on && (
              <div className="item">
                <Icon name="clock" size="sm" />
                <div className="grow">
                  <div className="t">Whole copies to a folder are off on this PC.</div>
                  <div className="s boa-wrap">
                    Switch them on in Backups and moving when you&apos;re ready. A backup goes only where you put it, and we have no access to it.
                  </div>
                </div>
                <Button label="Open" size="sm" onClick={() => openStudio(SCHEDULED_BACKUPS_HASH)} />
              </div>
            )}
            {restore.look.length === 0 && (!backups || backups.schedule.on) && <p className="panel-body muted">Nothing else needs a look.</p>}
          </div>
          <div className="boa-foot">
            <span className="small dim grow">Each can wait. Close takes this away from Home; Undo stays in Backups and moving, Restore a whole backup.</span>
            <Button label="Back" variant="ghost" onClick={() => setStep("obs")} />
            <Button label="Done" variant="primary" data-testid="boa-done" onClick={() => void leaveStep("look", "done")} />
          </div>
        </>
      )}

      {step === "done" && (
        <div className="boa-foot">
          <span className="small muted grow">
            {remaining.length === 0
              ? "Everything in the walk-through is done or left for later. What was left for later is in Connections whenever you want it."
              : `Still open: ${remaining.map((s) => STEP_WORDS[s].toLowerCase()).join(", ")}.`}
          </span>
          <Button label="Close" variant="primary" busy={busy === "close"} data-testid="boa-finish" onClick={() => void close()} />
        </div>
      )}
      {confirmDialog}
    </section>
  );
}
