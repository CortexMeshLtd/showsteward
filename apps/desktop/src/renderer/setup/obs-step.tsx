/**
 * Connect OBS (mock-ups W-04 and W-05). ShowSteward connects by itself as soon as OBS lets it, so this page follows
 * what happens and, when something is in the way, gives the one thing to do about it. It asks whether OBS is
 * installed and open every few seconds (obs.getInstall), so it moves on when the streamer installs or opens OBS.
 * W-04's Found card stays, with its scene count once OBS has answered, until the streamer presses Connect; then the
 * page says it is connected (and, on OBS 32, what may not work), and Continue goes on.
 *
 * W-05's fix also shows inside the "Connect OBS now" card of W-27 (Where V1's pages were, with OBS not
 * connected): ObsFix, the same views drawn without a card of their own.
 */
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { ObsInstall, ObsServerSwitch, ObsWindowState } from "@showsteward/protocol";
import { Banner, Button, Icon, useToaster, type IconName } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import {
  ObsGuideSteps,
  ObsPasswordForm,
  ObsSwitchProgress,
  useObsGuide,
  useObsInstall,
  useServerSwitchCall,
  useStopSwitchOnLeave,
} from "../connections/obs-parts.js";
import { GetObs, ObsVersionNotice, useObsVersion } from "../connections/obs-version.js";
import { errorWords } from "../connections/twitch-shared.js";
import { obsCardLook } from "../status/obs-format.js";
import { connectedLine, obsStepView, switchUnderWay, switchWords, type ObsStepView } from "./obs-words.js";
import { SetupFrame } from "./setup-frame.js";
import type { SetupStepProps } from "./setup-step.js";

/** An OBS that is open with its server on answers well within this. */
const FOUND_LONG_MS = 30_000;

/** obs.state without the moments of "connecting" between two tries, so the page does not jump back and forth. */
function useSteadyObs(): ObsWindowState | null {
  const obs = useTopic("obs.state");
  const last = useRef<ObsWindowState | null>(null);
  if (obs?.status !== "connecting" || !last.current) last.current = obs;
  return last.current;
}

/** True once `on` has held for `ms`. */
function useHeld(on: boolean, ms: number): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    setHeld(false);
    if (!on) return;
    const timer = setTimeout(() => setHeld(true), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  return held;
}

/** What W-04 and W-05 show now, followed while the page is open. Leaving stops a switch that still waits for OBS to close. */
function useObsView(connection: ConnectionState | null): {
  view: ObsStepView;
  obs: ObsWindowState | null;
  install: ObsInstall | null;
  sw: ObsServerSwitch | null;
} {
  const obs = useSteadyObs();
  const sw = useTopic("obs.serverSwitch");
  const away = connection !== null && connection !== "connected";
  const connected = obs?.status === "connected";
  const install = useObsInstall(!away && !connected && obs?.available === true && obs.status !== "off", sw?.stage);
  const waitedLong = useHeld(install?.running === true && !connected && !switchUnderWay(sw), FOUND_LONG_MS);

  useStopSwitchOnLeave(sw?.stage);
  return { view: obsStepView(obs, install, sw, waitedLong), obs, install, sw };
}

/** W-05's views that need the streamer's hand: what ObsFix shows. Opening OBS is the card's own button. */
const NEEDS_A_HAND: ReadonlySet<ObsStepView> = new Set(["not-installed", "switching", "server-off", "problem", "off", "unavailable"]);

/**
 * W-05's fix inside another card (W-27, "Connect OBS now"): the title, what is wrong and the one
 * thing to do, without a card of its own. `otherwise` while there is nothing for the streamer to do
 * but open OBS, which the card says itself.
 */
export function ObsFix({ connection, otherwise }: { connection: ConnectionState | null; otherwise: ReactNode }): ReactElement {
  const { view, obs, install, sw } = useObsView(connection);
  if (!NEEDS_A_HAND.has(view)) return <>{otherwise}</>;
  return (
    <InCard.Provider value={true}>
      <div className="so-fix" data-view={view}>
        <View view={view} obs={obs} install={install} sw={sw} connection={connection} />
      </div>
    </InCard.Provider>
  );
}

