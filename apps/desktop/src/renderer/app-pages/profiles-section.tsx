/**
 * S-02 General's Profiles: the list (the one in use ticked, with what each holds), New profile, Rename, Export, Delete,
 * and switching by choosing another. The Core keeps them (packages/core/src/profiles) and answers every change with its
 * outcome; a switch while live, or while a running order, a giveaway, a heist or a backup runs, comes back as a question
 * that names what the yes stops (lesson 99), and only that is then allowed.
 */
import { useEffect, useId, useState, type ReactElement } from "react";
import type { ProfileEntry, ProfilesResult, ProfilesState } from "@showsteward/protocol";
import { Banner, Button, buttonClass, Icon, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { NameDialog } from "../animations/own-actions.js";
import { errorText } from "./app-pages-data.js";
import { freeProfileName, profileLine, switchAnswer } from "./app-pages-format.js";

/** S-25 opens with this profile chosen. */
export const profileExportHash = (id: string): string => `#import-export/profile/${encodeURIComponent(id)}`;

export function ProfilesSection({ connection, headingId }: { connection: ConnectionState | null; headingId: string }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const [confirm, confirmDialog] = useConfirm();
  const offline = connection !== "connected";

  // The topic, and each answer to a change as it arrives: whichever is newest is drawn.
  const topic = useTopic("profiles.state");
  const [state, setState] = useState<ProfilesState | null>(null);
  useEffect(() => {
    if (topic) setState(topic);
  }, [topic]);

  const [busy, setBusy] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<ProfileEntry | null>(null);
  const locked = offline || state === null || state.switching || busy !== null;

  /** Shows the Core's answer; true when it was done. */
  const answer = (result: ProfilesResult, failTitle: string): boolean => {
    setState(result.state);
    if (result.outcome === "done") {
      toaster.show({ kind: "done", title: result.message });
      return true;
    }
    if (result.outcome === "refused") toaster.show({ kind: "problem", title: failTitle, text: result.reason });
    return false;
  };

  const run = async (key: string, failTitle: string, work: () => Promise<ProfilesResult>): Promise<void> => {
    setBusy(key);
    try {
      answer(await work(), failTitle);
    } catch (err) {
      toaster.show({ kind: "problem", title: failTitle, text: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  const make = (): Promise<void> =>
    run("new", "The profile was not made", () =>
      bridge.request("profiles.create", { name: freeProfileName(state?.profiles.map((p) => p.name) ?? [], "New profile") }),
    );

  /** Asks the Core; a question is put to the streamer, and a yes asks again allowing exactly what it named. */
  const use = async (entry: ProfileEntry): Promise<void> => {
    setBusy(entry.id);
    try {
      const result = await switchAnswer(
        (allow) => bridge.request("profiles.use", { id: entry.id, allow }),
        (asked) => {
          setState(asked.state);
          return confirm({ title: asked.title, body: asked.body, confirmLabel: asked.confirmLabel, tone: "primary" });
        },
      );
      if (result) answer(result, `Still using ${state?.profiles.find((p) => p.inUse)?.name ?? "the profile in use"}`);
    } catch (err) {
      toaster.show({ kind: "problem", title: `${entry.name} was not switched to`, text: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  const remove = async (entry: ProfileEntry): Promise<void> => {
    const yes = await confirm({
      title: `Delete ${entry.name}?`,
      body: `Its alerts, commands, overlays, layouts, game layouts and hotkeys are deleted. The profile in use and the settings every profile shares stay as they are. This can't be undone.`,
      confirmLabel: "Delete profile",
      tone: "danger",
    });
    if (yes) await run(entry.id, "The profile was not deleted", () => bridge.request("profiles.remove", { id: entry.id }));
  };

  return (
    <section className="sec" aria-labelledby={headingId} data-testid="profiles">
      <div className="sec-head">
        <h2 id={headingId}>Profiles</h2>
        <Button label="New profile" icon="plus" size="sm" busy={busy === "new"} disabled={locked} onClick={() => void make()} />
      </div>
      <div className="card">
        <p className="small muted">
          A profile is a complete set-up: alerts, commands, overlays, layouts, game layouts and hotkeys. Handy if you run two kinds of stream. Your Twitch
          sign-in and music library are shared between them.
        </p>
        {state?.notice && <Banner tone="warn" title="Your profile was put back" text={state.notice} asWritten />}
        {state === null ? (
          <p className="small dim">{offline ? "Waiting for ShowSteward to start." : "Looking…"}</p>
        ) : (
          <div className="list" role="radiogroup" aria-labelledby={headingId}>
            {state.profiles.map((p) => (
              <div className="item" key={p.id} data-testid="profile-row">
                <input
                  type="radio"
                  className="radio"
                  name={`${ids}-profile`}
                  checked={p.inUse}
                  disabled={locked || !p.readable}
                  aria-labelledby={`${ids}-${p.id}-name`}
                  aria-describedby={`${ids}-${p.id}-line`}
                  onChange={() => void use(p)}
                />
                <div className="grow">
                  <div className="t" id={`${ids}-${p.id}-name`}>
                    {p.name}
                  </div>
                  <div className="s" id={`${ids}-${p.id}-line`}>
                    {state.switching && busy === p.id ? "Switching…" : profileLine(p)}
                  </div>
                </div>
                <Button label="Rename" variant="ghost" size="sm" aria-label={`Rename ${p.name}`} disabled={locked} onClick={() => setRenaming(p)} />
                {p.readable ? (
                  <a className={buttonClass({ variant: "ghost", size: "sm" })} href={profileExportHash(p.id)} aria-label={`Export ${p.name}`}>
                    Export
                  </a>
                ) : (
                  <Button label="Export" variant="ghost" size="sm" aria-label={`Export ${p.name}`} disabled />
                )}
                {!p.inUse && (
                  <Button label="Delete" variant="ghost" size="sm" aria-label={`Delete ${p.name}`} disabled={locked} onClick={() => void remove(p)} />
                )}
              </div>
            ))}
          </div>
        )}
        <p className="small dim ap-note">
          <Icon name="lock" size="sm" /> Profiles are stored locally on this PC and go in your scheduled backups. A profile holds media and settings only, never
          a sign-in. Choosing another asks first while you're live or while something is running, and a backup of your set-up is taken before it changes.
        </p>
      </div>
      {renaming && (
        <NameDialog
          title={`Rename ${renaming.name}`}
          label="Name"
          value={renaming.name}
          maxLength={40}
          confirmLabel="Rename"
          onDone={(name) => {
            const entry = renaming;
            setRenaming(null);
            if (name !== null && name !== entry.name) void run(entry.id, "It was not renamed", () => bridge.request("profiles.rename", { id: entry.id, name }));
          }}
        />
      )}
      {confirmDialog}
    </section>
  );
}
