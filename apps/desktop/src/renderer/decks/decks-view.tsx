/**
 * S-21 Decks (Studio, Connections; roadmap 11.3): whether the Stream Deck and Loupedeck plugins are
 * connected (they connect by themselves, decision 44), the web deck's switch, pairing a phone or
 * tablet by QR code (K-01's PC side), the paired devices with Rename and Revoke, and keys for other
 * apps on this PC (Companion, a script).
 *
 * The QR code is made here, in the window (qr-code.ts): the link in it never leaves this PC except
 * to the phone that scans it. A code lasts two minutes and works once; a new one is made when it
 * runs out or a phone has used it, and the code stops working when this page closes. A phone that
 * asks to pair is allowed or refused in the prompt (pairing-prompt.tsx), which every Studio page shows.
 */
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactElement } from "react";
import { REMOTE_LIMITS, REMOTE_SCOPE_LABELS, type PairStartResult, type RemoteApiState, type RemoteScope } from "@showsteward/protocol";
import { autofocus, Banner, Button, Chip, Dialog, Icon, PageColumns, PageHeader, SettingRow, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { copyText } from "../app-pages/app-pages-data.js";
import { failureText } from "../commands/commands-format.js";
import { encodeQr, qrSvgPath } from "../connections/qr-code.js";
import { countdown, deviceIcon, devicesHeading, hardwareRows, pairedLine, type HardwareRow } from "./decks-format.js";

type Client = RemoteApiState["clients"][number];

/** Ticks once a second while mounted. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function DecksView({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const state = useTopic("remote.state");
  const offline = connection !== "connected";
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<Client | null>(null);
  const [adding, setAdding] = useState(false);
  const now = useNow();
  const on = state?.lan.enabled ?? false;
  const listening = on && state?.lan.port !== null;

  const problem = (title: string, err: unknown): void => {
    toaster.show({ kind: "problem", title, text: failureText(err, "change") });
  };

  const setLan = async (enabled: boolean): Promise<void> => {
    setBusy(true);
    try {
      await bridge.request("remote.setLan", { enabled });
    } catch (err) {
      problem(enabled ? "Could not switch the web deck on" : "Could not switch the web deck off", err);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (client: Client): Promise<void> => {
    try {
      await bridge.request("remote.revoke", { id: client.id });
      toaster.show({ kind: "done", title: `${client.name} revoked. It will need pairing again.` });
    } catch (err) {
      problem(`Could not revoke ${client.name}`, err);
    }
  };

  /** Opens the plugin's download in the browser: the one made for this version of ShowSteward. */
  const getPlugin = async (row: HardwareRow): Promise<void> => {
    try {
      await bridge.appPages.openLink(row.plugin);
      toaster.show({ kind: "info", title: "Your browser is downloading the plugin", text: "Open the file when it has finished to install it." });
    } catch (err) {
      problem(`The ${row.name} plugin could not be downloaded`, err);
    }
  };

  /** "Open Stream Deck": the deck maker's own app, where the keys are set up. */
  const openApp = async (row: HardwareRow): Promise<void> => {
    if (!row.open) return;
    try {
      await bridge.appPages.openLink(row.open.link);
    } catch (err) {
      problem(`${row.name} could not be opened`, err);
    }
  };

  const devices = state?.clients.filter((c) => c.kind === "device") ?? [];
  const apps = state?.clients.filter((c) => c.kind === "app") ?? [];

  return (
    <div className="dk-page">
      <PageHeader
        title="Decks"
        headingId="decks-title"
        lead="Run ShowSteward from buttons: a hardware deck, or any phone or tablet in the house."
        actions={
          <a className="btn" href="#decks/layout">
            <Icon name="grid" size="sm" /> Edit deck layout
          </a>
        }
      />

      <PageColumns>
        {state?.problem && <Banner tone="warn" title="Remote controls have a problem" text={state.problem} asWritten />}

        <div className="panel">
          <div className="list" aria-label="Hardware decks">
            {hardwareRows(state, now, !offline).map((row) => (
              <div className="item" key={row.id} data-hardware={row.id}>
                <Icon name={row.icon} size="lg" />
                <div className="grow">
                  <div className="t">{row.name}</div>
                  <div className="s">{row.text}</div>
                </div>
                {row.connected ? (
                  <>
                    <Chip tone="good" icon="check">
                      Connected
                    </Chip>
                    {row.open && <Button label={row.open.label} asWritten icon="external" size="sm" onClick={() => void openApp(row)} />}
                  </>
                ) : (
                  <>
                    <Chip>Not connected</Chip>
                    <Button label="Get the plugin" aria-label={`Get the ${row.name} plugin`} icon="download" size="sm" onClick={() => void getPlugin(row)} />
                  </>
                )}
              </div>
            ))}
          </div>
        </div>

        <section className="card dk-web" aria-labelledby="web-deck-title">
          <div className="row">
            <Icon name="phone" size="lg" />
            <div className="grow">
              <h2 id="web-deck-title">Web deck</h2>
              <div className="small muted" id="web-deck-about">
                Turns a phone or tablet into a deck. Nothing to install: it opens in the browser.
              </div>
            </div>
            <Switch
              label="Web deck"
              aria-describedby="web-deck-about"
              words
              on={on}
              disabled={offline || busy || state === null}
              onChange={(lan) => void setLan(lan)}
            />
          </div>
          <div className="divider" />
          {listening && state ? (
            <PairPanel state={state} now={now} />
          ) : (
            <div className="col dk-off">
              <p className="muted">Switch it on to pair a phone or tablet. Your paired devices are kept while it is off.</p>
              <HomeBanner />
            </div>
          )}
        </section>

        <section className="sec" aria-labelledby="dk-devices-title">
          <h2 id="dk-devices-title">{devicesHeading(state)}</h2>
          <div className="panel">
            <div className="list" aria-label="Paired devices">
              {devices.length === 0 ? (
                <div className="item dim">No phones or tablets yet. Switch the web deck on and scan the code with one.</div>
              ) : (
                devices.map((c) => (
                  <div className="item dk-device" key={c.id} data-client={c.name}>
                    <Icon name={deviceIcon(c)} />
                    <div className="grow">
                      <div className="t">{c.name}</div>
                      <div className="s">{pairedLine(c, now)}</div>
                    </div>
                    {c.connected > 0 && !offline ? (
                      <Chip tone="good" dot>
                        In use
                      </Chip>
                    ) : (
                      <Chip>Idle</Chip>
                    )}
                    <Button label="Rename" variant="ghost" size="sm" aria-label={`Rename ${c.name}`} disabled={offline} onClick={() => setRenaming(c)} />
                    <Button label="Revoke" variant="danger" size="sm" aria-label={`Revoke ${c.name}`} disabled={offline} onClick={() => void revoke(c)} />
                  </div>
                ))
              )}
            </div>
          </div>
          <p className="small dim dk-foot">Revoking a device stops it straight away. Switching the web deck off keeps your paired devices for next time.</p>
        </section>

        <section className="sec" aria-labelledby="dk-apps-title">
          <h2 id="dk-apps-title">Other apps on this PC · {apps.length}</h2>
          <div className="panel">
            <div className="list" aria-label="Other apps on this PC">
              {apps.map((c) => (
                <div className="item dk-device" key={c.id} data-client={c.name}>
                  <Icon name="cpu" />
                  <div className="grow">
                    <div className="t">{c.name}</div>
                    <div className="s">
                      {pairedLine(c, now)} · key ending {c.keyEnd} · {c.scopes.map((s) => REMOTE_SCOPE_LABELS[s].split(":")[0]).join(", ")}
                    </div>
                  </div>
                  <Button label="Rename" variant="ghost" size="sm" aria-label={`Rename ${c.name}`} disabled={offline} onClick={() => setRenaming(c)} />
                  <Button label="Revoke" variant="danger" size="sm" aria-label={`Revoke ${c.name}`} disabled={offline} onClick={() => void revoke(c)} />
                </div>
              ))}
              <div className="item">
                <div className="grow small muted">
                  For another program on this PC, such as Bitfocus Companion or a script: give it a key, and it controls ShowSteward from this PC only. The
                  Stream Deck and Loupedeck plugins don't need one.
                </div>
                <Button
                  label="Add a key for an app"
                  icon="plus"
                  size="sm"
                  variant="ghost"
                  disabled={offline || state === null}
                  onClick={() => setAdding(true)}
                />
              </div>
            </div>
          </div>
          {state?.loopback && (
            <p className="small dim dk-foot">
              Apps with a key find ShowSteward at <span className="mono">{state.loopback.url}</span>.
            </p>
          )}
        </section>
      </PageColumns>

      {renaming && <RenameDialog client={renaming} onDone={() => setRenaming(null)} />}
      {adding && <AddKeyDialog count={state?.clients.length ?? 0} onDone={() => setAdding(false)} />}
    </div>
  );
}

