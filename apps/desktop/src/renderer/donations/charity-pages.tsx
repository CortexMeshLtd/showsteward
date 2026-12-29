/**
 * S-07: the pages of Tiltify, DonorDrive and Twitch's own charity tool. How each one is connected,
 * then the same page for all three: the campaign and its total, the settings, recent events and
 * Disconnect. Which of them shows follows the Core's state, so finishing in the browser moves the
 * page on by itself.
 *
 * The setup wizard's W-15 (setup/donations-step.tsx) draws the exported pieces in its own frame.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { Banner, Button, PageColumns, useBusy, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { SignInCode, usePermissionAsk, useTwitchSignIn } from "../connections/twitch-shared.js";
import { useNow } from "../connections/use-now.js";
import {
  agoWords,
  campaignLine,
  choiceLine,
  refusalWords,
  SERVICE_LOOK,
  tiltifyPage,
  TWITCH_DASHBOARD,
  twitchCharityPage,
  type CharityService,
  type ServiceOf,
} from "./donations-format.js";
import {
  CampaignCard,
  CurrencySelect,
  DisconnectRow,
  NeedsBanner,
  OutsideLink,
  RecentEvents,
  RelayWaits,
  ServiceHead,
  SettingsCard,
  TroubleBanner,
  type PageProps,
} from "./service-parts.js";

/** The campaign's card, with "checked 8 seconds ago" counting on. */
function FollowedCampaign({
  service,
  actions,
  offline,
  children,
}: Omit<PageProps<CharityService>, "state" | "heading"> & { children: ReactNode }): ReactElement | null {
  const now = useNow(1000);
  if (!service.campaign) return null;
  return (
    <CampaignCard provider={service.provider} campaign={service.campaign} line={campaignLine(service, now)} actions={actions} offline={offline}>
      {children}
    </CampaignCard>
  );
}

// ---------------------------------------------------------------- Tiltify

export function TiltifyPage(props: PageProps<ServiceOf<"tiltify">>): ReactElement {
  const { service, state, actions, offline, heading } = props;
  const { account } = service;
  const [choosing, setChoosing] = useState(false);
  const signedInAt = useSignedInAt(account);
  const [busy, run] = useBusy();
  const signIn = (): void => void run(() => actions.tiltifySignIn());
  const page = tiltifyPage(service, choosing);
  // Signed out meanwhile: the list has gone, and coming back starts at the campaign that was followed.
  useEffect(() => {
    if (page === "again" || page === "sign-in") setChoosing(false);
  }, [page]);
  const head = <ServiceHead service={service} heading={heading} />;
  const foot = <DisconnectRow provider="tiltify" actions={actions} offline={offline} />;
  /** A sign-in is open in the browser. While the first campaign is being picked that can't be told apart, and doesn't matter. */
  const waiting = service.status === "connecting" && (service.account === "" || service.campaign !== null);

  if (page === "sign-in")
    return (
      <>
        {head}
        <PageColumns>
          {service.problem && <SignInProblem problem={service.problem} />}
          <div className="card col don-connect">
            <h2 className="sec-title">Sign in with Tiltify</h2>
            <p className="muted">
              Tiltify opens in your browser and asks whether ShowSteward may read your campaigns and their donations. ShowSteward can't change anything there,
              or touch the money.
            </p>
            <div className="row wrap">
              <Button
                label="Sign in with Tiltify"
                icon="external"
                variant="primary"
                busy={busy}
                disabled={offline || !service.relayReady}
                aria-describedby={service.relayReady ? undefined : "don-tiltify-waits"}
                onClick={signIn}
              />
              {service.relayReady ? <span className="small muted">You then pick a campaign here.</span> : <RelayWaits id="don-tiltify-waits" />}
            </div>
            {waiting && <SignInWaiting offline={offline} />}
          </div>
        </PageColumns>
      </>
    );

  if (page === "again")
    return (
      <>
        {head}
        <PageColumns>
          <NeedsBanner service={service} busy={busy} offline={offline} onFix={signIn} />
          <SettingsCard service={service} state={state} actions={actions} offline={offline} />
          {foot}
        </PageColumns>
      </>
    );

  if (page === "pick")
    return (
      <>
        {head}
        <PageColumns>
          {service.problem && service.status === "connecting" && <SignInProblem problem={service.problem} />}
          <TroubleBanner service={service} actions={actions} offline={offline} />
          <PickCampaign {...props} signedInAt={signedInAt} signIn={signIn} signingIn={busy} onDone={() => setChoosing(false)} />
        </PageColumns>
      </>
    );

  return (
    <>
      {head}
      <PageColumns>
        {waiting && (
          <div className="card">
            <SignInWaiting offline={offline} />
          </div>
        )}
        <NeedsBanner service={service} offline={offline} onFix={() => setChoosing(true)} />
        <TroubleBanner service={service} actions={actions} offline={offline} />
        <FollowedCampaign service={service} actions={actions} offline={offline}>
          {service.campaign?.url && <OutsideLink href={service.campaign.url} label="Open" />}
          <Button label="Change campaign" size="sm" disabled={offline} onClick={() => setChoosing(true)} />
        </FollowedCampaign>
        <SettingsCard service={service} state={state} actions={actions} offline={offline} />
        <RecentEvents service={service} waiting={state.waiting} actions={actions} offline={offline} />
        {foot}
      </PageColumns>
    </>
  );
}

