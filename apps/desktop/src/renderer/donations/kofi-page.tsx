/**
 * S-08 Ko-fi: make a link, paste it into Ko-fi, send a test, and then the page as it stays. Ko-fi's
 * first message moves it from waiting to connected by itself.
 *
 * The link is as good as a password. It is asked for when this page shows or copies it and is kept in
 * that component only: never in an address, a notice or anything another screen can read.
 *
 * The setup wizard's W-15 (setup/donations-step.tsx) draws the exported pieces in its own frame.
 */
import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import { Banner, Button, Chip, Icon, PageColumns, SettingRow, useBusy, useConfirm, useToaster } from "@showsteward/ui";
import { copyText } from "../app-pages/app-pages-data.js";
import { useBridge } from "../bridge.js";
import { useNow } from "../connections/use-now.js";
import { musicFailure as failure } from "../music/failure.js";
import { TAKING_TURNS } from "../studio/studio-routes.js";
import { DISCONNECT_WORDS, KOFI_API_PAGE, kofiLast, refusalWords, relayAwayWords, type ServiceOf } from "./donations-format.js";
import { NeedsBanner, OutsideLink, RecentEvents, RelayWaits, ServiceHead, SettingsCard, useDisconnect, type PageProps } from "./service-parts.js";

type KofiProps = PageProps<ServiceOf<"kofi">>;

export function KofiPage(props: KofiProps): ReactElement {
  const { service, state, actions, offline, heading } = props;
  const { status } = service;
  const head = <ServiceHead service={service} heading={heading} />;

  if (status === "off")
    return (
      <>
        {head}
        <PageColumns>
          <MakeLink {...props} />
          <AboutRelay />
        </PageColumns>
      </>
    );
  if (status === "connecting")
    return (
      <>
        {head}
        <PageColumns>
          <RelayAway service={service} actions={actions} offline={offline} />
          <Steps {...props} />
          <AboutRelay />
          <StopSettingUp {...props} />
        </PageColumns>
      </>
    );
  return (
    <>
      {head}
      <PageColumns>
        <RelayAway service={service} actions={actions} offline={offline} />
        {status === "needs-you" && <NeedsYou {...props} />}
        {status === "on" && <LastEvent service={service} />}
        <SettingsCard service={service} state={state} actions={actions} offline={offline} />
        {status === "on" && <RecentEvents service={service} waiting={state.waiting} actions={actions} offline={offline} />}
        <LinkCard {...props} />
        {status === "on" && <AboutRelay />}
      </PageColumns>
    </>
  );
}

// ---------------------------------------------------------------- setting up

function MakeLink({ service, actions, offline }: KofiProps): ReactElement {
  const bridge = useBridge();
  const [busy, run] = useBusy();
  const make = async (): Promise<void> => {
    try {
      // The next page asks for the link itself: this one has no use for it.
      const made = await bridge.request("donations.kofiLink", {});
      if (!made.ok) actions.refused(made.message);
    } catch (err) {
      actions.problem("The link could not be made", err);
    }
  };
  return (
    <div className="card col don-connect">
      <h2 className="sec-title">Connect Ko-fi</h2>
      <p className="muted">ShowSteward makes a link for you, and you paste it into Ko-fi. There is no sign-in, and your Ko-fi password isn't needed.</p>
      <div className="row">
        <Button
          label="Make my link"
          variant="primary"
          busy={busy}
          disabled={offline || !service.relayReady}
          aria-describedby={service.relayReady ? undefined : "don-kofi-waits"}
          onClick={() => void run(make)}
        />
        {!service.relayReady && <RelayWaits id="don-kofi-waits" />}
      </div>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }): ReactElement {
  return (
    <li className="card row top">
      <span className="avatar" aria-hidden="true">
        {n}
      </span>
      <div className="grow col">
        <h2 className="sec-title">{title}</h2>
        {children}
      </div>
    </li>
  );
}

/** The link, asked for when this is drawn; asking makes one if there is none. `problem`: why there is nothing to show. */
export function useKofiLink(offline: boolean): { link: string | null; problem: string | null; again: () => void } {
  const bridge = useBridge();
  const [link, setLink] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (offline) return;
    let live = true;
    setProblem(null);
    bridge.request("donations.kofiLink", {}).then(
      (answer) => {
        if (!live) return;
        if (answer.ok) setLink(answer.link);
        else setProblem(answer.message);
      },
      (err: unknown) => {
        if (live) setProblem(failure(err, "The link could not be shown"));
      },
    );
    return () => {
      live = false;
    };
  }, [bridge, asked, offline]);
  return { link, problem: link === null ? problem : null, again: () => setAsked((n) => n + 1) };
}

