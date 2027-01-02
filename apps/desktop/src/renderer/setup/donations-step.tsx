/**
 * Donations (mock-ups W-15): the services in one card, one open at a time. What is done in each is the
 * Studio's own (donations/link-parts.tsx, bmac-page.tsx, charity-pages.tsx, streamelements-page.tsx, streamlabs-page.tsx and
 * supporter-page.tsx), drawn here as a row and what opens under it. Amounts, alerts and recent donations stay in
 * the Studio. Patreon and Fourthwall (decision record 65) sign in straight from their row, and say they wait for
 * ShowSteward's relay while it isn't online.
 *
 * A service that is "Coming soon" (decision record 65, SERVICE_READY) is drawn last, greyed, and its Connect
 * does nothing.
 */
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { DonationProviderId, DonationsState, SupporterProviderId } from "@showsteward/protocol";
import { Button, Icon, Switch, useBusy } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { MAKE_A_WEBHOOK, SEND_A_TEST } from "../donations/bmac-page.js";
import { PasteAddress, PickCampaign, SignInProblem, SignInWaiting, useCharityAllow, useSignedInAt } from "../donations/charity-pages.js";
import {
  BMAC_INTEGRATIONS_PAGE,
  cardAbout,
  comingSoonWords,
  isComingSoon,
  isConnected,
  KOFI_API_PAGE,
  SERVICE_LOOK,
  supporterPage,
  THRONE_INTEGRATIONS_PAGE,
  tiltifyPage,
  waitsForRelay,
  type PastedId,
  type PastedService,
  type ServiceOf,
} from "../donations/donations-format.js";
import { LinkBox, NeedsYou, NoLink, RelayAway, useServiceLink } from "../donations/link-parts.js";
import { NeedsBanner, OutsideLink, RelayWaits, ServiceArt, SoonPill, StatusPill, TroubleBanner, useDisconnect } from "../donations/service-parts.js";
import { PasteJwt } from "../donations/streamelements-page.js";
import { StreamlabsSignIn } from "../donations/streamlabs-page.js";
import { Waiting } from "../donations/supporter-page.js";
import { serviceIn, useDonationActions, useDonations, type DonationActions } from "../donations/use-donations.js";
import { NotYet } from "../music/setup/setup-ui.js";
import { campaignSoFar } from "./media-format.js";
import { SetupFrame } from "./setup-frame.js";
import type { SetupStepProps } from "./setup-step.js";

export function DonationsStep({ connection, back, done, skip }: SetupStepProps): ReactElement {
  const live = useDonations(connection);
  const state = live.value;
  const actions = useDonationActions(live);
  const [busy, run] = useBusy();
  return (
    <SetupFrame
      step="donations"
      heading="Donations"
      lead="Connect a service and what it sends plays your alerts and shows on your dashboard. Connect as many as you use, or none."
      onBack={back}
      onSkip={() => void skip()}
      primary={
        <Button
          label="Continue"
          variant="primary"
          disabled={!live.connected || !state}
          busy={busy}
          // With nothing connected there is nothing that was done.
          onClick={() => void run(() => (state?.services.some(isConnected) ? done() : skip()))}
        />
      }
    >
      {state ? <Services state={state} actions={actions} offline={!live.connected} /> : <NotYet what="Your donation services" live={live} />}
      <p className="small dim">Alerts, amounts and recent donations are in Studio → Connections → Integrations.</p>
    </SetupFrame>
  );
}

interface ServiceProps<P extends DonationProviderId> {
  service: ServiceOf<P>;
  actions: DonationActions;
  offline: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
}

