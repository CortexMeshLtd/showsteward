/**
 * S-08-patreon and S-08-fourthwall (decision record 65): sign in once through ShowSteward's relay, and ShowSteward
 * makes the webhook itself. Then the page as it stays: the campaign or shop, the last event, the settings with
 * "Hide supporters' names", recent events with what supporters did that is no payment, linked viewers, and
 * Disconnect, which asks first. Until the relay is online the page says so and the sign-in can't be pressed.
 *
 * Which part shows follows the Core's state, so finishing in the browser moves the page on by itself.
 */
import { useId, type ReactElement } from "react";
import type { SupporterProviderId } from "@showsteward/protocol";
import { Banner, Button, Chip, Icon, PageColumns, SettingRow, useBusy } from "@showsteward/ui";
import { useNow } from "../connections/use-now.js";
import {
  DISCONNECT_WORDS,
  linkedWords,
  recentlyUnpaused,
  SERVICE_LOOK,
  SIGN_IN_WORDS,
  supporterLast,
  supporterPage,
  supporterPlace,
  supporterRelayAway,
  SUPPORTER_RELAY_WORDS,
  type SupporterService,
} from "./donations-format.js";
import { SignInProblem } from "./charity-pages.js";
import { NeedsBanner, RecentEvents, ServiceHead, SettingsCard, TroubleBanner, useDisconnect, type PageProps } from "./service-parts.js";
import type { DonationActions } from "./use-donations.js";
import { TAKING_TURNS } from "../studio/studio-routes.js";

type SupporterProps = PageProps<SupporterService>;

/** Where "Open a viewer card" goes: the Studio's Viewers page (S-46), whose rows open the card. */
const VIEWERS_ROUTE = "#regulars";

export function SupporterPage(props: SupporterProps): ReactElement {
  const { service, state, actions, offline, heading } = props;
  const page = supporterPage(service);
  const head = <ServiceHead service={service} heading={heading} />;

  if (page === "relay")
    return (
      <>
        {head}
        <PageColumns>
          <div role="status">
            <Banner
              tone="info"
              icon="info"
              title="Works once ShowSteward's relay is online"
              text="Nothing to do yet. This page offers the sign-in as soon as it can."
            />
          </div>
          <SignInCard provider={service.provider} actions={actions} offline={offline} unavailable />
        </PageColumns>
      </>
    );
  if (page === "sign-in")
    return (
      <>
        {head}
        <PageColumns>
          {service.problem && <SignInProblem problem={service.problem} />}
          <SignInCard provider={service.provider} actions={actions} offline={offline} />
          <AboutRelay provider={service.provider} />
        </PageColumns>
      </>
    );
  if (page === "waiting")
    return (
      <>
        {head}
        <PageColumns>
          <Waiting provider={service.provider} actions={actions} offline={offline} />
        </PageColumns>
      </>
    );
  if (page === "setting-up")
    return (
      <>
        {head}
        <PageColumns>
          <div className="card col don-connect" role="status">
            <div className="row">
              <span className="dot warn" />
              <h2 className="sec-title grow">Setting up {SERVICE_LOOK[service.provider].name}</h2>
            </div>
            <p className="muted">
              {service.provider === "patreon"
                ? "ShowSteward is making the webhook on Patreon. This page changes by itself."
                : "ShowSteward is making the webhook in your shop. This page changes by itself."}
            </p>
          </div>
          <DisconnectFoot service={service} actions={actions} offline={offline} />
        </PageColumns>
      </>
    );

  // Connected, trying again, or needing the streamer.
  const signedOut = service.status === "needs-you";
  const relayAway = !signedOut && service.relay === "offline";
  return (
    <>
      {head}
      <PageColumns>
        {relayAway ? (
          <RelayAway service={service} actions={actions} offline={offline} />
        ) : (
          <TroubleBanner service={service} actions={actions} offline={offline} />
        )}
        {signedOut && <NeedsYou service={service} actions={actions} offline={offline} />}
        {service.provider === "fourthwall" && !service.noteSeen && !signedOut && <StreamlabsNote actions={actions} offline={offline} />}
        {!signedOut && <Unpaused service={service} />}
        {!signedOut && <Place service={service} />}
        {service.status === "on" && <LastEvent service={service} />}
        <SettingsCard service={service} state={state} actions={actions} offline={offline} noTest={signedOut} />
        {!signedOut && (
          <RecentEvents
            service={service}
            waiting={state.waiting}
            actions={actions}
            offline={offline}
            notes={service.notes}
            footnote={
              service.provider === "fourthwall"
                ? "Each time ShowSteward starts, it reads your recent Fourthwall donations and adds any it missed to Activity, without alerts."
                : undefined
            }
          />
        )}
        {signedOut ? (
          <DisconnectFoot service={service} actions={actions} offline={offline} />
        ) : (
          <MoreCard service={service} actions={actions} offline={offline} />
        )}
        {!signedOut && <AboutRelay provider={service.provider} />}
      </PageColumns>
    </>
  );
}

