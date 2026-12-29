/**
 * S-54 Home Assistant (Studio, Connections, Integrations), mock-up docs/v2/mockups/studio.html "S-54", decision
 * record 63: choosing a Home Assistant found on the network or typing its address, then signing in on Home
 * Assistant's own page in the browser; then your Home Assistant, who
 * signed in, what rules can use and which rules use it. One way only: nothing in Home Assistant starts anything here.
 *
 * Everything follows `homeAssistant.state`. The page never sees a token, nor the sign-in page's address: the window
 * process opens it (appPages.signInHomeAssistant), and the sign-in arrives on the state when the browser comes back.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import { HA_ACTION, type HaCertificate, type HaState } from "@showsteward/protocol";
import { Banner, Button, Chip, Icon, PageColumns, PageHeader, SettingRow, useBusy, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { useNow } from "../connections/use-now.js";
import { useHeadingFocus } from "../donations/use-donations.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import {
  certificateWords,
  fingerprintLines,
  foundLine,
  haBanner,
  haChip,
  haLine,
  isPlainHttp,
  namesLine,
  readAgainLine,
  signedInLine,
} from "./lights-format.js";
import { CountRow, UsedBy } from "./lights-parts.js";
import { useCall, useLightsUses } from "./use-lights.js";

const LEAD =
  "Rules and commands can change your lights, turn on scenes, run scripts and use any action your Home Assistant has. Nothing in Home Assistant can start anything in ShowSteward.";

/** Said wherever a plain http address is about to be signed in to (HA5-1). */
const NOT_ENCRYPTED = "This address isn't encrypted (http), so use it only on your home network.";

/** The Home Assistant being signed in to: checked, and not signed in to yet. `moved`: a new address, from Change the address. */
interface Chosen {
  address: string;
  name: string | null;
  moved?: boolean;
}

/** What the page shows besides the state: a new address, or signing in again, on its way. */
type Doing = { kind: "none" } | { kind: "address"; start: string } | { kind: "again"; to: Chosen };

