/**
 * S-M08 Plex libraries: the server in use, its music libraries with a switch and a label each, what
 * ShowSteward tells Plex, and the same page while the server can't be reached. Not signed in, it says so
 * and opens S-M09.
 */
import { useId, type ReactElement } from "react";
import type { PlexState } from "@showsteward/protocol";
import { Banner, Button, buttonClass, EmptyState, Icon, PageColumns, Progress, SettingRow, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../../bridge/api.js";
import { useBridge } from "../../bridge.js";
import { timeOfDay } from "../../clock.js";
import { useNow } from "../../connections/use-now.js";
import { PLEX_CARD_ROUTE } from "../../connections/provider-cards-format.js";
import { useMusicLive } from "../live.js";
import { PartHead } from "../page-parts.js";
import { Artwork, LabelChoice } from "../shared.js";
import { useAboutLabels } from "./about-labels.js";
import { includedWords, libraryLook, plexName, routeWords, tracksWords, type PlexInUse, type PlexLibrary } from "./plex-format.js";
import { MUSIC_ROUTES, NotYet } from "./setup-ui.js";
import { useNotes } from "./use-notes.js";
import { usePlex, type Plex } from "./use-plex.js";

export function PlexPage({ connection }: { connection: ConnectionState | null }): ReactElement {
  const plex = usePlex(connection);
  const state = plex.live.value;
  return (
    <section className="music-setup" data-stale={state && !plex.live.connected ? "true" : undefined}>
      <PartHead title="Plex libraries" text="Choose which music libraries on your Plex server ShowSteward should include, and label each one.">
        <a className={buttonClass({ variant: "ghost" })} href={MUSIC_ROUTES.sources}>
          All sources
        </a>
      </PartHead>
      <NotYet what="Plex" live={plex.live} />
      {state && <PlexBody plex={plex} state={state} connection={connection} />}
    </section>
  );
}

function PlexBody({ plex, state, connection }: { plex: Plex; state: PlexState; connection: ConnectionState | null }): ReactElement {
  const { account, server } = state;
  const open = (words: string, primary = true): ReactElement => (
    <a className={buttonClass({ variant: primary ? "primary" : "default" })} href={MUSIC_ROUTES.connectPlex}>
      {words}
    </a>
  );
  if (account.status === "signed-out" || account.status === "awaiting-approval")
    return (
      <div className="card">
        <EmptyState
          icon="disc"
          title={account.status === "signed-out" ? "Plex isn't connected" : "Plex is waiting for you to approve it"}
          text="Play the music on your Plex server through ShowSteward. You sign in on Plex's own website."
          action={open(account.status === "signed-out" ? "Connect Plex" : "Carry on")}
        />
      </div>
    );
  return (
    <div className="col music-cards">
      {account.status === "needs-sign-in" && (
        <Banner tone="warn" title="Plex needs you to sign in again" text={account.reason} asWritten actions={open("Sign in again")} />
      )}
      {!server ? (
        <div className="card">
          <EmptyState
            icon="disc"
            title="No server picked yet"
            text={`You're signed in as ${account.name}. Pick the server your music is on.`}
            asWritten
            action={open("Pick a server")}
          />
        </div>
      ) : (
        <WithServer plex={plex} state={state} server={server} connection={connection} />
      )}
    </div>
  );
}

function WithServer({
  plex,
  state,
  server,
  connection,
}: {
  plex: Plex;
  state: PlexState;
  server: PlexInUse;
  connection: ConnectionState | null;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const now = useNow(30_000);
  const [about, aboutDialog] = useAboutLabels();
  const sources = useMusicLive("music.sources", connection);
  const notes = useNotes(sources);
  const { connected } = plex.live;
  const offline = server.connection === "offline";
  const usable = connected && !offline && state.account.status === "signed-in";
  const name = plexName(state.account);

  const sync = (): void =>
    void plex.run("sync", "Plex could not be read", async () => {
      await bridge.request("plex.sync", {});
      toaster.show({ kind: "done", title: `Syncing with ${server.name}` });
    });
  const retry = (): void =>
    void plex.run("retry", `${server.name} could not be tried`, async () => {
      await bridge.request("plex.retry", {});
      await plex.live.refresh();
    });

  return (
    <div className="stack-lg">
      {offline && (
        <div role="status">
          <Banner
            tone="warn"
            icon="wifi"
            title={`Your Plex server "${server.name}" is offline`}
            asWritten
            text={`${server.lastSeenAt === null ? "ShowSteward can't reach it." : `ShowSteward last reached it at ${timeOfDay(server.lastSeenAt)}.`} Plex tracks are skipped until it's back, and your local music carries on playing. Playlists keep their Plex tracks in place.`}
            actions={
              <>
                <Button label="Try again" size="sm" variant="primary" disabled={!connected} busy={plex.busy === "retry"} onClick={retry} />
                <Button
                  label="Help me fix it"
                  size="sm"
                  variant="ghost"
                  // X-04 on the dashboard: Retry, Remove this server and the skipped tracks, in one place.
                  onClick={() => void bridge.windows.open("dashboard", PLEX_CARD_ROUTE)}
                />
              </>
            }
          />
        </div>
      )}
      {!offline && server.route === "relay" && (
        <Banner
          tone="info"
          title={`"${server.name}" is being reached through Plex's own servers`}
          asWritten
          text="There is no direct way to it just now, so this is slow: tracks can take a moment to start, and very large files can stutter. It is quicker when this computer and your server are on the same network."
        />
      )}
      {state.problem && !offline && <Banner tone="warn" title="Plex had a problem" text={state.problem} asWritten />}
      <PageColumns>
        <div className="col music-cards">
          <div className="card row wrap music-server">
            <Artwork of={server.id} tone="a3" size={48} icon="disc" faded={offline} />
            <div className="grow">
              <b className="music-name">{server.name}</b>
              <div className="small muted">
                {offline
                  ? `${server.owned ? "Your server" : "Shared with you"}${name ? ` · signed in as ${name}` : ""} · trying again every 30 seconds`
                  : `${server.owned ? "Your server" : "Shared with you"} · ${routeWords(server)}${name ? ` · signed in as ${name}` : ""}`}
              </div>
            </div>
            <ConnectionChip connected={connected} connection={server.connection} />
            {!offline && <Button label="Sync now" icon="refresh" size="sm" disabled={!usable} busy={plex.busy === "sync"} onClick={sync} />}
            {!offline && (
              <a className={buttonClass({ variant: "ghost", size: "sm" })} href={MUSIC_ROUTES.connectPlex}>
                Change server or sign out
              </a>
            )}
          </div>

          <section className="panel" aria-labelledby={`${ids}-libraries`}>
            <div className="panel-head">
              <h2 id={`${ids}-libraries`}>Music libraries on {server.name}</h2>
              <span className="spacer" />
              <span className="small muted">{offline ? "Shown from the last sync" : includedWords(plex.libraries)}</span>
            </div>
            <div className="list" role="list">
              {plex.libraries.length === 0 && <p className="panel-body muted">There are no music libraries on this server.</p>}
              {plex.libraries.map((library) => (
                <LibraryRow
                  key={library.key}
                  id={`${ids}-${library.key}`}
                  library={library}
                  online={!offline}
                  now={now}
                  disabled={!connected}
                  onInclude={(included) => plex.changeLibrary(library.key, { included })}
                  label={
                    library.included ? (
                      <LabelChoice
                        id={`${ids}-label-${library.key}`}
                        name={library.name}
                        label={library.label}
                        disabled={!usable}
                        onLabel={(label) => plex.changeLibrary(library.key, { label })}
                        note={notes.forPlex(library.name)}
                        onAbout={about}
                      />
                    ) : (
                      <span className="chip">Not included</span>
                    )
                  }
                />
              ))}
            </div>
          </section>
        </div>

        {offline ? (
          <div className="card small muted music-checks">
            <b>Things to check</b>
            <p>Is the computer running Plex switched on and awake? Is Plex Media Server running on it? Are both computers on the same network?</p>
          </div>
        ) : (
          <div className="col music-cards">
            <div className="card setting-list">
              <SettingRow
                toggles
                title="Tell Plex what you played"
                text="Updates play counts and shows ShowSteward on your server's dashboard."
                control={(names) => (
                  <Switch {...names} on={plex.options.tellPlex} disabled={!connected} onChange={(tellPlex) => plex.changeOptions({ tellPlex })} />
                )}
              />
              <SettingRow
                toggles
                title="Show Plex playlists"
                text="Playlists on your server appear under Playlists."
                control={(names) => (
                  <Switch
                    {...names}
                    on={plex.options.showPlaylists}
                    disabled={!connected}
                    onChange={(showPlaylists) => plex.changeOptions({ showPlaylists })}
                  />
                )}
              />
            </div>
            <div className="card small muted col music-know">
              <div>
                <Icon name="info" size="sm" /> <b>Good to know</b>
              </div>
              <div>Each library has a label that you set: Play on stream or Do not stream.</div>
              <div>
                A few tracks in formats ShowSteward can't play directly (such as ALAC or WMA) are converted by your Plex server as they play. Skipping within
                those tracks can take a moment.
              </div>
            </div>
          </div>
        )}
      </PageColumns>
      {aboutDialog}
    </div>
  );
}

export function ConnectionChip({ connected, connection }: { connected: boolean; connection: PlexInUse["connection"] }): ReactElement {
  if (!connected)
    return (
      <span className="chip">
        <span className="dot" /> Not known
      </span>
    );
  const [tone, words] = (
    {
      connected: ["good", "Connected"],
      connecting: ["info", "Connecting"],
      offline: ["warn", "Offline"],
    } as const
  )[connection];
  return (
    <span className={`chip ${tone}`}>
      <span className={`dot ${tone}`} /> {words}
    </span>
  );
}

function LibraryRow({
  id,
  library,
  online,
  now,
  disabled,
  onInclude,
  label,
}: {
  id: string;
  library: PlexLibrary;
  online: boolean;
  now: number;
  disabled: boolean;
  onInclude: (on: boolean) => void;
  label: ReactElement;
}): ReactElement {
  const look = libraryLook(library, online, now);
  return (
    <div className="item" role="listitem" data-library={library.key}>
      <Switch
        id={id}
        on={library.included}
        disabled={disabled}
        label={`Include ${library.name}`}
        aria-describedby={`${id}-about`}
        title="Include this library"
        onChange={onInclude}
      />
      <div className="grow">
        <div className={library.included && online ? "t" : "t muted"}>{library.name}</div>
        <div className="s" id={`${id}-about`}>
          {look.dot && <span className={`dot ${look.dot}`} aria-hidden="true" />} {look.text}
        </div>
        {look.progress !== null && (
          <div className="music-sync">
            <Progress value={look.progress} label={`Reading ${library.name}: ${tracksWords(library.tracks)}`} />
          </div>
        )}
      </div>
      {label}
    </div>
  );
}