export function ObsStep({ connection, back, next, skip }: SetupStepProps): ReactElement {
  const bridge = useBridge();
  const found = useObsView(connection);
  const { obs, install, sw } = found;
  const away = connection !== null && connection !== "connected";
  const connected = obs?.status === "connected";
  const { carryOn } = useObsVersion(obs, connection);
  // W-04: Found, with Connect, until it is pressed; the Core may have connected meanwhile, to count the scenes.
  const [joined, setJoined] = useState(false);
  const view: ObsStepView = found.view === "connected" && !joined ? "found" : found.view;
  const join = (): void => {
    setJoined(true);
    if (!connected) void bridge.request("obs.retry", {}).catch(() => undefined);
  };

  const helping = view !== "looking" && view !== "found" && view !== "connected";
  return (
    <SetupFrame
      view={view}
      title={helping ? "Setup · Connect OBS" : "Setup"}
      step="obs"
      cardClass="so-card"
      heading={
        <>
          <Icon name="obs" size="xl" />
          Connect OBS
        </>
      }
      onBack={back}
      onSkip={() => void skip()}
      primary={
        !helping && (
          <Button
            label="Continue"
            variant="primary"
            disabled={!connected || !joined || away}
            onClick={() => {
              // This page has said what OBS 32 may not do, so the Studio's OBS page need not ask the same again.
              carryOn();
              next();
            }}
          />
        )
      }
    >
      <div className="so-live" aria-live="polite">
        {away && (
          <p className="row muted">
            <span className="spin" aria-hidden="true" /> Waiting for the background service…
          </p>
        )}
        {/* Hidden and not taken away, so a password half typed is still there when the service is back. */}
        <div className="so-view" hidden={away} data-view={view}>
          <View view={view} obs={obs} install={install} sw={sw} connection={connection} join={{ pressed: joined, press: join }} />
        </div>
      </div>
    </SetupFrame>
  );
}

interface ViewProps {
  view: ObsStepView;
  obs: ObsWindowState | null;
  install: ObsInstall | null;
  sw: ObsServerSwitch | null;
  connection: ConnectionState | null;
  /** W-04's Connect: pressed, and pressing it. Without it (W-27) Found has no button. */
  join?: { pressed: boolean; press: () => void };
}

function View({ view, obs, install, sw, connection, join }: ViewProps): ReactElement {
  switch (view) {
    case "looking":
      return (
        <>
          <p className="lead">ShowSteward shows your alerts and plays your music through OBS. Open OBS if it is not open already.</p>
          <p className="row muted">
            <span className="spin" aria-hidden="true" /> Looking for OBS on this computer…
          </p>
        </>
      );
    case "found":
      return <Found obs={obs} install={install} join={join} />;
    case "connected":
      return <Connected obs={obs!} />;
    case "unavailable":
      return <Banner tone="info" title="OBS control is off" text={obs?.unavailableReason ?? undefined} asWritten />;
    case "off":
      return <SwitchedOff obs={obs!} />;
    case "not-installed":
      return (
        <Help icon="download" title="OBS is not on this computer">
          <p className="muted">OBS Studio is the free program that sends your stream to Twitch. ShowSteward works alongside it. It needs OBS 32 or newer.</p>
          <GetObs label="Get OBS (free)" variant="primary" />
          <p className="small dim">Install it, open it once, and this screen carries on by itself. Have an older OBS? Updating it keeps your scenes.</p>
        </Help>
      );
    case "not-open":
      return <NotOpen install={install} failed={sw?.stage === "failed" ? sw.message : null} />;
    case "switching":
    case "server-off":
      return <ServerOff obs={obs} install={install} sw={sw} />;
    case "problem":
      return <Problem obs={obs!} connection={connection} />;
  }
}

/** W-05 drawn inside another card (ObsFix): no card of its own, and the title as the card's sub-heading. */
const InCard = createContext(false);

