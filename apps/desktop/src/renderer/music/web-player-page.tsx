/**
 * Web player (S-M17, decision record 50): a music service's own website inside the Studio, with its
 * sound on ShowSteward's music outputs. The website is not part of this page: the window process lays
 * it over `.wp-panel` (web-player/panel.ts), and this page only says where.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import { MUSIC_LABEL_WORDS, type WebPlayerSite, type WebPlayerState } from "@showsteward/protocol";
import { Banner, Button, buttonClass, Chip, EmptyState, Icon, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import type { WebPanelState } from "../../bridge/web-player-api.js";
import { useBridge, useTopic } from "../bridge.js";
import { AddSiteDialog } from "./add-site.js";
import { Crumbs } from "./page-parts.js";
import { usePanelPlace, useWebPanel } from "./use-web-panel.js";

const SOURCES = "#music/sources";
/** Reached from the music frame's sidebar (Library › Web player), so its trail is the frame's: Studio › Music › Web player. */
const TRAIL = [["Music", "#music"], ["Web player"]] as const;

const said = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Where the sound goes now, beside the address. */
function SoundChip({ state, connected }: { state: WebPlayerState; connected: boolean }): ReactElement {
  if (!connected) return <Chip>Not known</Chip>;
  if (!state.playing) return <Chip>Nothing is playing</Chip>;
  switch (state.sound?.stream) {
    case "reaching":
      return (
        <span className="chip accent">
          <span className="dot live" aria-hidden="true" /> Sound is going to your stream
        </span>
      );
    case "label":
    case "switch":
      return <Chip icon="headphones">Only you can hear this</Chip>;
    default:
      return (
        <Chip tone="warn" icon="alert">
          Not reaching your stream
        </Chip>
      );
  }
}

/** Why viewers don't hear it, with the way on. */
function NotHeard({ state, site }: { state: WebPlayerState; site: WebPlayerSite }): ReactElement | null {
  if (!state.playing || state.sound?.stream === "reaching") return null;
  if (state.sound?.stream === "label") return null; // its label is on the page already
  const off = state.sound?.stream === "switch";
  return (
    <Banner
      tone={off ? "info" : "warn"}
      title={off ? '"Send music to stream" is off' : `Viewers can't hear ${site.name}`}
      asWritten
      text={off ? "You hear this in Listen, and viewers don't." : "\"ShowSteward Music\" isn't running in OBS, or isn't connected yet."}
      actions={
        <a className={buttonClass({ size: "sm" })} href={off ? "#music" : "#music/routing"}>
          {off ? "Open Music" : "Check the sound"}
        </a>
      }
    />
  );
}

