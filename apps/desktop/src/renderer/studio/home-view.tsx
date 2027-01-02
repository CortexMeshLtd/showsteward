/**
 * S-01 Studio Home: what the Studio opens on. The greeting, then the recap that is ready and the next stream, Needs
 * attention, Shortcuts, What's set up (one line that opens, decision 99) and the last stream: two columns that both start
 * at the top in a wide window (decision 98). Every word comes from the Core's own state (home-format.ts says where);
 * nothing is checked afresh here, and a figure the Core doesn't keep is left out.
 */
import { useEffect, useId, useState, type ReactElement } from "react";
import type { RecapEntry, Recap, RewardsPage } from "@showsteward/protocol";
import { Banner, Button, buttonClass, FoldRow, Icon, PageHeader, useToaster, type IconName } from "@showsteward/ui";
import type { ConnectionState, UpdateSnapshot } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import type { AlertsData } from "../alerts/alerts-view.js";
import { ANIMATIONS_ROUTE } from "../animations/animation-routes.js";
import type { CommandsData } from "../commands/commands-view.js";
import { errorText } from "../app-pages/app-pages-data.js";
import { useHealthFixRunner, type HealthFixRunner } from "../app-pages/health-fix-runner.js";
import { musicWarnings } from "../dashboard/music-format.js";
import { useMusicTopic } from "../music/topics.js";
import { useThemeData } from "../overlays/own-themes-data.js";
import { themeNameOf } from "../overlays/own-themes-format.js";
import { recapRoute } from "../recaps/recaps-format.js";
import { CHECK_ROUTE, SHOWS_ROUTE } from "../shows/shows-format.js";
import { inOrder, visibleWarnings } from "../status/stream-warnings.js";
import { useWarnings } from "../warnings/use-warnings.js";
import { ownWarningLooks } from "../warnings/warnings-format.js";
import {
  attentionItems,
  greeting,
  lastStreamLine,
  nextStreamCard,
  notSetUpFrom,
  recapCardLine,
  SET_UP_WORDS,
  seeAbove,
  setUpRows,
  setUpSummary,
  summaryLine,
  type AttentionItem,
  type SetUpRow,
} from "./home-format.js";

const NONE = new Set<never>();

export interface HomeViewProps {
  connection: ConnectionState | null;
  alerts: AlertsData;
  commands: CommandsData;
}