// ---------------------------------------------------------------- signing in

/** "Sign in with Patreon". `unavailable`: the relay isn't online yet, so it can't be pressed. */
export function SignInCard({
  provider,
  actions,
  offline,
  unavailable = false,
}: {
  provider: SupporterProviderId;
  actions: DonationActions;
  offline: boolean;
  unavailable?: boolean;
}): ReactElement {
  const [busy, run] = useBusy();
  const { name } = SERVICE_LOOK[provider];
  return (
    <div className="card col don-connect">
      <h2 className="sec-title">Sign in with {name}</h2>
      <p className="muted">{SIGN_IN_WORDS[provider].text}</p>
      <div className="row wrap">
        <Button
          label={`Sign in with ${name}`}
          icon="external"
          variant="primary"
          busy={busy}
          disabled={offline || unavailable}
          onClick={() => void run(() => actions.signIn(provider))}
        />
        {!unavailable && <span className="small muted">Nothing to paste: ShowSteward sets up the rest.</span>}
      </div>
    </div>
  );
}

/** "Finish signing in on Patreon": the browser is open; stop waiting, or open it again. */
export function Waiting({ provider, actions, offline }: { provider: SupporterProviderId; actions: DonationActions; offline: boolean }): ReactElement {
  const [cancelling, cancel] = useBusy();
  const [opening, open] = useBusy();
  const { name } = SERVICE_LOOK[provider];
  return (
    <div className="card col don-connect" role="status">
      <div className="row">
        <span className="dot warn" />
        <h2 className="sec-title grow">Finish signing in on {name}</h2>
      </div>
      <p className="muted">{SIGN_IN_WORDS[provider].wait}</p>
      <div className="row">
        <Button label="Stop waiting" variant="ghost" busy={cancelling} disabled={offline} onClick={() => void cancel(() => actions.signInCancel(provider))} />
        <Button
          label="Open it again"
          icon="external"
          variant="ghost"
          size="sm"
          busy={opening}
          disabled={offline}
          onClick={() => void open(() => actions.signIn(provider))}
        />
      </div>
    </div>
  );
}

function NeedsYou({ service, actions, offline }: Pick<SupporterProps, "service" | "actions" | "offline">): ReactElement {
  const [busy, run] = useBusy();
  const fix = (): void => void run(() => (service.needs === "connect-again" ? actions.retry(service.provider) : actions.signIn(service.provider)));
  return <NeedsBanner service={service} busy={busy} offline={offline} onFix={fix} />;
}

// ---------------------------------------------------------------- once it is connected

function RelayAway({ service, actions, offline }: Pick<SupporterProps, "service" | "actions" | "offline">): ReactElement {
  const now = useNow(60_000);
  const [busy, run] = useBusy();
  return (
    <div role="status">
      <Banner
        tone="warn"
        icon="wifi"
        title="The relay can't be reached"
        text={supporterRelayAway(service, now)}
        actions={
          <Button label="Try now" icon="refresh" size="sm" busy={busy} disabled={offline} onClick={() => void run(() => actions.retry(service.provider))} />
        }
      />
    </div>
  );
}