function Services({ state, actions, offline }: { state: DonationsState; actions: DonationActions; offline: boolean }): ReactElement {
  const [open, setOpen] = useState<DonationProviderId | null>(null);
  const shared = (provider: DonationProviderId) => ({
    actions,
    offline,
    open: open === provider,
    setOpen: (on: boolean) => setOpen((now) => (on ? provider : now === provider ? null : now)),
  });
  // Decision 65: greyed until it is finished, after the ones that can be connected.
  const soon = (provider: DonationProviderId): boolean => isComingSoon(state, provider) && serviceIn(state, provider).status === "off";
  const rows: [DonationProviderId, ReactElement][] = [
    ["kofi", <Pasted key="kofi" service={serviceIn(state, "kofi")} {...shared("kofi")} />],
    ["tiltify", <Tiltify key="tiltify" service={serviceIn(state, "tiltify")} {...shared("tiltify")} />],
    ["donordrive", <DonorDrive key="donordrive" service={serviceIn(state, "donordrive")} currency={state.currency} {...shared("donordrive")} />],
    ["twitch-charity", <TwitchCharity key="twitch-charity" service={serviceIn(state, "twitch-charity")} {...shared("twitch-charity")} />],
    ["streamelements", <StreamElements key="streamelements" service={serviceIn(state, "streamelements")} {...shared("streamelements")} />],
    ["streamlabs", <Streamlabs key="streamlabs" service={serviceIn(state, "streamlabs")} {...shared("streamlabs")} />],
    ["patreon", <Supporter key="patreon" service={serviceIn(state, "patreon")} actions={actions} offline={offline} />],
    ["fourthwall", <Supporter key="fourthwall" service={serviceIn(state, "fourthwall")} actions={actions} offline={offline} />],
    ["throne", <Pasted key="throne" service={serviceIn(state, "throne")} {...shared("throne")} />],
    ["bmac", <Pasted key="bmac" service={serviceIn(state, "bmac")} {...shared("bmac")} />],
  ];
  return (
    <div className="card setup-dons">
      {rows.filter(([provider]) => !soon(provider)).map(([, row]) => row)}
      {rows
        .filter(([provider]) => soon(provider))
        .map(([provider]) => (
          <SoonRow key={provider} provider={provider} />
        ))}
    </div>
  );
}

/** One service: its line, what is wrong with it, and what opens under it. */
function Row({
  provider,
  about,
  end,
  notes,
  soon = false,
  children,
}: {
  provider: DonationProviderId;
  /** "Coming soon": greyed (decision 65). */
  soon?: boolean;
  about: string;
  /** Its chip, button or switch. */
  end: ReactNode;
  notes?: ReactNode;
  /** The open part; nothing while it is closed. */
  children?: ReactNode;
}): ReactElement {
  const { name } = SERVICE_LOOK[provider];
  const row = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const open = !!children;
  const was = useRef(open);
  // The button that was pressed goes when the row opens or closes: the keyboard is put where it went on, not left nowhere.
  useEffect(() => {
    if (was.current === open) return;
    was.current = open;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    (open ? panel.current : (row.current?.querySelector<HTMLElement>("button, input") ?? row.current))?.focus({ preventScroll: !open });
  }, [open]);
  return (
    <div className={soon ? "setup-don don-soon" : "setup-don"} role="group" aria-label={name} data-provider={provider} data-soon={soon || undefined}>
      <div className="setup-don-row" ref={row} tabIndex={-1}>
        <ServiceArt provider={provider} size={36} />
        <div className="grow">
          <b>{name}</b>
          <div className="muted small don-words">{about}</div>
        </div>
        {end}
      </div>
      {notes}
      {children && (
        <div className="setup-don-open" ref={panel} tabIndex={-1} role="group" aria-label={`Connect ${name}`}>
          {children}
        </div>
      )}
    </div>
  );
}

/** A service that is "Coming soon" (decision 65): what it will do, the pill, and a Connect that does nothing. */
function SoonRow({ provider }: { provider: DonationProviderId }): ReactElement {
  const { name, offer } = SERVICE_LOOK[provider];
  return (
    <Row
      provider={provider}
      about={offer}
      soon
      end={
        <>
          <SoonPill />
          <Button label="Connect" aria-label={`Connect ${name}`} title={comingSoonWords(name)} disabled />
        </>
      }
    />
  );
}

/** "Connect", or its chip and "Carry on" when it was begun before. Ko-fi and Tiltify can't start while the relay isn't online. */
function Begin({ service, offline, onPress }: { service: ServiceOf<DonationProviderId>; offline: boolean; onPress: () => void }): ReactElement {
  const { name } = SERVICE_LOOK[service.provider];
  const begun = service.status !== "off";
  const waits = waitsForRelay(service);
  return (
    <>
      {begun && <StatusPill service={service} />}
      <Button
        label={begun ? "Carry on" : "Connect"}
        aria-label={begun ? `Carry on with ${name}` : `Connect ${name}`}
        aria-describedby={waits ? `setup-waits-${service.provider}` : undefined}
        size={begun ? "sm" : "md"}
        disabled={offline || waits}
        onClick={onPress}
      />
    </>
  );
}