export function HomeView({ connection, alerts, commands }: HomeViewProps): ReactElement {
  const bridge = useBridge();
  const online = connection === "connected";
  const now = Date.now();

  const auth = useTopic("twitch.auth");
  const obs = useTopic("obs.state");
  const sources = useTopic("obs.sources");
  const layouts = useTopic("overlayLayouts.state");
  const health = useTopic("diagnostics.health");
  const donations = useTopic("donations.state");
  const looks = useTopic("widgetLooks.state");
  const alertLooks = useTopic("alertLooks.state");
  const readAloud = useTopic("readAloud.state");
  const sounds = useTopic("sounds.state");
  const chatFilters = useTopic("chatFilters.state");
  const discord = useTopic("discord.state");
  const hue = useTopic("hue.state");
  const homeAssistant = useTopic("homeAssistant.state");
  const remote = useTopic("remote.state");
  const schedule = useTopic("schedule.state");
  const shows = useTopic("shows.state");
  const recaps = useTopic("recaps.state");
  // Held by the page, not by the line whose Fix it is: a line goes once it is put right, and its question must not go with it.
  const fixer = useHealthFixRunner();
  const backups = useTopic("backups.state");
  const music = useMusicTopic("music.sources");
  const plex = useMusicTopic("plex.state");
  const routing = useMusicTopic("music.routing");
  const musicState = useMusicTopic("music.state");
  const warningsState = useWarnings(connection);
  const theme = useThemeData(connection);

  const [updates, setUpdates] = useState<UpdateSnapshot | null>(null);
  useEffect(() => {
    const stop = bridge.updates.onChange(setUpdates);
    void bridge.updates.snapshot().then(setUpdates, () => undefined);
    return stop;
  }, [bridge]);

  // Channel rewards: Twitch is asked when Home opens, and again when a reward changes.
  const [rewards, setRewards] = useState<RewardsPage | null>(null);
  useEffect(() => {
    if (!online) return;
    let live = true;
    const load = (): void =>
      void bridge.request("rewards.list", {}).then(
        (page) => live && setRewards(page),
        () => undefined,
      );
    load();
    const stop = bridge.subscribe("rewards.changed", ({ redemption }) => {
      if (!redemption) load();
    });
    return () => {
      live = false;
      stop();
    };
  }, [bridge, online]);

  const warnings = online
    ? inOrder([...visibleWarnings(obs, NONE, warningsState?.off), ...ownWarningLooks(warningsState), ...musicWarnings(routing, musicState)])
    : [];
  const items = online
    ? attentionItems({
        health,
        obs,
        auth,
        sources,
        layouts,
        warnings,
        music: music?.sources ?? null,
        plex,
        donations,
        looks,
        alertLooks,
        updates,
        backups,
        now,
      })
    : updates?.state.kind === "ready"
      ? attentionItems({ health: null, obs: null, auth: null, sources: null, warnings: [], music: null, plex: null, updates })
      : [];

  const alertsReady = alerts.state.kind === "ready" ? alerts.state.data : null;
  const rows = setUpRows({
    auth,
    obs,
    sources,
    layouts,
    health,
    sounds,
    alerts: alertsReady ? { list: alertsReady.list } : null,
    commands: commands.data(),
    rewards,
    music: music?.sources ?? null,
    donations,
    readAloud,
    chatFilters,
    discord,
    hue,
    homeAssistant,
    remote,
  });

  const setUp = setUpSummary(
    rows,
    auth === null || obs === null ? null : auth.available && auth.broadcaster.status === "signed-in" && obs.status === "connected",
  );
  // As it starts until the streamer opens or folds it.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const setUpOpen = chosen ?? setUp.startsOpen;
  const setUpId = useId();
  const setUpItem = (row: SetUpRow): ReactElement => <SetUpItem key={row.key} row={row} above={seeAbove(row, items)} />;

  const name = auth?.available && auth.broadcaster.status === "signed-in" ? (auth.broadcaster.account?.displayName ?? null) : null;
  const themeName = theme.settings ? themeNameOf(theme.settings.theme, theme.own ?? []) : null;
  const last = lastStreamLine(recaps?.recaps ?? [], now);

  return (
    <div className="ap-page hm">
      <PageHeader
        title={<>{greeting(name, new Date(now))}</>}
        headingId="home-title"
        lead={
          <span role="status">
            {summaryLine(items, online, online ? notSetUpFrom(health, obs, auth) : undefined).map((part) =>
              typeof part === "string" ? (
                part
              ) : (
                <a key={part.href} href={part.href}>
                  {part.label}
                </a>
              ),
            )}
          </span>
        }
        actions={<Button label="Open dashboard" icon="home" onClick={() => void bridge.windows.open("dashboard")} />}
      />
      <div className="stack-lg">
        <div className="hm-cols">
          <div className="hm-col">
            <div className="hm-top">
              {recaps?.ready && (
                <section className="col" aria-labelledby="home-recap">
                  <h2 className="sec-title" id="home-recap">
                    Last stream
                  </h2>
                  <RecapCard entry={recaps.ready} now={now} online={online} />
                </section>
              )}
              <section className="col" aria-labelledby="home-next">
                <h2 className="sec-title" id="home-next">
                  Next stream
                </h2>
                <NextStream schedule={schedule} shows={shows} now={now} />
              </section>
            </div>
            <section className="col" aria-labelledby="home-attention">
              <h2 className="sec-title" id="home-attention">
                Needs attention
              </h2>
              {items.length === 0 ? (
                <p className="small muted">{online ? "Nothing needs a look." : "Nothing can be checked until the background service answers."}</p>
              ) : (
                items.map((item) => <AttentionBanner key={item.key} item={item} fixer={fixer} />)
              )}
            </section>
          </div>
          <div className="hm-col">
            <section className="col" aria-labelledby="home-shortcuts">
              <h2 className="sec-title" id="home-shortcuts">
                Shortcuts
              </h2>
              <div className="grid hm-shortcuts">
                <Shortcut href="#alerts" icon="bell" title="Set up an alert" text="What it says, its sound and when it plays." />
                <Shortcut href="#commands/new" icon="command" title="Add a command" text="A chat reply, an animation or a sound." />
                <Shortcut
                  href="#overlay-layout"
                  icon="layers"
                  title="Change your overlay"
                  text={themeName ? `Theme: ${themeName}.` : "Themes, layouts and widgets."}
                />
                <Shortcut href={ANIMATIONS_ROUTE} icon="film" title="Make an animation" text="Or change a copy of one that comes with ShowSteward." />
              </div>
            </section>
            <section className="col" aria-labelledby="home-set-up">
              <h2 className="sec-title" id="home-set-up">
                What's set up
              </h2>
              <div className="panel">
                <FoldRow
                  className="item hover"
                  lead={<span className={`dot ${setUp.tone === "neutral" ? "" : setUp.tone}`.trim()} aria-hidden="true" />}
                  title={online ? setUp.line : "Waiting for ShowSteward's background service…"}
                  open={setUpOpen}
                  onOpen={setChosen}
                  controls={setUpId}
                />
                {/* Anything wrong shows folded too. */}
                {setUpOpen ? (
                  <ul className="list hm-set-up" id={setUpId}>
                    {setUp.rows.map(setUpItem)}
                  </ul>
                ) : (
                  setUp.wrong.length > 0 && <ul className="list hm-set-up">{setUp.wrong.map(setUpItem)}</ul>
                )}
              </div>
            </section>
          </div>
        </div>

        {fixer.dialog}
        {/* The recap card says the same, so the line waits until it has gone (UX-034). */}
        {last && !recaps?.ready && <p className="small dim">{last}</p>}
      </div>
    </div>
  );
}