/** When this page saw somebody sign in; null when it only knows that they are. */
export function useSignedInAt(account: string): number | null {
  const [signedInAt, setSignedInAt] = useState<number | null>(null);
  const was = useRef(account);
  useEffect(() => {
    if (was.current !== account) setSignedInAt(account === "" ? null : Date.now());
    was.current = account;
  }, [account]);
  return signedInAt;
}

/** The last sign-in did not work, and why. */
export function SignInProblem({ problem }: { problem: string }): ReactElement {
  return (
    <div role="alert">
      <Banner tone="warn" {...refusalWords(problem)} asWritten />
    </div>
  );
}

/** A sign-in is open in the browser: Tiltify's, or Streamlabs' (decision record 65). */
export function SignInWaiting({ offline, provider = "tiltify" }: { offline: boolean; provider?: "tiltify" | "streamlabs" }): ReactElement {
  const bridge = useBridge();
  const [busy, run] = useBusy();
  return (
    <div className="row wrap" role="status">
      <span className="dot warn" />
      <span className="grow small muted don-waiting">
        Waiting for {SERVICE_LOOK[provider].name}. Finish signing in in your browser, and this page carries on by itself.
      </span>
      <Button
        label="Stop waiting"
        variant="ghost"
        size="sm"
        busy={busy}
        disabled={offline}
        onClick={() => void run(() => bridge.request(provider === "tiltify" ? "donations.tiltifyCancel" : "donations.streamlabsCancel", {}).catch(() => null))}
      />
    </div>
  );
}

/** "Look again" stops showing that it is looking after this long; the page says how it stands anyway. */
const LOOK_MS = 15_000;

export interface PickCampaignProps extends Pick<PageProps<ServiceOf<"tiltify">>, "service" | "actions" | "offline"> {
  signedInAt: number | null;
  signIn: () => void;
  signingIn: boolean;
  onDone: () => void;
  /** The wizard's Cancel, which closes its open row. S-07's page has its Back bar. */
  onCancel?: () => void;
  /** In the wizard: a line of the open row in place of S-07's card and heading, and "Look again" only when there is nothing to pick. */
  compact?: boolean;
}