export function HaPage({ connection }: { connection: ConnectionState | null }): ReactElement {
  const state = useTopic("homeAssistant.state");
  const offline = connection !== "connected";
  const bridge = useBridge();
  const toaster = useToaster();
  const call = useCall();
  const [ask, dialog] = useConfirm();
  const [leaving, leave] = useBusy();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [doing, setDoing] = useState<Doing>({ kind: "none" });
  const connected = !!state?.auth;
  // A sign-in already waiting for the browser (started before the page opened, or in another window) is shown as it is.
  const waitingAt = state?.signingIn?.address ?? null;
  const signInTo: Chosen | null =
    doing.kind === "again"
      ? doing.to
      : (chosen ?? (waitingAt !== null ? { address: waitingAt, name: waitingAt === state?.address ? state.name : null } : null));
  const page = state === null ? "loading" : signInTo ? "sign-in" : connected && doing.kind === "none" ? "connected" : "which";
  const heading = useHeadingFocus(page);

  const done = (): void => {
    setDoing({ kind: "none" });
    setChosen(null);
  };

  // The browser came back signed in: whatever was on its way is done.
  const madeAt = state?.auth?.madeAt ?? null;
  const seen = useRef(madeAt);
  useEffect(() => {
    if (madeAt === seen.current) return;
    seen.current = madeAt;
    if (madeAt === null) return;
    toaster.show({ kind: "done", title: "Connected to Home Assistant" });
    setDoing({ kind: "none" });
    setChosen(null);
  }, [madeAt, toaster]);

  const disconnect = async (): Promise<void> => {
    const yes = await ask({
      title: "Disconnect Home Assistant?",
      body: "ShowSteward asks Home Assistant to end its sign-in, then forgets it. Steps that use Home Assistant need a look until you sign in again.",
      confirmLabel: "Disconnect",
    });
    if (!yes) return;
    await leave(async () => {
      const result = await call(() => bridge.request("homeAssistant.disconnect", {}), "Home Assistant is still connected");
      if (!result) return;
      done();
      toaster.show({
        kind: "done",
        title: "Disconnected. Steps that used Home Assistant now need a look.",
        ...(result.signedOutThere
          ? {}
          : {
              text: "Home Assistant didn't answer, so ShowSteward is still listed there. You can remove it under your profile's Security tab in Home Assistant.",
            }),
      });
    });
  };

  return (
    <section className="don-page don-service lt-page" data-stale={offline ? "true" : undefined} aria-labelledby="lt-ha-title">
      <PageHeader
        title="Home Assistant"
        headingId="lt-ha-title"
        headingRef={heading}
        crumbs={studioCrumbs("integrations", { label: "Home Assistant" })}
        lead={LEAD}
        actions={
          connected && (
            <Button label="Disconnect" variant="ghost" size="sm" className="danger" busy={leaving} disabled={offline} onClick={() => void disconnect()} />
          )
        }
      />
      {state === null ? (
        <p className="muted" role="status">
          <Icon name="clock" size="sm" /> {offline ? "Waiting for the background service." : "One moment…"}
        </p>
      ) : (
        <>
          {!state.available && (
            <Banner
              tone="info"
              title="Home Assistant is switched off in this copy of ShowSteward"
              text="It is a copy made for testing, so it never reaches your Home Assistant."
            />
          )}
          {page === "sign-in" && signInTo ? (
            <SignIn
              key={signInTo.address}
              to={signInTo}
              state={state}
              offline={offline || !state.available}
              backLabel={chosen && doing.kind !== "again" && !chosen.moved ? "Choose another" : "Keep the one I have"}
              onBack={() => (chosen && doing.kind !== "again" && !chosen.moved ? setChosen(null) : done())}
            />
          ) : page === "connected" ? (
            <HaConnected
              state={state}
              offline={offline}
              again={() => setDoing({ kind: "again", to: { address: state.address ?? "", name: state.name } })}
              newAddress={(start = "") => setDoing({ kind: "address", start })}
            />
          ) : (
            <Which
              state={state}
              offline={offline || !state.available}
              moving={connected && doing.kind === "address"}
              start={doing.kind === "address" ? doing.start : ""}
              onChosen={setChosen}
              onMoved={done}
              onCancel={connected ? done : undefined}
            />
          )}
        </>
      )}
      {dialog}
    </section>
  );
}

// ---------------------------------------------------------------- which Home Assistant

