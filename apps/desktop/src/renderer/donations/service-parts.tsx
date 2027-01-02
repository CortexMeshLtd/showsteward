/**
 * What the pages of every donation service share (S-07, S-08): the heading with its chip, the three
 * settings, the campaign and its total, recent events, and Disconnect.
 *
 * Names, messages and campaign titles were typed by strangers: they are only ever drawn as text.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode, type Ref } from "react";
import {
  RELAY_WAITING_WORDS,
  type DonationCampaign,
  type DonationProviderId,
  type DonationRecord,
  type DonationService,
  type DonationsState,
  type SupporterNote,
  isSupporterProvider,
} from "@showsteward/protocol";
import {
  Banner,
  Button,
  buttonClass,
  Chip,
  Icon,
  PageHeader,
  Progress,
  SettingRow,
  Switch,
  useBusy,
  useConfirm,
  useToaster,
  type SettingNames,
} from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { useNow } from "../connections/use-now.js";
import { musicFailure as failure } from "../music/failure.js";
import { usePatchSaver } from "../music/patch-saver.js";
import { Artwork } from "../music/shared.js";
import { useSavedText } from "../shell/saved-text.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import {
  aboutService,
  campaignShare,
  COMING_SOON,
  comingSoonWords,
  connectedWords,
  currencyChoices,
  DISCONNECT_WORDS,
  HIDE_NAMES_WORDS,
  momentWords,
  moneyWords,
  NEEDS_WORDS,
  NOTE_ICON,
  readMoney,
  recentLines,
  recordDetail,
  recordLook,
  recordTitle,
  SERVICE_LOOK,
  settingsWords,
  sharedReasons,
  statusChip,
  TEST_KINDS,
  troubleWords,
} from "./donations-format.js";
import type { DonationActions } from "./use-donations.js";

export interface PageProps<S extends DonationService = DonationService> {
  service: S;
  state: DonationsState;
  actions: DonationActions;
  /** The background service can't be asked now. */
  offline: boolean;
  heading: Ref<HTMLHeadingElement>;
}

/**
 * Ko-fi and Tiltify until ShowSteward's relay is online (RELAY_ONLINE): said beside the button that can't be pressed
 * yet, as Home Assistant's sign-in says it waits for the website. `id`: for that button's aria-describedby.
 */
export function RelayWaits({ id }: { id: string }): ReactElement {
  return (
    <span className="small dim don-relay-waits" id={id}>
      {RELAY_WAITING_WORDS}
    </span>
  );
}

export function ServiceArt({ provider, size }: { provider: DonationProviderId; size: number }): ReactElement {
  const { name, icon, tone } = SERVICE_LOOK[provider];
  return <Artwork of={name} tone={tone || "plain"} icon={icon} size={size} iconSize={size < 40 ? "sm" : undefined} />;
}

export function StatusPill({ service }: { service: DonationService }): ReactElement {
  const { tone, icon, text } = statusChip(service);
  return (
    <Chip tone={tone} icon={icon}>
      {text}
    </Chip>
  );
}

/** Decision 65: a service that can't be connected yet says so, in place of its status. */
export function SoonPill(): ReactElement {
  return <Chip icon="clock">{COMING_SOON}</Chip>;
}

export function ServiceHead({
  service,
  heading,
  soon = false,
}: {
  service: DonationService;
  heading: Ref<HTMLHeadingElement>;
  /** "Coming soon" (SERVICE_READY): the pill says so, in place of its status. */
  soon?: boolean;
}): ReactElement {
  const { name } = SERVICE_LOOK[service.provider];
  return (
    <PageHeader
      title={name}
      headingRef={heading}
      crumbs={studioCrumbs("integrations", { label: name })}
      lead={aboutService(service)}
      className="don-head"
      art={<ServiceArt provider={service.provider} size={48} />}
      actions={<span role="status">{soon ? <SoonPill /> : <StatusPill service={service} />}</span>}
    />
  );
}

// ---------------------------------------------------------------- when something is wrong

/** "Trying again": since when, why, and a way to try at once. */
export function TroubleBanner({ service, actions, offline }: Pick<PageProps, "service" | "actions" | "offline">): ReactElement | null {
  const now = useNow(60_000);
  const [busy, run] = useBusy();
  if (service.status !== "trouble") return null;
  return (
    <div role="status">
      <Banner
        tone="warn"
        icon="wifi"
        {...troubleWords(service, now)}
        asWritten
        actions={
          <Button label="Try now" icon="refresh" size="sm" busy={busy} disabled={offline} onClick={() => void run(() => actions.retry(service.provider))} />
        }
      />
    </div>
  );
}