export function PickCampaign({ service, actions, offline, signedInAt, signIn, signingIn, onDone, onCancel, compact }: PickCampaignProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const id = useId();
  const now = useNow(30_000);
  const { account, campaigns, campaign, checkedAt, status } = service;
  const [chosen, setChosen] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, run] = useBusy();
  // What was picked, or the one followed now, or the first that is running.
  const marked = [chosen, campaign?.id, campaigns?.find((c) => c.live)?.id, campaigns?.[0]?.id].find((x) => campaigns?.some((c) => c.id === x)) ?? null;
  const Heading = compact ? "b" : "h2";
  const signedIn = compact ? "Signed in to Tiltify" : "Signed in";

  /** What `checkedAt` was when "Look again" was pressed. */
  const [looking, setLooking] = useState<number | null>(null);
  useEffect(() => {
    if (looking === null) return;
    const timer = setTimeout(() => setLooking(null), LOOK_MS);
    return () => clearTimeout(timer);
  }, [looking]);
  useEffect(() => {
    if (looking === null || (checkedAt ?? 0) <= looking) return;
    setLooking(null);
    toaster.show({ kind: "done", title: "Campaigns loaded again" });
  }, [looking, checkedAt, toaster]);
  const lookAgain = (): void => {
    setLooking(checkedAt ?? 0);
    void actions.retry("tiltify").then((asked) => {
      if (!asked) setLooking(null);
    });
  };

  const follow = async (): Promise<void> => {
    if (marked === null) return;
    setRefusal(null);
    try {
      const outcome = await bridge.request("donations.tiltifyCampaign", { id: marked });
      if (outcome.ok) onDone();
      else setRefusal(outcome.message);
    } catch (err) {
      actions.problem("The campaign could not be followed", err);
    }
  };

  return (
    <>
      <div className={compact ? "row" : "card row"}>
        <div className="avatar" aria-hidden="true">
          {[...account][0]?.toUpperCase()}
        </div>
        <div className="grow">
          <b className="don-words">{account}</b>
          <div className="small muted">
            {signedInAt === null ? "Signed in to Tiltify" : `${signedIn} ${now - signedInAt < 60_000 ? "just now" : agoWords(signedInAt, now)}`}
          </div>
        </div>
        <Button label="Use another account" variant="ghost" size="sm" busy={signingIn} disabled={offline} onClick={signIn} />
      </div>
      <div className={compact ? "row" : "sec-head"}>
        <Heading className={compact ? "grow" : "grow sec-title"} id={id}>
          Which campaign?
        </Heading>
        {(!compact || campaigns?.length === 0) && (
          <Button label="Look again" icon="refresh" variant="ghost" size="sm" busy={looking !== null} disabled={offline} onClick={lookAgain} />
        )}
      </div>
      {campaigns === null ? (
        status !== "trouble" && (
          <p className="muted" role="status">
            Asking Tiltify for your campaigns…
          </p>
        )
      ) : campaigns.length === 0 ? (
        <Banner
          tone="neutral"
          title="No published campaigns on Tiltify yet"
          text="A draft doesn't show here: Tiltify tells ShowSteward about a campaign once it is published. Publish yours on Tiltify, then press Look again."
        />
      ) : (
        <div className="panel">
          <div className="list" role="radiogroup" aria-labelledby={id}>
            {campaigns.map((c) => (
              <label className="item hover don-choice" key={c.id}>
                <input
                  type="radio"
                  className="radio"
                  name={id}
                  checked={c.id === marked}
                  disabled={offline}
                  onChange={() => {
                    setChosen(c.id);
                    setRefusal(null);
                  }}
                />
                <span className="grow">
                  <span className="t don-words">{c.name}</span>
                  <span className="s">{choiceLine(c)}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
      {refusal && (
        <div role="alert">
          <Banner tone="warn" {...refusalWords(refusal)} asWritten />
        </div>
      )}
      {!compact && <p className="small muted don-note">Only donations made from now on play an alert. You can change campaign at any time.</p>}
      <div className="row end">
        {campaign ? (
          <Button label="Keep the one I follow" variant="ghost" onClick={onDone} />
        ) : (
          onCancel && <Button label="Cancel" variant="ghost" onClick={onCancel} />
        )}
        <Button label="Follow this campaign" variant="primary" busy={busy} disabled={offline || marked === null} onClick={() => void run(follow)} />
      </div>
    </>
  );
}

// ---------------------------------------------------------------- DonorDrive

export function DonorDrivePage({ service, state, actions, offline, heading }: PageProps<ServiceOf<"donordrive">>): ReactElement {
  const [changing, setChanging] = useState(false);
  const head = <ServiceHead service={service} heading={heading} />;
  if (service.campaign === null || changing)
    return (
      <>
        {head}
        <PageColumns>
          <PasteAddress service={service} currency={state.currency} actions={actions} offline={offline} onDone={() => setChanging(false)} />
        </PageColumns>
      </>
    );
  return (
    <>
      {head}
      <PageColumns>
        <NeedsBanner service={service} offline={offline} onFix={() => setChanging(true)} />
        <TroubleBanner service={service} actions={actions} offline={offline} />
        <div>
          <FollowedCampaign service={service} actions={actions} offline={offline}>
            {service.campaign.url && <OutsideLink href={service.campaign.url} label="Open" />}
            <Button label="Change page" size="sm" disabled={offline} onClick={() => setChanging(true)} />
          </FollowedCampaign>
          <p className="small muted don-note">DonorDrive allows one check every 15 seconds, so an alert can come a little after the donation.</p>
        </div>
        <SettingsCard service={service} state={state} actions={actions} offline={offline} />
        <RecentEvents service={service} waiting={state.waiting} actions={actions} offline={offline} />
        <DisconnectRow provider="donordrive" actions={actions} offline={offline} />
      </PageColumns>
    </>
  );
}

export function PasteAddress({
  service,
  currency,
  actions,
  offline,
  onDone,
  compact,
}: Pick<PageProps<ServiceOf<"donordrive">>, "service" | "actions" | "offline"> & {
  currency: string;
  onDone: () => void;
  /** In the wizard: a field of the open row in place of S-07's card. */
  compact?: boolean;
}): ReactElement {
  const bridge = useBridge();
  const id = useId();
  const [address, setAddress] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, run] = useBusy();
  const box = useRef<HTMLInputElement>(null);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  // "connecting": asked before this page was left and opened again.
  const checking = busy || service.status === "connecting";
  const changing = service.campaign !== null;

  const connect = async (): Promise<void> => {
    setRefusal(null);
    try {
      const outcome = await bridge.request("donations.donorDriveConnect", { address });
      if (outcome.ok) {
        if (here.current) onDone();
      } else if (here.current) {
        setRefusal(outcome.message);
        box.current?.focus();
      }
      // The page was left while it looked: the answer is a notice instead.
      else actions.refused(outcome.message);
    } catch (err) {
      actions.problem("The page could not be looked up", err);
    }
  };
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (checking || offline) return;
    if (address.trim() === "") box.current?.focus();
    else void run(connect);
  };

  return (
    <>
      <form className={compact ? "field" : "card col don-connect"} onSubmit={submit}>
        {compact ? <label htmlFor={`${id}-address`}>Your fundraising page address</label> : <h2 className="sec-title">Paste your fundraising page address</h2>}
        <div className="row">
          <input
            ref={box}
            id={`${id}-address`}
            className="input grow"
            type="text"
            inputMode="url"
            spellCheck={false}
            autoComplete="off"
            maxLength={1000}
            placeholder="https://www.extra-life.org/participant/…"
            aria-label="Your fundraising page address"
            aria-describedby={`${id}-help`}
            aria-invalid={refusal ? "true" : undefined}
            value={address}
            disabled={offline}
            onChange={(event) => {
              setAddress(event.currentTarget.value);
              setRefusal(null);
            }}
          />
          {changing && <Button label="Keep the page I have" variant="ghost" onClick={onDone} />}
          <Button label="Connect" type="submit" variant="primary" busy={checking} disabled={offline} />
        </div>
        <p className={compact ? "small dim" : "small muted"} id={`${id}-help`}>
          Open your own page on the charity's website and copy the address from the top of your browser.{" "}
          {compact ? "There is no sign-in." : "A team's page works too. There is no sign-in: ShowSteward reads what the page already shows everyone."}
        </p>
        <div className="setting">
          <div className="grow">
            <label htmlFor={`${id}-currency`}>Currency of its donations</label>
            <span className={compact ? "small dim" : "small muted"} id={`${id}-currency-help`}>
              DonorDrive doesn't say which one it uses. This is also your currency everywhere else in ShowSteward.
            </span>
          </div>
          <CurrencySelect
            id={`${id}-currency`}
            className="select don-currency"
            aria-describedby={`${id}-currency-help`}
            currency={currency}
            actions={actions}
            offline={offline}
          />
        </div>
        {checking && (
          <p className="small muted" role="status">
            Looking for the page. This can take a minute.
          </p>
        )}
      </form>
      {refusal && (
        <div role="alert">
          <Banner tone="warn" {...refusalWords(refusal)} asWritten />
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Twitch charity

export interface CharityAllow {
  /** Null until it is known. */
  signedIn: boolean | null;
  /** Signed in: X-03 asks for the one permission. Not signed in: the sign-in asks for everything at once, so it comes with it. */
  allow: () => Promise<boolean>;
  busy: boolean;
  /** The code of a sign-in that waits. X-03's dialog shows its own, and is open whenever somebody signed in is being asked. */
  code: ReactElement | null;
  dialog: ReactNode;
}

export function useCharityAllow(): CharityAllow {
  const auth = useTopic("twitch.auth");
  const [needs, dialog] = usePermissionAsk(auth);
  const signInToTwitch = useTwitchSignIn();
  const [busy, run] = useBusy();
  const account = auth?.broadcaster;
  const signedIn = account ? account.status === "signed-in" : null;
  return {
    signedIn,
    allow: () => (signedIn ? needs("charity") : run(() => signInToTwitch("broadcaster"))),
    busy,
    code: account && !signedIn && account.signIn ? <SignInCode state={account} /> : null,
    dialog,
  };
}

export function TwitchCharityPage({ service, state, actions, offline, heading }: PageProps<ServiceOf<"twitch-charity">>): ReactElement {
  const { signedIn, allow, busy: allowing, code, dialog: askDialog } = useCharityAllow();
  const [connecting, run] = useBusy();
  const busy = allowing || connecting;
  const page = twitchCharityPage(service);
  const head = <ServiceHead service={service} heading={heading} />;
  const dashboard = <OutsideLink href={TWITCH_DASHBOARD} label="Charity on Twitch" />;

  if (page === "allow")
    return (
      <>
        {head}
        <PageColumns>
          <div className="card col don-connect">
            <h2 className="sec-title">Allow it on Twitch</h2>
            <p className="muted">
              Twitch asks you to allow one more thing: reading your charity campaign. If you have already allowed everything, you won't see this step.
            </p>
            <div className="row">
              <Button
                label="Allow it on Twitch"
                icon="external"
                variant="primary"
                busy={busy}
                disabled={offline || signedIn === null}
                onClick={() => void allow()}
              />
            </div>
            {code}
          </div>
        </PageColumns>
        {askDialog}
      </>
    );

  if (page === "connect")
    return (
      <>
        {head}
        <PageColumns>
          <div className="card col don-connect">
            <h2 className="sec-title">Connect Twitch charity</h2>
            <p className="muted">Twitch already lets ShowSteward read your charity campaign, so there is nothing to allow.</p>
            <div className="row">
              <Button label="Connect" variant="primary" busy={busy} disabled={offline} onClick={() => void run(() => actions.retry("twitch-charity"))} />
            </div>
          </div>
        </PageColumns>
      </>
    );

  return (
    <>
      {head}
      <PageColumns>
        <NeedsBanner service={service} busy={busy} offline={offline} onFix={() => void allow()} />
        {code && <div className="card">{code}</div>}
        <TroubleBanner service={service} actions={actions} offline={offline} />
        {service.status === "connecting" && (
          <p className="muted" role="status">
            Asking Twitch about your charity campaign…
          </p>
        )}
        {service.campaign ? (
          <FollowedCampaign service={service} actions={actions} offline={offline}>
            {dashboard}
          </FollowedCampaign>
        ) : (
          service.status === "on" && (
            <Banner
              tone="neutral"
              title="No charity campaign is running on Twitch"
              text="Start one in your Creator Dashboard and ShowSteward picks it up by itself. There is nothing more to do here."
              actions={dashboard}
            />
          )
        )}
        <SettingsCard service={service} state={state} actions={actions} offline={offline} />
        <RecentEvents service={service} waiting={state.waiting} actions={actions} offline={offline} ifAny={service.campaign === null} />
        <DisconnectRow provider="twitch-charity" actions={actions} offline={offline} />
      </PageColumns>
      {askDialog}
    </>
  );
}