function Which({
  state,
  offline,
  moving,
  start,
  onChosen,
  onMoved,
  onCancel,
}: {
  state: HaState;
  offline: boolean;
  /** Change the address: a new one is signed in to again. */
  moving: boolean;
  /** An address to look at straight away (the one in use, when its certificate has changed); "" for none. */
  start: string;
  onChosen: (chosen: Chosen) => void;
  onMoved: () => void;
  onCancel?: () => void;
}): ReactElement {
  const id = useId();
  const bridge = useBridge();
  const toaster = useToaster();
  const call = useCall();
  const [address, setAddress] = useState(start);
  const [problem, setProblem] = useState<string | null>(null);
  /** A certificate this PC doesn't trust, shown so the streamer can trust it (HA5-1). */
  const [offer, setOffer] = useState<Offer | null>(null);
  const [busy, run] = useBusy();
  const box = useRef<HTMLInputElement>(null);
  const found = state.finding.found;
  const typedHttp = /^\s*http:\/\//i.test(address);

  // Opening the page looks on the home network once.
  const looked = useRef(false);
  useEffect(() => {
    if (looked.current || offline) return;
    looked.current = true;
    void call(() => bridge.request("homeAssistant.find", {}), "Couldn't look for Home Assistant");
  }, [bridge, call, offline]);

  const wrong = (why: string): void => {
    setOffer(null);
    setProblem(why);
    box.current?.focus();
  };
  /** Not ok: a certificate to trust is shown in place of the reason; anything else is the reason. */
  const refused = (
    wanted: string,
    name: string | null,
    result: { reason: string | null; certificate: HaCertificate | null; address?: string | null },
  ): void => {
    if (!result.certificate) return wrong(result.reason ?? "Nothing answered at that address.");
    setProblem(null);
    setOffer({ address: result.address ?? wanted, typed: wanted, name, certificate: result.certificate, note: null });
  };
  /** `trusted`: a certificate was trusted on the way, which the done toast says. */
  const check = (wanted: string, name: string | null, trusted = false): Promise<unknown> =>
    run(async () => {
      if (moving) {
        const moved = await call(() => bridge.request("homeAssistant.moveTo", { address: wanted }), "Couldn't reach that address");
        if (!moved) return;
        if (!moved.ok) return refused(wanted, name, moved);
        setProblem(null);
        setOffer(null);
        if (moved.same) {
          toaster.show({
            kind: "done",
            title: trusted
              ? "Home Assistant's certificate is trusted. You're still signed in."
              : "Home Assistant answers at the address in use. You're still signed in.",
          });
          onMoved();
          return;
        }
      }
      const result = await call(() => bridge.request("homeAssistant.check", { address: wanted }), "Couldn't reach that address");
      if (!result) return;
      if (!result.ok) return refused(wanted, name, result);
      setProblem(null);
      setOffer(null);
      onChosen({ address: result.address ?? wanted, name, ...(moving && (result.address ?? wanted) !== state.address ? { moved: true } : {}) });
    });

  // The certificate in use has changed: it is looked at once, straight away.
  const startLooked = useRef(false);
  useEffect(() => {
    if (startLooked.current || offline || start === "") return;
    startLooked.current = true;
    void check(start, state.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the address the page was opened with (lesson 47).
  }, [offline, start]);

  const [trusting, trust] = useBusy();
  const trustIt = (shown: Offer): Promise<unknown> =>
    trust(async () => {
      const result = await call(
        () => bridge.request("homeAssistant.trust", { address: shown.address, fingerprint: shown.certificate.fingerprint }),
        "The certificate wasn't trusted",
      );
      if (!result) return;
      if (!result.ok) {
        // Another certificate answers now: that one is shown, never trusted unseen.
        if (result.certificate) setOffer({ ...shown, certificate: result.certificate, note: result.reason });
        else wrong(result.reason ?? "The certificate wasn't trusted.");
        return;
      }
      setOffer(null);
      await check(shown.typed, shown.name, true);
    });
  const use = (f: { address: string; name: string }): void => {
    // A plain http one is put in the box to be checked and chosen, never signed in to at one click (HA5-1).
    if (isPlainHttp(f.address)) {
      setAddress(f.address);
      setProblem(null);
      box.current?.focus();
      return;
    }
    void check(f.address, f.name);
  };
  const typed = (event: FormEvent): void => {
    event.preventDefault();
    if (busy) return;
    const wanted = address.trim();
    if (wanted === "") return wrong("Type its address first.");
    void check(wanted, found.find((f) => f.address === wanted)?.name ?? null);
  };

  return (
    <div className="card col lt-connect" role="group" aria-labelledby={`${id}-t`}>
      <b id={`${id}-t`}>{moving ? "Change the address" : "Connect Home Assistant"}</b>
      {moving && <span className="small muted">You sign in again at a new address, so your sign-in never goes anywhere it didn't come from.</span>}
      {state.finding.phase === "looking" ? (
        <span className="small muted" role="status">
          Looking on your home network…
        </span>
      ) : found.length > 0 ? (
        <>
          <span className="small muted">Found on your home network:</span>
          <div className="panel">
            <div className="list" role="list" aria-label="Found on your home network">
              {found.map((f) => (
                <div className="item" role="listitem" key={f.address}>
                  <Icon name="home" size="sm" />
                  <div className="grow">
                    <div className="t">{f.name}</div>
                    <div className="s mono">{foundLine(f)}</div>
                  </div>
                  <Button
                    label="Use this one"
                    variant="primary"
                    size="sm"
                    aria-label={`Use this one: ${f.name}`}
                    disabled={offline || busy}
                    onClick={() => use(f)}
                  />
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        state.finding.phase === "done" && <span className="small muted">None found on your home network.</span>
      )}
      <form className="col lt-typed" onSubmit={typed} noValidate>
        <label className="small muted" htmlFor={`${id}-a`}>
          Or type its address, or your Home Assistant Cloud address. ShowSteward uses https unless you type http://.
        </label>
        <div className="row">
          <input
            ref={box}
            id={`${id}-a`}
            className="input grow"
            placeholder="homeassistant.local:8123"
            aria-label="Home Assistant's address"
            aria-invalid={problem ? "true" : undefined}
            aria-describedby={problem ? `${id}-e` : typedHttp ? `${id}-h` : undefined}
            maxLength={300}
            spellCheck={false}
            value={address}
            onChange={(event) => setAddress(event.currentTarget.value)}
          />
          <Button label="Next" type="submit" size="sm" busy={busy} disabled={offline} />
        </div>
        {typedHttp && !problem && (
          <span className="small lt-plain" id={`${id}-h`}>
            <Icon name="alert" size="sm" /> {NOT_ENCRYPTED}
          </span>
        )}
        {problem && (
          <span className="error" id={`${id}-e`} role="alert">
            {problem}
          </span>
        )}
      </form>
      {offer && (
        <TrustCard
          key={offer.certificate.fingerprint}
          offer={offer}
          busy={trusting || busy}
          offline={offline}
          onTrust={() => void trustIt(offer)}
          onCancel={() => {
            setOffer(null);
            box.current?.focus();
          }}
        />
      )}
      {onCancel && (
        <div className="row">
          <Button label="Keep the one I have" variant="ghost" size="sm" onClick={onCancel} />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- a certificate of its own (HA5-1)

/** A certificate shown to be trusted: where it answered, what was typed, and why it is shown again (`note`). */
interface Offer {
  address: string;
  typed: string;
  name: string | null;
  certificate: HaCertificate;
  note: string | null;
}

/**
 * "This PC doesn't trust this Home Assistant's certificate" (or "… has changed"): its fingerprint, shown once to be
 * compared with the one the browser shows, and Trust this certificate. Not drawn in the mock-up; built to S-54's
 * neighbouring cards and Hue's "This isn't the bridge you paired".
 */
function TrustCard({
  offer,
  busy,
  offline,
  onTrust,
  onCancel,
}: {
  offer: Offer;
  busy: boolean;
  offline: boolean;
  onTrust: () => void;
  onCancel: () => void;
}): ReactElement {
  const id = useId();
  const now = useNow(60_000);
  const words = certificateWords(offer.certificate, offer.address, now);
  const [first, second] = fingerprintLines(offer.certificate.fingerprint);
  const heading = useRef<HTMLElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="card col lt-trust" role="group" aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`}>
      <b id={`${id}-t`} ref={heading} tabIndex={-1}>
        <Icon name="alert" size="sm" /> {words.title}
      </b>
      <span className="small" id={`${id}-d`}>
        {words.text}
      </span>
      {offer.note && (
        <span className="error" role="alert">
          {offer.note}
        </span>
      )}
      <span className="small muted">Its fingerprint (SHA-256)</span>
      <code className="mono small lt-fingerprint" aria-label={`Fingerprint ${offer.certificate.fingerprint}`}>
        {first}
        <br />
        {second}
      </code>
      <span className="small dim">{words.made}</span>
      <div className="row">
        <Button
          label="Trust this certificate"
          variant={offer.certificate.changed ? "default" : "primary"}
          size="sm"
          busy={busy}
          disabled={offline}
          onClick={onTrust}
        />
        <Button label="Don't trust it" variant="ghost" size="sm" onClick={onCancel} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- signing in

function SignIn({
  to,
  state,
  offline,
  onBack,
  backLabel,
}: {
  to: Chosen;
  state: HaState;
  offline: boolean;
  onBack: () => void;
  backLabel: string;
}): ReactElement {
  const id = useId();
  const bridge = useBridge();
  const call = useCall();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, run] = useBusy();
  const [cancelling, cancel] = useBusy();
  const waiting = state.signingIn?.address === to.address;
  // What the Core said last about a sign-in that didn't finish, once nothing waits any more.
  const shown = waiting ? null : (problem ?? state.signInProblem);

  const start = (): Promise<unknown> =>
    run(async () => {
      const result = await call(() => bridge.appPages.signInHomeAssistant(to.address), "Couldn't open Home Assistant's sign-in page");
      if (result) setProblem(result.ok ? null : (result.reason ?? "Home Assistant's sign-in page didn't open."));
    });
  const stop = (): Promise<unknown> =>
    cancel(async () => {
      await call(() => bridge.request("homeAssistant.cancelSignIn", {}), "Couldn't stop signing in");
    });

  return (
    <div className="card col lt-connect" role="group" aria-labelledby={`${id}-t`}>
      <b id={`${id}-t`}>Sign in to {to.name?.trim() || "Home Assistant"}</b>
      <span className="small muted mono">{to.address}</span>
      {to.moved && <span className="small muted">This is a new address, so sign in again. ShowSteward keeps using the one before until you do.</span>}
      {isPlainHttp(to.address) && (
        <span className="small lt-plain">
          <Icon name="alert" size="sm" /> {NOT_ENCRYPTED}
        </span>
      )}
      {waiting ? (
        <>
          <p className="small lt-waiting" role="status">
            <Icon name="clock" size="sm" /> Waiting for you to sign in, in your browser…
          </p>
          <span className="small dim">If you close the page, open it again from here. It stops waiting after 10 minutes.</span>
          <div className="row">
            <Button label="Open the page again" size="sm" busy={busy} disabled={offline} onClick={() => void start()} />
            <Button label="Stop waiting" variant="ghost" size="sm" busy={cancelling} disabled={offline} onClick={() => void stop().then(onBack)} />
          </div>
        </>
      ) : (
        <>
          <Button
            label="Sign in with Home Assistant"
            variant="primary"
            className="lt-start"
            busy={busy}
            disabled={offline}
            aria-describedby={`${id}-w`}
            onClick={() => void start()}
          />
          <span className="small dim" id={`${id}-w`}>
            Opens Home Assistant's own sign-in page in your browser. ShowSteward never sees your password.
          </span>
          {shown && (
            <span className="error" role="alert">
              {shown}
            </span>
          )}
          <div className="row">
            <Button label={backLabel} variant="ghost" size="sm" onClick={onBack} />
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- connected

function HaConnected({
  state,
  offline,
  again,
  newAddress,
}: {
  state: HaState;
  offline: boolean;
  again: () => void;
  /** Change the address; `start`: what the box starts with (the address in use, to look at its certificate). */
  newAddress: (start?: string) => void;
}): ReactElement {
  const id = useId();
  const bridge = useBridge();
  const toaster = useToaster();
  const call = useCall();
  const now = useNow(60_000);
  const uses = useLightsUses(HA_ACTION, !offline);
  const [reading, read] = useBusy();
  const [trying, tryIt] = useBusy();
  const lights = state.lists?.lights ?? [];
  const [chosen, setChosen] = useState("");
  const pick = lights.find((l) => l.id === chosen) ?? lights[0];
  const chip = haChip(state);
  const banner = haBanner(state);
  const lists = state.lists;
  const auth = state.auth!;

  const readAgain = (): Promise<unknown> =>
    read(async () => {
      const after = await call(() => bridge.request("homeAssistant.refresh", {}), "Couldn't read the lists");
      const l = after?.lists;
      // Not answering, or signed out: the banner says so, not a done.
      if (l && after.health === "connected") toaster.show({ kind: "done", title: readAgainLine(l) });
    });
  const flash = (): Promise<unknown> =>
    tryIt(async () => {
      if (!pick) return;
      const result = await call(() => bridge.request("homeAssistant.try", { light: pick.id }), "The light didn't flash");
      if (!result) return;
      if (result.ok) toaster.show({ kind: "done", title: `${pick.name} flashed once` });
      else toaster.show({ kind: "problem", title: "The light didn't flash", text: result.reason ?? undefined });
    });

  return (
    <>
      {banner && (
        // As written: the words hold Home Assistant's address.
        <Banner
          tone="warn"
          title={banner.title}
          text={banner.text}
          asWritten
          actions={
            banner.fix === "sign-in" ? (
              <Button label="Sign in again" size="sm" disabled={offline} onClick={again} />
            ) : banner.fix === "look" ? (
              <Button label="Look at the certificate" size="sm" disabled={offline} onClick={() => newAddress(state.address ?? "")} />
            ) : (
              <>
                <Button label="Try again" size="sm" busy={reading} disabled={offline} onClick={() => void readAgain()} />
                <Button label="Change the address" variant="ghost" size="sm" disabled={offline} onClick={() => newAddress()} />
              </>
            )
          }
        />
      )}
      <div className="lt-two page-beside">
        <PageColumns beside className="lt-main">
          <section className="col lt-sect" aria-labelledby={`${id}-b`}>
            <h2 className="lt-h" id={`${id}-b`}>
              Your Home Assistant
            </h2>
            <div className="card setting-list lt-card">
              <SettingRow
                // Home Assistant's own name for itself, as an element so the language's spelling leaves it.
                title={<>{state.name?.trim() || "Home Assistant"}</>}
                text={<span className="lt-addr">{haLine(state)}</span>}
                control={
                  chip && (
                    <Chip tone={chip.tone} icon={chip.icon}>
                      {chip.text}
                    </Chip>
                  )
                }
              />
              <SettingRow
                title="Signed in with Home Assistant"
                text={<>{signedInLine(auth, now)}</>}
                control={<Button label="Sign in again" variant="ghost" size="sm" disabled={offline} onClick={again} />}
              />
              <SettingRow
                title="Try it"
                text="Flashes a light once, so you know it works"
                control={
                  <span className="row lt-try">
                    <select
                      className="select lt-try-select"
                      aria-label="Light to flash"
                      value={pick?.id ?? ""}
                      disabled={lights.length === 0}
                      onChange={(event) => setChosen(event.currentTarget.value)}
                    >
                      {lights.length === 0 && <option value="">No lights yet</option>}
                      {lights.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                    <Button
                      label="Flash it"
                      variant="ghost"
                      size="sm"
                      busy={trying}
                      disabled={offline || !pick || state.health !== "connected"}
                      onClick={() => void flash()}
                    />
                  </span>
                }
              />
            </div>
          </section>
          <section className="col lt-sect" aria-labelledby={`${id}-u`}>
            <div className="row lt-sect-head">
              <h2 className="lt-h grow" id={`${id}-u`}>
                What your rules can use
              </h2>
              <Button
                label="Read the lists again"
                icon="refresh"
                variant="ghost"
                size="sm"
                busy={reading}
                disabled={offline}
                onClick={() => void readAgain()}
              />
            </div>
            {lists ? (
              <div className="card setting-list lt-card">
                {lists.areas !== null && (
                  <CountRow
                    title="Areas"
                    text={namesLine(
                      lists.areas.map((a) => a.name),
                      "None yet: areas are made in Home Assistant",
                    )}
                    count={lists.areas.length}
                  />
                )}
                <CountRow title="Lights" text="Each one can also be chosen on its own" count={lists.lights.length} />
                <CountRow
                  title="Scenes"
                  text={namesLine(
                    lists.scenes.map((s) => s.name),
                    "None yet: scenes are made in Home Assistant",
                  )}
                  count={lists.scenes.length}
                />
                <CountRow
                  title="Scripts"
                  text={namesLine(
                    lists.scripts.map((s) => s.name),
                    "None yet: scripts are made in Home Assistant",
                  )}
                  count={lists.scripts.length}
                />
                <CountRow title="Actions" text="Everything else your Home Assistant offers, such as turning on a fan" count={lists.actions} />
              </div>
            ) : (
              <p className="small muted" role="status">
                {state.health === "connected" || state.health === "checking"
                  ? "Reading the lists from Home Assistant…"
                  : "The lists are read once Home Assistant answers."}
              </p>
            )}
            <p className="small dim lt-note">
              Only what your Home Assistant user can see is listed.
              {lists?.areas === null && " Your Home Assistant didn't share its list of areas, so lights are listed one by one."}
            </p>
          </section>
        </PageColumns>
        <UsedBy
          uses={uses}
          none="No rule or command uses Home Assistant yet. Add a Home Assistant step to one, under Lights and other apps."
          note="If Home Assistant doesn't answer during a stream, these steps are skipped and Activity says so. Nothing else waits for it."
        />
      </div>
    </>
  );
}