function HomeBanner(): ReactElement {
  return (
    <Banner
      tone="info"
      icon="wifi"
      title="Only on your home network"
      text="The web deck is switched off until you turn it on here. It can only be reached from devices on your own Wi-Fi, never from the internet, and only by devices you have paired. It isn't encrypted (http), so use it only on your home network."
    />
  );
}

/** The QR code and "Can't scan?": a new code when it runs out or a phone has used it; it stops working when the page closes. */
function PairPanel({ state, now }: { state: RemoteApiState; now: number }): ReactElement {
  const bridge = useBridge();
  const [code, setCode] = useState<PairStartResult | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const asking = useRef(false);

  const fresh = async (): Promise<void> => {
    if (asking.current) return;
    asking.current = true;
    try {
      setCode(await bridge.request("remote.pairStart", {}));
      setFailed(null);
    } catch (err) {
      setFailed(failureText(err, "change"));
    } finally {
      asking.current = false;
    }
  };

  useEffect(() => {
    void fresh();
    return () => void bridge.request("remote.pairStop", {}).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one code when the panel opens; the effect below makes the next ones
  }, [bridge]);

  const used = state.pairing.codeUsed;
  const expired = code !== null && now >= code.expiresAt;
  useEffect(() => {
    if (code && (used || expired)) void fresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once when a code is used or runs out; a failure waits for New code
  }, [used, expired]);

  const url = code?.url;
  const path = useMemo(() => {
    if (!url) return null;
    const qr = encodeQr(url, "M");
    return { d: qrSvgPath(qr, 4), size: qr.size + 8 };
  }, [url]);

  return (
    <div className="row top dk-pair">
      <div className="col dk-qr-col">
        {path ? (
          <svg
            className="dk-qr"
            viewBox={`0 0 ${path.size} ${path.size}`}
            role="img"
            aria-label="QR code for pairing a phone or tablet"
            shapeRendering="crispEdges"
          >
            <rect width={path.size} height={path.size} fill="#fff" />
            <path d={path.d} fill="#000" />
          </svg>
        ) : (
          <div className="dk-qr dk-qr-wait" aria-hidden="true" />
        )}
        <span className="small dim" aria-live="off">
          {code ? (
            <>
              New code in <span className="num">{countdown(code.expiresAt, now)}</span>
            </>
          ) : (
            "Making a code…"
          )}
        </span>
      </div>
      <div className="grow col dk-pair-text">
        <h3>Pair a phone or tablet</h3>
        <p className="muted">
          Join the same Wi-Fi as this PC, then point the camera at the code. The device is remembered on this PC, where we have no access to it, so you only do
          this once.
        </p>
        {failed && <Banner tone="warn" title="No pairing code" text={failed} asWritten />}
        {code && (
          <p className="small muted" data-typed-code>
            Can't scan? On the phone, open <span className="mono">{code.address.replace(/^http:\/\//, "")}</span> and type{" "}
            <b className="mono num dk-typed">{`${code.code.slice(0, 3)} ${code.code.slice(3)}`}</b>. The code works once and lasts 2 minutes.
          </p>
        )}
        <HomeBanner />
        <p className="small muted">
          A web page can't stop a phone from locking its screen. For a long stream, set the phone's auto-lock to "Never" while it is on charge.
        </p>
        <div className="row">
          <Button label="New code" icon="refresh" variant="ghost" size="sm" onClick={() => void fresh()} />
          <a className="btn ghost sm" href="#decks/layout">
            Choose its buttons
          </a>
        </div>
      </div>
    </div>
  );
}

