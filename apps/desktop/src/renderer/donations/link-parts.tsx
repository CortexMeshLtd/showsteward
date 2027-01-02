/**
 * The pages of the services a link of ShowSteward's is pasted into: Ko-fi (S-08), Throne (S-08-throne, decision 110) and Buy Me a
 * Coffee (S-08-bmac, decision 111). Make a link, paste it, and then the page as it stays: the first message moves it from waiting to connected by itself. What differs
 * is in each page (kofi-page.tsx, throne-page.tsx, bmac-page.tsx) and in PASTE_WORDS.
 *
 * The link is as good as a password. It is asked for when a page shows or copies it and is kept in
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
import { DISCONNECT_WORDS, kofiLast, PASTE_WORDS, refusalWords, relayAwayWords, SERVICE_LOOK, type PastedId, type PastedService } from "./donations-format.js";
import { NeedsBanner, RecentEvents, RelayWaits, ServiceHead, SettingsCard, useDisconnect, type PageProps } from "./service-parts.js";
import type { DonationActions } from "./use-donations.js";

type LinkProps = PageProps<PastedService>;

/** What the Core is asked for each one's link, and for a new one. */
const ASKS = {
  kofi: { link: "donations.kofiLink", fresh: "donations.kofiNewLink" },
  throne: { link: "donations.throneLink", fresh: "donations.throneNewLink" },
  bmac: { link: "donations.bmacLink", fresh: "donations.bmacNewLink" },
} as const satisfies Record<PastedId, { link: string; fresh: string }>;

/**
 * One service's page. `steps`: what to do with the link while its first message is waited for. `plays`: what its alerts say,
 * once it is connected. `relayStays`: "What the relay is" is there then too.
 */
export function LinkPage({
  steps,
  plays,
  relayStays = false,
  ...props
}: LinkProps & { steps: ReactNode; plays?: ReactNode; relayStays?: boolean }): ReactElement {
  const { service, state, actions, offline, heading } = props;
  const { status, provider } = service;
  const head = <ServiceHead service={service} heading={heading} />;

  if (status === "off")
    return (
      <>
        {head}
        <PageColumns>
          <MakeLink {...props} />
          <AboutRelay provider={provider} />
        </PageColumns>
      </>
    );
  if (status === "connecting")
    return (
      <>
        {head}
        <PageColumns>
          <RelayAway service={service} actions={actions} offline={offline} />
          {steps}
          <AboutRelay provider={provider} />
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
        {status === "on" && plays}
        {status === "on" && (
          <RecentEvents
            service={service}
            waiting={state.waiting}
            actions={actions}
            offline={offline}
            notes={service.provider === "bmac" ? service.notes : undefined}
          />
        )}
        <LinkCard {...props} />
        {status === "on" && relayStays && <AboutRelay provider={provider} />}
      </PageColumns>
    </>
  );
}

// ---------------------------------------------------------------- setting up

function MakeLink({ service, actions, offline }: LinkProps): ReactElement {
  const bridge = useBridge();
  const [busy, run] = useBusy();
  const { provider } = service;
  const { name } = SERVICE_LOOK[provider];
  const waits = `don-${provider}-waits`;
  const make = async (): Promise<void> => {
    try {
      // The next page asks for the link itself: this one has no use for it.
      const made = await bridge.request(ASKS[provider].link, {});
      if (!made.ok) actions.refused(made.message);
    } catch (err) {
      actions.problem("The link could not be made", err);
    }
  };
  return (
    <div className="card col don-connect">
      <h2 className="sec-title">Connect {name}</h2>
      <p className="muted">
        ShowSteward makes a link for you, and you paste it into {name}. There is no sign-in, and your {name} password isn't needed.
      </p>
      <div className="row">
        <Button
          label="Make my link"
          variant="primary"
          busy={busy}
          disabled={offline || !service.relayReady}
          aria-describedby={service.relayReady ? undefined : waits}
          onClick={() => void run(make)}
        />
        {!service.relayReady && <RelayWaits id={waits} />}
      </div>
    </div>
  );
}

/** One of the numbered steps of pasting the link. */
export function Step({ n, title, children }: { n: number; title: string; children: ReactNode }): ReactElement {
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
export function useServiceLink(provider: PastedId, offline: boolean): { link: string | null; problem: string | null; again: () => void } {
  const bridge = useBridge();
  const [link, setLink] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (offline) return;
    let live = true;
    setProblem(null);
    bridge.request(ASKS[provider].link, {}).then(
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
  }, [bridge, provider, asked, offline]);
  return { link, problem: link === null ? problem : null, again: () => setAsked((n) => n + 1) };
}

