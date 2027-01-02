/**
 * S-33 Panic button (Studio, Safety), mock-up docs/v2/mockups/studio.html "S-33": whether the button
 * shows and how it is set off, its steps (panic-steps.tsx), what Undo does, its two hotkeys (the same
 * rows as S-20 Hotkeys), Try it, what viewers see, and where else it is. Every change saves at once
 * with the whole settings (`panic.saveSettings`) and the page follows `panic.state`.
 *
 * #panic-button/<step id> opens the page at that step, with focus on its option: the dashboard's
 * "Choose a scene" (D-39) asks for #panic-button/scene.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { panicIsOn, type HotkeyRow, type PanicSettings, type PanicState } from "@showsteward/protocol";
import { Button, Chip, Icon, PageColumns, PageHeader, SettingRow, Switch, useConfirm, useToaster, type IconName } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { HotkeySettings, useHotkeys } from "../hotkeys/hotkey-parts.js";
import { createPanicSaves, liveWarning, panicStepOf, sceneShown, shortKeys, triedText, type PanicChange, type PanicSaves } from "./panic-format.js";
import { StepsSection } from "./panic-steps.js";

/** The Undo heading, where "Skip past the steps" lands. */
const UNDO_TITLE = "pb-undo";

export function PanicScreen({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const state = useTopic("panic.state");
  const obs = useTopic("obs.state");
  const hotkeys = useHotkeys();
  const [settings, setSettings] = useState<PanicSettings | null>(null);
  const saves = useRef<PanicSaves | null>(null);
  saves.current ??= createPanicSaves(async (next) => (await bridge.request("panic.saveSettings", { settings: next })).settings, setSettings);
  const server = state?.settings;
  useEffect(() => {
    if (server) saves.current!.follow(server);
  }, [server]);

  const offline = connection !== "connected";
  const save = (change: PanicChange): Promise<string | null> => saves.current!.change(change);
  const change = async (c: PanicChange): Promise<string | null> => {
    const problem = await save(c);
    if (problem !== null) toaster.show({ kind: "problem", title: "Not saved", text: problem });
    return problem;
  };
  const set = (patch: Partial<PanicSettings>): void => void change((s) => ({ ...s, ...patch }));

  // The step another page asked for, once its row is there and can be used; and again when it is asked for again. Not when the
  // connection comes back: the keyboard may be somewhere else by then.
  const wasReady = useRef(false);
  wasReady.current ||= settings !== null && !offline;
  const ready = wasReady.current;
  useEffect(() => {
    if (!ready) return;
    const show = (): void => {
      const step = panicStepOf(hash);
      const row = step && document.getElementById(`panic-step-${step}`);
      if (!row) return;
      row.scrollIntoView({ block: "center" });
      row.querySelector<HTMLElement>("select, .pb-own .btn, .switch")?.focus({ preventScroll: true });
    };
    show();
    return bridge.windows.onRoute((asked) => {
      if (asked === hash) show();
    });
  }, [bridge, hash, ready]);

  // The page's own switch, in its header with its state in words (SHW-11): whether the button is on the dashboard.
  const head = (
    <PageHeader
      title="Panic button"
      headingId="panic-title"
      lead="One button that makes the stream safe in a second, for a hate raid, something on screen that shouldn't be, or anything else that needs the stream calmed down at once. Undo puts it all back."
      actions={
        settings && (
          <label className="pb-shown" title="At the right end of the dashboard's top bar, and in compact mode. The hotkeys and deck keys work either way.">
            <span className="small muted">On the dashboard</span>
            <Switch label="Show the panic button" words={["Shown", "Hidden"]} on={settings.shown} disabled={offline} onChange={(shown) => set({ shown })} />
          </label>
        )
      }
    />
  );
  if (!settings || !state)
    return (
      <section className="pb-page" aria-labelledby="panic-title">
        {head}
        <p className="muted">{offline ? "The panic button's settings show here once ShowSteward's background service is running." : "Loading…"}</p>
      </section>
    );

  const scenes = !offline && obs?.status === "connected" ? obs.scenes.map((s) => s.name) : null;
  const row = (action: "panic.press" | "panic.undo"): HotkeyRow | undefined => hotkeys?.rows.find((r) => r.action === action);

  return (
    <section className="pb-page" aria-labelledby="panic-title">
      {head}
      <div className="ed page-beside">
        <PageColumns beside>
          <section className="sec" aria-labelledby="pb-button">
            <h2 id="pb-button">The button</h2>
            <div className="card setting-list">
              <Choice
                title="To set it off"
                text="The same on the dashboard and the web deck"
                value={settings.press}
                disabled={offline}
                options={[
                  { value: "hold", label: "Hold it for 1 second", text: "A slip of the mouse can't set it off", recommended: true },
                  { value: "click", label: "Click once", text: "For anyone who can't hold a button down" },
                ]}
                onChange={(press) => set({ press })}
              />
            </div>
          </section>

          <StepsSection steps={settings.steps} scenes={scenes} disabled={offline} change={change} save={save} skipTo={UNDO_TITLE} />

          <section className="sec" aria-labelledby={UNDO_TITLE}>
            {/* "Skip past the steps" lands here. */}
            <h2 id={UNDO_TITLE} tabIndex={-1}>
              Undo
            </h2>
            <p className="small muted">
              Undo puts back only what the panic button changed, last step first. Anything you, a mod or a rule changed since is left as it is now, and the
              dashboard says so.
            </p>
            <div className="card setting-list">
              <SettingRow
                title="Alerts, read aloud, effects and chat commands that arrive while panic is on"
                text={`Held alerts wait for "Catch up in one" or "Play them one by one" after Undo; held commands run then. "Drop everything held" on the panic bar changes it for one panic.`}
                control={
                  <select
                    className="select pb-held"
                    aria-label="Alerts that arrive while panic is on"
                    value={settings.dropHeld ? "drop" : "hold"}
                    disabled={offline}
                    onChange={(e) => set({ dropHeld: e.currentTarget.value === "drop" })}
                  >
                    <option value="hold">Hold them, and ask after Undo</option>
                    <option value="drop">Let them go</option>
                  </select>
                }
              />
              <SettingRow
                title="How long Undo is offered"
                text="Until you use it. It doesn't time out, and still works after a restart."
                control={<Chip icon="lock">Until you use it</Chip>}
              />
            </div>
            <p className="small dim">
              Undo can't bring back alerts that were stopped, or anything viewers already saw. Bans and timeouts made while panic was on stay.
            </p>
          </section>

          <section className="sec" aria-labelledby="pb-hotkeys">
            <h2 id="pb-hotkeys">Hotkeys</h2>
            <div className="card setting-list">
              <HotkeySettings
                offline={offline}
                lines={[
                  { row: row("panic.press"), name: "Set off the panic button", text: "Works while you're in your game or in OBS" },
                  { row: row("panic.undo"), name: "Undo the panic button" },
                ]}
              />
              <Choice
                title="Pressing the hotkey"
                text="Windows doesn't tell an app when a key is let go, so a hotkey can't be held. Pressing it twice does the same job."
                value={settings.hotkey}
                disabled={offline}
                options={[
                  { value: "twice", label: "Twice within 2 seconds", text: 'The first press shows "Press again for panic"', recommended: true },
                  { value: "once", label: "Once", text: "For a key used for nothing else" },
                ]}
                onChange={(hotkey) => set({ hotkey })}
              />
            </div>
            <p className="small dim">
              Both also appear on the <a href="#hotkeys">Hotkeys</a> page. Hardware decks have the same two actions in their own apps, and the web deck has them
              in the <a href="#decks/layout">deck layout editor</a>.
            </p>
          </section>
        </PageColumns>

        <aside className="ed-side" aria-label="Try it, and where it is">
          <h2 className="panel-title">Try it</h2>
          <TryIt state={state} settings={settings} scenes={scenes} offline={offline} />
          <h2 className="panel-title">What viewers see</h2>
          <ViewersSee settings={settings} scenes={scenes} />
          <h2 className="panel-title">Also on</h2>
          <div className="panel">
            <div className="list">
              <button type="button" className="item hover pb-also" onClick={() => void bridge.windows.open("dashboard")}>
                <AlsoOn icon="home" name="Dashboard and compact mode" where={settings.shown ? "Top bar" : "Not shown"} />
              </button>
              <a className="item hover pb-also" href="#decks">
                <AlsoOn icon="phone" name="Web deck" where="Pinned key" />
              </a>
              <a className="item hover pb-also" href="#decks">
                <AlsoOn icon="grid" name="Stream Deck and other decks" where="An action" />
              </a>
              <a className="item hover pb-also" href="#hotkeys">
                <AlsoOn icon="keyboard" name="Hotkeys" where={shortKeys(row("panic.press"))} />
              </a>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}

function AlsoOn({ icon, name, where }: { icon: IconName; name: string; where: string }): ReactElement {
  return (
    <>
      <Icon name={icon} />
      <span className="grow">{name}</span>
      <span className="small dim">{where}</span>
    </>
  );
}

/** A setting with a round button for each answer, and a line under each. */
function Choice<T extends string>({
  title,
  text,
  value,
  options,
  disabled,
  onChange,
}: {
  title: string;
  text: string;
  value: T;
  options: readonly { value: T; label: string; text: string; recommended?: boolean }[];
  disabled: boolean;
  onChange: (value: T) => void;
}): ReactElement {
  const id = useId();
  return (
    <SettingRow
      className="pb-choice"
      title={title}
      text={text}
      control={(names) => (
        <div className="col" role="radiogroup" {...names}>
          {options.map((o) => (
            <label className="row" key={o.value}>
              <input
                className="radio"
                type="radio"
                name={id}
                value={o.value}
                checked={value === o.value}
                disabled={disabled}
                aria-labelledby={`${id}-${o.value}`}
                aria-describedby={`${id}-${o.value}-why`}
                onChange={() => onChange(o.value)}
              />
              <span>
                <b id={`${id}-${o.value}`}>{o.label}</b>{" "}
                {o.recommended && (
                  <Chip tone="info" className="pb-rec">
                    Recommended
                  </Chip>
                )}
                <span className="small muted pb-why" id={`${id}-${o.value}-why`}>
                  {o.text}
                </span>
              </span>
            </label>
          ))}
        </div>
      )}
    />
  );
}

/** Runs it for real; while panic is on, set off here or anywhere, it says how it went and offers Undo. */
function TryIt({
  state,
  settings,
  scenes,
  offline,
}: {
  state: PanicState;
  settings: PanicSettings;
  scenes: readonly string[] | null;
  offline: boolean;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const [busy, setBusy] = useState(false);
  const on = panicIsOn(state);
  const tried = offline ? null : triedText(state);
  const nothing = !settings.steps.some((s) => s.on);

  const run = async (what: "panic.press" | "panic.undo", failed: string): Promise<boolean> => {
    setBusy(true);
    try {
      await bridge.request(what, { from: "studio" });
      return true;
    } catch (err) {
      toaster.show({ kind: "problem", title: failed, text: failureText(err, "change") });
      return false;
    } finally {
      setBusy(false);
    }
  };
  /** Live on Twitch, or OBS is streaming. Asked for now: the OBS state sent to windows can be a second old. */
  const onAir = async (): Promise<boolean> => {
    const [live, obs] = await Promise.all([
      bridge
        .request("stream.getLive", {})
        .then((l) => l.live)
        .catch(() => false),
      bridge
        .request("obs.getState", {})
        .then((o) => o.status === "connected" && o.readings?.streaming === true)
        .catch(() => false),
    ]);
    return live || obs;
  };
  const press = async (): Promise<void> => {
    if (await onAir()) {
      const yes = await confirm({
        title: "You're live. Try the panic button anyway?",
        body: liveWarning(settings, scenes),
        confirmLabel: "Try it",
        cancelLabel: "Not now",
        tone: "danger",
      });
      if (!yes) return;
    }
    if (await run("panic.press", "The panic button was not set off")) toaster.show({ kind: "done", title: "Panic on. Undo is here and on the dashboard." });
  };

  return (
    <div className="card col pb-try">
      <p className="small muted">Runs every step for real, so you can see it work, then press Undo. Best done before you go live, with OBS open.</p>
      <div role="status" className="col">
        {tried && <b className={on ? "pb-on" : undefined}>{tried.text}</b>}
        {tried?.problems.map((p) => (
          <span className="small pb-warn" key={p}>
            <Icon name="alert" size="sm" /> {p}
          </span>
        ))}
      </div>
      {on ? (
        <Button label="Undo" icon="history" busy={busy || state.phase === "undoing"} disabled={offline} onClick={() => void run("panic.undo", "Not undone")} />
      ) : (
        <Button
          label="Try it now"
          icon="siren"
          busy={busy}
          disabled={offline || nothing}
          title={nothing ? "Every step is off" : undefined}
          onClick={() => void press()}
        />
      )}
      {confirmDialog}
    </div>
  );
}

function ViewersSee({ settings, scenes }: { settings: PanicSettings; scenes: readonly string[] | null }): ReactElement {
  const scene = sceneShown(settings, scenes);
  const hidden = settings.steps.some((s) => s.kind === "hide-overlay" && s.on);
  return (
    <div className="col pb-see">
      <div className="mini-stage brb">
        <div className="brb-t">
          {scene ?? "Your stream"}
          <small>{scene ? `your "${scene}" scene` : "the scene you are on"}</small>
        </div>
      </div>
      <span className="small dim">
        {scene ? "Only its name shows here; the scene itself is in OBS." : "The scene stays as it is."}{" "}
        {hidden ? "Nothing from ShowSteward is on it while panic is on." : "Your overlay stays on it, as Hide the overlay is off."}
      </span>
    </div>
  );
}
