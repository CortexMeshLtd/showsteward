/**
 * S-M09 Connect Plex: sign in by approving a code on plex.tv, pick a server, pick its music libraries,
 * and the signed-in state, where Sign out and Change server are.
 *
 * Which step shows follows what the Core says (`plex.state`), so approving in the browser moves it on by
 * itself, and a window closed half way opens where it was left. Only "Change server" and Back are kept here.
 */
import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { MUSIC_LABEL_WORDS, MUSIC_LABELS, type MusicLabel, type PlexState } from "@showsteward/protocol";
import { Banner, Button, buttonClass, Icon, Progress, useConfirm, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../../bridge/api.js";
import { copyText } from "../../app-pages/app-pages-data.js";
import { useBridge } from "../../bridge.js";
import { useNow } from "../../connections/use-now.js";
import { Artwork } from "../shared.js";
import { useAboutLabels } from "./about-labels.js";
import { ConnectionChip } from "./plex-page.js";
import {
  codeLeft,
  codeSpent,
  countWords,
  librarySize,
  plexName,
  readingWords,
  routeWords,
  serverChoice,
  tracksWords,
  type PlexInUse,
  type PlexServer,
} from "./plex-format.js";
import { NoLibraries, NoServers, openPlex, PlexCode, plexStep, useFindServers, useLibraryPicks, usePlexSignIn, type PlexStep } from "./plex-steps.js";
import { go, MUSIC_ROUTES, NotYet } from "./setup-ui.js";
import { usePlex, type Plex } from "./use-plex.js";

const STEPS: readonly PlexStep[] = ["start", "approve", "server", "libraries"];

export function ConnectPlex({ connection }: { connection: ConnectionState | null }): ReactElement {
  const plex = usePlex(connection);
  const state = plex.live.value;
  // Asked for here: Back, and Change server on the last page. The Core's own step otherwise.
  const [asked, setAsked] = useState<"server" | "libraries" | null>(null);
  if (!state)
    return (
      <div className="wizard music-wizard">
        <div className="wizard-main">
          <div className="wizard-card">
            <h1 tabIndex={-1}>Connect Plex</h1>
            <NotYet what="Plex" live={plex.live} />
          </div>
        </div>
      </div>
    );
  const by = plexStep(state);
  const step = state.account.status === "signed-in" && asked && (asked === "server" || state.server) ? asked : by;
  const props = { plex, state, ask: setAsked };
  switch (step) {
    case "start":
      return <Start {...props} />;
    case "approve":
      return state.account.status === "awaiting-approval" ? <Approve {...props} account={state.account} /> : <Start {...props} />;
    case "server":
      return <PickServer {...props} />;
    case "libraries":
      return <PickLibraries key={state.server?.id} {...props} />;
    case "connected":
      return state.server ? <Connected {...props} server={state.server} /> : <PickServer {...props} />;
  }
}

interface StepProps {
  plex: Plex;
  state: PlexState;
  ask: (step: "server" | "libraries" | null) => void;
}

/** The wizard's frame: a card that says which step it is when it opens, and the foot with the steps. */
function Frame({ step, centre, foot, children }: { step: PlexStep; centre?: boolean; foot: ReactNode; children: ReactNode }): ReactElement {
  const card = useRef<HTMLDivElement>(null);
  const at = STEPS.indexOf(step);
  useEffect(() => {
    card.current?.querySelector<HTMLElement>("h1")?.focus();
  }, []);
  return (
    <div className="wizard music-wizard" data-step={step}>
      <div className="wizard-main">
        <div className={centre ? "wizard-card center" : "wizard-card"} ref={card}>
          {children}
        </div>
      </div>
      <div className="wizard-foot">
        {at >= 0 && (
          <div className="steps" role="img" aria-label={`Step ${at + 1} of ${STEPS.length}`}>
            {STEPS.map((s, i) => (
              <i key={s} className={i < at ? "done" : i === at ? "now" : undefined} />
            ))}
          </div>
        )}
        {foot}
      </div>
    </div>
  );
}

function Start({ plex, state }: StepProps): ReactElement {
  const signIn = usePlexSignIn(plex);
  const { account } = state;
  const again = account.status === "needs-sign-in" ? account : null;
  return (
    <Frame
      step="start"
      centre
      foot={
        <>
          <span className="spacer" />
          <a className={buttonClass({ variant: "ghost" })} href={MUSIC_ROUTES.sources}>
            Not now
          </a>
        </>
      }
    >
      <Artwork of="plex" tone="a3" size={72} icon="disc" />
      <h1 tabIndex={-1}>Connect Plex</h1>
      <p className="lead">
        Play the music on your Plex server through ShowSteward. You sign in on Plex's own website, so ShowSteward never sees your password.
      </p>
      {again && <Banner tone="warn" title="Plex needs you to sign in again" text={again.reason} asWritten />}
      {state.problem && <Banner tone="warn" title="Plex had a problem" text={state.problem} asWritten />}
      <Button
        label={again ? "Sign in again" : "Connect Plex"}
        icon="external"
        variant="primary"
        size="lg"
        disabled={!plex.live.connected}
        busy={plex.busy === "sign-in"}
        onClick={() => void signIn()}
      />
      <p className="small dim music-narrow-text">
        ShowSteward asks Plex for your list of servers and reads the music libraries you choose. You'll give each library a label afterwards: Play on stream or
        Do not stream.
      </p>
    </Frame>
  );
}

function Approve({ plex, account }: StepProps & { account: Extract<PlexState["account"], { status: "awaiting-approval" }> }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const signIn = usePlexSignIn(plex);
  const now = useNow(1_000);
  const over = now >= account.expiresAt;
  return (
    <Frame
      step="approve"
      centre
      foot={
        <>
          <span className="spacer" />
          <Button
            label="Cancel"
            variant="ghost"
            disabled={!plex.live.connected}
            busy={plex.busy === "cancel"}
            onClick={() =>
              void plex.run("cancel", spell("It could not be cancelled"), async () => {
                await bridge.request("plex.cancelSignIn", {});
                await plex.live.refresh();
              })
            }
          />
        </>
      }
    >
      <h1 tabIndex={-1}>Approve ShowSteward in your browser</h1>
      <p className="lead">We've opened plex.tv in your browser. Sign in there and approve ShowSteward. If Plex shows a code, check it matches this one.</p>
      <PlexCode code={account.code} />
      {over ? (
        <>
          <div className="row" role="status">
            <span className="dot warn" />
            <span className="muted">This code has run out. Nothing was connected.</span>
          </div>
          <Button
            label="Get a new code"
            icon="refresh"
            variant="primary"
            disabled={!plex.live.connected}
            busy={plex.busy === "sign-in"}
            onClick={() => void signIn()}
          />
        </>
      ) : (
        <>
          <div className="row" role="status">
            <span className="dot info" />
            <span className="muted">Waiting for you to approve. This page moves on by itself.</span>
          </div>
          <div className="music-code-time">
            <Progress value={codeSpent(account.expiresAt, now)} label="How much of the code's time has gone" />
          </div>
          <div className="row wrap music-centre">
            <Button label="Open the page again" icon="external" onClick={() => openPlex(account.url)} />
            <Button
              label="Copy the link"
              icon="copy"
              onClick={() =>
                void copyText(account.url).then((ok) =>
                  toaster.show(ok ? { kind: "done", title: "Link copied" } : { kind: "problem", title: "The link could not be copied" }),
                )
              }
            />
          </div>
        </>
      )}
      <p className="small dim">{over ? "" : `The code lasts for ${codeLeft(account.expiresAt, now)}. `}Nothing is connected until you approve it.</p>
    </Frame>
  );
}

function PickServer({ plex, state, ask }: StepProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const { connected } = plex.live;
  const { servers } = state;
  const [chosen, setChosen] = useState<string | null>(state.server?.id ?? null);
  const pick = servers?.find((s) => s.id === chosen) ?? servers?.find((s) => s.online) ?? servers?.[0] ?? null;
  const name = plexName(state.account);

  const find = useFindServers(plex, state);

  const use = (server: PlexServer): void =>
    void plex.run("use", `${server.name} could not be used`, async () => {
      const { ok, message } = await bridge.request("plex.useServer", { id: server.id });
      if (!ok) {
        toaster.show({ kind: "problem", title: `${server.name} could not be used`, text: message ?? "Try again, or pick another server." });
        return;
      }
      await plex.live.refresh();
      ask("libraries");
    });

  return (
    <Frame
      step="server"
      foot={
        <>
          <span className="spacer" />
          {state.server ? (
            <Button label="Back" variant="ghost" onClick={() => ask(null)} />
          ) : (
            <a className={buttonClass({ variant: "ghost" })} href={MUSIC_ROUTES.sources}>
              Not now
            </a>
          )}
          {pick && <Button label={`Use ${pick.name}`} asWritten variant="primary" disabled={!connected} busy={plex.busy === "use"} onClick={() => use(pick)} />}
        </>
      }
    >
      <div>
        <h1 tabIndex={-1}>Pick a server</h1>
        <p className="lead">{name ? `Approved. You're signed in as ${name}, and Plex shows these servers.` : "Plex shows these servers."}</p>
      </div>
      {servers === null || plex.busy === "find" ? (
        plex.busy === "find" || connected ? (
          <p className="muted" role="status">
            Asking Plex for your servers…
          </p>
        ) : (
          <p className="muted">Waiting for the background service.</p>
        )
      ) : servers.length === 0 ? (
        <NoServers disabled={!connected} onAgain={find} />
      ) : (
        <div className="col" role="radiogroup" aria-label="Server">
          {servers.map((server, i) => (
            <label className="card pick row music-server-pick" key={server.id}>
              <input className="sr-only" type="radio" name={`${ids}-server`} checked={server.id === pick?.id} onChange={() => setChosen(server.id)} />
              <Artwork of={server.id} tone={i === 0 ? "a3" : i === 1 ? "a2" : undefined} size={44} icon="disc" faded={!server.online} />
              <span className="grow">
                <b>{server.name}</b>
                <span className="small muted">{serverChoice(server)}</span>
              </span>
              {!server.online ? (
                <span className="chip warn">
                  <span className="dot warn" /> Offline
                </span>
              ) : server.local ? (
                <span className="chip good">
                  <span className="dot good" /> Fast connection
                </span>
              ) : (
                <span className="chip warn">
                  <Icon name="wifi" size="sm" /> May be slower
                </span>
              )}
            </label>
          ))}
        </div>
      )}
      {servers?.some((s) => !s.local) && (
        <Banner
          tone="info"
          title="Servers outside your home network can be slower"
          text="Tracks may take a moment to start, and very large files can stutter when Plex has to relay them. A few servers refuse to play away from home at all. If that happens, ShowSteward tells you and carries on with your other music."
        />
      )}
    </Frame>
  );
}

function PickLibraries({ plex, state, ask }: StepProps): ReactElement {
  const toaster = useToaster();
  const ids = useId();
  const [about, aboutDialog] = useAboutLabels();
  const { connected } = plex.live;
  const server = state.server;
  const { libraries, chosen, set, save } = useLibraryPicks(plex, state);

  const add = (): void =>
    void plex.run("add", "The libraries were not added", async () => {
      await save();
      ask(null);
      toaster.show({ kind: "done", title: "Plex connected", text: `Reading ${countWords(chosen.length, "library", "libraries")}.` });
    });

  return (
    <Frame
      step="libraries"
      foot={
        <>
          <span className="spacer" />
          <Button label="Back" variant="ghost" onClick={() => ask("server")} />
          <Button
            label={chosen.length === 0 ? "Add libraries" : `Add ${countWords(chosen.length, "library", "libraries")}`}
            variant="primary"
            disabled={!connected || chosen.length === 0}
            busy={plex.busy === "add"}
            onClick={add}
          />
        </>
      }
    >
      <div>
        <h1 tabIndex={-1}>Pick libraries</h1>
        <p className="lead">Choose the music libraries on {server?.name ?? "your server"} to include, and give each a label. You can change both later.</p>
      </div>
      {libraries.length === 0 ? (
        <NoLibraries plex={plex} server={server?.name} />
      ) : (
        <div className="card list music-flush">
          {libraries.map((library) => (
            <div className="item" key={library.key} data-library={library.key}>
              <input
                id={`${ids}-${library.key}`}
                className="box"
                type="checkbox"
                checked={library.included}
                onChange={(event) => set(library.key, { included: event.currentTarget.checked })}
              />
              <label className="grow" htmlFor={`${ids}-${library.key}`}>
                <span className="t">{library.name}</span>
                <span className="s">{librarySize(library)}</span>
              </label>
              <select
                className="select music-label-select"
                aria-label={`Label for ${library.name}`}
                value={library.label}
                disabled={!library.included}
                onChange={(event) => set(library.key, { label: event.currentTarget.value as MusicLabel })}
              >
                {MUSIC_LABELS.map((label) => (
                  <option key={label} value={label}>
                    {MUSIC_LABEL_WORDS[label]}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}
      {libraries.length > 0 && (
        <p className="small muted">
          Only music libraries are listed. {chosen.length > 0 && `${readingWords(chosen.reduce((sum, l) => sum + l.tracks, 0))} `}
          <button type="button" className="music-link" onClick={about}>
            What the labels mean
          </button>
        </p>
      )}
      {aboutDialog}
    </Frame>
  );
}

const sentence = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

function Connected({ plex, state, server, ask }: StepProps & { server: PlexInUse }): ReactElement {
  const [signOut, signOutDialog] = usePlexSignOut(plex);
  const name = plexName(state.account) ?? "";
  const included = state.libraries.filter((l) => l.included);
  return (
    <Frame
      step="connected"
      foot={
        <span className="small muted">
          Your sign-in is stored locally, in this computer's secure store, and we have no access to it. It is never shown on stream.
        </span>
      }
    >
      <div className="row">
        <Icon name="check" size="lg" className="music-good" />
        <div>
          <h1 tabIndex={-1}>Plex is connected</h1>
          <p className="muted">Your Plex libraries are part of your music now.</p>
        </div>
      </div>
      <div className="card row wrap">
        <div className="avatar lg" aria-hidden="true">
          {name.slice(0, 1).toUpperCase()}
        </div>
        <div className="grow">
          <b className="music-name">{name}</b>
          <div className="small muted">Signed in to Plex, until you sign out here or remove ShowSteward from your Plex account</div>
        </div>
        <Button label="Sign out" variant="danger" disabled={!plex.live.connected} busy={plex.busy === "sign-out"} onClick={() => void signOut()} />
      </div>
      <div className="card row wrap">
        <Artwork of={server.id} tone="a3" size={44} icon="disc" faded={server.connection === "offline"} />
        <div className="grow">
          <b>{server.name}</b>
          <div className="small muted">
            {sentence(routeWords(server))} · {countWords(included.length, "library", "libraries")} included ·{" "}
            {tracksWords(included.reduce((sum, l) => sum + l.tracks, 0))}
          </div>
        </div>
        <ConnectionChip connected={plex.live.connected} connection={server.connection} />
        <Button label="Change server" size="sm" disabled={!plex.live.connected} onClick={() => ask("server")} />
      </div>
      <div className="row wrap">
        <Button label="Open Plex libraries" variant="primary" onClick={() => go(MUSIC_ROUTES.plex)} />
        <Button label="Back to Sources" variant="ghost" onClick={() => go(MUSIC_ROUTES.sources)} />
      </div>
      {signOutDialog}
    </Frame>
  );
}

/** "Sign out of Plex?", asked here and on Sources. */
export function usePlexSignOut(plex: Plex): [signOut: () => Promise<void>, dialog: ReactNode] {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, dialog] = useConfirm();
  const signOut = async (): Promise<void> => {
    const sure = await confirm({
      title: "Sign out of Plex?",
      // Plex's documentation has no way for an app to take itself off the account (S-M09, drawn 2026-12-22).
      body: "Plex tracks leave your library and queue. Playlists keep their place for those tracks and fill in again when you sign back in. Your local music is not affected. ShowSteward stays on your Plex account's list of devices. To take it off, remove it under Authorized Devices on plex.tv.",
      confirmLabel: "Sign out",
      cancelLabel: "Stay signed in",
    });
    if (!sure) return;
    await plex.run("sign-out", "Plex was not signed out", async () => {
      await bridge.request("plex.signOut", {});
      await plex.live.refresh();
      toaster.show({ kind: "done", title: "Signed out of Plex" });
    });
  };
  return [signOut, dialog];
}