/** Under the rows of the services that go through the relay, while it isn't online. */
const Waits = ({ service }: { service: ServiceOf<DonationProviderId> }): ReactElement | null =>
  waitsForRelay(service) ? (
    <div className="setup-don-waits">
      <RelayWaits id={`setup-waits-${service.provider}`} />
    </div>
  ) : null;

const Pill = ({ service }: { service: ServiceOf<DonationProviderId> }): ReactElement => (
  <span role="status">
    <StatusPill service={service} />
  </span>
);

const CancelRow = ({ name, onPress }: { name: string; onPress: () => void }): ReactElement => (
  <Button label="Cancel" variant="ghost" aria-label={`Cancel ${name}`} onClick={onPress} />
);

// ---------------------------------------------------------------- Ko-fi, Throne and Buy Me a Coffee

/** What differs between them: where the link goes, and how the first message comes. */
const PASTE_STEPS: Readonly<
  Record<PastedId, { once: string; yours: string; put: string; where: ReactNode; page: string; last: string; lastText: ReactNode; relay: string }>
> = {
  kofi: {
    once: "You give Ko-fi one link, once.",
    yours: "This link is yours alone. Treat it like a password.",
    put: "Paste it into Ko-fi",
    where: (
      <>
        On Ko-fi, open <b>More</b>, then <b>API</b>, and paste the link into the box called <b>Webhook URL</b>. Press <b>Update</b>.
      </>
    ),
    page: KOFI_API_PAGE,
    last: "Send a test from Ko-fi",
    lastText: "The same Ko-fi page has a test button. Press it: your Donation alert plays, and Ko-fi is connected.",
    relay:
      "Ko-fi can only send donations to an address on the internet, so the link points at a small relay run by ShowSteward. It throws away email and postal addresses, locks the rest so only this app can read it, and holds a donation for 72 hours at most.",
  },
  throne: {
    once: "You give Throne one link, once.",
    yours: "This link is yours alone. Only gifts that Throne itself signed get through it.",
    put: "Paste it into Throne",
    where: (
      <>
        On Throne, open <b>Integrations</b> and paste the link into its <b>Webhook</b> setting.
      </>
    ),
    page: THRONE_INTEGRATIONS_PAGE,
    last: "That's it",
    lastText: "This page says Connected when your first gift arrives. You can carry on with the setup.",
    relay:
      "Throne can only send gifts to an address on the internet, so the link points at a small relay run by ShowSteward. It checks that Throne sent them, locks them so only this app can read them, and holds a gift for 72 hours at most.",
  },
  bmac: {
    once: "You give Buy Me a Coffee one link, once.",
    yours: "This link is yours alone. Treat it like a password: anyone who has it could send pretend donations to your alerts.",
    put: "Make a webhook on Buy Me a Coffee",
    where: MAKE_A_WEBHOOK,
    page: BMAC_INTEGRATIONS_PAGE,
    last: "Send a test from Buy Me a Coffee",
    lastText: SEND_A_TEST,
    relay:
      "Buy Me a Coffee can only send to an address on the internet, so the link points at a small relay run by ShowSteward. It throws away email and postal addresses, locks the rest so only this app can read it, and holds a payment for 72 hours at most.",
  },
};

function Pasted({ service, actions, offline, open, setOpen }: Omit<ServiceProps<PastedId>, "service"> & { service: PastedService }): ReactElement {
  const bridge = useBridge();
  const { provider } = service;
  const { name, offer } = SERVICE_LOOK[provider];
  const connected = isConnected(service);
  const opened = open && !connected;
  // Switched off somewhere else while it was open: the link that shows is dead.
  const { status } = service;
  const before = useRef(status);
  useEffect(() => {
    if (before.current === "connecting" && status === "off") setOpen(false);
    before.current = status;
  }, [status, setOpen]);
  return (
    <Row
      provider={provider}
      about={connected ? cardAbout(service) : opened ? PASTE_STEPS[provider].once : offer}
      end={
        connected || (opened && status === "connecting") ? (
          <Pill service={service} />
        ) : opened ? (
          <CancelRow name={name} onPress={() => setOpen(false)} />
        ) : (
          <Begin service={service} offline={offline} onPress={() => setOpen(true)} />
        )
      }
      notes={
        status === "off" ? (
          <Waits service={service} />
        ) : (
          <>
            <RelayAway service={service} actions={actions} offline={offline} />
            {status === "needs-you" && (
              <NeedsYou service={service} actions={actions} offline={offline} openGeneral={() => void bridge.windows.open("studio", "#general")} />
            )}
          </>
        )
      }
    >
      {opened && <PasteSteps provider={provider} actions={actions} offline={offline} made={status === "connecting"} onStop={() => setOpen(false)} />}
    </Row>
  );
}

