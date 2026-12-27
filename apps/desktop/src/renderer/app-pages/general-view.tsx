/**
 * S-02 General (Studio, App): how ShowSteward starts, updates and keeps the set-up safe.
 *
 *   Starting and closing  "Start with Windows" (the login item, set by the window process). The
 *                         tray behaviour is always on. "Open the dashboard when I go live" is the
 *                         `app` area's openDashboardOnLive (the Core opens it, app/shell.ts).
 *                         "Run setup again" opens the wizard's first page in the dashboard window.
 *   Updates               the updater's state, Check now, Pause, "When I next quit", What's new, and the two `updates` settings.
 *   Notifications         X-08: where each kind of notice goes, and "Quiet while live" (shell/notification-prefs.tsx).
 *   Language and region   Language is the `app` area's `language` (every window follows it at once:
 *                         language-setting.ts sets the dates' language and the shared parts' spelling);
 *                         the Clock is the `app` area's `clock` (every window follows it, clock.ts);
 *                         "Currency for donations" is the same setting as S-06's "Your currency".
 *   Profiles              the set-ups to switch between (profiles-section.tsx; the Core's profiles module).
 *   Automatic backups     the newest backup, its folder, and Restore (X-14, #general/backups).
 *   Scheduled backups     decision 67 (S-60, S-61): scheduled-backups.tsx.
 */
import { useEffect, useId, useState, type ReactElement } from "react";
import { APP_LANGUAGE_NAMES, APP_LANGUAGES, DEFAULT_APP_LANGUAGE, isAppLanguage, type AppLanguage, type SettingsBackups } from "@showsteward/protocol";
import { Banner, Button, buttonClass, Chip, Icon, PageHeader, Segmented, SettingRow, Switch, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState, UpdateAction, UpdateSnapshot } from "../../bridge/api.js";
import type { AboutInfo, StartupState } from "../../bridge/app-pages-api.js";
import { useBridge } from "../bridge.js";
import { CurrencySelect } from "../donations/service-parts.js";
import { useDonationActions, useDonations } from "../donations/use-donations.js";
import { NotificationPrefsCard, ShowTipsAgain } from "../shell/notification-prefs.js";
import { useSettingsArea } from "../shell/settings-area.js";
import { updateLook } from "../status/format.js";
import { errorText, useLoaded } from "./app-pages-data.js";
import { reasonWords, startupLabel, whenWords } from "./app-pages-format.js";
import { ProfilesSection } from "./profiles-section.js";
import { ScheduledBackupsSection } from "./scheduled-backups.js";

interface UpdatesPrefs {
  channel: "stable" | "beta";
  checkAutomatically: boolean;
}

/** The `app` area (packages/core/src/app/areas.ts). */
interface AppPrefs {
  logLevel: string;
  clock: "24h" | "12h";
  language: AppLanguage;
  openDashboardOnLive: boolean;
}

const CLOCKS: readonly { key: AppPrefs["clock"]; label: string }[] = [
  { key: "24h", label: "24-hour" },
  { key: "12h", label: "12-hour" },
];