/** "Needs you": what happened, in the Core's words, and the button that puts it right. */
export function NeedsBanner({
  service,
  busy,
  offline,
  onFix,
}: {
  service: DonationService;
  busy?: boolean;
  offline: boolean;
  onFix: () => void;
}): ReactElement | null {
  if (service.status !== "needs-you") return null;
  const { name } = SERVICE_LOOK[service.provider];
  const words = service.needs ? NEEDS_WORDS[service.needs] : null;
  return (
    <div role="alert">
      <Banner
        tone="warn"
        title={words?.title(name) ?? `${name} needs you`}
        text={service.problem}
        asWritten
        actions={words && <Button label={words.button} size="sm" variant="primary" busy={busy} disabled={offline} onClick={onFix} />}
      />
    </div>
  );
}

// ---------------------------------------------------------------- the settings

/** An amount typed as money: "£1.00" until it is typed in, and again once it is left. */
function SmallestBox({
  id,
  names,
  service,
  currency,
  actions,
  offline,
  title,
}: Omit<PageProps, "state" | "heading"> & { id: string; names: SettingNames; currency: string; title: string }) {
  const { provider, smallest } = service;
  const box = useSavedText(
    moneyWords({ value: smallest, currency }),
    async (typed) => {
      const value = readMoney(typed);
      if (value === null) return `Type an amount, such as ${moneyWords({ value: 1, currency })}.`;
      try {
        await actions.save(provider, { smallest: value });
        return null;
      } catch (err) {
        return failure(err);
      }
    },
    title,
  );
  return (
    <span className="don-amount">
      <input
        id={id}
        className="input num"
        inputMode="decimal"
        autoComplete="off"
        aria-labelledby={names["aria-labelledby"]}
        aria-describedby={[names["aria-describedby"], box.error ? `${id}-wrong` : null].filter(Boolean).join(" ") || undefined}
        aria-invalid={box.error ? "true" : undefined}
        disabled={offline}
        {...box.bind}
      />
      {box.error && (
        <span id={`${id}-wrong`} className="don-wrong" role="alert">
          {box.error}
        </span>
      )}
    </span>
  );
}

/** The services with a "Hide supporters' names" switch (decision record 65). */
const HIDES_NAMES: readonly DonationProviderId[] = ["streamlabs", "patreon", "fourthwall", "throne", "bmac"];

