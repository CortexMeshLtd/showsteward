/**
 * What the donation services share (milestone M10, decision record 51).
 *
 * An adapter knows one service: how to connect, how to hear about a donation, and how to read it.
 * It hands each donation to the sink as an IncomingDonation and knows nothing else. The framework
 * (donations.ts) does the rest the same way for all of them: repeats, donations made while ShowSteward
 * was closed, the smallest amount, the list of the last 30 days, and the event that plays the alert
 * and runs the rules. A donation from before the service was connected is never handed over: each
 * adapter asks its service only for what came after.
 */
import type { DonationKind, DonationOutcome, DonationProviderId, DonationService, DonationStatus, Money } from "@showsteward/protocol";

export interface IncomingDonation {
  /** The service's own id for it, the same each time it is seen. Repeats are dropped by this. */
  key: string;
  kind: DonationKind;
  /** When it was made, by this PC's clock: turned into it with the service's own time now, as either may be wrong. Decides "while ShowSteward was closed". */
  at: number;
  /** null when the donor asked to stay private; the framework says "Someone" and drops the message. */
  donorName: string | null;
  amount: number;
  /** null when the service does not say (DonorDrive): the streamer's own currency is used. */
  currency: Money["currency"] | null;
  message: string;
  /** Memberships. */
  tier?: string;
  first?: boolean;
  /** Shop orders: how many things. Gifts to chat: how many gifts. */
  items?: number;
  /** Gifts to chat: what was bought. */
  item?: string;
  charity?: string;
  /**
   * Patreon and Fourthwall (decision record 65): the name shown in place of the supporter's, because the streamer
   * switched on "Hide supporters' names" or the patron hides who they are. Unlike a private donor, the message is kept.
   */
  nameHidden?: string;
  /** Only listed and counted, with this reason: no alert plays and no rule runs (Fourthwall's catch-up). */
  listOnly?: string;
  /** The service's own test button sent it. It plays like a real one and is marked Test in the lists. */
  test: boolean;
}

export interface DonationSink {
  /** Returns once it is kept, so an adapter may then tell the service or the relay it is done with it. */
  receive(donation: IncomingDonation): Promise<void>;
  /** The adapter's state changed: the framework asks for it again. */
  changed(): void;
  /** This many were lost before they could be collected (the relay held too many, or for too long). */
  missed?(count: number): void;
}

/** What only the adapter knows about its service. The framework adds the settings, the last donation and the counts. */
type Own<P extends DonationProviderId> = Omit<
  Extract<DonationService, { provider: P }>,
  "playAlerts" | "hideNames" | "smallest" | "last" | "changes" | "thisMonth" | "missedThisMonth" | "connectedAt"
>;
export type AdapterState<P extends DonationProviderId = DonationProviderId> = P extends DonationProviderId ? Own<P> : never;

export interface DonationAdapter<P extends DonationProviderId = DonationProviderId> {
  readonly provider: P;
  state(): AdapterState<P>;
  /** Which account, campaign or page it follows, by an id that is no secret: another one counts as newly connected. */
  connectedTo?(): string;
  /** Connects again if it was connected. Never waits for the network: the state says how it goes. */
  start(sink: DonationSink): Promise<void>;
  stop(): Promise<void>;
  /** Tries now instead of at the next retry. */
  retry(): void;
  /** Forgets the service, its keys and its settings. Refused only with a reason the streamer can act on. */
  disconnect(): Promise<DonationOutcome>;
}

export const OFF_STATE = { status: "off" as DonationStatus, problem: null, account: "", checkedAt: null };