function SetUpItem({ row, above }: { row: SetUpRow; above: boolean }): ReactElement {
  return (
    <li className="item" data-row={row.key}>
      <span className={`dot ${row.tone === "neutral" ? "" : row.tone}`.trim()} aria-hidden="true" />
      <Icon name={row.icon} />
      <div className="grow">
        <div className="t">{row.title}</div>
        <div className="s">
          {above ? (
            <button type="button" className="linklike hm-see-above" onClick={seeAttention}>
              See Needs attention
            </button>
          ) : (
            row.text
          )}
        </div>
      </div>
      <span className={`hm-word hm-${row.tone}`}>{row.word ?? SET_UP_WORDS[row.tone]}</span>
      <a className={buttonClass({ variant: "ghost", size: "sm" })} href={row.href} aria-label={`Open ${row.title}`}>
        Open
      </a>
    </li>
  );
}

function RecapCard({ entry, now, online }: { entry: RecapEntry; now: number; online: boolean }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  // Subs and raids are in the recap itself.
  const [recap, setRecap] = useState<Recap | null>(null);
  useEffect(() => {
    if (!online) return;
    let live = true;
    void bridge.request("recaps.read", { id: entry.id }).then(
      (result) => live && setRecap(result.recap),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge, online, entry.id, entry.endedAt]);

  const dismiss = async (): Promise<void> => {
    try {
      await bridge.request("recaps.seen", { id: entry.id });
      toaster.show({ kind: "done", title: "Kept in Recaps" });
    } catch (err) {
      toaster.show({ kind: "problem", title: "The recap card did not go", text: errorText(err) });
    }
  };

  return (
    <div className="card hm-card" data-card="recap">
      <div className="row">
        <Icon name="history" size="lg" />
        <div className="grow">
          <b>Your recap is ready</b>
          <div className="small muted">{recapCardLine(entry, recap, now)}</div>
        </div>
      </div>
      <div className="row hm-actions">
        <a className={buttonClass({ variant: "primary", size: "sm" })} href={recapRoute(entry.id)}>
          Open it
        </a>
        <Button label="Dismiss" variant="ghost" size="sm" disabled={!online} onClick={() => void dismiss()} />
      </div>
    </div>
  );
}

function NextStream({
  schedule,
  shows,
  now,
}: {
  schedule: Parameters<typeof nextStreamCard>[0];
  shows: Parameters<typeof nextStreamCard>[1];
  now: number;
}): ReactElement {
  const card = nextStreamCard(schedule, shows, now);
  return (
    <div className="card hm-card" data-card="next-stream">
      <div className="row">
        <Icon name="calendar" size="lg" />
        <div className="grow">
          <b>{card.title}</b>
          {card.line && <div className="small muted">{card.line}</div>}
        </div>
      </div>
      {card.show && (
        <div className="small hm-show">
          <Icon name="flag" size="sm" /> {card.show.line}
        </div>
      )}
      <div className="row hm-actions">
        {card.empty ? (
          <a className={buttonClass({ variant: "default", size: "sm" })} href={card.empty.href}>
            {card.empty.label}
          </a>
        ) : (
          <>
            <a className={buttonClass({ variant: "default", size: "sm" })} href={card.show?.href ?? SHOWS_ROUTE}>
              Running order
            </a>
            <a className={buttonClass({ variant: "ghost", size: "sm" })} href={CHECK_ROUTE}>
              Pre-show check
            </a>
          </>
        )}
      </div>
    </div>
  );
}

function AttentionBanner({ item, fixer }: { item: AttentionItem; fixer: HealthFixRunner }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const { action } = item;
  let button: ReactElement;
  switch (action.kind) {
    case "page":
      button = (
        <a className={buttonClass({ variant: "default", size: "sm" })} href={action.href}>
          {action.label}
        </a>
      );
      break;
    case "fix":
      button = <Button label={action.label} size="sm" busy={fixer.fixing === action.check} onClick={() => void fixer.run(action.check, action.fix)} />;
      break;
    case "dashboard":
      button = <Button label={action.label} size="sm" onClick={() => void bridge.windows.open("dashboard")} />;
      break;
    case "whats-new":
      button = (
        <Button
          label={action.label}
          variant="ghost"
          size="sm"
          onClick={() => void bridge.appPages.openLink("whatsNew").catch(() => toaster.show({ kind: "problem", title: "Could not open the page" }))}
        />
      );
      break;
  }
  return <Banner tone={item.tone} icon={item.icon} title={item.title} text={item.text} asWritten actions={button} />;
}

function Shortcut({ href, icon, title, text }: { href: string; icon: IconName; title: string; text: string }): ReactElement {
  return (
    <a className="card pick hm-shortcut" href={href}>
      <Icon name={icon} size="lg" />
      <h3>{title}</h3>
      <p className="small muted">{text}</p>
    </a>
  );
}

/** "See Needs attention": to the list where the problem is said, with the focus on its first button. */
function seeAttention(): void {
  const heading = document.getElementById("home-attention");
  heading?.scrollIntoView({ block: "start" });
  heading?.parentElement?.querySelector<HTMLElement>(".banner button, .banner a")?.focus();
}