/** The link in its box, with Copy; or why there is none, with Try again. */
export function LinkBox({
  provider,
  shown: { link, problem, again },
  actions,
}: {
  provider: PastedId;
  shown: ReturnType<typeof useServiceLink>;
  actions: DonationActions;
}): ReactElement {
  const copy = useCopyLink(provider, actions);
  if (problem !== null) return <NoLink problem={problem} onAgain={again} />;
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

export function NoLink({ problem, onAgain }: { problem: string; onAgain: () => void }): ReactElement {
  return (
    <div role="alert">
      <Banner tone="warn" {...refusalWords(problem)} asWritten actions={<Button label="Try again" size="sm" onClick={onAgain} />} />
    </div>
  );
}

function StopSettingUp({ service, actions, offline }: LinkProps): ReactElement {
  const [ask, dialog, busy] = useDisconnect(service.provider, actions);
  return (
    <div className="row don-foot">
      <div className="grow small muted">Stopping switches the link off. You can start again at any time.</div>
      <Button label="Stop setting up" variant="ghost" busy={busy} disabled={offline} onClick={() => void ask()} />
      {dialog}
    </div>
  );
}

function AboutRelay({ provider }: { provider: PastedId }): ReactElement {
  const { relay, checked } = PASTE_WORDS[provider];
  return (
    <div className="card col don-relay">
      <div className="row">
        <Icon name="shield" />
        <h2 className="sec-title">What the relay is</h2>
      </div>
      <p className="muted">{relay}</p>
      <div className="row wrap">
        <Chip icon={checked.icon}>{checked.text}</Chip>
        <Chip icon="lock">Only this app can read it</Chip>
        <Chip icon="clock">Held for 72 hours at most</Chip>
        <Chip icon="trash">Deleted after delivery</Chip>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- once it is connected

/** "The relay can't be reached", also while the first message is still waited for. */
export function RelayAway({ service, actions, offline }: Pick<LinkProps, "service" | "actions" | "offline">): ReactElement | null {
  const now = useNow(60_000);
  const [busy, run] = useBusy();
  if (service.status === "needs-you" || service.relay !== "offline") return null;
  return (
    <div role="status">
      <Banner
        tone="warn"
        icon="wifi"
        title="The relay can't be reached"
        text={relayAwayWords(service.checkedAt, now, service.provider)}
        actions={
          <Button label="Try now" icon="refresh" size="sm" busy={busy} disabled={offline} onClick={() => void run(() => actions.retry(service.provider))} />
        }
      />
    </div>
  );
}

function LastEvent({ service }: Pick<LinkProps, "service">): ReactElement {
  const now = useNow(30_000);
  return <Banner tone="good" {...kofiLast(service, now)} asWritten className="don-words" />;
}

/** "Needs you". `openGeneral`: where "Update ShowSteward" is done, from a window that is not the Studio. */
export function NeedsYou({
  service,
  actions,
  offline,
  openGeneral = () => void (location.hash = "#general"),
}: Pick<LinkProps, "service" | "actions" | "offline"> & { openGeneral?: () => void }): ReactElement {
  const [busy, run] = useBusy();
  const [newLink, dialog, making] = useNewLink(service.provider, actions);
  const fix = (): void => {
    if (service.needs === "new-link") void newLink();
    else if (service.needs === "update") openGeneral();
    else void run(() => actions.retry(service.provider));
  };
  return (
    <>
      <NeedsBanner service={service} busy={busy || making} offline={offline} onFix={fix} />
      {dialog}
    </>
  );
}

/** Copies the link, asking the Core for it unless it is on the page already. */
function useCopyLink(provider: PastedId, actions: DonationActions): (link?: string) => Promise<void> {
  const bridge = useBridge();
  const toaster = useToaster();
  return async (known) => {
    try {
      const answer = known === undefined ? await bridge.request(ASKS[provider].link, {}) : { ok: true as const, link: known };
      if (!answer.ok) return actions.refused(answer.message);
      if (await copyText(answer.link)) toaster.show({ kind: "done", title: "Link copied" });
      else actions.problem("The link could not be copied", "Try again.");
    } catch (err) {
      actions.problem("The link could not be copied", err);
    }
  };
}

function useNewLink(provider: PastedId, actions: DonationActions): [ask: () => Promise<void>, dialog: ReactNode, busy: boolean] {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, dialog] = useConfirm();
  const [busy, run] = useBusy();
  const { name } = SERVICE_LOOK[provider];
  const { Things } = PASTE_WORDS[provider];
  const make = async (): Promise<void> => {
    try {
      const made = await bridge.request(ASKS[provider].fresh, {});
      if (made.ok) toaster.show({ kind: "done", title: `New link made. Paste it into ${name} to finish.` });
      else actions.refused(made.message);
    } catch (err) {
      actions.problem("A new link could not be made", err);
    }
  };
  const ask = async (): Promise<void> => {
    const sure = await confirm({
      title: `Make a new ${name} link?`,
      body: `The current link stops working straight away. ${Things} won't reach ShowSteward until you paste the new link into ${name}, so it is best done when you are not live.`,
      confirmLabel: "Make a new link",
      cancelLabel: "Keep the current link",
      tone: "primary",
    });
    if (sure) await run(make);
  };
  return [ask, dialog, busy];
}

function LinkCard({ service, actions, offline }: LinkProps): ReactElement {
  const { provider } = service;
  const { name } = SERVICE_LOOK[provider];
  const { Things, link, newLink: newLinkText } = PASTE_WORDS[provider];
  const copy = useCopyLink(provider, actions);
  const [copying, run] = useBusy();
  const [newLink, newDialog, making] = useNewLink(provider, actions);
  const [disconnect, offDialog, leaving] = useDisconnect(provider, actions);
  const row = (title: string, text: string, control: ReactElement): ReactElement => <SettingRow title={title} text={text} control={control} />;
  return (
    <div className="card setting-list">
      {row(`Your ${name} link`, link, <Button label="Copy" icon="copy" busy={copying} disabled={offline} onClick={() => void run(() => copy())} />)}
      {row("Make a new link", newLinkText, <Button label="Make a new link" busy={making} disabled={offline} onClick={() => void newLink()} />)}
      {row(
        `${Things} that arrived while the app was closed`,
        "What happens to the ones the relay was holding.",
        <a className="btn ghost sm" href={TAKING_TURNS}>
          Set in Taking turns
        </a>,
      )}
      {row(
        `Disconnect ${name}`,
        DISCONNECT_WORDS[provider].line,
        <Button label="Disconnect" variant="danger" size="sm" busy={leaving} disabled={offline} onClick={() => void disconnect()} />,
      )}
      {newDialog}
      {offDialog}
    </div>
  );
}
