/**
 * S-M10 Sources (Music, Settings): where the music comes from, with each place's label and note, in three groups: the
 * folders on this PC, Plex, and the other places. The one page that adds, removes and labels them; the Library only
 * browses (decision 99). No service is refused, and nothing here is about what a
 * streamer may play (decision 84). "About the labels" opens S-M16.
 */
import { Fragment, useEffect, useId, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import {
  MUSIC_LIMITS,
  STARTER_MUSIC_NAME,
  type MusicLabel,
  type MusicSource,
  type MusicStarter,
  type OtherAppsState,
  type WebPlayerSite,
  type WebPlayerState,
} from "@showsteward/protocol";
import { Banner, Button, buttonClass, Icon, PageColumns, Progress, Switch, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../../bridge/api.js";
import { useBridge, useTopic } from "../../bridge.js";
import { MenuButton } from "../../commands/commands-ui.js";
import { PathText } from "../../shell/path-text.js";
import { Popover } from "../../shell/popover.js";
import { useMusicActions } from "../actions.js";
import { useAddFolder } from "../add-folder.js";
import { musicFailure } from "../failure.js";
import { useMinutes } from "../folders-page.js";
import { useLabelling } from "../labelling.js";
import { useAnswer, useKept, useLibrary } from "../library.js";
import { useMusicLive, type Live } from "../live.js";
import { countWords, folderHref, folderName, numberWords, sourceWords } from "../music-format.js";
import { useOpenFolder } from "../open-folder.js";
import { PartHead } from "../page-parts.js";
import { usePatchSaver } from "../patch-saver.js";
import { AddSiteDialog } from "../add-site.js";
import { RemoveFolderButton, useRemoveFolder } from "../remove-folder.js";
import { LabelChip, LabelChoice } from "../shared.js";
import { useAboutLabels } from "./about-labels.js";
import { usePlexSignOut } from "./connect-plex.js";
import { plexName } from "./plex-format.js";
import { ConnectionChip } from "./plex-page.js";
import { go, MUSIC_ROUTES, NotYet } from "./setup-ui.js";
import {
  foldersLook,
  otherNow,
  otherSound,
  siteWords,
  sourceCount,
  sourceDetail,
  starterCount,
  starterWords,
  webNow,
  type PanelLook,
} from "./sources-format.js";
import { useNotes, type Notes } from "./use-notes.js";
import { usePlex, type Plex } from "./use-plex.js";

export function SourcesPage({ connection }: { connection: ConnectionState | null }): ReactElement {
  const places = useId();
  const [about, aboutDialog] = useAboutLabels();
  const live = useMusicLive("music.sources", connection);
  const notes = useNotes(live);
  const plex = usePlex(connection);
  const stale = live.value && !live.connected;
  return (
    <section className="music-setup" data-stale={stale ? "true" : undefined}>
      <PartHead title="Sources" text="Where your music comes from, and whether each place plays on your stream.">
        <Button label="About the labels" icon="info" variant="ghost" onClick={about} />
      </PartHead>
      <PageColumns>
        {live.value ? <FoldersGroup notes={notes} connected={live.connected} about={about} /> : <NotYet what="Your music sources" live={live} />}
        <PlexGroup plex={plex} notes={notes} about={about} />
        <section className="sec music-places" aria-labelledby={places}>
          <h2 id={places}>Other places</h2>
          {live.value?.starter && <StarterPanel starter={live.value.starter} live={live} />}
          <WebPanel connection={connection} notes={notes} about={about} />
          <OtherAppsPanel connection={connection} />
        </section>
      </PageColumns>
      {aboutDialog}
    </section>
  );
}

function LookChip({ look }: { look: PanelLook }): ReactElement {
  return (
    <span className={look.tone ? `chip ${look.tone}` : "chip"}>
      <span className={look.tone ? `dot ${look.tone}` : "dot"} /> {look.text}
    </span>
  );
}

function SourceRow({
  source,
  notes,
  disabled,
  about,
  said,
  before,
  under,
  children,
}: {
  source: MusicSource;
  notes: Notes;
  disabled: boolean;
  about: () => void;
  /** How the source is, in the row's tooltip: when it was last checked, and what it added today. */
  said?: string;
  before?: ReactNode;
  /** More under its name: how far a scan is. */
  under?: ReactNode;
  children?: ReactNode;
}): ReactElement {
  const ids = useId();
  const detail = sourceDetail(source);
  return (
    <SourceGrid
      data={{ "data-source": source.id }}
      name={
        <>
          {/* A folder by its own name, the path it is in cut at the start, so four folders in one place read apart (UX-026). */}
          {source.provider === "local" ? (
            <PathText path={source.name} className="t" />
          ) : (
            <div className="t truncate" title={source.name}>
              {source.name}
            </div>
          )}
          {detail && <div className="s">{detail}</div>}
          {under}
        </>
      }
      before={before}
      count={<span title={said}>{sourceCount(source)}</span>}
      label={
        <LabelChoice
          id={`${ids}-label`}
          name={source.provider === "local" ? folderName(source.name) : source.name}
          label={source.label}
          disabled={disabled}
          onLabel={(label) => notes.setLabel(source.id, label)}
          note={notes.note(source)}
          onAbout={about}
        />
      }
      actions={children}
    />
  );
}

/** How far in a row sits, for the style sheet: one step for each folder it is inside. */
const stepIn = (level: number): CSSProperties => ({ "--d": level }) as CSSProperties;

/**
 * One row grid for every source on the page (UX-092, mock-up music-folders.html `.srcrow`): the
 * name and what is under it, the tracks, the label control and the row's own buttons, so the label
 * controls share one edge down the page. The card's title says Folders, Plex or Web player, so the row
 * does not.
 */
function SourceGrid({
  data,
  level = 0,
  before,
  name,
  count = "",
  label,
  actions,
}: {
  data?: Record<`data-${string}`, string>;
  /** How many folders it is inside, so it sits under the one it is in. */
  level?: number;
  /** In front of its name: the arrow of a folder. */
  before?: ReactNode;
  name: ReactNode;
  count?: ReactNode;
  label?: ReactNode;
  actions?: ReactNode;
}): ReactElement {
  return (
    <div className="item music-src-row" role="listitem" style={stepIn(level)} {...data}>
      <div className={before ? "music-src-name music-src-folder" : "music-src-name"}>
        {before}
        {before ? <div className="grow">{name}</div> : name}
      </div>
      <span className="small muted num music-src-count">{count}</span>
      <span className="music-src-label">{label}</span>
      <span className="row music-src-acts">{actions}</span>
    </div>
  );
}

// ---------------------------------------------------------------- folders

/** Folders shown at once inside one that is open; the rest after "Show all". */
const FOLDERS_PART = 200;

function FoldersGroup({ notes, connected, about }: { notes: Notes; connected: boolean; about: () => void }): ReactElement {
  const id = useId();
  const [addFolder, addDialog] = useAddFolder();
  const [removeFolder, removeDialog] = useRemoveFolder();
  const scan = useScan();
  const now = useMinutes();
  const folders = notes.sources?.filter((s) => s.provider === "local") ?? [];
  return (
    <section className="sec" aria-labelledby={id} id="sources-folders">
      <div className="sec-head">
        <h2 id={id}>Folders on this PC</h2>
        <LookChip look={connected ? foldersLook(folders) : { tone: null, text: "Not known" }} />
        <span className="spacer" />
        {folders.length > 0 && (
          <Button
            label="Scan now"
            title="Look for new and changed music in every folder"
            icon="refresh"
            size="sm"
            disabled={!connected}
            onClick={() => scan()}
          />
        )}
        <Button label="Add a folder" icon="plus" size="sm" variant="primary" disabled={!connected} onClick={addFolder} />
      </div>
      <div className="panel">
        {folders.length > 0 ? (
          <div className="list" role="list">
            {folders.map((source) => (
              <FolderRow
                key={source.id}
                source={source}
                notes={notes}
                now={now}
                disabled={!connected}
                about={about}
                onRemove={() => void removeFolder(source)}
              />
            ))}
          </div>
        ) : (
          <p className="panel-body small muted">Add a folder of music from this computer.</p>
        )}
      </div>
      <p className="small muted">
        ShowSteward watches these folders and adds new music as it appears. It never changes or moves your files.
        {folders.length > 0 && " A folder's label is for everything inside it, and a folder inside it can have its own: press the arrow to see them."}
        {folders.some((s) => s.network) &&
          " A network folder can't say when something changes, so it is checked when the app starts and every 30 minutes. Press Scan now if you've just added music."}
      </p>
      <LeftOut />
      {addDialog}
      {removeDialog}
    </section>
  );
}

/** The tracks that aren't played: their files have gone, or the streamer excluded them. */
function LeftOut(): ReactElement | null {
  const { overview } = useLibrary();
  const missing = overview?.missing ?? 0;
  const excluded = overview?.excluded ?? 0;
  if (missing + excluded === 0) return null;
  return (
    <p className="small muted music-left-out">
      {missing > 0 && <a href="#music/missing">{`${countWords(missing, "track")} can't be found`}</a>}
      {excluded > 0 && <a href="#music/excluded">{`${countWords(excluded, "track")} excluded`}</a>}
    </p>
  );
}

/** Looking for new music now, in one folder or in all of them. */
function useScan(): (source?: MusicSource) => void {
  const bridge = useBridge();
  const toaster = useToaster();
  const { attempt } = useMusicActions();
  return (source) =>
    void attempt("The scan did not start", async () => {
      await bridge.request("musicLibrary.scan", source ? { id: source.id } : {});
      toaster.show({ kind: "done", title: source ? `Scanning ${folderName(source.name)}` : "Checking all folders for changes" });
    });
}

/** A watched folder, and the folders inside it once its arrow is pressed. */
function FolderRow({
  source,
  notes,
  now,
  disabled,
  about,
  onRemove,
}: {
  source: MusicSource;
  notes: Notes;
  now: number;
  disabled: boolean;
  about: () => void;
  onRemove: () => void;
}): ReactElement {
  const bridge = useBridge();
  const { attempt } = useMusicActions();
  const [opened, setOpened] = useKept<ReadonlySet<string>>("sources:open", new Set());
  const { status } = source;
  const name = folderName(source.name);
  const toggle: Toggle = { opened, toggle: (id) => setOpened(new Set(opened.has(id) ? [...opened].filter((o) => o !== id) : [...opened, id])) };
  return (
    <>
      <SourceRow
        source={source}
        notes={notes}
        disabled={disabled}
        about={about}
        said={sourceWords(source, now)}
        before={<OpenFolders id={`${source.id}\n`} name={name} {...toggle} />}
        under={
          <>
            {status.state === "scanning" && status.total !== null && (
              <Progress value={status.total === 0 ? 1 : status.done / status.total} label={`Scanning ${name}`} />
            )}
            {source.held && (
              <Button
                label="Use this folder"
                size="sm"
                variant="primary"
                disabled={disabled}
                onClick={() => void attempt("The folder was not opened", () => bridge.request("musicLibrary.useFolder", { id: source.id }))}
              />
            )}
          </>
        }
      >
        <FolderMenu source={source} path="" name={name} disabled={disabled} />
        <RemoveFolderButton source={source} disabled={disabled} onRemove={onRemove} />
      </SourceRow>
      {opened.has(`${source.id}\n`) && <InnerFolders source={source} path="" level={1} disabled={disabled} about={about} {...toggle} />}
    </>
  );
}

interface Toggle {
  /** The folders that are open, each as its source's id, a new line and its path. */
  opened: ReadonlySet<string>;
  toggle: (id: string) => void;
}

function OpenFolders({ id, name, opened, toggle }: Toggle & { id: string; name: string }): ReactElement {
  const open = opened.has(id);
  return (
    <button
      type="button"
      className="mus-arrow hit"
      aria-expanded={open}
      aria-label={`Folders inside ${name}`}
      title="Folders inside it"
      onClick={() => toggle(id)}
    >
      <Icon name={open ? "down" : "right"} size="sm" />
    </button>
  );
}

function FolderMenu({ source, path, name, disabled }: { source: MusicSource; path: string; name: string; disabled: boolean }): ReactElement {
  const scan = useScan();
  const [openWords, openFolder] = useOpenFolder();
  return (
    <MenuButton
      trigger={<Button label={`Options for ${name}`} title="Folder options" asWritten icon="more" iconOnly variant="ghost" size="sm" disabled={disabled} />}
      label={name}
      items={() => [
        ...(path ? [] : [{ label: "Scan this folder now", icon: "refresh" as const, onSelect: () => scan(source) }]),
        { label: openWords, icon: "external", onSelect: () => openFolder(source.id, path) },
        { label: "Show its music", icon: "music", onSelect: () => go(folderHref(source.id, path)) },
      ]}
    />
  );
}

/** The folders inside one, each with a label of its own or its folder's. */
function InnerFolders({
  source,
  path,
  level,
  disabled,
  about,
  ...open
}: Toggle & { source: MusicSource; path: string; level: number; disabled: boolean; about: () => void }): ReactElement | null {
  const bridge = useBridge();
  const ids = useId();
  const { relabel } = useLabelling();
  const answer = useAnswer(`folder:${source.id}:${path}`, () => bridge.request("musicLibrary.folder", { source: source.id, path }));
  const [all, setAll] = useState(false);
  const folders = answer.value?.folders;
  const says = (words: ReactNode): ReactElement => (
    <div className="item small muted music-src-inner" role="listitem" style={stepIn(level)}>
      {words}
    </div>
  );
  if (!folders)
    return answer.error
      ? says(
          <>
            <span>This folder could not be read.</span>
            <Button label="Try again" size="sm" variant="ghost" onClick={answer.reload} />
          </>,
        )
      : null;
  if (folders.length === 0) return says("There are no folders inside it.");
  const shown = all ? folders : folders.slice(0, FOLDERS_PART);
  return (
    <>
      {shown.map((folder, i) => {
        const id = `${source.id}\n${folder.path}`;
        return (
          <Fragment key={folder.path}>
            <SourceGrid
              data={{ "data-folder": folder.path }}
              level={level}
              name={
                <div className="t truncate" title={folder.name}>
                  {folder.name}
                </div>
              }
              before={<OpenFolders id={id} name={folder.name} {...open} />}
              count={countWords(folder.tracks, "track")}
              label={
                <LabelChoice
                  id={`${ids}-${i}`}
                  name={folder.name}
                  label={folder.label}
                  disabled={disabled}
                  onLabel={(label) => relabel(source, folder.path, label)}
                  inside={{ own: folder.ownLabel, onFollow: () => relabel(source, folder.path, null) }}
                  onAbout={about}
                />
              }
              actions={<FolderMenu source={source} path={folder.path} name={folder.name} disabled={disabled} />}
            />
            {open.opened.has(id) && <InnerFolders source={source} path={folder.path} level={level + 1} disabled={disabled} about={about} {...open} />}
          </Fragment>
        );
      })}
      {shown.length < folders.length &&
        says(<Button label={`Show all ${numberWords(folders.length)} folders`} size="sm" variant="ghost" onClick={() => setAll(true)} />)}
    </>
  );
}

// ---------------------------------------------------------------- the starter music

/**
 * ShowSteward's own lo-fi tracks (mock-up S-M10, drawn 2026-12-23): the Web player's parts, its switch in the header and
 * one row in the shared grid. Its label is fixed: the tracks are CC0, so they may always play on stream.
 */
function StarterPanel({ starter, live }: { starter: MusicStarter; live: Live<{ sources: MusicSource[]; starter?: MusicStarter }> }): ReactElement {
  const id = useId();
  const bridge = useBridge();
  const toaster = useToaster();
  const saver = usePatchSaver<{ on: boolean }>(
    async ({ on }) => {
      if (on === undefined) return;
      await bridge.request("musicLibrary.setStarter", { on });
      await live.refresh();
    },
    (err) => toaster.show({ kind: "problem", title: "The starter music was not changed", text: musicFailure(err) }),
  );
  const on = saver.waiting.on ?? starter.on;
  return (
    <section className="panel" aria-labelledby={id} id="sources-starter">
      <div className="panel-head">
        <Icon name="music" />
        <h3 id={id}>Starter music</h3>
        <LookChip look={!live.connected ? { tone: null, text: "Not known" } : on ? { tone: "good", text: "On" } : { tone: null, text: "Off" }} />
        <span className="small muted truncate music-src-who">{starterWords()}</span>
        <Switch on={on} disabled={!live.connected} label="Starter music" title="Switch the starter music off" onChange={(next) => saver.change({ on: next })} />
      </div>
      <div className="panel-body col">
        <p className="muted">
          Lo-fi tracks that come with ShowSteward, so there is music from the first stream. Each one's maker gave it away under CC0, so they are free to play on
          stream. They are in your library as the album "{STARTER_MUSIC_NAME}". Switched off, they leave your library; your own music isn't touched.
        </p>
      </div>
      <div className="list" role="list">
        <SourceGrid
          data={{ "data-source": "starter" }}
          name={
            <>
              <div className="t">{STARTER_MUSIC_NAME}</div>
              <div className="s">CC0 · credits in About</div>
            </>
          }
          count={starterCount({ ...starter, on })}
          label={on ? <LabelChip label="stream" /> : undefined}
        />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Plex

function PlexGroup({ plex, notes, about }: { plex: Plex; notes: Notes; about: () => void }): ReactElement {
  const id = useId();
  const [signOut, signOutDialog] = usePlexSignOut(plex);
  const state = plex.live.value;
  const { connected } = plex.live;
  const name = state ? plexName(state.account) : null;
  const libraries = notes.sources?.filter((s) => s.provider === "plex") ?? [];
  const server = state?.server ?? null;
  return (
    <section className="sec" aria-labelledby={id} id="sources-plex">
      <div className="sec-head">
        <h2 id={id}>Plex</h2>
        {name && server ? (
          state?.account.status === "needs-sign-in" ? (
            <LookChip look={connected ? { tone: "warn", text: "Sign in again" } : { tone: null, text: "Not known" }} />
          ) : (
            <ConnectionChip connected={connected} connection={server.connection} />
          )
        ) : (
          <LookChip look={{ tone: null, text: !state || !connected ? "Not known" : name ? "No server picked" : "Not connected" }} />
        )}
        {/* The words give way first, so the buttons stay on the header's line (UX-092). */}
        {name ? (
          <span className="small muted truncate music-src-who" title={`${server ? `Server "${server.name}" · ` : ""}signed in as ${name}`}>
            {server ? `Server "${server.name}" · ` : ""}signed in as {name}
          </span>
        ) : (
          <span className="spacer" />
        )}
        {name && state?.account.status === "signed-in" && server && (
          <a className={buttonClass({ variant: "ghost", size: "sm" })} href={MUSIC_ROUTES.plex}>
            Choose libraries
          </a>
        )}
        {state && (!name || !server || state.account.status === "needs-sign-in") && (
          <a className={buttonClass({ size: "sm" })} href={MUSIC_ROUTES.connectPlex}>
            {!name ? "Connect Plex" : state.account.status === "needs-sign-in" ? "Sign in again" : "Pick a server"}
          </a>
        )}
        {name && <Button label="Sign out" size="sm" variant="ghost" disabled={!connected} busy={plex.busy === "sign-out"} onClick={() => void signOut()} />}
      </div>
      <div className="panel">
        {!state ? (
          <div className="panel-body">
            <NotYet what="Plex" live={plex.live} />
          </div>
        ) : libraries.length > 0 ? (
          <div className="list" role="list">
            {libraries.map((source) => (
              <SourceRow key={source.id} source={source} notes={notes} disabled={!connected} about={about} />
            ))}
          </div>
        ) : (
          <p className="panel-body small muted">{name ? "No libraries are included yet." : "Play the music on your Plex server through ShowSteward."}</p>
        )}
      </div>
      {signOutDialog}
    </section>
  );
}

// ---------------------------------------------------------------- the web player

/** The source a site's label is kept by. */
const siteSource = (site: WebPlayerSite, sources: readonly MusicSource[] | null): MusicSource | undefined =>
  sources?.find((s) => s.provider === "web" && (s.id === site.id || s.id === `web/${site.id}`));

function WebPanel({ connection, notes, about }: { connection: ConnectionState | null; notes: Notes; about: () => void }): ReactElement {
  const id = useId();
  const bridge = useBridge();
  const toaster = useToaster();
  const live = useMusicLive("webPlayer.state", connection);
  const { value: state, connected } = live;
  const saver = usePatchSaver<{ on: boolean }>(
    async ({ on }) => {
      if (on !== undefined) live.put(await bridge.request("webPlayer.setOn", { on }));
    },
    (err) => toaster.show({ kind: "problem", title: "The web player was not changed", text: musicFailure(err) }),
  );
  const [adding, setAdding] = useState(false);
  const on = saver.waiting.on ?? state?.on ?? false;

  const [confirm, removeDialog] = useConfirm();
  const remove = async (site: WebPlayerSite): Promise<void> => {
    const sure = await confirm({
      title: `Remove ${site.name}?`,
      body: "ShowSteward forgets your sign-in to this site, and the site stops if it is playing. To use it again, add it and sign in.",
      confirmLabel: "Remove site",
      cancelLabel: "Keep it",
    });
    if (!sure) return;
    try {
      await bridge.request("webPlayer.removeSite", { id: site.id });
      await live.refresh();
      toaster.show({ kind: "done", title: `${site.name} removed` });
    } catch (err) {
      toaster.show({ kind: "problem", title: `${site.name} was not removed`, text: musicFailure(err) });
    }
  };

  return (
    <section className="panel" aria-labelledby={id} id="sources-web">
      <div className="panel-head">
        <Icon name="external" />
        <h3 id={id}>Web player</h3>
        <LookChip look={!state || !connected ? { tone: null, text: "Not known" } : on ? { tone: "good", text: "On" } : { tone: null, text: "Off" }} />
        {state ? (
          <span className="small muted truncate music-src-who" title={webNow({ ...state, on }) || undefined}>
            {webNow({ ...state, on })}
          </span>
        ) : (
          <span className="spacer" />
        )}
        {on && (
          <a className={buttonClass({ variant: "ghost", size: "sm" })} href={MUSIC_ROUTES.web}>
            Open
          </a>
        )}
        <Switch
          on={on}
          disabled={!state || !connected}
          label="Web player"
          title="Switch the web player off completely"
          onChange={(next) => saver.change({ on: next })}
        />
      </div>
      <div className="panel-body col">
        <p className="muted">
          Plays a music service's own website inside ShowSteward. You sign in on their site with your own account and choose music there. ShowSteward only
          carries the sound to your stream, with the same Stream and Listen volumes as the rest of your music.
        </p>
        {!state && <NotYet what="The web player" live={live} />}
      </div>
      {/* The rows sit in the card as the folders' and Plex's do, so the label column has one edge in all three (UX-092). */}
      {state && (
        <div className="list" role="list">
          {state.sites.map((site) => (
            <SiteRow key={site.id} site={site} notes={notes} disabled={!connected} about={about} onRemove={() => void remove(site)} live={live} />
          ))}
          <SourceGrid
            name={
              <>
                <div className="t">Your own address</div>
                <div className="s">Any music site you like</div>
              </>
            }
            label={
              <Button
                label="Add a site"
                icon="plus"
                size="sm"
                disabled={!connected || state.sites.length >= MUSIC_LIMITS.sites}
                onClick={() => setAdding(true)}
              />
            }
          />
        </div>
      )}
      {state?.problem && (
        <div className="panel-body">
          <Banner tone="warn" title="The web player had a problem" text={state.problem} asWritten />
        </div>
      )}
      {removeDialog}
      {adding && (
        <AddSiteDialog
          onClose={() => setAdding(false)}
          onAdded={(name) => {
            toaster.show({ kind: "done", title: `${name} added` });
            void live.refresh();
          }}
        />
      )}
    </section>
  );
}

function SiteRow({
  site,
  notes,
  disabled,
  about,
  onRemove,
  live,
}: {
  site: WebPlayerSite;
  notes: Notes;
  disabled: boolean;
  about: () => void;
  onRemove: () => void;
  live: Live<WebPlayerState>;
}): ReactElement {
  const ids = useId();
  const source = siteSource(site, notes.sources);
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, dialog] = useConfirm();
  const signOut = async (): Promise<void> => {
    const sure = await confirm({
      title: `Sign out of ${site.name}?`,
      body: "ShowSteward forgets your sign-in to this site, and the site stops if it is playing. You sign in again the next time you open it.",
      confirmLabel: "Sign out",
      cancelLabel: "Stay signed in",
    });
    if (!sure) return;
    try {
      await bridge.webPlayer.clearSignIn(site.id);
      toaster.show({ kind: "done", title: `Signed out of ${site.name}` });
    } catch (err) {
      toaster.show({ kind: "problem", title: `${site.name} was not signed out`, text: musicFailure(err) });
    }
  };
  const setLabel = (label: MusicLabel): void => {
    if (source) notes.setLabel(source.id, label);
    else
      void bridge.request("musicLibrary.setLabel", { source: `web/${site.id}`, label }).then(
        () => live.refresh(),
        (err: unknown) => toaster.show({ kind: "problem", title: "The label was not changed", text: musicFailure(err) }),
      );
  };
  return (
    <SourceGrid
      data={{ "data-site": site.id }}
      name={
        <>
          <div className="t truncate" title={site.name}>
            {site.name}
          </div>
          <div className="s">{siteWords(site)}</div>
        </>
      }
      label={
        site.withdrawn === null && (
          <LabelChoice
            id={`${ids}-label`}
            name={site.name}
            label={source?.label ?? site.label}
            disabled={disabled}
            onLabel={setLabel}
            note={source && notes.note(source)}
            onAbout={about}
          />
        )
      }
      actions={
        <>
          <Button label="Sign out" title={`Forget your sign-in to ${site.name}`} size="sm" variant="ghost" disabled={disabled} onClick={() => void signOut()} />
          {!site.preset && (
            <Button
              label={`Remove ${site.name}`}
              title="Remove this site"
              asWritten
              icon="x"
              iconOnly
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={onRemove}
            />
          )}
          {dialog}
        </>
      }
    />
  );
}

// ---------------------------------------------------------------- what another app is playing

function OtherAppsPanel({ connection }: { connection: ConnectionState | null }): ReactElement {
  const id = useId();
  const bridge = useBridge();
  const toaster = useToaster();
  const live = useMusicLive("otherApps.state", connection);
  const { value, connected } = live;
  const saver = usePatchSaver<Pick<OtherAppsState, "on" | "follow">>(
    async (patch) => live.put(await bridge.request("otherApps.set", patch)),
    (err) => toaster.show({ kind: "problem", title: "Not saved", text: musicFailure(err) }),
  );
  const state = value ? { ...value, ...saver.waiting } : null;
  const usable = connected && state?.available === true;
  const now = state ? otherNow(state) : null;
  const mixer = useTopic("mixer.state");
  const sound = state && connected ? otherSound(state, mixer) : null;
  return (
    <section className="panel" aria-labelledby={id} id="sources-other">
      <div className="panel-head">
        <Icon name="monitor" />
        <h3 id={id}>What another app is playing</h3>
        <span className="chip info">Windows</span>
        <span className="spacer" />
        <Switch
          on={state?.available === true && state.on}
          disabled={!usable}
          label="Show what another app is playing"
          title="Show other apps' songs on the now-playing widget, and send their sound with your music"
          onChange={(on) => saver.change({ on })}
        />
      </div>
      <div className="panel-body col">
        <p className="muted">
          Play music in another app, such as Spotify or Apple Music. Its song shows on your now-playing widget, and the mixer sends its sound to your stream as
          part of Music.
        </p>
        {!state ? (
          <NotYet what="Other apps" live={live} />
        ) : !state.available ? (
          <p className="small muted">{state.why ?? "This computer doesn't say what other apps are playing."}</p>
        ) : (
          <div className="grid g2">
            <div className="field" role="group" aria-labelledby={`${id}-follow`}>
              <span className="label" id={`${id}-follow`}>
                Apps to follow
              </span>
              <div className="row wrap">
                {state.follow.map((app) => (
                  <span className="chip" key={app.id} data-app={app.id}>
                    {app.name}
                    <button
                      type="button"
                      className="music-chip-x hit"
                      aria-label={`Stop following ${app.name}`}
                      disabled={!usable}
                      onClick={() => saver.change({ follow: state.follow.filter((a) => a.id !== app.id) })}
                    >
                      <Icon name="x" size="sm" />
                    </button>
                  </span>
                ))}
                {usable && state.follow.length < MUSIC_LIMITS.followedApps && (
                  <Popover
                    id="other-apps-add"
                    triggerClass="btn ghost sm"
                    triggerLabel="Add an app"
                    label="Apps playing something now"
                    className="music-apps-pop"
                    trigger={
                      <>
                        <Icon name="plus" size="sm" /> Add an app
                      </>
                    }
                  >
                    {(close) => (
                      <FoundApps
                        live={live}
                        following={state.follow}
                        onPick={(app) => {
                          close();
                          saver.change({ follow: [...state.follow, app] });
                        }}
                      />
                    )}
                  </Popover>
                )}
              </div>
              <span className="help">Only these apps are shown and heard. With a browser, that is every tab.</span>
            </div>
            <div className="field">
              <span className="label">Right now</span>
              <div className="row" id="other-now">
                <span className={now?.live && connected ? "dot good" : "dot"} />
                <span className="muted">{connected ? now?.text : "Not known while the background service is away."}</span>
              </div>
              {sound && (
                <span className="help" id="other-sound">
                  {sound.text}{" "}
                  {sound.link && (
                    <a className="music-link" href="#mixer">
                      {sound.link}
                    </a>
                  )}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/** "Add an app": the apps playing something now, asked for when it opens. */
function FoundApps({
  live,
  following,
  onPick,
}: {
  live: Live<OtherAppsState>;
  following: OtherAppsState["follow"];
  onPick: (app: OtherAppsState["follow"][number]) => void;
}): ReactElement {
  const bridge = useBridge();
  const [problem, setProblem] = useState<string | null>(null);
  const [looked, setLooked] = useState(false);
  const { put } = live;
  const look = async (): Promise<void> => {
    setProblem(null);
    try {
      put(await bridge.request("otherApps.look", {}));
    } catch (err) {
      setProblem(musicFailure(err));
    }
    setLooked(true);
  };
  useEffect(() => {
    void look();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the list opens; "Look again" asks after that
  }, []);
  const found = live.value?.found.filter((app) => !following.some((f) => f.id === app.id)) ?? [];
  return (
    <>
      <h4>Playing something now</h4>
      {found.map((app) => (
        <button key={app.id} type="button" onClick={() => onPick(app)}>
          <Icon name="plus" /> {app.name}
        </button>
      ))}
      {found.length === 0 && (
        <p className="small muted music-apps-none" role="status">
          {problem ?? (looked ? "No other app is playing anything. Start a track in the app, then look again." : "Looking…")}
        </p>
      )}
      <hr />
      <button type="button" onClick={() => void look()}>
        <Icon name="refresh" /> Look again
      </button>
    </>
  );
}