/** Whether the alert plays, the smallest amount, whose names are hidden, and "Send a test". Throne's gifts have no amounts here (decision 110). */
export function SettingsCard({ service, state, actions, offline, noTest }: Omit<PageProps, "heading"> & { noTest?: boolean }): ReactElement {
  const id = useId();
  const { provider } = service;
  const { currency } = state;
  const { name } = SERVICE_LOOK[provider];
  const words = settingsWords(provider);
  const kinds = TEST_KINDS[provider];
  const saver = usePatchSaver<{ playAlerts: boolean; hideNames: boolean }>(
    (patch) => actions.save(provider, patch),
    (err) => actions.problem("Not saved", err),
  );
  const gifts = provider === "throne";
  const [chosen, setChosen] = useState(0);
  const kind = kinds[chosen] ?? { value: "donation", label: "Donation" };
  const [amount, setAmount] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const [busy, run] = useBusy();

  const test = (): void => {
    if (gifts) return void run(() => actions.test(provider, kind, 5, "Test gift played"));
    const value = amount === null ? 5 : readMoney(amount);
    if (value === null || value <= 0) return setWrong(true);
    setAmount(moneyWords({ value, currency }));
    void run(() => actions.test(provider, kind, value));
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (!busy) test();
  };

  return (
    <div className="card setting-list">
      <SettingRow
        toggles
        title={words.play}
        text={words.playText}
        control={(names) => (
          <Switch {...names} on={saver.waiting.playAlerts ?? service.playAlerts} disabled={offline} onChange={(playAlerts) => saver.change({ playAlerts })} />
        )}
      />
      {!gifts && (
        <SettingRow
          title={words.smallest}
          text="Smaller ones still appear in Activity."
          control={(names) => (
            // In another currency it is another box: what was typed was not meant in the new one.
            <SmallestBox
              key={currency}
              id={`${id}-smallest`}
              names={names}
              service={service}
              currency={currency}
              actions={actions}
              offline={offline}
              title="The smallest amount"
            />
          )}
        />
      )}
      {HIDES_NAMES.includes(provider) && (
        <SettingRow
          toggles
          title="Hide supporters' names"
          text={
            isSupporterProvider(provider)
              ? HIDE_NAMES_WORDS[provider]
              : gifts
                ? 'Every gift is from "Someone", on stream and here.'
                : provider === "bmac"
                  ? 'Every payment is from "Someone", on stream and here.'
                  : `Anyone who gives through ${name} from now on is kept as "Someone", so no alert, list or rule shows their name. Their message still shows.`
          }
          control={(names) => (
            <Switch {...names} on={saver.waiting.hideNames ?? service.hideNames} disabled={offline} onChange={(hideNames) => saver.change({ hideNames })} />
          )}
        />
      )}
      {!noTest && (
        <SettingRow
          title="Send a test"
          text={words.testText}
          control={(names) => (
            <span className="row">
              {kinds.length > 1 && (
                <select className="select don-kind" aria-label="What to test" value={chosen} onChange={(event) => setChosen(Number(event.currentTarget.value))}>
                  {kinds.map((k, i) => (
                    <option key={k.label} value={i}>
                      {k.label}
                    </option>
                  ))}
                </select>
              )}
              {!gifts && (
                <span className="don-amount">
                  <input
                    id={`${id}-test`}
                    className="input num"
                    inputMode="decimal"
                    autoComplete="off"
                    aria-labelledby={names["aria-labelledby"]}
                    aria-describedby={[names["aria-describedby"], wrong ? `${id}-test-wrong` : null].filter(Boolean).join(" ") || undefined}
                    aria-invalid={wrong ? "true" : undefined}
                    value={amount ?? moneyWords({ value: 5, currency })}
                    onChange={(event) => {
                      setAmount(event.currentTarget.value);
                      setWrong(false);
                    }}
                    onKeyDown={onKeyDown}
                  />
                  {wrong && (
                    <span id={`${id}-test-wrong`} className="don-wrong" role="alert">
                      Type an amount above 0.
                    </span>
                  )}
                </span>
              )}
              <Button label="Test" icon="play" busy={busy} disabled={offline} onClick={test} />
            </span>
          )}
        />
      )}
    </div>
  );
}