/** S-08-fourthwall's one-time note: Fourthwall's own alert links play orders and memberships a second time. */
function StreamlabsNote({ actions, offline }: { actions: DonationActions; offline: boolean }): ReactElement {
  const [busy, run] = useBusy();
  return (
    <div role="note">
      <Banner
        tone="info"
        icon="info"
        title="Fourthwall may be sending to Streamlabs too"
        text="If you use Fourthwall's alerts for StreamElements or Streamlabs, switch them off in Fourthwall: Apps › Alerts. Otherwise orders and memberships play twice. Fourthwall's own Alerts app draws alerts of its own too, so leave it out of OBS if ShowSteward plays yours."
        actions={
          <Button
            label="Got it"
            size="sm"
            busy={busy}
            disabled={offline}
            onClick={() =>
              void run(async () => {
                try {
                  await actions.save("fourthwall", { noteSeen: true });
                } catch (err) {
                  actions.problem("Not saved", err);
                }
              })
            }
          />
        }
      />
    </div>
  );
}

/** "Patreon is sending again": it had paused the webhook while the relay was away, and ShowSteward turned it back on. */
function Unpaused({ service }: { service: SupporterService }): ReactElement | null {
  const now = useNow(60_000);
  if (!recentlyUnpaused(service, now)) return null;
  return (
    <div role="status">
      <Banner
        tone="good"
        title="Patreon is sending again"
        text="Patreon stopped sending for a while because the relay couldn't be reached. ShowSteward turned it back on, and Patreon is sending what it held."
      />
    </div>
  );
}

/** The campaign's or shop's name, and who is signed in. */
function Place({ service }: { service: SupporterService }): ReactElement {
  const now = useNow(1000);
  const { name, line } = supporterPlace(service, now);
  return (
    <div className="card row don-place">
      <div className="grow">
        <b className="don-words">{name}</b>
        <div className="small muted">{line}</div>
      </div>
    </div>
  );
}

function LastEvent({ service }: { service: SupporterService }): ReactElement {
  const now = useNow(30_000);
  return <Banner tone="good" {...supporterLast(service, now)} asWritten className="don-words" />;
}

/** Linked viewers, what arrived while the app was closed (Fourthwall), and Disconnect. */
function MoreCard({ service, actions, offline }: Pick<SupporterProps, "service" | "actions" | "offline">): ReactElement {
  const [ask, dialog, busy] = useDisconnect(service.provider, actions);
  const { name } = SERVICE_LOOK[service.provider];
  return (
    <div className="card setting-list">
      <SettingRow
        title="Linked viewers"
        text={linkedWords(service)}
        control={
          <a className="btn ghost sm" href={VIEWERS_ROUTE}>
            Open a viewer card
          </a>
        }
      />
      {service.provider === "fourthwall" && (
        <SettingRow
          title="Donations that arrived while the app was closed"
          text="What happens to the ones the relay was holding."
          control={
            <a className="btn ghost sm" href={TAKING_TURNS}>
              Set in Taking turns
            </a>
          }
        />
      )}
      <SettingRow
        title={`Disconnect ${name}`}
        text={DISCONNECT_WORDS[service.provider].line}
        control={<Button label="Disconnect" variant="danger" size="sm" busy={busy} disabled={offline} onClick={() => void ask()} />}
      />
      {dialog}
    </div>
  );
}

function DisconnectFoot({ service, actions, offline }: Pick<SupporterProps, "service" | "actions" | "offline">): ReactElement {
  const [ask, dialog, busy] = useDisconnect(service.provider, actions);
  return (
    <div className="row don-foot">
      <div className="grow small muted">{DISCONNECT_WORDS[service.provider].line}</div>
      <Button label="Disconnect" variant="danger" busy={busy} disabled={offline} onClick={() => void ask()} />
      {dialog}
    </div>
  );
}

function AboutRelay({ provider }: { provider: SupporterProviderId }): ReactElement {
  const id = useId();
  const words = SUPPORTER_RELAY_WORDS[provider];
  return (
    <section className="card col don-relay" aria-labelledby={id}>
      <div className="row">
        <Icon name="shield" />
        <h2 className="sec-title" id={id}>
          What the relay is
        </h2>
      </div>
      <p className="muted">{words.text}</p>
      <div className="row wrap">
        <Chip icon="eyeoff">{words.dropped}</Chip>
        <Chip icon="clock">Held for 72 hours at most</Chip>
        <Chip icon="trash">Deleted after delivery</Chip>
      </div>
    </section>
  );
}
