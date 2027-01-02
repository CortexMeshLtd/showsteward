/**
 * S-26 AI assistants (Studio, Connections): let any assistant app that speaks MCP (Claude, Codex,
 * Gemini CLI, Copilot in VS Code and others) connect to ShowSteward, choose what each may do, and
 * see (and undo) what they did. "Connect an assistant" has setup help for each app.
 *
 * Everything comes from the Core's `assistants.state` topic. A new assistant's key comes back once,
 * from assistants.add; the screen keeps it only while "Connect an assistant" is open, shows it
 * masked, and copies the real one. Closed before the key went anywhere, the assistant is taken away
 * again: nothing could ever use it.
 *
 * HTML an assistant suggests (S-O37) waits at the top, and opens over this page at #assistants/suggestion/<id> (S-O36).
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import {
  ASSISTANT_GROUP_INFO,
  ASSISTANT_APP_CHOICES,
  ASSISTANT_APP_GUIDES,
  ASSISTANT_GROUPS,
  assistantSetupLine,
  DEFAULT_ASSISTANT_GROUPS,
  maskKey,
  type Assistant,
  type AssistantActivity,
  type AssistantAddApp,
  type AssistantAppChoice,
  type AssistantGroup,
  type AssistantKind,
  type AssistantsState,
} from "@showsteward/protocol";
import {
  Banner,
  Button,
  buttonClass,
  Chip,
  Dialog,
  EmptyState,
  Icon,
  PageColumns,
  PageHeader,
  Segmented,
  SettingRow,
  Switch,
  useConfirm,
  useToaster,
  type IconName,
} from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { copyText } from "../app-pages/app-pages-data.js";
import { useBridge, useTopic } from "../bridge.js";
import { themeRoute } from "../overlays/look-routes.js";
import { LookSuggestion } from "../widget-looks/look-suggestion.js";
import { LookSuggestionNotices } from "../widget-looks/look-suggestion-notice.js";
import { suggestionOf, suggestionRoute } from "../widget-looks/suggestion-format.js";
import {
  ACTIVITY_FILTERS,
  activityIcon,
  activityLine,
  assistantLine,
  clockTime,
  filterActivity,
  groupChips,
  openHref,
  nameForKind,
  outcomeChip,
  withGroup,
  type ActivityFilter,
} from "./assistants-format.js";

const errorText = (err: unknown): string => (err instanceof Error ? err.message : "ShowSteward could not do that.");

/** Ticks once a minute, so "2 minutes ago" stays true. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** S-26's "Things you can ask for", as drawn. */
const EXAMPLES: readonly { icon: IconName; text: string }[] = [
  { icon: "help", text: "“Why aren't my alerts showing in OBS? Fix it.”" },
  { icon: "film", text: "“Make a follow animation with falling leaves and the name in gold.”" },
  { icon: "command", text: "“Add a !discord command that mods and subs can use once a minute.”" },
  { icon: "zap", text: "“When someone donates £10 or more, play confetti and switch to Just Chatting.”" },
  { icon: "obs", text: "“Set up three scenes in OBS: starting, live and ending.”" },
  { icon: "award", text: "“Add a Twitch reward called Fart that plays streamers and a fart noise.”" },
  { icon: "grid", text: "“Build me a deck page for my scenes and music.”" },
  { icon: "edit", text: "“Make my goal bar look like lava filling up a trough.”" },
  { icon: "edit", text: "“The long names in my follower widget get cut off. Fix it.”" },
];