export function WebPlayerPage({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const state = useTopic("webPlayer.state");
  const { panel, open } = useWebPanel();
  const [chosen, setChosen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const connected = connection === null || connection === "connected";

  // The one playing, or the one picked here, or the first there is.
  const sites = state?.sites ?? [];
  const site = sites.find((s) => s.id === (chosen ?? panel?.site)) ?? sites.find((s) => s.withdrawn === null) ?? sites[0] ?? null;
  const siteId = site?.id ?? null;
  const usable = state?.on === true && site !== null && site.withdrawn === null;

  // This page is the site: it opens by itself, and one that is open stays as it is.
  useEffect(() => {
    if (!usable || siteId === null || panel === null || panel.site === siteId || !connected) return;
    let live = true;
    open(siteId).then(
      () => live && setRefusal(null),
      (error: unknown) => live && setRefusal(said(error)),
    );
    return () => {
      live = false;
    };
  }, [usable, siteId, panel, open, connected]);

  const run = (action: "back" | "reload" | "browser" | "focus"): void => void bridge.webPlayer.run(action).catch(() => undefined);

  if (!state || !site)
    return (
      <div className="wp-page">
        <Crumbs parts={TRAIL} />
        <h1 className="wp-title" tabIndex={-1}>
          Web player
        </h1>
        <p className="muted">{connected ? "Opening the web player…" : "The web player opens once ShowSteward's background service is back."}</p>
      </div>
    );
  const shown = panel?.site === site.id ? panel : null;

  return (
    <div className="wp-page">
      <Crumbs parts={TRAIL} />
      <div className="row wrap wp-head">
        {/* The page's one heading, kept small as drawn, so the site has the room (MUS-16). */}
        <h1 className="wp-title" tabIndex={-1}>
          Web player
        </h1>
        <Chip tone={site.label === "stream" ? "good" : undefined} icon={site.label === "stream" ? "check" : "headphones"}>
          {MUSIC_LABEL_WORDS[site.label]}
        </Chip>
        <span className="spacer" />
        <div className="seg wp-sites" role="group" aria-label="Site">
          {sites
            .filter((s) => s.withdrawn === null || s.id === site.id)
            .map((s) => (
              <button key={s.id} type="button" className={s.id === site.id ? "on" : undefined} aria-pressed={s.id === site.id} onClick={() => setChosen(s.id)}>
                {s.name}
              </button>
            ))}
          <button type="button" disabled={!connected} onClick={() => setAdding(true)}>
            + Add a site
          </button>
        </div>
        <a className={buttonClass({ variant: "ghost", size: "sm" })} href={SOURCES}>
          Source settings
        </a>
      </div>

      {!state.on ? (
        <div className="card">
          <EmptyState
            icon="external"
            title="The web player is switched off"
            text="Switched on, it shows a music service's own website here and carries the sound to your stream."
            action={
              <Button
                label="Switch it on"
                variant="primary"
                disabled={!connected}
                onClick={() =>
                  void bridge
                    .request("webPlayer.setOn", { on: true })
                    .catch((error: unknown) => toaster.show({ kind: "problem", title: "The web player was not switched on", text: said(error) }))
                }
              />
            }
          />
        </div>
      ) : site.withdrawn !== null ? (
        <Banner
          tone="warn"
          title={`${site.name} is not offered any more`}
          text={site.withdrawn}
          asWritten
          actions={<Button label="Add a site" size="sm" onClick={() => setAdding(true)} />}
        />
      ) : (
        <>
          <Banner
            title={`This is ${site.name}'s own website`}
            asWritten
            text={`You browse, search and play on their page, signed in to your own account. ShowSteward doesn't read or change the page and keeps nothing from it. ${
              site.label === "stream"
                ? 'It carries the sound to "ShowSteward Music" in OBS, and lowers it while an alert plays.'
                : spell('It is labelled "Do not stream", so only you hear it.')
            }`}
          />
          {connected && state.problem && state.problem !== shown?.failed && <Banner tone="warn" title={site.name} text={state.problem} asWritten />}
          {connected && <NotHeard state={state} site={site} />}
          <SitePanel
            site={site}
            state={state}
            connected={connected}
            panel={shown}
            refusal={refusal}
            run={run}
            onAgain={() =>
              void open(site.id).then(
                () => setRefusal(null),
                (error: unknown) => setRefusal(said(error)),
              )
            }
          />
          <div className="grid g2">
            <div className="card col">
              <h2 className="panel-title">What ShowSteward can do here</h2>
              {state.controls && (
                <>
                  <Can text="Play, pause and skip, from the dashboard, decks and hotkeys" />
                  <Can text="Show the track title on your now-playing widget, when the site shares it" />
                </>
              )}
              <Can text="Stream and Listen volumes, and dipping under alerts" />
              {!state.controls && <Can text="Pause from the dashboard, decks and hotkeys, by holding its sound back while the site plays on" />}
              {/Windows/.test(navigator.userAgent) && (
                <p className="small muted">
                  Windows may ask whether to let ShowSteward or OBS through its firewall. Either answer works, as the two only talk to each other on this
                  computer.
                </p>
              )}
            </div>
            <div className="card col">
              <h2 className="panel-title">What stays on their page</h2>
              {!state.controls && <Cannot text={`Play, pause and skip, and the track title. ${state.noControls ?? "ShowSteward can't reach them just now"}`} />}
              <Cannot text="Searching, playlists and choosing what plays next" />
              <Cannot text="Mixing these tracks into ShowSteward's queue or playlists" />
              <p className="small muted">While the web player is playing, ShowSteward's own queue waits, so two things never play at once.</p>
            </div>
          </div>
        </>
      )}

      {adding && (
        <AddSiteDialog
          onClose={() => setAdding(false)}
          onAdded={(name) => {
            toaster.show({ kind: "done", title: `${name} added` });
            // The new one is the last, and it opens.
            void bridge.request("webPlayer.get", {}).then(
              (now) => setChosen(now.sites.at(-1)?.id ?? null),
              () => undefined,
            );
          }}
        />
      )}
    </div>
  );
}

const Can = ({ text }: { text: string }): ReactElement => (
  <div className="row small">
    <Icon name="check" size="sm" /> {text}
  </div>
);
const Cannot = ({ text }: { text: string }): ReactElement => (
  <div className="row small">
    <Icon name="x" size="sm" className="dim" /> {text}
  </div>
);

interface SitePanelProps {
  site: WebPlayerSite;
  state: WebPlayerState;
  connected: boolean;
  /** null while another site, or none, is in the panel. */
  panel: WebPanelState | null;
  refusal: string | null;
  run: (action: "back" | "reload" | "browser" | "focus") => void;
  onAgain: () => void;
}

function SitePanel({ site, state, connected, panel, refusal, run, onAgain }: SitePanelProps): ReactElement {
  const place = useRef<HTMLDivElement>(null);
  const failed = refusal ?? panel?.failed ?? null;
  const loaded = panel !== null && panel.address !== "";
  const seen = usePanelPlace(place, loaded && failed === null);
  return (
    <div className="card wp-card">
      <div className="row wp-bar">
        <Button label="Back" title="Back" icon="left" iconOnly size="sm" variant="ghost" disabled={!panel?.canGoBack} onClick={() => run("back")} />
        <Button label="Reload" title="Reload" icon="refresh" iconOnly size="sm" variant="ghost" disabled={!panel} onClick={() => run("reload")} />
        <div className="input row grow wp-address" role="group" aria-label="Address of the page shown">
          <Icon name="lock" size="sm" className="dim" />
          <span className="muted small truncate">{panel?.address || (failed ? "" : "Opening…")}</span>
        </div>
        <SoundChip state={state} connected={connected} />
        <Button
          label="Open in browser"
          title="Opens the same page in your usual browser"
          icon="external"
          size="sm"
          variant="ghost"
          disabled={!panel}
          onClick={() => run("browser")}
        />
      </div>
      {panel?.refused && !failed && (
        <div role="status">
          <Banner tone="warn" title="That page was not opened" text={panel.refused} asWritten className="strip" />
        </div>
      )}
      <div className="wp-panel" ref={place} data-seen={seen}>
        {failed ? (
          <EmptyState
            icon="alert"
            title={`${site.name} isn't showing`}
            text={failed}
            asWritten
            action={<Button label="Try again" icon="refresh" onClick={() => (refusal ? onAgain() : run("reload"))} />}
          />
        ) : (
          // Under the site, so it is reached by keyboard; a mouse reaches the site itself.
          <button type="button" className="wp-enter" disabled={!loaded} onClick={() => run("focus")}>
            {loaded ? `${site.name}'s website. Press Enter to go to it, and F6 to come back.` : `Opening ${site.name}…`}
          </button>
        )}
      </div>
    </div>
  );
}