/** The link in its box, with Copy. */
export function KofiLinkBox({ link, actions }: { link: string | null; actions: KofiProps["actions"] }): ReactElement {
  const copy = useCopyLink(actions);
  return (
    <div className="row">
      <input
        className="input mono grow"
        readOnly
        aria-label="Your ShowSteward link"
        value={link ?? ""}
        placeholder="One moment…"
        onFocus={(event) => event.currentTarget.select()}
      />
      <Button label="Copy" icon="copy" variant="primary" disabled={link === null} onClick={() => void (link !== null && copy(link))} />
    </div>
  );
}

export function NoKofiLink({ problem, onAgain }: { problem: string; onAgain: () => void }): ReactElement {
  return (
    <div role="alert">
      <Banner tone="warn" {...refusalWords(problem)} asWritten actions={<Button label="Try again" size="sm" onClick={onAgain} />} />
    </div>
  );
}

function Steps({ actions, offline }: KofiProps): ReactElement {
  const { link, problem, again } = useKofiLink(offline);
  return (
    <ol className="don-steps">
      <Step n={1} title="Copy your ShowSteward link">
        {problem !== null ? <NoKofiLink problem={problem} onAgain={again} /> : <KofiLinkBox link={link} actions={actions} />}
        <p className="small muted">This link is yours alone. Treat it like a password: anyone who has it could send pretend donations to your alerts.</p>
      </Step>
      <Step n={2} title="Paste it into Ko-fi">
        <p className="muted">
          On Ko-fi, open <b>More</b>, then <b>API</b>, and paste the link into the box called <b>Webhook URL</b>. Press <b>Update</b>.
        </p>
        <div className="row">
          <OutsideLink href={KOFI_API_PAGE} label="Open Ko-fi's API page" ghost={false} />
        </div>
      </Step>
      <Step n={3} title="Send a test from Ko-fi">
        <p className="muted">The same Ko-fi page has a test button for donations. Press it: your Donation alert plays, and Ko-fi is connected.</p>
        <div className="row" role="status">
          <span className="dot warn" />
          <span className="small muted">Nothing from Ko-fi yet. This page changes by itself when something arrives.</span>
        </div>
      </Step>
    </ol>
  );
}

function StopSettingUp({ actions, offline }: KofiProps): ReactElement {
  const [ask, dialog, busy] = useDisconnect("kofi", actions);
  return (
    <div className="row don-foot">
      <div className="grow small muted">Stopping switches the link off. You can start again at any time.</div>
      <Button label="Stop setting up" variant="ghost" busy={busy} disabled={offline} onClick={() => void ask()} />
      {dialog}
    </div>
  );
}

