/**
 * S-24 About and support (Studio, App), and X-15 Licences and notices (#about/notices).
 *
 * The one donation link in the app lives here (decision 14), and decision 32's disclaimer, word for
 * word: the only note anywhere about the rights to what a streamer adds. Links open by name
 * (APP_LINKS in the window process), never an address from the page.
 *
 * X-15's components are every package that ships in the app, listed when it was built
 * (notices/components.ts), with FFmpeg's notice and the fonts' OFL texts, read by the window
 * process; the built-in files' credits come from the Core's media library.
 */
import { useId, useState, type ReactElement } from "react";
import { STARTER_MUSIC_NAME, STARTER_MUSIC_TRACKS, type Asset } from "@showsteward/protocol";
import { Button, buttonClass, Chip, Icon, PageHeader, Segmented, SettingRow, Tabs, useToaster, spell, spelt } from "@showsteward/ui";
import type { ConnectionState, UpdateSnapshot } from "../../bridge/api.js";
import type { AboutInfo, AppLink, Notice, Notices } from "../../bridge/app-pages-api.js";
import { useBridge } from "../bridge.js";
import { Later } from "../commands/commands-ui.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { copyText, errorText, useLoaded } from "./app-pages-data.js";
import { filterNotices, LICENCE_GROUPS, OWN_LICENCE, RIGHTS_DISCLAIMER, versionDetails, versionLine, type LicenceGroup } from "./app-pages-format.js";

const NOT_AFFILIATED =
  "ShowSteward is not affiliated with Twitch, OBS, Ko-fi, Tiltify, DonorDrive, StreamElements, Streamlabs, Plex or Elgato. Their names belong to them.";
/** Decision 18: the public repository opens at the first beta. */
const SOURCE_LATER = "The source is published when the first beta comes out.";

/** Opens one of APP_LINKS in the browser, saying so. */
function useOpenLink(): (link: AppLink, opened?: string) => void {
  const bridge = useBridge();
  const toaster = useToaster();
  return (link, opened) =>
    void bridge.appPages
      .openLink(link)
      .then(() => toaster.show({ kind: "info", title: "Opened in your browser", ...(opened ? { text: opened } : {}) }))
      .catch((err: unknown) => toaster.show({ kind: "problem", title: "Could not open the link", text: errorText(err) }));
}

/** A ghost button that opens one of APP_LINKS. */
function LinkButton({ link, label, external = true }: { link: AppLink; label: string; external?: boolean }): ReactElement {
  const open = useOpenLink();
  return (
    <button className={buttonClass({ variant: "ghost", size: "sm" })} type="button" title="Opens in your browser" onClick={() => open(link)}>
      {label} {external && <Icon name="external" size="sm" />}
    </button>
  );
}