/** One of W-05's cards: what is wrong, and the one thing to do. */
function Help({ icon, warn, title, children }: { icon: IconName; warn?: boolean; title: string; children: ReactNode }): ReactElement {
  const inCard = useContext(InCard);
  if (inCard)
    return (
      <section className="col so-help-in" aria-label={title}>
        <div className="row">
          <Icon name={icon} className={warn ? "so-warn" : "so-quiet"} />
          <b className="grow">{title}</b>
        </div>
        {children}
      </section>
    );
  return (
    <section className="card col so-help" aria-label={title}>
      <Icon name={icon} size="xl" className={warn ? "so-warn" : "so-quiet"} />
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/** W-04 Found: OBS is open with its remote control on. The scene count once OBS has answered. */
function Found({ obs, install, join }: Pick<ViewProps, "obs" | "install" | "join">): ReactElement {
  const connected = obs?.status === "connected";
  const version = (connected ? obs.version?.obs : null) || install?.version;
  const scenes = connected ? obs.scenes.length : null;
  return (
    <>
      <p className="lead">We found OBS and it is ready to connect.</p>
      <div className="card row so-found">
        <Icon name="obs" size="lg" />
        <div className="grow">
          <b>{version ? `OBS Studio ${version}` : "OBS Studio"}</b>
          <div className="muted small">
            {["Running on this computer", scenes === null ? null : `${scenes} ${scenes === 1 ? "scene" : "scenes"}`].filter(Boolean).join(" · ")}
          </div>
        </div>
        {join && <Button label="Connect" variant="primary" busy={join.pressed && !connected} onClick={join.press} />}
      </div>
      <p className="small dim">ShowSteward reads the connection details from OBS on this computer, so there is nothing to type.</p>
    </>
  );
}

function Connected({ obs }: { obs: ObsWindowState }): ReactElement {
  const version = obs.version?.obs ?? "";
  const major = Number.parseInt(version, 10);
  return (
    <>
      <div className="so-found">
        <Banner tone="good" title={`Connected to OBS ${version}`.trim()} text={connectedLine(obs)} asWritten />
      </div>
      {obs.versionWarning && Number.isInteger(major) ? (
        <div className="so-banner">
          <Banner
            tone="warn"
            title={`You are on OBS ${major}`}
            text="ShowSteward is connected and will work as far as it can. It is built and tested for OBS 33 and later, so some things may not work. Updating OBS is free and keeps your scenes and settings."
            actions={<GetObs size="sm" />}
          />
        </div>
      ) : (
        <p className="lead">Next, ShowSteward can add its two sources to your scenes for you.</p>
      )}
    </>
  );
}

function SwitchedOff({ obs }: { obs: ObsWindowState }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  const look = obsCardLook(obs);
  const on = (): void => {
    setBusy(true);
    bridge
      .request("obs.configure", { enabled: true })
      .catch((err: unknown) => toaster.show({ kind: "problem", title: "ShowSteward could not change that", text: errorWords(err) }))
      .finally(() => setBusy(false));
  };
  return (
    <Help icon="plug" title={look.title}>
      <p className="muted">{look.text}</p>
      <Button label="Connect to OBS" variant="primary" busy={busy} onClick={on} />
    </Help>
  );
}

/** Opens OBS when asked to, and what there is to say about it. */
function useOpenObs(): { busy: boolean; said: { opening: boolean; text: string } | null; open: () => Promise<void> } {
  const bridge = useBridge();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ opening: boolean; text: string } | null>(null);
  const open = async (): Promise<void> => {
    setBusy(true);
    try {
      const { ok, outcome, message } = await bridge.request("obs.launch", {});
      setSaid({ opening: ok, text: outcome === "started" ? "Opening OBS…" : (message ?? "Open it yourself.") });
    } catch (err) {
      setSaid({ opening: false, text: errorWords(err) });
    } finally {
      setBusy(false);
    }
  };
  return { busy, said, open };
}

/** `failed`: the switch did its work, and OBS did not open again after it. */
function NotOpen({ install, failed }: { install: ObsInstall | null; failed: string | null }): ReactElement {
  const { busy, said, open } = useOpenObs();
  // Not known: OBS is not where it is usually installed, so it may be anywhere, or not here at all.
  const known = install?.installed === true;
  const problem = said ? (said.opening ? null : said.text) : failed;
  return (
    <Help icon="power" title={known ? "OBS is installed but not open" : "OBS is not open"}>
      <p className="muted">
        {known
          ? `We found OBS${install.version ? ` ${install.version}` : ""} on this computer. It needs to be open for ShowSteward to connect.`
          : "It needs to be open for ShowSteward to connect. If it is not on this computer yet, you can get it for free."}
      </p>
      {problem && <Banner tone="warn" title="ShowSteward could not open OBS" text={problem} asWritten />}
      <Button label="Open OBS for me" icon="play" variant="primary" busy={busy} onClick={() => void open()} />
      {!known && <GetObs label="Get OBS (free)" />}
      <div className="row muted small">
        <span className="spin" aria-hidden="true" />
        <span>{said?.opening ? said.text : "Still looking."} This carries on as soon as OBS opens.</span>
      </div>
    </Help>
  );
}

function ServerOff({ obs, install, sw }: Pick<ViewProps, "obs" | "install" | "sw">): ReactElement {
  const hand = useId();
  const guide = useObsGuide(obs);
  const [byHand, setByHand] = useState(false);
  const { busy, refused, call } = useServerSwitchCall();
  const opener = useOpenObs();

  if (sw && switchUnderWay(sw))
    return (
      <Help icon="plug" title="Switching on OBS's remote control">
        <ObsSwitchProgress sw={sw} busy={busy} onStop={() => void call("obs.cancelServerSwitch")} />
      </Help>
    );

  const failed = sw?.stage === "failed" ? (sw.message ?? "Nothing was changed.") : refused;
  const can = install?.canSwitch === true;
  const closed = install?.running === false;
  // On in OBS's settings, and yet OBS does not answer: it was open when the setting changed.
  const on = install?.serverOn === true && !closed;
  const words = switchWords(install);
  return (
    <Help
      icon="plug"
      warn
      title={
        on
          ? "OBS is open, but it does not answer"
          : closed
            ? "OBS is closed, and its remote control is switched off"
            : "OBS is open, but its remote control is switched off"
      }
    >
      <p className="muted">
        {on
          ? "Its remote control is switched on in its settings. An OBS that was open before that has to be opened again."
          : 'OBS has a setting called "WebSocket server" that lets apps like ShowSteward talk to it. It is off until someone turns it on.'}
        {can && !on && (closed ? " We can do that for you." : " We can do that for you, but only while OBS is closed.")}
      </p>
      {failed && <Banner tone="warn" title={on ? "ShowSteward is not connected yet" : "It is not switched on yet"} text={failed} asWritten />}
      {failed && closed && (
        <>
          <Button label="Open OBS" icon="play" busy={opener.busy} onClick={() => void opener.open()} />
          {opener.said && <p className="small muted">{opener.said.text}</p>}
        </>
      )}
      {can && (
        <>
          <Button label={words.action} icon={on ? "refresh" : "wand"} variant="primary" busy={busy} onClick={() => void call("obs.turnOnServer")} />
          <p className="small dim">
            {words.small}{" "}
            {!failed && (
              <button type="button" className="linklike" aria-expanded={byHand} aria-controls={hand} onClick={() => setByHand(!byHand)}>
                I would rather do it myself
              </button>
            )}
          </p>
        </>
      )}
      <div id={hand} hidden={!(byHand || !can || failed)}>
        <div className="banner">
          <Icon name="info" />
          <div className="grow conn-guide so-guide">
            <b>Doing it by hand</b>
            {guide ? (
              <ObsGuideSteps guide={guide} />
            ) : (
              <span>In OBS: Tools → WebSocket Server Settings → tick "Enable WebSocket server" → OK. Then come back here.</span>
            )}
          </div>
        </div>
      </div>
    </Help>
  );
}

function Problem({ obs, connection }: { obs: ObsWindowState; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const label = useId();
  const [password, setPassword] = useState("");
  if (obs.problem?.code === "too-old") return <ObsVersionNotice obs={obs} connection={connection} />;
  const look = obsCardLook(obs);
  const retry = (): void =>
    void bridge
      .request("obs.retry", {})
      .catch((err: unknown) => toaster.show({ kind: "problem", title: "ShowSteward could not check OBS", text: errorWords(err) }));
  return (
    <Help icon="alert" warn title={look.title}>
      <p className="muted">{look.text}</p>
      {look.askPassword && (
        <>
          <b id={label}>OBS's password</b>
          <ObsPasswordForm labelledBy={label} password={password} onChange={setPassword} />
        </>
      )}
      <Button label="Try again" icon="refresh" onClick={retry} />
      <p className="small dim">ShowSteward also tries again by itself.</p>
    </Help>
  );
}