export function GeneralView({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const [confirm, confirmDialog] = useConfirm();
  const offline = connection !== "connected";

  const [about] = useLoaded<AboutInfo>(() => bridge.appPages.about(), connection, false);
  const [startupLoaded] = useLoaded<StartupState>(() => bridge.appPages.startup(), connection, false);
  const [startup, setStartup] = useState<StartupState | null>(null);
  useEffect(() => {
    if (startupLoaded.kind === "ready") setStartup(startupLoaded.value);
  }, [startupLoaded]);

  const [prefs, changePrefs] = useSettingsArea("updates", (value) => value as UpdatesPrefs, connection);
  const [appPrefs, changeApp] = useSettingsArea("app", (value) => value as AppPrefs, connection);
  const [snapshot, setSnapshot] = useState<UpdateSnapshot | null>(null);
  useEffect(() => {
    const stop = bridge.updates.onChange(setSnapshot);
    void bridge.updates.snapshot().then(setSnapshot, () => undefined);
    return stop;
  }, [bridge]);

  const donations = useDonations(connection);
  const donationActions = useDonationActions(donations);

  const [backups] = useLoaded<SettingsBackups>(() => bridge.request("settings.backups", {}), connection);

  const changeStartup = async (on: boolean): Promise<void> => {
    try {
      const next = await bridge.appPages.setStartup(on);
      setStartup(next);
      toaster.show({ kind: "done", title: next.on ? "ShowSteward starts when you sign in" : "ShowSteward no longer starts by itself" });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Could not change that", text: errorText(err) });
    }
  };

  const saved = (problem: string | null): void => {
    if (problem) toaster.show({ kind: "problem", title: "Could not save that", text: problem });
  };
  const savePrefs = async (change: Partial<UpdatesPrefs>): Promise<void> => saved(await changePrefs(change));
  const saveApp = async (change: Partial<AppPrefs>): Promise<void> => saved(await changeApp(change));

  const runUpdate = async (kind: UpdateAction): Promise<void> => {
    if (kind === "install") {
      const version = snapshot?.state.kind === "ready" ? snapshot.state.version : "";
      const ok = await confirm({
        title: `Restart and update to ${version}?`,
        body: "ShowSteward closes, installs the update and opens again. Overlays, alerts and music stop for a few seconds.",
        confirmLabel: "Restart and update",
        tone: "primary",
      });
      if (!ok) return;
    }
    bridge.updates
      .run(kind)
      .catch(() => toaster.show({ kind: "problem", title: "The updater did not answer", text: "Close this window and open ShowSteward again." }));
  };

  const look = snapshot ? updateLook(snapshot) : null;
  const label = startupLabel(about.kind === "ready" ? about.value.system : "Windows");
  const latest = backups.kind === "ready" ? backups.value.backups[0] : undefined;

  return (
    <div className="ap-page">
      <PageHeader title="General" headingId="general-title" lead="How ShowSteward starts, updates and keeps your set-up safe." />
      <div className="stack-lg">
        <section className="sec" aria-labelledby={`${ids}-start`}>
          <h2 id={`${ids}-start`}>Starting and closing</h2>
          <div className="card setting-list">
            <SettingRow
              toggles
              title={label.title}
              text={
                <>
                  {label.text}
                  {startup?.development ? " This copy runs from source, so it starts this development copy." : ""}
                </>
              }
              control={(names) => <Switch {...names} on={startup?.on ?? false} disabled={!startup?.supported} onChange={(on) => void changeStartup(on)} />}
            />
            {startup?.offInSystem && (
              <Banner
                tone="warn"
                title="Turned off in Windows"
                text="ShowSteward is in Task Manager's Startup apps but switched off there, so it won't start. Switch it on there as well."
              />
            )}
            {/* Not a choice, so not a switch (UX-149): a plain line with a lock. */}
            <SettingRow
              className="gen-tray"
              title="Keep running in the tray when I close the window"
              text="Your overlay and music stay connected to OBS. Quit from the tray icon when you are finished."
              control={<Chip icon="lock">Always on</Chip>}
            />
            <SettingRow
              toggles
              title="Open the dashboard when I go live"
              text="When your channel goes live, the dashboard opens if it isn't open already."
              control={(names) => (
                <Switch
                  {...names}
                  on={appPrefs?.openDashboardOnLive ?? true}
                  disabled={!appPrefs || offline}
                  onChange={(on) => void saveApp({ openDashboardOnLive: on })}
                />
              )}
            />
            <SettingRow
              title="Setup"
              text="Goes through the setup steps again, in the dashboard window. What you have connected stays connected."
              control={
                <Button label="Run setup again" icon="sparkle" size="sm" disabled={offline} onClick={() => void bridge.windows.open("dashboard", "#setup")} />
              }
            />
            <ShowTipsAgain connection={connection} />
          </div>
        </section>

        <section className="sec" aria-labelledby={`${ids}-updates`}>
          <h2 id={`${ids}-updates`}>Updates</h2>
          <div className="card setting-list">
            <div className="setting" role="status">
              <div className="grow">
                <b>{look ? look.title : "Checking how this copy updates…"}</b>
                <span>
                  {about.kind === "ready" ? `Version ${about.value.version}. ` : ""}
                  {look?.text ?? ""}
                  {snapshot?.tellsOnly ? "" : " Updates are signed, so only genuine ones are installed."}
                </span>
              </div>
              {snapshot?.channel === "beta" && <Chip tone="accent">Early versions</Chip>}
              {look?.whatsNew && (
                <Button
                  label="What's new"
                  variant="ghost"
                  size="sm"
                  onClick={() => void bridge.appPages.openLink("whatsNew").catch(() => toaster.show({ kind: "problem", title: "Could not open the page" }))}
                />
              )}
              {look?.secondary && <Button label={look.secondary.label} variant="ghost" size="sm" onClick={() => void runUpdate(look.secondary!.kind)} />}
              {look?.action && (
                <Button
                  label={look.action.kind === "check" ? "Check now" : look.action.label}
                  icon={look.action.kind === "check" ? "refresh" : undefined}
                  size="sm"
                  variant={look.action.kind === "install" ? "primary" : "default"}
                  onClick={() => void runUpdate(look.action!.kind)}
                />
              )}
            </div>
            <SettingRow
              toggles
              title="Check for updates automatically"
              text="Recommended. ShowSteward looks for a new version when you open it, and about once a day while it runs, and downloads it. It installs only when you choose."
              control={(names) => (
                <Switch
                  {...names}
                  on={prefs?.checkAutomatically ?? true}
                  disabled={!prefs || offline}
                  onChange={(on) => void savePrefs({ checkAutomatically: on })}
                />
              )}
            />
            <SettingRow
              toggles
              title="Try new features early"
              text="Early versions can have rough edges."
              control={(names) => (
                <Switch
                  {...names}
                  on={prefs?.channel === "beta"}
                  disabled={!prefs || offline}
                  onChange={(on) => void savePrefs({ channel: on ? "beta" : "stable" })}
                />
              )}
            />
          </div>
        </section>

        <NotificationPrefsCard connection={connection} system={about.kind === "ready" ? about.value.system : "Windows"} />

        <section className="sec" aria-labelledby={`${ids}-region`}>
          <h2 id={`${ids}-region`}>Language and region</h2>
          <div className="card setting-list">
            <div className="setting" data-testid="general-language">
              <div className="grow">
                <b id={`${ids}-lang`}>Language</b>
                <span id={`${ids}-lang-text`}>More languages will be added over time.</span>
              </div>
              <select
                className="select ap-select"
                aria-labelledby={`${ids}-lang`}
                aria-describedby={`${ids}-lang-text`}
                value={appPrefs?.language ?? DEFAULT_APP_LANGUAGE}
                disabled={!appPrefs || offline}
                onChange={(e) => {
                  const language = e.currentTarget.value;
                  if (isAppLanguage(language)) void saveApp({ language });
                }}
              >
                {APP_LANGUAGES.map((language) => (
                  <option key={language} value={language}>
                    {APP_LANGUAGE_NAMES[language]}
                  </option>
                ))}
              </select>
            </div>
            <div className="setting">
              <div className="grow">
                <b id={`${ids}-money`}>Currency for donations</b>
                <span>Used when a service doesn't say which currency a donation is in.</span>
              </div>
              <CurrencySelect
                className="select ap-select"
                aria-labelledby={`${ids}-money`}
                currency={donations.value?.currency}
                actions={donationActions}
                offline={!donations.connected}
              />
            </div>
            <div className="setting">
              <div className="grow">
                <b>Clock</b>
              </div>
              <Segmented
                label="Clock"
                options={CLOCKS.map((c) => ({ label: c.label, disabled: !appPrefs || offline }))}
                value={Math.max(
                  0,
                  CLOCKS.findIndex((c) => c.key === appPrefs?.clock),
                )}
                onChange={(i) => void saveApp({ clock: CLOCKS[i]?.key ?? "24h" })}
              />
            </div>
          </div>
        </section>

        <ProfilesSection connection={connection} headingId={`${ids}-profiles`} />

        <section className="sec" aria-labelledby={`${ids}-backups`}>
          <h2 id={`${ids}-backups`}>Automatic backups</h2>
          <div className="card setting-list">
            <SettingRow
              title="Back up my set-up"
              text={
                <>
                  Always on. A copy of each part of your settings is kept before it changes, at most once an hour, and before every import or restore. Backups
                  are stored locally on this computer, and we have no access to them.
                  {backups.kind === "ready"
                    ? ` The newest ${backups.value.keepRecent} of each are kept, and one a day for ${backups.value.keepDays} days.`
                    : ""}
                </>
              }
            />
            <div className="setting">
              <div className="grow">
                <b>Latest backup</b>
                <span>
                  {backups.kind === "loading"
                    ? "Looking…"
                    : backups.kind === "failed"
                      ? backups.reason
                      : latest
                        ? `${whenWords(latest.time, Date.now())} · ${latest.label} · ${reasonWords(latest.reason).toLowerCase()} · stored locally on this PC`
                        : "None yet. The first is made when your settings first change."}
                </span>
              </div>
              <Button
                label="Open folder"
                icon="folder"
                variant="ghost"
                size="sm"
                onClick={() =>
                  void bridge.appPages
                    .open("backups")
                    .catch((err: unknown) => toaster.show({ kind: "problem", title: "Could not open the folder", text: errorText(err) }))
                }
              />
              <a className={buttonClass({ size: "sm" })} href="#general/backups">
                <Icon name="history" size="sm" /> Restore
              </a>
            </div>
            <p className="small dim ap-note" data-testid="automatic-backups-note">
              Automatic backups hold your settings, not your animations, pictures, sounds or music, and never your sign-in details. They undo a change. They are
              on the same disk as ShowSteward, so they can't help if this computer is lost or replaced: scheduled backups can.
            </p>
          </div>
        </section>

        <ScheduledBackupsSection connection={connection} headingId={`${ids}-scheduled`} />
      </div>
      {confirmDialog}
    </div>
  );
}