function AboutRelay(): ReactElement {
  return (
    <div className="card col don-relay">
      <div className="row">
        <Icon name="shield" />
        <h2 className="sec-title">What the relay is</h2>
      </div>
      <p className="muted">
        Ko-fi can only send donations to an address on the internet, and your PC isn't one. So the link points at a small relay run by ShowSteward, which passes
        each donation straight on to this app. Ko-fi sends it more than an alert needs, such as email and postal addresses. The relay throws those away as they
        arrive and never stores them. It locks the rest so that only this app can read it: we can't. If ShowSteward is closed, the relay holds the donation for
        up to 72 hours and hands it over when you next open the app, then deletes it. The relay's backups go back 30 days, and what is in them stays locked.
      </p>
      <div className="row wrap">
        <Chip icon="eyeoff">Addresses thrown away</Chip>
        <Chip icon="lock">Only this app can read it</Chip>
        <Chip icon="clock">Held for 72 hours at most</Chip>
        <Chip icon="trash">Deleted after delivery</Chip>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- once it is connected

/** "The relay can't be reached", also while Ko-fi is still being waited for. */
export function RelayAway({ service, actions, offline }: Pick<KofiProps, "service" | "actions" | "offline">): ReactElement | null {
  const now = useNow(60_000);
  const [busy, run] = useBusy();
  if (service.status === "needs-you" || service.relay !== "offline") return null;
  return (
    <div role="status">
      <Banner
        tone="warn"
        icon="wifi"
        title="The relay can't be reached"
        text={relayAwayWords(service.checkedAt, now)}
        actions={<Button label="Try now" icon="refresh" size="sm" busy={busy} disabled={offline} onClick={() => void run(() => actions.retry("kofi"))} />}
      />
    </div>
  );
}

function LastEvent({ service }: { service: ServiceOf<"kofi"> }): ReactElement {
  const now = useNow(30_000);
  return <Banner tone="good" {...kofiLast(service, now)} asWritten className="don-words" />;
}

/** "Needs you" for Ko-fi. `openGeneral`: where "Update ShowSteward" is done, from a window that is not the Studio. */
export function NeedsYou({
  service,
  actions,
  offline,
  openGeneral = () => void (location.hash = "#general"),
}: Pick<KofiProps, "service" | "actions" | "offline"> & { openGeneral?: () => void }): ReactElement {
  const [busy, run] = useBusy();
  const [newLink, dialog, making] = useNewLink(actions);
  const fix = (): void => {
    if (service.needs === "new-link") void newLink();
    else if (service.needs === "update") openGeneral();
    else void run(() => actions.retry("kofi"));
  };
  return (
    <>
      <NeedsBanner service={service} busy={busy || making} offline={offline} onFix={fix} />
      {dialog}
    </>
  );
}

/** Copies the link, asking the Core for it unless it is on the page already. */
function useCopyLink(actions: KofiProps["actions"]): (link?: string) => Promise<void> {
  const bridge = useBridge();
  const toaster = useToaster();
  return async (known) => {
    try {
      const answer = known === undefined ? await bridge.request("donations.kofiLink", {}) : { ok: true as const, link: known };
      if (!answer.ok) return actions.refused(answer.message);
      if (await copyText(answer.link)) toaster.show({ kind: "done", title: "Link copied" });
      else actions.problem("The link could not be copied", "Try again.");
    } catch (err) {
      actions.problem("The link could not be copied", err);
    }
  };
}

function useNewLink(actions: KofiProps["actions"]): [ask: () => Promise<void>, dialog: ReactNode, busy: boolean] {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, dialog] = useConfirm();
  const [busy, run] = useBusy();
  const make = async (): Promise<void> => {
    try {
      const made = await bridge.request("donations.kofiNewLink", {});
      if (made.ok) toaster.show({ kind: "done", title: "New link made. Paste it into Ko-fi to finish." });
      else actions.refused(made.message);
    } catch (err) {
      actions.problem("A new link could not be made", err);
    }
  };
  const ask = async (): Promise<void> => {
    const sure = await confirm({
      title: "Make a new Ko-fi link?",
      body: "The current link stops working straight away. Donations won't reach ShowSteward until you paste the new link into Ko-fi, so it is best done when you are not live.",
      confirmLabel: "Make a new link",
      cancelLabel: "Keep the current link",
      tone: "primary",
    });
    if (sure) await run(make);
  };
  return [ask, dialog, busy];
}

function LinkCard({ actions, offline }: KofiProps): ReactElement {
  const copy = useCopyLink(actions);
  const [copying, run] = useBusy();
  const [newLink, newDialog, making] = useNewLink(actions);
  const [disconnect, offDialog, leaving] = useDisconnect("kofi", actions);
  const row = (title: string, text: string, control: ReactElement): ReactElement => <SettingRow title={title} text={text} control={control} />;
  return (
    <div className="card setting-list">
      {row(
        "Your Ko-fi link",
        "The one you pasted into Ko-fi. Treat it like a password.",
        <Button label="Copy" icon="copy" busy={copying} disabled={offline} onClick={() => void run(() => copy())} />,
      )}
      {row(
        "Make a new link",
        "Do this if the link may have been seen by someone else. The old one stops working straight away, and you paste the new one into Ko-fi.",
        <Button label="Make a new link" busy={making} disabled={offline} onClick={() => void newLink()} />,
      )}
      {row(
        "Donations that arrived while the app was closed",
        "What happens to the ones the relay was holding.",
        <a className="btn ghost sm" href={TAKING_TURNS}>
          Set in Taking turns
        </a>,
      )}
      {row(
        "Disconnect Ko-fi",
        DISCONNECT_WORDS.kofi.line,
        <Button label="Disconnect" variant="danger" size="sm" busy={leaving} disabled={offline} onClick={() => void disconnect()} />,
      )}
      {newDialog}
      {offDialog}
    </div>
  );
}