/** Rename, and for a device whether it may use the moderation keys (chat modes, shield mode, ads) and has the panic key (K-06). */
function RenameDialog({ client, onDone }: { client: Client; onDone: () => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(client.name);
  const [moderate, setModerate] = useState(client.scopes.includes("moderate"));
  const [panicKey, setPanicKey] = useState(client.panicKey !== false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return setError("Give it a name.");
    const scopes: RemoteScope[] = client.kind === "device" ? ["look", "control", ...(moderate ? (["moderate"] as const) : [])] : [...client.scopes];
    try {
      await bridge.request("remote.updateClient", { id: client.id, name: trimmed, scopes, ...(client.kind === "device" ? { panicKey } : {}) });
      toaster.show({ kind: "done", title: "Saved" });
      dialog.current?.close("confirm");
    } catch (err) {
      setError(failureText(err, "change"));
    }
  };
  return (
    <Dialog ref={dialog} labelledBy={`${ids}-title`} onClose={onDone}>
      <form className="col" onSubmit={(e) => void submit(e)}>
        <h2 id={`${ids}-title`}>Rename {client.name}</h2>
        <div className="field">
          <label htmlFor={`${ids}-name`}>Name</label>
          <input
            id={`${ids}-name`}
            ref={autofocus}
            className="input"
            value={name}
            maxLength={REMOTE_LIMITS.clientName}
            onChange={(e) => setName(e.currentTarget.value)}
          />
        </div>
        {client.kind === "device" && (
          <>
            <SettingRow
              toggles
              title="Moderation keys"
              text="Chat modes, shield mode and ads. Turn off for a deck someone else uses."
              control={(names) => <Switch {...names} on={moderate} onChange={setModerate} />}
            />
            <SettingRow
              toggles
              title="Panic key"
              text="Pinned to the bottom of every page of its deck. Turn off for a tablet a mod uses, for example."
              control={(names) => <Switch {...names} on={panicKey} onChange={setPanicKey} />}
            />
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** "Add a key for an app": a name and what it may do, then the key, shown once. */
function AddKeyDialog({ count, onDone }: { count: number; onDone: () => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<RemoteScope[]>(["look", "control"]);
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const full = count >= REMOTE_LIMITS.maxClients;
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (token) return dialog.current?.close("confirm");
    if (!name.trim()) return setError("Give it a name, such as Companion.");
    if (scopes.length === 0) return setError("Choose at least one thing it may do.");
    try {
      const added = await bridge.request("remote.addClient", { name: name.trim(), kind: "app", scopes });
      setToken(added.token);
      setError(null);
    } catch (err) {
      setError(failureText(err, "change"));
    }
  };
  const copy = async (key: string): Promise<void> => {
    const copied = await copyText(key);
    toaster.show(
      copied
        ? { kind: "done", title: "Copied", text: "Paste it into the app before you press Done." }
        : { kind: "problem", title: "Could not copy", text: "Select the key in the box and copy it from there." },
    );
  };
  const toggle = (scope: RemoteScope, on: boolean): void => setScopes((s) => (on ? [...new Set([...s, scope])] : s.filter((x) => x !== scope)));
  return (
    <Dialog ref={dialog} labelledBy={`${ids}-title`} onClose={onDone}>
      <form className="col" onSubmit={(e) => void submit(e)}>
        <h2 id={`${ids}-title`}>{token ? `The key for ${name.trim()}` : "Add a key for an app"}</h2>
        {token ? (
          <>
            <p>Paste this into the app now. ShowSteward shows it only once; if it is lost, revoke it and add another.</p>
            <input className="input mono" readOnly value={token} aria-label="The app's key" ref={autofocus} onFocus={(e) => e.currentTarget.select()} />
            <div className="row">
              <Button label="Copy" icon="copy" size="sm" variant="ghost" onClick={() => void copy(token)} />
            </div>
          </>
        ) : (
          <>
            <div className="field">
              <label htmlFor={`${ids}-name`}>Name</label>
              <input
                id={`${ids}-name`}
                ref={autofocus}
                className="input"
                value={name}
                placeholder="Companion"
                maxLength={REMOTE_LIMITS.clientName}
                onChange={(e) => setName(e.currentTarget.value)}
              />
            </div>
            <fieldset className="col dk-scopes">
              <legend className="label">It may</legend>
              {(Object.keys(REMOTE_SCOPE_LABELS) as RemoteScope[]).map((scope) => (
                <label key={scope} className="check">
                  <input type="checkbox" className="box" checked={scopes.includes(scope)} onChange={(e) => toggle(scope, e.currentTarget.checked)} />
                  <span>{REMOTE_SCOPE_LABELS[scope]}</span>
                </label>
              ))}
            </fieldset>
            {full && <p className="small muted">ShowSteward keeps up to {REMOTE_LIMITS.maxClients} remote controls. Revoke one first.</p>}
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="row end">
          {!token && (
            <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
              Cancel
            </button>
          )}
          <button type="submit" className="btn primary" disabled={full && !token}>
            {token ? "Done" : "Make the key"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
