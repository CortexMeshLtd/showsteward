/**
 * What the Studio's OBS page (S-04) and the setup wizard's OBS step (W-04, W-05) share: the steps by hand, OBS's
 * password, and switching OBS's WebSocket server on (decision 53): whether OBS is installed and open, the call, its
 * progress, and stopping it when the page that started it is left.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import type { AppContract, MethodResult, ObsInstall, ObsServerSwitch, ObsWindowState } from "@showsteward/protocol";
import { Banner, Button, Icon, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { switchSteps } from "../setup/obs-words.js";
import { errorWords } from "./twitch-shared.js";

const LOOK_EVERY_MS = 3_000;

/**
 * Whether OBS is installed and open (obs.getInstall), asked every few seconds while `wanted`, and at once when the
 * switch gets a step further. The connection is told to try straight away when OBS opens.
 */
export function useObsInstall(wanted: boolean, stage: ObsServerSwitch["stage"] | undefined): ObsInstall | null {
  const bridge = useBridge();
  const [install, setInstall] = useState<ObsInstall | null>(null);
  const before = useRef<ObsInstall | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const look = async (): Promise<void> => {
      const next = await bridge.request("obs.getInstall", {}).catch(() => null);
      if (!live) return;
      if (next) {
        const was = before.current;
        if (next.running && was && (!was.running || (next.serverOn && !was.serverOn))) void bridge.request("obs.retry", {}).catch(() => undefined);
        before.current = next;
        setInstall(next);
      }
      timer = setTimeout(() => void look(), LOOK_EVERY_MS);
    };
    void look();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [bridge, wanted, stage]);
  return install;
}

/** Starting and stopping the switch. `refused`: what the Core said when it would not start, in its words. */
export function useServerSwitchCall(): {
  busy: boolean;
  refused: string | null;
  call: (method: "obs.turnOnServer" | "obs.cancelServerSwitch") => Promise<void>;
} {
  const bridge = useBridge();
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const call = async (method: "obs.turnOnServer" | "obs.cancelServerSwitch"): Promise<void> => {
    setBusy(true);
    setRefused(null);
    try {
      await bridge.request(method, {});
    } catch (err) {
      setRefused(errorWords(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, refused, call };
}

/** Leaving the page stops a switch that still waits for OBS to close: nothing has been changed then. */
export function useStopSwitchOnLeave(stage: ObsServerSwitch["stage"] | undefined): void {
  const bridge = useBridge();
  const at = useRef(stage);
  at.current = stage;
  useEffect(
    () => () => {
      if (at.current === "closing" || at.current === "waiting" || at.current === "failed")
        void bridge.request("obs.cancelServerSwitch", {}).catch(() => undefined);
    },
    [bridge],
  );
}

/** The switch under way: its three steps with how far it has got, what OBS is waiting for, and Stop while OBS has not closed. */
export function ObsSwitchProgress({ sw, busy, onStop }: { sw: ObsServerSwitch; busy: boolean; onStop: () => void }): ReactElement {
  const canStop = sw.stage === "closing" || sw.stage === "waiting";
  return (
    <>
      <ul className="obs-switch-steps">
        {switchSteps(sw.stage).map(({ label, state }) => (
          <li key={label} data-state={state}>
            {state === "done" ? <Icon name="check" size="sm" /> : <span className={state === "now" ? "spin" : "obs-switch-todo"} aria-hidden="true" />}
            <span>
              {label}
              {state !== "todo" && <span className="sr-only">{state === "done" ? ": done" : ": happening now"}</span>}
            </span>
          </li>
        ))}
      </ul>
      {sw.message && <Banner tone="warn" title="OBS is still open" text={sw.message} asWritten />}
      {canStop && (
        <>
          <Button label="Stop" busy={busy} onClick={onStop} />
          <p className="small dim">OBS has been asked to close. If you stop, its settings stay as they are.</p>
        </>
      )}
    </>
  );
}

export type ObsGuide = NonNullable<MethodResult<AppContract, "obs.getServerGuide">["guide"]>;

/** How to switch OBS's remote control on by hand, while that is what is wrong; null otherwise. */
export function useObsGuide(obs: ObsWindowState | null): ObsGuide | null {
  const bridge = useBridge();
  const [guide, setGuide] = useState<ObsGuide | null>(null);
  const problem = obs?.problem?.code;
  const status = obs?.status;
  useEffect(() => {
    if (!problem || status !== "waiting") return setGuide(null);
    let live = true;
    bridge.request("obs.getServerGuide", {}).then(
      (answer) => live && setGuide(answer.guide),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge, problem, status]);
  return guide;
}

export function ObsGuideSteps({ guide }: { guide: ObsGuide }): ReactElement {
  return (
    <>
      <ol>
        {guide.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <span>{guide.after}</span>
    </>
  );
}

/**
 * OBS's password, typed once when ShowSteward can't read it from OBS's settings. It goes to the Core and is not shown
 * again. The page keeps what is typed, as this form comes and goes while ShowSteward tries again.
 */
export function ObsPasswordForm({
  labelledBy,
  password,
  onChange,
}: {
  labelledBy: string;
  password: string;
  onChange: (password: string) => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  const save = async (): Promise<void> => {
    setBusy(true);
    try {
      await bridge.request("obs.configure", { password });
      onChange("");
      toaster.show({ kind: "done", title: "Password saved. Connecting to OBS" });
    } catch (err) {
      toaster.show({ kind: "problem", title: "ShowSteward could not save the OBS password", text: errorWords(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="row conn-password"
      onSubmit={(e) => {
        e.preventDefault();
        if (password && !busy) void save();
      }}
    >
      <input
        className="input"
        type="password"
        autoComplete="off"
        aria-labelledby={labelledBy}
        value={password}
        onChange={(e) => onChange(e.target.value)}
        style={{ width: 200 }}
      />
      <Button type="submit" label="Save" size="sm" busy={busy} disabled={!password} />
    </form>
  );
}
