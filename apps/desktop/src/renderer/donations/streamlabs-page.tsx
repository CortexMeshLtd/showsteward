/**
 * Streamlabs' page (S-07's Streamlabs drawings, decision record 65): sign in through ShowSteward's
 * relay, then the account and its last donation, the settings with "Hide supporters' names", recent
 * events and Disconnect, which asks first. Which part shows follows the Core's state, so finishing in
 * the browser moves the page on by itself.
 *
 * While the relay is not online there is no sign-in to offer, and the page says so (RelayWaits). While
 * Streamlabs has not approved ShowSteward beyond its first 10 accounts, the page says that it may refuse a
 * sign-in. Streamlabs has been switched on since 2026-12-30 (SERVICE_READY); were it "Coming soon" again,
 * integrations-view.tsx would draw ComingSoonPage instead.
 *
 * The setup wizard's W-15 (setup/donations-step.tsx) draws StreamlabsSignIn in its own frame.
 */
import type { ReactElement } from "react";
import { Button, PageColumns, useBusy } from "@showsteward/ui";
import { useNow } from "../connections/use-now.js";
import { SignInProblem, SignInWaiting } from "./charity-pages.js";
import { cardLine, type ServiceOf } from "./donations-format.js";
import { DisconnectRow, NeedsBanner, RecentEvents, RelayWaits, ServiceHead, SettingsCard, TroubleBanner, type PageProps } from "./service-parts.js";
import type { DonationActions } from "./use-donations.js";

type Service = ServiceOf<"streamlabs">;

/** Which of the Streamlabs drawings shows. */
export function streamlabsPage(service: Service): "sign-in" | "again" | "connected" {
  if (service.needs === "sign-in") return "again";
  return service.signedIn ? "connected" : "sign-in";
}

/** Streamlabs lets 10 accounts in until it approves an app (research 20). */
export const NOT_APPROVED_WORDS = "Streamlabs hasn't approved ShowSteward for everyone yet, so it may refuse your sign-in until it does.";

export function StreamlabsPage(props: PageProps<Service>): ReactElement {
  const { service, state, actions, offline, heading } = props;
  const [busy, run] = useBusy();
  const signIn = (): void => void run(() => actions.streamlabsSignIn());
  const page = streamlabsPage(service);
  const head = <ServiceHead service={service} heading={heading} />;
  const foot = <DisconnectRow provider="streamlabs" actions={actions} offline={offline} />;

  if (page === "sign-in")
    return (
      <>
        {head}
        <PageColumns>
          {service.problem && !service.signingIn && <SignInProblem problem={service.problem} />}
          <div className="card col don-connect">
            <h2 className="sec-title">Sign in with Streamlabs</h2>
            <StreamlabsSignIn service={service} actions={actions} offline={offline} busy={busy} signIn={signIn} />
          </div>
        </PageColumns>
      </>
    );

  if (page === "again")
    return (
      <>
        {head}
        <PageColumns>
          <NeedsBanner service={service} busy={busy} offline={offline || !service.relayReady} onFix={signIn} />
          {!service.relayReady && <RelayWaits id="don-streamlabs-waits" />}
          <SettingsCard service={service} state={state} actions={actions} offline={offline} />
          {foot}
        </PageColumns>
      </>
    );

  return (
    <>
      {head}
      <PageColumns>
        {service.signingIn && (
          <div className="card">
            <SignInWaiting offline={offline} provider="streamlabs" />
          </div>
        )}
        {service.status === "connecting" && !service.signingIn && <ListeningSoon />}
        <TroubleBanner service={service} actions={actions} offline={offline} />
        <AccountCard service={service} offline={offline} busy={busy} signIn={signIn} />
        <p className="small muted don-note">
          Only donations made to you on Streamlabs play here. The follows, subs, bits and raids Streamlabs also passes on come from Twitch itself, so nothing
          plays twice.
        </p>
        <SettingsCard service={service} state={state} actions={actions} offline={offline} />
        <RecentEvents service={service} waiting={state.waiting} actions={actions} offline={offline} />
        {foot}
      </PageColumns>
    </>
  );
}

/** The sign-in: what it asks, the button, and why it may not work yet. Also W-15's open row. */
export function StreamlabsSignIn({
  service,
  offline,
  busy,
  signIn,
}: {
  service: Service;
  actions: DonationActions;
  offline: boolean;
  busy: boolean;
  signIn: () => void;
}): ReactElement {
  const waiting = service.signingIn;
  const relayOnline = service.relayReady;
  return (
    <>
      <p className="muted">
        Streamlabs opens in your browser and asks whether ShowSteward may listen for your donations. ShowSteward can't change anything there, or touch the
        money.
      </p>
      <div className="row wrap">
        <Button
          label={waiting ? "Open Streamlabs again" : "Sign in with Streamlabs"}
          icon="external"
          variant="primary"
          busy={busy}
          disabled={offline || !relayOnline}
          aria-describedby={relayOnline ? undefined : "don-streamlabs-waits"}
          onClick={signIn}
        />
        {relayOnline ? <span className="small muted">Your donations play your alerts as soon as you're back.</span> : <RelayWaits id="don-streamlabs-waits" />}
      </div>
      {relayOnline && (
        <p className="small muted don-note" role="note">
          {NOT_APPROVED_WORDS}
        </p>
      )}
      {waiting && <SignInWaiting offline={offline} provider="streamlabs" />}
    </>
  );
}

function ListeningSoon(): ReactElement {
  return (
    <div className="card">
      <div className="row wrap" role="status">
        <span className="dot warn" />
        <span className="grow small muted">Connecting to Streamlabs. Your donations play your alerts as soon as it answers.</span>
      </div>
    </div>
  );
}

/** Who is signed in, and the last donation. */
function AccountCard({ service, offline, busy, signIn }: { service: Service; offline: boolean; busy: boolean; signIn: () => void }): ReactElement {
  const now = useNow(30_000);
  const { account } = service;
  return (
    <div className="card row wrap">
      <div className="avatar" aria-hidden="true">
        {[...(account || "S")][0]?.toUpperCase()}
      </div>
      <div className="grow">
        <b className="don-words">{account ? `Signed in as ${account}` : "Signed in to Streamlabs"}</b>
        {/* What is wrong is in the banner above: here, the last donation. */}
        <div className="small muted don-words">
          {cardLine(service.status === "trouble" || service.status === "needs-you" ? { ...service, status: "on" } : service, now)}
        </div>
      </div>
      <Button label="Use another account" variant="ghost" size="sm" busy={busy} disabled={offline || !service.relayReady} onClick={signIn} />
    </div>
  );
}