/** The streamer's currency: one setting, on S-06 and beside DonorDrive's address (S-07, W-15). */
export function CurrencySelect({
  currency,
  actions,
  offline,
  ...rest
}: {
  /** undefined until it is known. */
  currency: string | undefined;
  actions: DonationActions;
  offline: boolean;
  className: string;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
}): ReactElement {
  const saver = usePatchSaver<{ currency: string }>(
    async ({ currency }) => {
      if (currency) await actions.setCurrency(currency);
    },
    (err) => actions.problem("Not saved", err),
  );
  const value = saver.waiting.currency ?? currency ?? "GBP";
  return (
    <select {...rest} value={value} disabled={offline || currency === undefined} onChange={(event) => saver.change({ currency: event.currentTarget.value })}>
      {currencyChoices(value).map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </select>
  );
}

// ---------------------------------------------------------------- the campaign

export function OutsideLink({ href, label, ghost = true }: { href: string; label: string; ghost?: boolean }): ReactElement {
  return (
    <a className={buttonClass({ variant: ghost ? "ghost" : "default", size: ghost ? "sm" : "md" })} href={href} target="_blank" rel="noopener noreferrer">
      <Icon name="external" size="sm" />
      <span>{label}</span>
    </a>
  );
}

/** The campaign followed: its total, its milestones, and "Add a goal bar". `children`: the buttons beside its name. */
export function CampaignCard({
  provider,
  campaign,
  line,
  actions,
  offline,
  children,
}: {
  provider: DonationProviderId;
  campaign: DonationCampaign;
  line: string;
  actions: DonationActions;
  offline: boolean;
  children: ReactNode;
}): ReactElement {
  const [busy, run] = useBusy();
  const { raised, goal, milestones } = campaign;
  const share = campaignShare(campaign);
  const words = goal ? `${moneyWords(raised)} of ${moneyWords(goal)}` : `${moneyWords(raised)} raised`;
  return (
    <div className="card col don-campaign">
      <div className="row wrap">
        <div className="grow">
          <b className="don-words">{campaign.name}</b>
          <div className="small muted">{line}</div>
        </div>
        {children}
      </div>
      <div>
        <div className="row don-raised">
          <b className="grow num">{moneyWords(raised)}</b>
          <span className="muted num">{goal ? `of ${moneyWords(goal)}` : "raised"}</span>
        </div>
        {share !== null && <Progress value={share} label={words} />}
      </div>
      {milestones.length > 0 && (
        <div className="col don-milestones">
          <h4>Milestones</h4>
          {milestones.map((milestone, i) => {
            const reached = raised.value >= milestone.amount.value;
            return (
              <div className="row small" key={i}>
                <Icon name={reached ? "check" : "flag"} size="sm" className={reached ? "don-good" : undefined} />
                <span className="grow don-words">{milestone.name}</span>
                {reached && <span className="sr-only">Reached</span>}
                <span className="muted num">{moneyWords(milestone.amount)}</span>
              </div>
            );
          })}
        </div>
      )}
      <div className="row">
        <span className="grow small muted">Put this total on stream as a goal bar.</span>
        <Button
          label="Add a goal bar"
          icon="flag"
          size="sm"
          busy={busy}
          disabled={offline}
          onClick={() => void run(() => actions.addGoalBar(provider, campaign.name))}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- recent events

const FIRST = 20;
const MORE = 100;
const MOST = 500;

/** The last 30 days, read again whenever something arrives or one is decided. */
function useRecent(service: DonationService, waiting: number, limit: number): { events: readonly DonationRecord[]; more: boolean } | null {
  const bridge = useBridge();
  const [events, setEvents] = useState<readonly DonationRecord[] | null>(null);
  const { provider, changes, connectedAt } = service;
  const changed = JSON.stringify([changes, connectedAt, waiting]);
  useEffect(() => {
    let live = true;
    bridge.request("donations.recent", { provider, limit: Math.min(MOST, limit + 1) }).then(
      (answer) => {
        if (live) setEvents(answer.events);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge, provider, limit, changed]);
  return events && { events: events.slice(0, limit), more: events.length > limit };
}

/** S-08, S-08-throne and S-08-bmac have no "Connected" line: the first message is where the list starts. */
const STARTS_WITH_A_MESSAGE: readonly DonationProviderId[] = ["kofi", "throne", "bmac"];

export function RecentEvents({
  service,
  waiting,
  actions,
  offline,
  ifAny,
  notes,
  footnote,
}: {
  service: DonationService;
  waiting: number;
  actions: DonationActions;
  offline: boolean;
  /** Shown only once something has arrived. */
  ifAny?: boolean;
  /** Patreon, Fourthwall and Buy Me a Coffee: what supporters did that is no payment, among the events. */
  notes?: readonly SupporterNote[];
  /** A line under the list. */
  footnote?: string;
}): ReactElement | null {
  const id = useId();
  const [limit, setLimit] = useState(FIRST);
  const recent = useRecent(service, waiting, limit);
  const now = useNow(60_000);
  const [replaying, setReplaying] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const toaster = useToaster();
  if (!recent) return null;
  const lines = recentLines(recent.events, STARTS_WITH_A_MESSAGE.includes(service.provider) ? null : service.connectedAt, now, recent.more, notes);
  if (ifAny && recent.events.length === 0 && !notes?.length) return null;
  // UX-150: a reason several events share is said once, above the list.
  const shared = sharedReasons(recent.events);
  const saidAbove = new Set(shared.map((r) => r.reason));
  const replayAll = async (key: string, ids: readonly string[]): Promise<void> => {
    setReplaying(key);
    try {
      for (const id of ids) await actions.replay(id, true);
      toaster.show({ kind: "done", title: ids.length === 1 ? "Replaying alert" : `Replaying ${ids.length} alerts` });
    } finally {
      setReplaying(null);
    }
  };
  return (
    <section className="sec" aria-labelledby={id}>
      <div className="sec-head">
        <h2 id={id}>Recent events</h2>
        <span className="small dim">Stored locally on this PC for 30 days. We have no access to it.</span>
      </div>
      {shared.map((r) => (
        <Banner
          key={r.reason}
          tone="warn"
          className="don-shared"
          title={r.title}
          text={r.text}
          asWritten
          actions={
            r.replay.length > 0 && (
              <Button
                label="Replay them"
                size="sm"
                busy={replaying === r.reason}
                disabled={offline || replaying !== null}
                onClick={() => void replayAll(r.reason, r.replay)}
              />
            )
          }
        />
      ))}
      <div className="panel">
        <div className="list" role="list" ref={list} tabIndex={-1}>
          {lines.length === 0 && <p className="panel-body muted">Nothing yet.</p>}
          {lines.map((line) => {
            if (line.kind === "connected")
              return (
                <div className="item" role="listitem" key="connected">
                  <Icon name="plug" className="dim" />
                  <div className="grow">
                    <div className="t">Connected</div>
                    <div className="s">{connectedWords(line.at, now)}</div>
                  </div>
                </div>
              );
            if (line.kind === "note")
              return (
                <div className="item don-event" role="listitem" key={`note-${line.note.id}`} data-outcome="listed">
                  <Icon name={NOTE_ICON[line.note.icon]} className="dim" />
                  <div className="grow">
                    <div className="t don-words">{line.note.text}</div>
                    <div className="s don-words">{capitalFirst(momentWords(line.note.at, now))}</div>
                  </div>
                  <Chip>Listed only</Chip>
                </div>
              );
            const { record } = line;
            const look = recordLook(record);
            const title = recordTitle(record);
            return (
              <div className="item don-event" role="listitem" key={record.id} data-outcome={record.outcome}>
                <Icon name={look.icon} className={look.tone === "good" ? "don-good" : "dim"} />
                <div className="grow">
                  <div className="t don-words">{title}</div>
                  <div className="s don-words">{recordDetail(record, now, saidAbove)}</div>
                </div>
                <Chip tone={look.chip.tone}>{look.chip.text}</Chip>
                {look.replay && (
                  <Button
                    label="Replay"
                    variant="ghost"
                    size="sm"
                    aria-label={`Replay ${title}`}
                    busy={replaying === record.id}
                    disabled={offline}
                    onClick={() => {
                      setReplaying(record.id);
                      void actions.replay(record.id).finally(() => setReplaying(null));
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
      {footnote && <p className="small muted don-foot-note">{footnote}</p>}
      {recent.more && limit < MOST - 1 && (
        <div className="row don-more">
          <Button
            label="Show more"
            variant="ghost"
            size="sm"
            onClick={() => {
              setLimit((n) => Math.min(MOST - 1, n + MORE));
              list.current?.focus({ preventScroll: true });
            }}
          />
        </div>
      )}
    </section>
  );
}

const capitalFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

// ---------------------------------------------------------------- disconnect

/** Asks, then disconnects. Resolves true once it has been done. */
export function useDisconnect(provider: DonationProviderId, actions: DonationActions): [ask: () => Promise<boolean>, dialog: ReactNode, busy: boolean] {
  const [confirm, dialog] = useConfirm();
  const [busy, run] = useBusy();
  const { body, done } = DISCONNECT_WORDS[provider];
  const ask = async (): Promise<boolean> =>
    (await confirm({
      title: `Disconnect ${SERVICE_LOOK[provider].name}?`,
      body,
      confirmLabel: "Disconnect",
      cancelLabel: "Stay connected",
    })) && run(() => actions.disconnect(provider, done));
  return [ask, dialog, busy];
}

export function DisconnectRow({ provider, actions, offline }: { provider: DonationProviderId; actions: DonationActions; offline: boolean }): ReactElement {
  const [ask, dialog, busy] = useDisconnect(provider, actions);
  return (
    <div className="row don-foot">
      <div className="grow small muted">{DISCONNECT_WORDS[provider].line}</div>
      <Button label="Disconnect" variant="danger" busy={busy} disabled={offline} onClick={() => void ask()} />
      {dialog}
    </div>
  );
}

/**
 * A service's page while it is "Coming soon" (decision record 65, SERVICE_READY): greyed, with what it will
 * do and a Connect that does nothing. It beats the relay's words, which would only say the same thing later.
 */
export function ComingSoonPage({ service, actions, offline, heading }: Pick<PageProps, "service" | "actions" | "offline" | "heading">): ReactElement {
  const { provider } = service;
  const { name, offer } = SERVICE_LOOK[provider];
  const words = `don-soon-${provider}`;
  return (
    <>
      <ServiceHead service={service} heading={heading} soon />
      <div className="card col don-connect don-soon" data-soon="true">
        <h2 className="sec-title">Connect {name}</h2>
        <p className="muted">{offer}</p>
        <div className="row wrap">
          <Button label="Connect" variant="primary" disabled aria-describedby={words} />
          <span className="small muted" id={words}>
            {comingSoonWords(name)}
          </span>
        </div>
      </div>
      {/* Connected before it was greyed: it can still be taken away. */}
      {service.status !== "off" && <DisconnectRow provider={provider} actions={actions} offline={offline} />}
    </>
  );
}