function PasteSteps({
  provider,
  actions,
  offline,
  made,
  onStop,
}: {
  provider: PastedId;
  actions: DonationActions;
  offline: boolean;
  made: boolean;
  onStop: () => void;
}): ReactElement {
  const { name } = SERVICE_LOOK[provider];
  const words = PASTE_STEPS[provider];
  const shown = useServiceLink(provider, offline);
  const [stop, dialog, busy] = useDisconnect(provider, actions);
  if (shown.problem !== null && !made) return <NoLink problem={shown.problem} onAgain={shown.again} />;
  return (
    <>
      <ol className="setup-numbered">
        <li>
          <div className="grow col">
            <b>Copy your ShowSteward link</b>
            <LinkBox provider={provider} shown={shown} actions={actions} />
            <span className="small muted">{words.yours}</span>
          </div>
        </li>
        <li>
          <div className="grow col">
            <b>{words.put}</b>
            <div className="row wrap">
              <span className="small muted grow setup-don-words">{words.where}</span>
              <OutsideLink href={words.page} label={`Open ${name}'s ${provider === "kofi" ? "API" : "integrations"} page`} ghost={false} />
            </div>
          </div>
        </li>
        <li>
          <div className="grow col">
            <b>{words.last}</b>
            <div className="row muted small" role="status">
              <span className="spin" />
              <span className="grow">{words.lastText}</span>
            </div>
          </div>
        </li>
      </ol>
      <div className="row wrap">
        <p className="small dim grow setup-don-words">
          <Icon name="shield" size="sm" /> {words.relay}
        </p>
        <Button
          label="Stop setting up"
          variant="ghost"
          size="sm"
          busy={busy}
          disabled={offline || !made}
          onClick={() =>
            void stop().then((stopped) => {
              if (stopped) onStop();
            })
          }
        />
      </div>
      {dialog}
    </>
  );
}

// ---------------------------------------------------------------- Tiltify

function Tiltify({ service, actions, offline, open, setOpen }: ServiceProps<"tiltify">): ReactElement {
  const [signingIn, run] = useBusy();
  const signedInAt = useSignedInAt(service.account);
  const signIn = (): void => void run(() => actions.tiltifySignIn());
  // Another campaign is picked here only when the one followed has ended.
  const page = tiltifyPage(service, open && service.needs === "campaign");
  const connected = isConnected(service);
  const picking = open && page === "pick";
  const toSignIn = open && page === "sign-in";
  const waiting = service.status === "connecting" && (service.account === "" || connected);
  const close = (): void => setOpen(false);
  return (
    <Row
      provider="tiltify"
      about={connected ? campaignSoFar(service) : picking || toSignIn ? "Donations to your Tiltify campaign." : SERVICE_LOOK.tiltify.offer}
      end={
        connected || picking ? (
          <Pill service={service} />
        ) : toSignIn ? (
          <CancelRow name="Tiltify" onPress={close} />
        ) : page === "again" ? (
          <Pill service={service} />
        ) : (
          <Begin
            service={service}
            offline={offline}
            onPress={() => {
              setOpen(true);
              // Signed in already: the campaigns are next.
              if (page === "sign-in" && !waiting) signIn();
            }}
          />
        )
      }
      notes={
        <>
          <Waits service={service} />
          {!picking && (
            <NeedsBanner service={service} busy={signingIn} offline={offline} onFix={() => (service.needs === "campaign" ? setOpen(true) : signIn())} />
          )}
          {connected && waiting && <SignInWaiting offline={offline} />}
          <TroubleBanner service={service} actions={actions} offline={offline} />
        </>
      }
    >
      {toSignIn ? (
        <>
          {service.problem && <SignInProblem problem={service.problem} />}
          <p className="small muted">
            Tiltify opens in your browser and asks whether ShowSteward may read your campaigns and their donations. ShowSteward can't change anything there, or
            touch the money.
          </p>
          <div className="row wrap">
            <Button
              label={waiting ? "Open Tiltify again" : "Sign in with Tiltify"}
              icon="external"
              variant="primary"
              busy={signingIn}
              disabled={offline}
              onClick={signIn}
            />
            <span className="small muted">You then pick a campaign here.</span>
          </div>
          {waiting && <SignInWaiting offline={offline} />}
        </>
      ) : picking ? (
        <>
          {service.problem && service.status === "connecting" && <SignInProblem problem={service.problem} />}
          <PickCampaign
            compact
            service={service}
            actions={actions}
            offline={offline}
            signedInAt={signedInAt}
            signIn={signIn}
            signingIn={signingIn}
            onDone={close}
            onCancel={close}
          />
        </>
      ) : null}
    </Row>
  );
}