export function AboutView({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const open = useOpenLink();
  const [about] = useLoaded<AboutInfo>(() => bridge.appPages.about(), connection, false);
  const [updates] = useLoaded<UpdateSnapshot>(() => bridge.updates.snapshot(), connection, false);

  const copyVersion = async (): Promise<void> => {
    if (about.kind !== "ready") return;
    const copied = await copyText(versionDetails(about.value));
    toaster.show(copied ? { kind: "done", title: "Version details copied" } : { kind: "problem", title: "Could not copy" });
  };

  const ready = updates.kind === "ready" && updates.value.state.kind === "ready" ? updates.value.state.version : null;

  return (
    <div className="ap-page">
      <PageHeader title="About and support" headingId="about-title" />
      <div className="stack-lg ap-about">
        <section className="card col ap-version" aria-label="Version">
          <span className="brand">ShowSteward</span>
          <div className="row wrap">
            <span className="muted">{about.kind === "ready" ? versionLine(about.value) : about.kind === "failed" ? about.reason : "Version…"}</span>
            {ready && <Chip tone="info">{ready} ready to install</Chip>}
          </div>
          <div className="row wrap">
            <Button label="Copy version details" icon="copy" variant="ghost" size="sm" disabled={about.kind !== "ready"} onClick={() => void copyVersion()} />
            <LinkButton link="whatsNew" label="What's new" />
            <a className={buttonClass({ variant: "ghost", size: "sm" })} href="#diagnostics">
              Diagnostics
            </a>
          </div>
          <p className="small dim">macOS and Linux versions are planned to follow the Windows one.</p>
        </section>

        <section className="sec" aria-labelledby={`${ids}-free`}>
          <h2 id={`${ids}-free`}>Free, and staying free</h2>
          <div className="card col">
            <p className="muted">
              Every part of ShowSteward is free. There is no paid version, no locked feature, no advert and no account to create. That won't change.
            </p>
            <p className="muted">
              It is made by a streamer, for streamers. If it has been useful and you would like to help with the running costs, there is one link, and it only
              ever appears on this page.
            </p>
            <div className="row">
              <button
                className={buttonClass({})}
                type="button"
                onClick={() => open("donate", "Thank you for thinking of it.")}
                aria-describedby={`${ids}-browser`}
              >
                <Icon name="heart" size="sm" /> Support ShowSteward <Icon name="external" size="sm" />
              </button>
              <span className="small dim" id={`${ids}-browser`}>
                Opens Ko-fi in your browser
              </span>
            </div>
          </div>
        </section>

        <section className="sec" aria-labelledby={`${ids}-help`}>
          <h2 id={`${ids}-help`}>Help</h2>
          <div className="card setting-list">
            <SettingRow title="Guides" text="Short how-tos for setting up, alerts, music and OBS." control={<LinkButton link="guides" label="Open guides" />} />
            <SettingRow
              title="Report a problem"
              text="A support bundle from Diagnostics helps us find it quickly."
              control={
                <span className="row">
                  <a className={buttonClass({ variant: "ghost", size: "sm" })} href="#diagnostics">
                    Create a bundle
                  </a>
                  <LinkButton link="report" label="Report" />
                </span>
              }
            />
          </div>
        </section>

        <section className="sec" aria-labelledby={`${ids}-print`}>
          <h2 id={`${ids}-print`}>The small print</h2>
          <div className="card setting-list">
            <SettingRow
              title={`Licence: ${OWN_LICENCE.name}`}
              text={OWN_LICENCE.summary}
              control={
                <span className="row">
                  <LinkButton link="licence" label="Read the licence" external={false} />
                  <Later what="The source" reason={SOURCE_LATER}>
                    <button className={buttonClass({ variant: "ghost", size: "sm" })} type="button">
                      View the source <Icon name="external" size="sm" />
                    </button>
                  </Later>
                </span>
              }
            />
            <SettingRow className="ap-disclaimer" title={RIGHTS_DISCLAIMER.title} text={RIGHTS_DISCLAIMER.text} />
            <SettingRow
              title="Third-party notices"
              text="The open-source software ShowSteward is built with, and their licences."
              control={
                <a className={buttonClass({ variant: "ghost", size: "sm" })} href="#about/notices">
                  View notices
                </a>
              }
            />
            <SettingRow
              title="Privacy policy"
              text="In short: everything ShowSteward keeps is stored locally on this computer. We, Cortex Mesh, who make ShowSteward, have no access to it, and there is no ShowSteward account. Ko-fi's donation messages pass through our relay locked, so only your ShowSteward can read them: we can't, and email and postal addresses are removed. If you switch on the #sounds page, our server holds your channel's name and the sounds it lists. Nothing is sold or used for adverts."
              control={<LinkButton link="privacy" label="Read it" />}
            />
          </div>
        </section>
        <p className="small dim">{NOT_AFFILIATED}</p>
      </div>
    </div>
  );
}

/** How many components show before "Show all" (X-15's mock-up shows the best known first). */
const FIRST_SHOWN = 7;

/** Read aloud's model and the voice that comes with ShowSteward (decision record 40): in the app's resources, not the media library. */
const READ_ALOUD_CREDITS = [
  { id: "pocket-tts", title: "Pocket TTS (Read aloud's speech model)", author: "Kyutai, run by sherpa-onnx (Apache-2.0)", licence: "CC-BY-4.0" },
  { id: "stuart-bell", title: "Stuart Bell (Read aloud voice)", author: "Kyutai's tts-voices library, voice-zero", licence: "CC0" },
] as const;

/** X-15: the components that ship, the built-in files' and the starter music's credits, and ShowSteward's own licence. */
export function NoticesView({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const [notices] = useLoaded<Notices>(() => bridge.appPages.notices(), connection, false);
  const [credits] = useLoaded<Asset[]>(async () => (await bridge.request("assets.list", { origin: "built-in" })).assets.filter((a) => a.credits), connection);
  const [tab, setTab] = useState(0);
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState<LicenceGroup>("All");
  const [all, setAll] = useState(false);
  const [saving, setSaving] = useState(false);

  const openChromium = (): void =>
    void bridge.appPages.open("chromium-licences").catch((err: unknown) => toaster.show({ kind: "problem", title: "Could not open it", text: errorText(err) }));

  const saveAll = async (): Promise<void> => {
    setSaving(true);
    try {
      const saved = await bridge.appPages.saveNotices();
      if (saved) toaster.show({ kind: "done", title: "Notices saved as a text file", text: `${saved.name} in ${saved.folder}` });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Could not save the notices", text: errorText(err) });
    } finally {
      setSaving(false);
    }
  };

  const total = notices.kind === "ready" ? notices.value.items.length + (notices.value.chromium ? 1 : 0) : null;
  const matching = notices.kind === "ready" ? filterNotices(notices.value.items, search, group) : [];
  const narrowed = search.trim() !== "" || group !== "All";
  const shown = all || narrowed ? matching : matching.slice(0, FIRST_SHOWN);
  const chromiumShown = notices.kind === "ready" && notices.value.chromium && (all || narrowed) && filterNotices([CHROMIUM], search, group).length > 0;

  const components = (
    <div className="col">
      <div className="row ap-notice-tools">
        <div className="search grow">
          <Icon name="search" size="sm" />
          <input
            className="input"
            type="search"
            placeholder={total === null ? "Search components" : `Search ${total} components`}
            aria-label="Search components"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Segmented
          label={spell("Licence")}
          options={LICENCE_GROUPS.map((g) => ({ label: g }))}
          value={LICENCE_GROUPS.indexOf(group)}
          onChange={(i) => setGroup(LICENCE_GROUPS[i] ?? "All")}
        />
      </div>
      {notices.kind === "loading" ? (
        <p className="muted">Reading the notices…</p>
      ) : notices.kind === "failed" ? (
        <p className="muted">{notices.reason}</p>
      ) : (
        <div className="panel" aria-live="polite">
          {shown.map((notice) => (
            <NoticeRow key={notice.id} notice={notice} />
          ))}
          {chromiumShown && (
            <div className="item">
              <div className="grow">
                <span className="t">Chromium</span>
                <div className="s">{spell("The engine that draws the windows. Its licences are one large page, which opens in your browser.")}</div>
              </div>
              <Chip>Several</Chip>
              <Button label="Open its licences" variant="ghost" size="sm" onClick={openChromium} />
            </div>
          )}
          {!all && !narrowed && total !== null && total > shown.length && (
            <div className="item">
              <div className="grow dim small">{total - shown.length} more components</div>
              <Button label="Show all" variant="ghost" size="sm" onClick={() => setAll(true)} />
            </div>
          )}
          {shown.length === 0 && !chromiumShown && (
            <p className="panel-body muted">
              {notices.value.items.length === 0 ? "No notice files were found beside this copy." : "No component matches that."}
            </p>
          )}
        </div>
      )}
      <div className="row">
        <Button label="Save all notices as a text file" icon="download" variant="ghost" size="sm" busy={saving} onClick={() => void saveAll()} />
      </div>
    </div>
  );

  const creditsPanel = (
    <div className="col">
      {credits.kind === "loading" ? (
        <p className="muted">Reading the credits…</p>
      ) : credits.kind === "failed" ? (
        <p className="muted">{credits.reason}</p>
      ) : (
        <div className="panel">
          <div className="list" role="list">
            {credits.value.map((asset) => (
              <div className="item" role="listitem" key={asset.id}>
                <Icon name={asset.kind === "sound" ? "volume" : asset.kind === "font" ? "type" : "image"} />
                <div className="grow">
                  <div className="t">{asset.credits!.title}</div>
                  <div className="s">{asset.credits!.author}</div>
                </div>
                <Chip>
                  <>{asset.credits!.licence}</>
                </Chip>
              </div>
            ))}
            {READ_ALOUD_CREDITS.map((credit) => (
              <div className="item" role="listitem" key={credit.id}>
                <Icon name="volume" />
                <div className="grow">
                  <div className="t">{credit.title}</div>
                  <div className="s">{credit.author}</div>
                </div>
                <Chip>
                  <>{credit.licence}</>
                </Chip>
              </div>
            ))}
            {/* The starter music (S-M10): in the app's resources, read by the music library, not the media library. */}
            {STARTER_MUSIC_TRACKS.map((track) => (
              <div className="item" role="listitem" key={track.file}>
                <Icon name="music" />
                <div className="grow">
                  <div className="t">{track.title}</div>
                  <div className="s">
                    {track.artist} · {STARTER_MUSIC_NAME}
                  </div>
                </div>
                <Chip>CC0</Chip>
              </div>
            ))}
          </div>
        </div>
      )}
      <p className="small muted">
        Animations you import from other people keep their own terms. ShowSteward shows the maker's name and note, when the file has one, in the Animation
        library.
      </p>
    </div>
  );

  const ownText = notices.kind === "ready" ? notices.value.own : null;
  const own = (
    <div className="card col" aria-labelledby={`${ids}-own`}>
      <b id={`${ids}-own`}>{OWN_LICENCE.name}</b>
      <span className="muted">{OWN_LICENCE.summary} There is no paid version.</span>
      {notices.kind === "ready" &&
        (ownText !== null ? (
          <pre className="lic-text mono" tabIndex={0} aria-label={spell("ShowSteward's licence text")}>
            {ownText}
          </pre>
        ) : (
          <p className="small muted">{spell("The licence file isn't beside this copy of ShowSteward. Read the licence opens it on showsteward.com.")}</p>
        ))}
      <div className="row">
        {ownText !== null && (
          <Button
            label="Copy"
            icon="copy"
            variant="ghost"
            size="sm"
            onClick={() =>
              void copyText(ownText).then((ok) =>
                toaster.show(ok ? { kind: "done", title: spell("Licence text copied") } : { kind: "problem", title: "Could not copy" }),
              )
            }
          />
        )}
        <LinkButton link="licence" label="Read the licence" />
      </div>
    </div>
  );

  return (
    <div className="ap-page">
      <PageHeader
        title="Licences and notices"
        headingId="notices-title"
        crumbs={studioCrumbs("about", { label: "Licences and notices" })}
        lead="ShowSteward is free and source-available. It is built on the work of other people, listed here with thanks."
      />
      <Tabs
        label={spell("Licences and notices")}
        value={tab}
        onChange={setTab}
        panelClassName="ap-tabpanel"
        tabs={[
          { label: <>Components {total !== null && <span className="dim num">{total}</span>}</>, panel: components },
          { label: "Animation, sound and music credits", panel: creditsPanel },
          { label: "ShowSteward's own licence", panel: own },
        ]}
      />
      <div className="divider" />
      <p className="small dim">
        ShowSteward is not affiliated with, endorsed by or sponsored by Twitch Interactive, Inc. or the OBS Project. Twitch, OBS Studio, Plex, Ko-fi,
        Streamlabs, Tiltify, DonorDrive and other names are trade marks of their owners and are used only to describe what ShowSteward works with.
      </p>
    </div>
  );
}

/** Chromium's row, for the search and filter. */
const CHROMIUM = { title: "Chromium", what: "The engine that draws the windows", licence: "Several" };

/** One component: a row that opens to its licence text, with Copy and its website. */
function NoticeRow({ notice }: { notice: Notice }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const [open, setOpen] = useState(false);
  const text = notice.text || spelt`No licence file ships with ${notice.title}. Its stated licence is ${notice.licence}.`;
  return (
    <div className="ap-notice">
      <button className="item hover ap-notice-head" type="button" aria-expanded={open} aria-controls={`${ids}-text`} onClick={() => setOpen((o) => !o)}>
        <div className="grow">
          <span className="t">{notice.title}</span> {notice.version && <span className="dim small num">{notice.version}</span>}
          <div className="s">{notice.what}</div>
        </div>
        <Chip>
          <>{notice.licence}</>
        </Chip>
        <Icon name={open ? "up" : "down"} size="sm" />
      </button>
      {open && (
        <div className="col ap-notice-body" id={`${ids}-text`}>
          <pre className="lic-text mono" tabIndex={0} aria-label={spelt`${notice.title} licence text`}>
            {text}
          </pre>
          <div className="row">
            <Button
              label="Copy"
              icon="copy"
              variant="ghost"
              size="sm"
              onClick={() =>
                void copyText(text).then((ok) =>
                  toaster.show(ok ? { kind: "done", title: spell("Licence text copied") } : { kind: "problem", title: "Could not copy" }),
                )
              }
            />
            {notice.site && (
              <button
                className={buttonClass({ variant: "ghost", size: "sm" })}
                type="button"
                title="Opens in your browser"
                onClick={() =>
                  void bridge.appPages
                    .openSite(notice.id)
                    .catch((err: unknown) => toaster.show({ kind: "problem", title: "Could not open the website", text: errorText(err) }))
                }
              >
                Project website <Icon name="external" size="sm" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
