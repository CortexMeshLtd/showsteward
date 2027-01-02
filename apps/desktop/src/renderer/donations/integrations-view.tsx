/**
 * S-06 Integrations (Studio, Connections): the donation and charity services, connected and not, the
 * streamer's currency, and what is planned. #integrations/<service> is that service's own page
 * (S-07 charity-pages.tsx and streamlabs-page.tsx, S-08 kofi-page.tsx, S-08-throne throne-page.tsx, S-08-bmac bmac-page.tsx, S-08-patreon and S-08-fourthwall supporter-page.tsx). Discord's card is here too, and #integrations/discord its page
 * (S-47, discord/discord-page.tsx). Philips Hue lights and Home Assistant have theirs too, #integrations/hue and
 * #integrations/home-assistant (decision record 63, S-53 and S-54, lights/).
 *
 * All of it follows the `donations.state` and `discord.state` topics. Nothing in them is secret: a pasted
 * link is asked for by the page that shows it, and Discord's address never leaves the Core.
 */
import { useId, type ReactElement } from "react";
import {
  HA_ACTION,
  HUE_ACTION,
  type DiscordState,
  type DonationProviderId,
  type DonationService,
  type DonationsState,
  type HaState,
  type HueState,
} from "@showsteward/protocol";
import { Button, buttonClass, Chip, Icon, PageColumns, PageHeader, SettingRow, useBusy, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { useNow } from "../connections/use-now.js";
import { useTopic } from "../bridge.js";
import { cardLine as discordLine, discordChip, DISCORD_ROUTE, isDiscordRoute } from "../discord/discord-format.js";
import { DiscordPage } from "../discord/discord-page.js";
import { HaPage } from "../lights/ha-page.js";
import { HuePage } from "../lights/hue-page.js";
import { HA_ROUTE, haCardLine, haChip, HUE_ROUTE, hueCardLine, hueChip, isHaRoute, isHueRoute } from "../lights/lights-format.js";
import { useLightsUses } from "../lights/use-lights.js";
import { NotYet } from "../music/setup/setup-ui.js";
import { BmacPage } from "./bmac-page.js";
import { DonorDrivePage, TiltifyPage, TwitchCharityPage } from "./charity-pages.js";
import {
  cardAbout,
  cardLine,
  comingSoonWords,
  isComingSoon,
  isConnected,
  isSupporterService,
  PLANNED_SERVICES,
  SERVICE_LOOK,
  serviceOf,
  serviceRoute,
  supporterPage,
  TEST_KINDS,
  tiltifyPage,
  waitsForRelay,
} from "./donations-format.js";
import { KofiPage } from "./kofi-page.js";
import { StreamElementsPage } from "./streamelements-page.js";
import { streamlabsPage, StreamlabsPage } from "./streamlabs-page.js";
import { SupporterPage } from "./supporter-page.js";
import { ThronePage } from "./throne-page.js";
import { ComingSoonPage, CurrencySelect, RelayWaits, ServiceArt, SoonPill, StatusPill } from "./service-parts.js";
import { serviceIn, useDonationActions, useDonations, useHeadingFocus, type DonationActions, type DonationsLive } from "./use-donations.js";

export function IntegrationsScreen({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  // S-47: Discord has a page of its own, with its own state.
  if (isDiscordRoute(hash)) return <DiscordPage connection={connection} />;
  // Decision record 63: S-53 and S-54.
  if (isHueRoute(hash)) return <HuePage connection={connection} />;
  if (isHaRoute(hash)) return <HaPage connection={connection} />;
  return <DonationServices hash={hash} connection={connection} />;
}

function DonationServices({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  const live = useDonations(connection);
  const actions = useDonationActions(live);
  const provider = serviceOf(hash);
  const state = live.value;
  const name = provider ? SERVICE_LOOK[provider].name : "Integrations";
  return (
    <section className={provider ? "don-page don-service" : "don-page"} data-stale={live.connected ? undefined : "true"} aria-label={name}>
      {state === null ? (
        <>
          <PageHeader title={name} crumbs={provider ? studioCrumbs("integrations", { label: name }) : undefined} />
          <NotYet what="Your donation services" live={live} />
        </>
      ) : provider ? (
        <ServicePage key={provider} provider={provider} state={state} actions={actions} offline={!live.connected} />
      ) : (
        <Integrations live={live} state={state} actions={actions} />
      )}
    </section>
  );
}

/** What a service's page shows, so that the keyboard follows when it changes. */
function pageName(service: DonationService): string {
  if (service.provider === "tiltify") return tiltifyPage(service, false);
  if (service.provider === "streamlabs") return streamlabsPage(service);
  if (isSupporterService(service)) return supporterPage(service);
  return service.status === "off" || service.status === "connecting" ? service.status : "connected";
}

function ServicePage({
  provider,
  state,
  actions,
  offline,
}: {
  provider: DonationProviderId;
  state: DonationsState;
  actions: DonationActions;
  offline: boolean;
}): ReactElement {
  const soon = isComingSoon(state, provider) && serviceIn(state, provider).status === "off";
  const heading = useHeadingFocus(soon ? "soon" : pageName(serviceIn(state, provider)));
  const shared = { state, actions, offline, heading };
  // Decision 65: greyed until it is finished. Nothing on it can be started.
  if (soon) return <ComingSoonPage service={serviceIn(state, provider)} actions={actions} offline={offline} heading={heading} />;
  switch (provider) {
    case "kofi":
      return <KofiPage service={serviceIn(state, provider)} {...shared} />;
    case "throne":
      return <ThronePage service={serviceIn(state, provider)} {...shared} />;
    case "bmac":
      return <BmacPage service={serviceIn(state, provider)} {...shared} />;
    case "tiltify":
      return <TiltifyPage service={serviceIn(state, provider)} {...shared} />;
    case "donordrive":
      return <DonorDrivePage service={serviceIn(state, provider)} {...shared} />;
    case "twitch-charity":
      return <TwitchCharityPage service={serviceIn(state, provider)} {...shared} />;
    case "streamelements":
      return <StreamElementsPage service={serviceIn(state, provider)} {...shared} />;
    case "streamlabs":
      return <StreamlabsPage service={serviceIn(state, provider)} {...shared} />;
    case "patreon":
    case "fourthwall":
      return <SupporterPage service={serviceIn(state, provider)} {...shared} />;
  }
}

// ---------------------------------------------------------------- S-06

function Integrations({ live, state, actions }: { live: DonationsLive; state: DonationsState; actions: DonationActions }): ReactElement {
  const id = useId();
  const offline = !live.connected;
  const connected = state.services.filter(isConnected);
  // Decision 65: a service that is "Coming soon" goes last, greyed.
  const soon = (s: DonationService): boolean => isComingSoon(state, s.provider) && s.status === "off";
  const available = state.services.filter((s) => !isConnected(s)).sort((a, b) => Number(soon(a)) - Number(soon(b)));
  const discord = useTopic("discord.state");
  const hue = useTopic("hue.state");
  const ha = useTopic("homeAssistant.state");
  const lightsOn = !!hue?.bridge || !!ha?.auth;
  return (
    <>
      <PageHeader
        title="Integrations"
        lead="Donation, charity and Discord services, and the lights in your home. Donations play your alerts, and rules and commands can use any of them."
      />
      <PageColumns>
        {(connected.length > 0 || discord?.hook || lightsOn) && (
          <section className="sec" aria-labelledby={`${id}-on`}>
            <h2 id={`${id}-on`}>Connected</h2>
            <div className="grid don-cards">
              {connected.map((service) => (
                <ConnectedCard key={service.provider} service={service} actions={actions} offline={offline} />
              ))}
              {discord?.hook && <DiscordCard state={discord} />}
              {lightsOn && <LightsCards hue={hue?.bridge ? hue : null} ha={ha?.auth ? ha : null} offline={offline} />}
            </div>
          </section>
        )}
        {(available.length > 0 || (discord && !discord.hook) || (hue && !hue.bridge) || (ha && !ha.auth)) && (
          <section className="sec" aria-labelledby={`${id}-more`}>
            <h2 id={`${id}-more`}>Available</h2>
            <div className="panel">
              <div className="list" role="list">
                {available.map((service) => (
                  <AvailableRow key={service.provider} service={service} actions={actions} offline={offline} soon={soon(service)} />
                ))}
                {discord && !discord.hook && <DiscordRow />}
                {hue && !hue.bridge && (
                  <AppRow
                    name="Philips Hue lights"
                    icon="bulb"
                    art="a5"
                    href={HUE_ROUTE}
                    text={spell("Colours, scenes and flashes from your rules and commands. Talks to your Hue Bridge on your home network.")}
                  />
                )}
                {ha && !ha.auth && (
                  <AppRow
                    name="Home Assistant"
                    icon="home"
                    art="a2"
                    href={HA_ROUTE}
                    text="Lights, scenes, scripts and anything else your Home Assistant can do, from your rules and commands."
                  />
                )}
              </div>
            </div>
          </section>
        )}
        <section className="sec" aria-labelledby={`${id}-money`}>
          <h2 id={`${id}-money`}>Your currency</h2>
          <div className="card setting-list">
            <SettingRow
              title="Amounts you type are in"
              text="Used for the smallest donation, for tests and for an alert's sizes by amount. DonorDrive doesn't say which currency it sends, so its amounts are shown in this one too."
              control={(names) => (
                <CurrencySelect
                  className="select don-currency"
                  aria-label="Your currency"
                  aria-describedby={names["aria-describedby"]}
                  currency={live.value?.currency}
                  actions={actions}
                  offline={offline}
                />
              )}
            />
          </div>
        </section>
        {/* Decision record 65: shown only while something is planned. */}
        {PLANNED_SERVICES.length > 0 && (
          <section className="sec" aria-labelledby={`${id}-later`}>
            <h2 id={`${id}-later`}>Later</h2>
            <div className="panel">
              <div className="list" role="list">
                {PLANNED_SERVICES.map((planned) => (
                  <div className="item" role="listitem" key={planned.name}>
                    <div className="mus-art don-planned" aria-hidden="true">
                      <Icon name={planned.icon} size="sm" />
                    </div>
                    <div className="grow">
                      <div className="t dim">{planned.name}</div>
                      <div className="s">{planned.text}</div>
                    </div>
                    <Chip>Planned</Chip>
                  </div>
                ))}
              </div>
            </div>
            <p className="small dim don-promise">"Planned" means we intend to add it. There is no date and no promise.</p>
          </section>
        )}
      </PageColumns>
    </>
  );
}

function ConnectedCard({ service, actions, offline }: { service: DonationService; actions: DonationActions; offline: boolean }): ReactElement {
  const now = useNow(30_000);
  const [busy, run] = useBusy();
  const { provider } = service;
  const { name } = SERVICE_LOOK[provider];
  return (
    <div className="card col don-card" role="group" aria-label={name} data-status={service.status}>
      <div className="row">
        <ServiceArt provider={provider} size={40} />
        <div className="grow">
          <b>{name}</b>
          <div className="small muted don-words">{cardAbout(service)}</div>
        </div>
        <StatusPill service={service} />
      </div>
      <div className="small muted don-words don-card-line">{cardLine(service, now)}</div>
      <div className="row">
        <a className={buttonClass({ size: "sm" })} href={serviceRoute(provider)} aria-label={`Manage ${name}`}>
          Manage
        </a>
        <Button
          label="Test"
          variant="ghost"
          size="sm"
          aria-label={`Test ${name}`}
          busy={busy}
          disabled={offline}
          onClick={() => {
            const kind = TEST_KINDS[provider][0] ?? { value: "donation" as const, label: "Donation" };
            void run(() => actions.test(provider, kind, 5, `Test ${name} ${provider === "throne" ? "gift" : kind.label.toLowerCase()} played`));
          }}
        />
      </div>
    </div>
  );
}

function AvailableRow({
  service,
  actions,
  offline,
  soon,
}: {
  service: DonationService;
  actions: DonationActions;
  offline: boolean;
  /** Decision 65: greyed with "Coming soon", and its Connect does nothing. This beats the relay's words. */
  soon: boolean;
}): ReactElement {
  const { provider } = service;
  const { name, offer } = SERVICE_LOOK[provider];
  if (soon)
    return (
      <div className="item don-soon" role="listitem" data-soon="true">
        <ServiceArt provider={provider} size={32} />
        <div className="grow">
          <div className="t">{name}</div>
          <div className="s">{offer}</div>
        </div>
        <SoonPill />
        <Button label="Connect" size="sm" disabled aria-label={`Connect ${name}`} title={comingSoonWords(name)} />
      </div>
    );
  // Half set up: what is left to do is on its page.
  const begun = service.status !== "off";
  /** Twitch allows it already, so there is nothing to ask: it is simply switched on. */
  const ready = service.provider === "twitch-charity" && service.allowed;
  // The relay isn't online: its page says what it will do, and nothing there can be started yet.
  const waits = waitsForRelay(service);
  return (
    <div className="item" role="listitem">
      <ServiceArt provider={provider} size={32} />
      <div className="grow">
        <div className="t">{name}</div>
        <div className="s">{offer}</div>
        {waits && <RelayWaits id={`don-waits-${provider}`} />}
      </div>
      {begun && <StatusPill service={service} />}
      <a
        className={buttonClass(waits ? { size: "sm", variant: "ghost" } : { size: "sm" })}
        href={serviceRoute(provider)}
        aria-label={waits ? `Read about ${name}` : `${begun ? "Carry on with" : "Connect"} ${name}`}
        aria-describedby={waits ? `don-waits-${provider}` : undefined}
        onClick={() => {
          if (ready && !offline) void actions.retry(provider);
        }}
      >
        {waits ? "Read about it" : begun ? "Carry on" : "Connect"}
      </a>
    </div>
  );
}

/** S-47's card for Discord once it is connected: the donation services' card, with its chip, its channel and Manage (UX-147). */
function DiscordCard({ state }: { state: DiscordState }): ReactElement {
  const chip = discordChip(state);
  return (
    <div className="card col don-card dsc-int-card" role="group" aria-label="Discord" data-status={state.needs ? "needs-you" : "on"}>
      <div className="row">
        <div className="mus-art don-planned dsc-int-art" aria-hidden="true">
          <Icon name="chat" />
        </div>
        <div className="grow">
          <b>Discord</b>
          <div className="small muted don-words">Posts to your server when you go live, and more</div>
        </div>
        {chip && (
          <Chip tone={chip.tone} icon={chip.icon}>
            {chip.text}
          </Chip>
        )}
      </div>
      <div className={state.needs ? "small dsc-needs don-card-line" : "small muted don-words don-card-line"}>{discordLine(state)}</div>
      <div className="row">
        <a className={buttonClass({ size: "sm" })} href={DISCORD_ROUTE} aria-label="Manage Discord">
          Manage
        </a>
      </div>
    </div>
  );
}

function DiscordRow(): ReactElement {
  return (
    <div className="item" role="listitem">
      <div className="mus-art don-planned" aria-hidden="true">
        <Icon name="chat" size="sm" />
      </div>
      <div className="grow">
        <div className="t">Discord</div>
        <div className="s">Tells your server when you go live, and more. You paste in a channel's webhook address: there is no bot to invite.</div>
      </div>
      <a className={buttonClass({ size: "sm" })} href={DISCORD_ROUTE} aria-label="Connect Discord">
        Connect
      </a>
    </div>
  );
}

/** Decision record 63: the cards of Philips Hue lights and Home Assistant once connected, with who uses them. */
function LightsCards({ hue, ha, offline }: { hue: HueState | null; ha: HaState | null; offline: boolean }): ReactElement {
  const hueUses = useLightsUses(HUE_ACTION, !!hue && !offline);
  const haUses = useLightsUses(HA_ACTION, !!ha && !offline);
  return (
    <>
      {hue && (
        <AppCard
          name="Philips Hue lights"
          about="Lights at home, from rules and commands"
          icon="bulb"
          art="a5"
          href={HUE_ROUTE}
          chip={hueChip(hue)}
          line={hueCardLine(hue, hueUses)}
        />
      )}
      {ha && (
        <AppCard
          name="Home Assistant"
          about="Lights, scenes, scripts and actions"
          icon="home"
          art="a2"
          href={HA_ROUTE}
          chip={haChip(ha)}
          line={haCardLine(ha, haUses)}
        />
      )}
    </>
  );
}

function AppCard({
  name,
  about,
  icon,
  art,
  href,
  chip,
  line,
}: {
  name: string;
  about: string;
  icon: "bulb" | "home";
  art: "a2" | "a5";
  href: string;
  chip: { tone: "good" | "warn" | "neutral"; icon?: "check"; text: string } | null;
  line: string;
}): ReactElement {
  return (
    <div className="card col don-card lt-int-card" role="group" aria-label={name} data-status={chip?.tone === "warn" ? "needs-you" : "on"}>
      <div className="row">
        <div className={`mus-art ${art} lt-int-art`} aria-hidden="true">
          <Icon name={icon} />
        </div>
        <div className="grow">
          <b>{name}</b>
          <div className="small muted don-words">{about}</div>
        </div>
        {chip && (
          <Chip tone={chip.tone} icon={chip.icon}>
            {chip.text}
          </Chip>
        )}
      </div>
      <div className={chip?.tone === "warn" ? "small dsc-needs don-card-line" : "small muted don-words don-card-line"}>{line}</div>
      <div className="row">
        <a className={buttonClass({ size: "sm" })} href={href} aria-label={`Manage ${name}`}>
          Manage
        </a>
      </div>
    </div>
  );
}

function AppRow({ name, text, icon, art, href }: { name: string; text: string; icon: "bulb" | "home"; art: "a2" | "a5"; href: string }): ReactElement {
  return (
    <div className="item" role="listitem">
      <div className={`mus-art ${art}`} aria-hidden="true">
        <Icon name={icon} size="sm" />
      </div>
      <div className="grow">
        <div className="t">{name}</div>
        <div className="s">{text}</div>
      </div>
      <a className={buttonClass({ size: "sm" })} href={href} aria-label={`Connect ${name}`}>
        Connect
      </a>
    </div>
  );
}