// ---------------------------------------------------------------- DonorDrive

function DonorDrive({ service, currency, actions, offline, open, setOpen }: ServiceProps<"donordrive"> & { currency: string }): ReactElement {
  const connected = isConnected(service);
  // Another page is followed here only when the one followed has gone.
  const opened = open && (!connected || service.needs === "page");
  return (
    <Row
      provider="donordrive"
      about={connected ? campaignSoFar(service) : opened ? "Charity events such as Extra Life." : SERVICE_LOOK.donordrive.offer}
      end={
        connected ? (
          <Pill service={service} />
        ) : opened ? (
          <CancelRow name="DonorDrive" onPress={() => setOpen(false)} />
        ) : (
          <Begin service={service} offline={offline} onPress={() => setOpen(true)} />
        )
      }
      notes={
        <>
          {!opened && <NeedsBanner service={service} offline={offline} onFix={() => setOpen(true)} />}
          <TroubleBanner service={service} actions={actions} offline={offline} />
        </>
      }
    >
      {opened && <PasteAddress compact service={service} currency={currency} actions={actions} offline={offline} onDone={() => setOpen(false)} />}
    </Row>
  );
}

// ---------------------------------------------------------------- Twitch charity

function TwitchCharity({ service, actions, offline, open, setOpen }: ServiceProps<"twitch-charity">): ReactElement {
  const twitch = useCharityAllow();
  const [disconnect, offDialog, leaving] = useDisconnect("twitch-charity", actions);
  const [busy, run] = useBusy();
  const on = isConnected(service);
  // Nobody is signed in to Twitch: that comes first, and is asked for here.
  const toSignIn = open && !on && twitch.signedIn === false;
  const turn = async (wanted: boolean): Promise<void> => {
    if (!wanted) await disconnect();
    else if (service.allowed) await actions.retry("twitch-charity");
    else if (!twitch.signedIn) setOpen(true);
    // Once Twitch allows it, it comes on by itself, unless it was switched off here before.
    else if (await twitch.allow()) await actions.retry("twitch-charity");
  };
  return (
    <Row
      provider="twitch-charity"
      about={on ? campaignSoFar(service) : "Donations made through Twitch's own charity tool. Uses the sign-in you already have."}
      end={
        <>
          {service.status !== "off" && service.status !== "on" && <Pill service={service} />}
          <Switch
            label="Twitch charity"
            on={on}
            disabled={offline || busy || leaving || twitch.signedIn === null}
            onChange={(wanted) => void run(() => turn(wanted))}
          />
        </>
      }
      notes={
        <>
          <NeedsBanner service={service} busy={twitch.busy} offline={offline} onFix={() => void twitch.allow()} />
          {on && twitch.code}
          <TroubleBanner service={service} actions={actions} offline={offline} />
          {twitch.dialog}
          {offDialog}
        </>
      }
    >
      {toSignIn && (
        <>
          <p className="small muted">You aren't signed in to Twitch yet. Sign in as your channel, and charity donations come with it.</p>
          <div className="row wrap">
            <Button label="Sign in to Twitch" icon="external" variant="primary" busy={twitch.busy} disabled={offline} onClick={() => void twitch.allow()} />
            <Button label="Not now" variant="ghost" onClick={() => setOpen(false)} />
          </div>
          {twitch.code}
        </>
      )}
    </Row>
  );
}