export function AssistantsScreen({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const state = useTopic("assistants.state");
  const suggestions = useTopic("lookSuggestions.state");
  const waits = new Set(suggestions?.waiting.map((s) => s.id));
  const looking = suggestionOf(hash);
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const [connecting, setConnecting] = useState<{ id: string; key: string } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const connectButton = useRef<HTMLButtonElement>(null);
  const [confirm, confirmDialog] = useConfirm();
  const offline = connection !== "connected";

  const fail = (title: string) => (err: unknown) => toaster.show({ kind: "problem", title, text: errorText(err) });

  const setEnabled = async (enabled: boolean): Promise<void> => {
    setBusy(true);
    try {
      const next = await bridge.request("assistants.setEnabled", { enabled });
      if (enabled && next.listening)
        toaster.show({ kind: "done", title: "Assistants can connect", text: "Only from this computer, and only with a key you made here." });
    } catch (err) {
      fail("Could not change that")(err);
    } finally {
      setBusy(false);
    }
  };

  const connect = async (): Promise<void> => {
    try {
      const made = await bridge.request("assistants.add", {
        name: nameForKind("claude-desktop", null),
        kind: "claude-desktop",
        groups: [...DEFAULT_ASSISTANT_GROUPS],
      });
      setConnecting({ id: made.assistant.id, key: made.key });
    } catch (err) {
      fail("Could not connect an assistant")(err);
    }
  };

  const remove = async (a: Assistant): Promise<void> => {
    try {
      await bridge.request("assistants.remove", { id: a.id });
      toaster.show({ kind: "done", title: `${a.name} can no longer connect` });
    } catch (err) {
      fail(`Could not remove ${a.name}`)(err);
    }
  };

  const undo = async (entry: AssistantActivity, anyway = false): Promise<void> => {
    try {
      const done = await bridge.request("assistants.undo", { activity: entry.id, ...(anyway ? { anyway: true } : {}) });
      // Decision record 20: what was built in OBS has changed since, so the streamer is asked, naming each change.
      // After "Undo anyway" the rest carry on; another part that has changed asks again.
      if (!done.ok && done.changed && done.changed.length > 0) {
        const partly = done.message.startsWith("Some of it was undone") ? "Some of it was undone already. " : "";
        const sure = await confirm({
          title: "It has changed in OBS since it was made",
          body: `${partly}${done.changed.join(" ")} If you undo it anyway, what ShowSteward made goes, but no source of yours is deleted.`,
          confirmLabel: "Undo anyway",
          cancelLabel: "Keep it",
          tone: "danger",
        });
        if (sure) await undo(entry, true);
        return;
      }
      toaster.show(done.ok ? { kind: "done", title: done.message } : { kind: "problem", title: "Could not undo that", text: done.message });
    } catch (err) {
      fail("Could not undo that")(err);
    }
  };

  const enabled = state?.enabled ?? false;
  const assistants = state?.assistants ?? [];
  const shown = filterActivity(state?.activity ?? [], filter);
  const editingAssistant = assistants.find((a) => a.id === editing) ?? null;

  return (
    <div className="stack-lg ai-screen">
      <PageHeader
        title="AI assistants"
        headingId="assistants-title"
        lead="Let an AI assistant such as Claude, Codex, Gemini or GitHub Copilot help you set up ShowSteward, build animations and run your stream controls. Any app that supports MCP can connect, on this computer only."
        actions={
          <label className="ai-allow">
            <span className="small muted">Allow assistants to connect</span>
            <Switch words on={enabled} disabled={offline || busy || state === null} onChange={(on) => void setEnabled(on)} />
          </label>
        }
      />

      <PageColumns>
        <LookSuggestionNotices onLook={(s) => void (window.location.hash = suggestionRoute(s.id))} />
        {state?.problem && <Banner tone="warn" title="Assistants cannot connect" text={state.problem} asWritten />}
        <Banner
          tone="info"
          icon="shield"
          title="You choose what each assistant may do"
          text="An assistant never sees your sign-ins or keys. Anything costly or hard to undo, such as running an ad or banning someone, asks you on this PC first, and so does a rule that does something you have not allowed the assistant to do. Everything it does is listed below. Changes to your set-up can be undone; what has already happened on stream, such as an ad, can't."
        />

        <section className="panel" aria-labelledby="ai-connected">
          <div className="panel-head">
            <Icon name="sparkle" />
            <h2 className="panel-title" id="ai-connected">
              Connected assistants
            </h2>
            <span className="spacer" />
            <Button
              ref={connectButton}
              label="Connect an assistant"
              variant="primary"
              size="sm"
              icon="plus"
              disabled={offline || state === null}
              onClick={() => void connect()}
            />
          </div>
          {assistants.length === 0 ? (
            <EmptyState icon="sparkle" title="No assistants yet" text="Connect one, then ask it to build you an animation." />
          ) : (
            <div className="list" role="list">
              {assistants.map((a) => (
                <div className="item" role="listitem" key={a.id}>
                  <span className={a.connected && enabled ? "dot good" : "dot"} aria-hidden="true" />
                  <div className="grow">
                    <div className="t">{a.name}</div>
                    <div className="s">{assistantLine(a, now, enabled)}</div>
                  </div>
                  <span className="ai-chips">
                    {groupChips(a.groups, ASSISTANT_GROUPS).map((chip) => (
                      <Chip key={chip.label} tone={chip.on ? "good" : undefined}>
                        {chip.label}
                      </Chip>
                    ))}
                  </span>
                  <Button label="Permissions" variant="ghost" size="sm" aria-label={`Permissions for ${a.name}`} onClick={() => setEditing(a.id)} />
                  <Button label="Remove" variant="ghost" size="sm" className="danger" aria-label={`Remove ${a.name}`} onClick={() => void remove(a)} />
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="grid g2">
          <div className="card col">
            <h2 className="panel-title" id="ai-ask">
              Things you can ask for
            </h2>
            <div className="col" role="list" aria-labelledby="ai-ask">
              {EXAMPLES.map((e) => (
                <div className="row small" role="listitem" key={e.text}>
                  <Icon name={e.icon} size="sm" /> {e.text}
                </div>
              ))}
            </div>
          </div>
          <div className="card col">
            <h2 className="panel-title">What the six permissions mean</h2>
            {ASSISTANT_GROUP_INFO.map((g) => (
              <div className="row small ai-perm" key={g.key}>
                <b>{g.label}</b>
                <span className="muted">{g.meaning}</span>
              </div>
            ))}
          </div>
        </div>

        <section className="panel" aria-labelledby="ai-done">
          <div className="panel-head">
            <Icon name="history" />
            <h2 className="panel-title" id="ai-done">
              What assistants have done
            </h2>
            <span className="spacer" />
            <Segmented
              label="Show"
              options={ACTIVITY_FILTERS.map((f) => ({ label: f.label }))}
              value={ACTIVITY_FILTERS.findIndex((f) => f.key === filter)}
              onChange={(i) => setFilter(ACTIVITY_FILTERS[i]?.key ?? "all")}
            />
          </div>
          {shown.length === 0 ? (
            <p className="panel-body muted small">
              {filter === "all"
                ? "Nothing yet. What assistants read and change shows here. It is stored locally on this computer, where we have no access to it, and stays after ShowSteward restarts."
                : filter === "changes"
                  ? "No changes yet."
                  : "Nothing has needed asking yet."}
            </p>
          ) : (
            <div className="list" role="list">
              {shown.map((entry) => {
                const chip = outcomeChip(entry);
                const open = openHref(entry);
                const suggestion = entry.suggestion !== undefined && waits.has(entry.suggestion) ? entry.suggestion : null;
                return (
                  <div className="item" role="listitem" key={entry.id}>
                    <span className="small dim num ai-time">{clockTime(entry.at, now)}</span>
                    <Icon name={activityIcon(entry)} />
                    <div className="grow">
                      <div className="t">{entry.title}</div>
                      <div className="s">{activityLine(entry, suggestion !== null)}</div>
                    </div>
                    {chip && <Chip tone={chip.tone}>{chip.text}</Chip>}
                    {open && (
                      <a className={buttonClass({ variant: "ghost", size: "sm" })} href={open} aria-label={`Open: ${entry.title}`}>
                        Open
                      </a>
                    )}
                    {suggestion && (
                      <a className={buttonClass({ variant: "ghost", size: "sm" })} href={suggestionRoute(suggestion)} aria-label={`Look at it: ${entry.title}`}>
                        Look at it
                      </a>
                    )}
                    {entry.tool === "build_in_obs" && entry.change && entry.outcome === "done" && (
                      <a className={buttonClass({ variant: "ghost", size: "sm" })} href="#obs">
                        See what was made
                      </a>
                    )}
                    {entry.canUndo && <Button label="Undo" variant="ghost" size="sm" aria-label={`Undo: ${entry.title}`} onClick={() => void undo(entry)} />}
                  </div>
                );
              })}
            </div>
          )}
        </section>
        <p className="small dim">
          Chat messages and viewer names are passed to an assistant marked as untrusted text, so a viewer can't give it instructions by typing in chat.
        </p>
      </PageColumns>

      {connecting && state && (
        <ConnectDialog
          state={state}
          id={connecting.id}
          secret={connecting.key}
          onClose={() => setConnecting(null)}
          fallbackFocus={() => connectButton.current}
        />
      )}
      {editingAssistant && <PermissionsDialog assistant={editingAssistant} onClose={() => setEditing(null)} />}
      {looking && (
        <LookSuggestion
          key={looking}
          id={looking}
          // What was suggested is the place's draft by now.
          openEditor={({ home }) => void (window.location.hash = themeRoute(home.theme, home.place, "html"))}
          onClose={() => {
            // Not where it was closed by going to the editor.
            if (suggestionOf(window.location.hash)) window.location.hash = "#assistants";
          }}
        />
      )}
      {confirmDialog}
    </div>
  );
}

/** "Add to …" on the button, for the apps ShowSteward can add itself to. */
const ADD_LABELS: Readonly<Record<AssistantAddApp, string>> = {
  "claude-desktop": "Add to Claude Desktop",
  vscode: "Add to VS Code",
  devin: "Add to Devin Desktop",
};
const canAdd = (app: AssistantAppChoice): app is AssistantAddApp => app in ADD_LABELS;

/**
 * S-26 "Connect an assistant": the assistant app, its setup help (Add to …, or a line to copy with
 * the key masked), and what it may do. Choosing ChatGPT says why it cannot connect.
 */
function ConnectDialog({
  state,
  id,
  secret,
  onClose,
  fallbackFocus,
}: {
  state: AssistantsState;
  id: string;
  secret: string;
  onClose: () => void;
  fallbackFocus: () => HTMLElement | null;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const assistant = state.assistants.find((a) => a.id === id) ?? null;
  const [app, setApp] = useState<AssistantAppChoice>(assistant?.kind ?? "claude-desktop");
  const [name, setName] = useState(assistant?.name ?? "");
  const [adding, setAdding] = useState(false);
  /** The key has been copied or written into an app's settings, so this assistant may be in use. */
  const given = useRef(false);
  const busyAdding = useRef(false);
  const closed = useRef(false);
  const groups = assistant?.groups ?? [];
  const guide = ASSISTANT_APP_GUIDES[app];
  const line = assistantSetupLine(app, state.launch, secret);
  const masked = line === null ? null : maskKey(line, secret);

  const update = (change: { kind?: AssistantKind; name?: string; groups?: AssistantGroup[] }): void => {
    void bridge
      .request("assistants.update", { id, ...change })
      .catch((err: unknown) => toaster.show({ kind: "problem", title: "Could not save that", text: errorText(err) }));
  };

  const chooseApp = (next: AssistantAppChoice): void => {
    setApp(next);
    // ChatGPT cannot connect: the assistant keeps the app it had.
    if (next === "chatgpt") return;
    const nextName = nameForKind(next, name);
    setName(nextName);
    update({ kind: next, name: nextName });
  };

  const toggle = (group: AssistantGroup, on: boolean): void => {
    const next = withGroup(groups, group, on);
    update({ groups: ASSISTANT_GROUPS.filter((g) => next.includes(g)) });
  };

  /** Closed with the key given to nobody: the assistant goes again, and its key with it. */
  const discardUnused = async (): Promise<void> => {
    if (!closed.current || given.current || busyAdding.current) return;
    try {
      await bridge.request("assistants.remove", { id });
      toaster.show({ kind: "info", title: "No assistant was connected", text: "Its setup line was not copied or added to an app." });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Could not take the unused assistant away", text: errorText(err) });
    }
  };

  const copy = async (): Promise<void> => {
    if (line === null) return;
    const copied = await copyText(line);
    if (copied) given.current = true;
    toaster.show(
      copied
        ? { kind: "done", title: "Copied", text: "It holds this assistant's key: paste it only into your assistant." }
        : // The line on screen hides the key, so copying it by hand would not work.
          { kind: "problem", title: "Could not copy", text: "Press Copy again." },
    );
  };

  const addTo = async (target: AssistantAddApp): Promise<void> => {
    setAdding(true);
    busyAdding.current = true;
    const failed = `Could not add it to ${ASSISTANT_APP_GUIDES[target].label}`;
    try {
      const done = await bridge.request("assistants.addToApp", { id, key: secret, app: target });
      toaster.show(done.ok ? { kind: "done", title: done.message } : { kind: "problem", title: failed, text: done.message });
      if (done.ok) {
        given.current = true;
        dialog.current?.close("done");
      }
    } catch (err) {
      toaster.show({ kind: "problem", title: failed, text: errorText(err) });
    } finally {
      setAdding(false);
      busyAdding.current = false;
      void discardUnused();
    }
  };

  return (
    <Dialog
      ref={dialog}
      size="wide"
      className="dialog ai-dialog"
      labelledBy={`${ids}-title`}
      describedBy={`${ids}-intro`}
      onClose={() => {
        closed.current = true;
        onClose();
        void discardUnused();
      }}
      fallbackFocus={fallbackFocus}
    >
      <h2 id={`${ids}-title`}>Connect an assistant</h2>
      <Segmented
        label="Assistant"
        className="ai-apps"
        options={ASSISTANT_APP_CHOICES.map((k) => ({ label: ASSISTANT_APP_GUIDES[k].label }))}
        value={ASSISTANT_APP_CHOICES.indexOf(app)}
        onChange={(i) => chooseApp(ASSISTANT_APP_CHOICES[i] ?? "claude-desktop")}
      />
      {!state.enabled && guide.how !== "none" && (
        <Banner tone="warn" title="Assistants cannot connect yet" text="Switch on “Allow assistants to connect” when you have added this one." />
      )}
      <p id={`${ids}-intro`}>{guide.intro}</p>
      {canAdd(app) && (
        <div className="row">
          <Button label={ADD_LABELS[app]} variant="primary" busy={adding} onClick={() => void addTo(app)} />
          <span className="small muted">or copy the setup line and add it by hand</span>
        </div>
      )}
      {app === "other" && (
        <div className="field">
          <label htmlFor={`${ids}-name`}>Name</label>
          <input
            id={`${ids}-name`}
            className="input"
            value={name}
            maxLength={40}
            onChange={(event) => setName(event.currentTarget.value)}
            onBlur={() => {
              const trimmed = name.trim();
              if (trimmed && trimmed !== assistant?.name) update({ name: trimmed });
            }}
          />
        </div>
      )}
      {masked !== null && (
        <div className="field">
          <label htmlFor={`${ids}-line`}>{guide.lineLabel}</label>
          <div className="row ai-line">
            {masked.includes("\n") ? (
              <textarea id={`${ids}-line`} className="input mono" readOnly rows={8} value={masked} aria-describedby={`${ids}-help`} />
            ) : (
              <input id={`${ids}-line`} className="input mono" readOnly value={masked} aria-describedby={`${ids}-help`} />
            )}
            <Button label="Copy" icon="copy" onClick={() => void copy()} />
          </div>
          <span className="help" id={`${ids}-help`}>
            The key is made for this assistant only, and is shown only now. Removing the assistant here cancels it.
          </span>
        </div>
      )}
      <fieldset className="field ai-may">
        <legend>It may</legend>
        <div className="row wrap">
          {ASSISTANT_GROUP_INFO.map((g) => (
            <label className="check" key={g.key}>
              <input
                className="box"
                type="checkbox"
                checked={groups.includes(g.key)}
                disabled={!assistant || (g.key === "html" && !groups.includes("setup"))}
                onChange={(event) => toggle(g.key, event.currentTarget.checked)}
              />
              {g.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="row end">
        <Button label="Close" variant="ghost" onClick={() => dialog.current?.close("close")} />
      </div>
    </Dialog>
  );
}

/** S-26 "What <assistant> may do". Saved with Done; Esc leaves it as it was. */
function PermissionsDialog({ assistant, onClose }: { assistant: Assistant; onClose: () => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [groups, setGroups] = useState<AssistantGroup[]>(assistant.groups);
  const [askFirst, setAskFirst] = useState(assistant.askFirst);
  const [onlyWhenOpen, setOnlyWhenOpen] = useState(assistant.onlyWhenOpen);

  const save = async (): Promise<void> => {
    try {
      await bridge.request("assistants.update", { id: assistant.id, groups: ASSISTANT_GROUPS.filter((g) => groups.includes(g)), askFirst, onlyWhenOpen });
      toaster.show({ kind: "done", title: "Permissions saved" });
      dialog.current?.close("done");
    } catch (err) {
      toaster.show({ kind: "problem", title: "Could not save the permissions", text: errorText(err) });
    }
  };

  const setting = (key: string, title: string, text: string, on: boolean, change: (on: boolean) => void, disabled = false): ReactElement => (
    <SettingRow key={key} toggles title={title} text={text} control={(names) => <Switch {...names} on={on} disabled={disabled} onChange={change} />} />
  );

  return (
    <Dialog ref={dialog} size="wide" className="dialog ai-dialog" labelledBy={`${ids}-title`} onClose={onClose}>
      <h2 id={`${ids}-title`}>What {assistant.name} may do</h2>
      {ASSISTANT_GROUP_INFO.map((g) => {
        const row = setting(
          g.key,
          g.label,
          g.detail,
          groups.includes(g.key),
          (on) => setGroups((current) => withGroup(current, g.key, on)),
          g.key === "html" && !groups.includes("setup"),
        );
        // S-O37: under Set up, which it needs.
        return g.key === "html" ? (
          <div className="ai-perm-sub" key={g.key}>
            {row}
          </div>
        ) : (
          row
        );
      })}
      <div className="divider" />
      {setting(
        "ask",
        "Ask me first before costly actions",
        "Running an ad, starting a raid, banning, clearing chat, deleting things. Recommended.",
        askFirst,
        setAskFirst,
      )}
      {setting("open", "Only while ShowSteward is open on screen", "Refuse requests when the window is closed to the tray", onlyWhenOpen, setOnlyWhenOpen)}
      <div className="row end">
        <Button label="Done" variant="primary" onClick={() => void save()} />
      </div>
    </Dialog>
  );
}