// ---------------------------------------------------------------- StreamElements (decision 65)

function StreamElements({ service, actions, offline, open, setOpen }: ServiceProps<"streamelements">): ReactElement {
  const connected = isConnected(service);
  // Another JWT is pasted here only when StreamElements stopped taking the one kept.
  const opened = open && (!connected || service.needs === "token");
  return (
    <Row
      provider="streamelements"
      about={connected || opened ? cardAbout(service) : SERVICE_LOOK.streamelements.offer}
      end={
        connected && !opened ? (
          <Pill service={service} />
        ) : opened ? (
          <CancelRow name="StreamElements" onPress={() => setOpen(false)} />
        ) : (
          <Begin service={service} offline={offline} onPress={() => setOpen(true)} />
        )
      }
      notes={
        <>
          {!opened && <NeedsBanner service={service} offline={offline} onFix={() => setOpen(true)} />}
          <TroubleBanner service={service} actions={actions} offline={offline} />
        </>
      }
    >
      {opened && <PasteJwt compact service={service} actions={actions} offline={offline} onDone={() => setOpen(false)} />}
    </Row>
  );
}

// ---------------------------------------------------------------- Streamlabs (decision record 65)

function Streamlabs({ service, actions, offline, open, setOpen }: ServiceProps<"streamlabs">): ReactElement {
  const [busy, run] = useBusy();
  const signIn = (): void => void run(() => actions.streamlabsSignIn());
  const connected = isConnected(service);
  const opened = open && !connected && service.needs !== "sign-in";
  return (
    <Row
      provider="streamlabs"
      about={connected ? cardAbout(service) : SERVICE_LOOK.streamlabs.offer}
      end={
        connected || service.needs === "sign-in" ? (
          <Pill service={service} />
        ) : opened ? (
          <CancelRow name="Streamlabs" onPress={() => setOpen(false)} />
        ) : (
          <Begin service={service} offline={offline} onPress={() => setOpen(true)} />
        )
      }
      notes={
        <>
          <Waits service={service} />
          <NeedsBanner service={service} busy={busy} offline={offline || !service.relayReady} onFix={signIn} />
          <TroubleBanner service={service} actions={actions} offline={offline} />
        </>
      }
    >
      {opened && (
        <>
          {service.problem && !service.signingIn && <SignInProblem problem={service.problem} />}
          <StreamlabsSignIn service={service} actions={actions} offline={offline} busy={busy} signIn={signIn} />
        </>
      )}
    </Row>
  );
}

// ---------------------------------------------------------------- Patreon and Fourthwall (decision record 65)

/** Patreon or Fourthwall: "Sign in" on the row itself; until the relay is online, a line that says so and nothing to press. */
function Supporter({ service, actions, offline }: { service: ServiceOf<SupporterProviderId>; actions: DonationActions; offline: boolean }): ReactElement {
  const [busy, run] = useBusy();
  const { provider } = service;
  const { name, offer } = SERVICE_LOOK[provider];
  const page = supporterPage(service);
  const signIn = (): void => void run(() => actions.signIn(provider));
  return (
    <Row
      provider={provider}
      about={page === "connected" ? cardAbout(service) : offer}
      end={
        page === "relay" || page === "sign-in" ? (
          <Button
            label="Sign in"
            aria-label={`Sign in with ${name}`}
            aria-describedby={page === "relay" ? `setup-waits-${provider}` : undefined}
            busy={busy}
            disabled={offline || page === "relay"}
            onClick={signIn}
          />
        ) : (
          <Pill service={service} />
        )
      }
      notes={
        <>
          <Waits service={service} />
          {page === "sign-in" && service.problem && <SignInProblem problem={service.problem} />}
          {page === "waiting" && <Waiting provider={provider} actions={actions} offline={offline} />}
          <NeedsBanner
            service={service}
            busy={busy}
            offline={offline || !service.relayReady}
            onFix={() => (service.needs === "connect-again" ? void actions.retry(provider) : signIn())}
          />
          <TroubleBanner service={service} actions={actions} offline={offline} />
        </>
      }
    />
  );
}
