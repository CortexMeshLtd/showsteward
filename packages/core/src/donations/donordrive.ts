/**
 * DonorDrive (S-07, decision record 51), the system behind Extra Life and other charities' fundraising
 * events: follows one person's or team's public page. No sign-in.
 *
 * Their rules, checked on 2026-12-20 (docs/v2/archive/research/03-donations.md): one question every 15 seconds
 * at most, and `etag` with `if-none-match` so that "nothing changed" costs them nothing. So everything
 * here goes through one queue (`ask`), and each round of the poller is one question: the page, or its
 * donations when the page changed.
 *
 * - The page can say that more was raised before the list has the donation, so the list is asked for
 *   again a few times until something new is in it, and now and then in any case.
 * - DonorDrive names no currency: donations are passed on without one, and the totals have the
 *   streamer's own put in.
 * - A donor can hide the amount. Such a donation cannot be shown as an alert; the total has it.
 * - The list gives the newest 100. Of more than that made while ShowSteward was closed, the older
 *   ones are not listed; the total has them.
 */
import { DONATION_LIMITS, type AppMethodHandlers, type DonationCampaign, type DonationOutcome, type DonationStatus } from "@showsteward/protocol";
import { steadyNow, systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { charitiesArea, sameCampaign, type DonorDriveFollow, type DonorDrivePage } from "./charities-area.js";
import { isPublicHost, readDonorDriveAddress } from "./donordrive-address.js";
import { baseOf, type ServiceMode } from "./service-environment.js";
import { backoffMs, createPoller } from "./poller.js";
import {
  callService,
  donorNameOf,
  httpsUrl,
  idOf,
  isRow,
  retryAfterMs,
  rowsOf,
  ServiceCallError,
  textOf,
  type ServiceAnswer,
  type ServiceFetch,
} from "./service-http.js";
import type { AdapterState, DonationAdapter, DonationSink, IncomingDonation } from "./types.js";

/** "Limit requests to one every 15 seconds." */
export const DONORDRIVE_GAP_MS = 15_000;
/** Donations this much older than the newest one seen are looked at again, in case one was listed late. Repeats are dropped. */
const OVERLAP_MS = 60 * 60_000;
/** The donations are asked for this often even when the page has not changed. */
const ANYWAY_MS = 10 * 60_000;
/** How often the list is asked for after the page changed, until something new is in it. */
const LOOKS = 3;
/** A page that has gone is looked for this often: a refusal needs an end (lesson 15). */
const GONE_AGAIN_MS = 10 * 60_000;
const BUSY_MS = 60_000;

const WORDS = {
  off: "DonorDrive can't be used in this copy of ShowSteward.",
  stopped: "ShowSteward stopped looking for that page.",
  notDonorDrive: (host: string) =>
    `${host} didn't answer as a DonorDrive site. ShowSteward can follow fundraising pages on sites that use DonorDrive, such as Extra Life.`,
  notFound: (host: string) => `${host} has no fundraising page at that address. Open your page in a browser and copy its address again.`,
  elsewhere: (host: string) => `${host} sends visitors on to another site. Open your fundraising page in a browser and copy the address it ends up at.`,
  unreachable: (host: string) => `ShowSteward couldn't reach ${host}. Check the address and your internet connection, then try again.`,
  busy: (host: string) => `${host} is busy just now. Wait a minute, then try again.`,
  down: (host: string) => `ShowSteward can't reach ${host} just now. It keeps trying, and donations made meanwhile are not lost.`,
  slower: (host: string) => `${host} asked ShowSteward to wait before asking again. It carries on by itself.`,
  gone: (host: string) => `Your fundraising page is no longer on ${host}. Paste the address of your new page to follow that one.`,
} as const;

export interface DonorDriveDeps {
  settings: Settings;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  /** The streamer's own currency, which the totals are shown in. */
  currency: () => string;
  /** "off" (tests, and any Core not told otherwise): nothing is ever contacted. A fake's address takes the place of every site. */
  mode: ServiceMode;
  fetch?: ServiceFetch;
}

export interface DonorDrive extends DonationAdapter<"donordrive"> {
  readonly handlers: Pick<AppMethodHandlers, "donations.donorDriveConnect">;
  /** The page's total, while connected: a goal bar can follow it. */
  campaign(): DonationCampaign | null;
  subscribe(listener: () => void): () => void;
}

/** "2019-10-30T18:01:18.513+0000": no colon in the offset, and any number of decimals. null when it is not a time. */
export function donorDriveTime(v: unknown): number | null {
  const at = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})$/.exec(typeof v === "string" ? v.trim() : "");
  if (!at) return null;
  const zone = at[3] === "Z" ? "Z" : `${at[3]!.slice(0, 3)}:${at[3]!.slice(-2)}`;
  const ms = Date.parse(`${at[1]}.${(at[2] ?? "").padEnd(3, "0").slice(0, 3)}${zone}`);
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

const money = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null);
const MAX_TOTAL = 1_000_000_000;

/** A page's answer, or null when it does not have the shape of DonorDrive's. The money has no currency yet. */
export function readDonorDrivePage(answer: unknown, page: DonorDrivePage, now: number): { id: string; campaign: DonationCampaign } | null {
  if (!isRow(answer)) return null;
  const raised = money(answer.sumDonations);
  const name = textOf(answer.displayName, 300) || textOf(answer.name, 300);
  // A goal, an event or links beside the name and the sum: one field alone could be anybody's.
  if (raised === null || name === "" || !(money(answer.fundraisingGoal) !== null || isRow(answer.links) || textOf(answer.eventName, 300))) return null;
  const goal = money(answer.fundraisingGoal);
  const inMoney = (value: number): DonationCampaign["raised"] => ({ value: Math.min(value, MAX_TOTAL), currency: "XXX" });
  return {
    // The number stays the same when the short name is changed.
    id: idOf(page.kind === "team" ? answer.teamID : answer.participantID) || page.id,
    campaign: {
      id: `${page.host}/${page.kind}/${page.id}`.slice(0, 200),
      name,
      charity: textOf(answer.eventName, 300),
      raised: inMoney(raised),
      goal: goal !== null && goal > 0 ? inMoney(goal) : null,
      milestones: [],
      url: httpsUrl(isRow(answer.links) ? answer.links.page : null),
      updatedAt: now,
    },
  };
}

/** One donation, "skip" for what is not one to show, or null when it cannot be read. */
export function readDonorDriveDonation(row: Record<string, unknown>, page: DonorDrivePage, charity: string): IncomingDonation | "skip" | null {
  if (row.isRegFee === true) return "skip";
  const id = idOf(row.donationID);
  const at = donorDriveTime(row.createdDateUTC);
  if (id === "" || at === null) return null;
  const amount = money(row.amount);
  if (amount === null) return "skip";
  return {
    key: `${page.host}:${id}`,
    kind: "donation",
    at,
    donorName: donorNameOf(row.displayName),
    amount,
    currency: null,
    message: textOf(row.message, 1000),
    ...(charity ? { charity } : {}),
    test: false,
  };
}

type Looked =
  | { found: "page"; page: DonorDrivePage; campaign: DonationCampaign; serverTime: number | null; etag: string | null }
  | { found: "nothing" }
  | { found: "refused"; message: string }
  | { found: "twin"; host: string };

export function createDonorDrive(deps: DonorDriveDeps): DonorDrive {
  const log = deps.logger.child("donordrive");
  const schedule = deps.schedule ?? systemSchedule;
  const fetchIt = deps.fetch ?? ((url, init) => fetch(url, init));
  const now = (): number => deps.clock.now().getTime();
  const steady = steadyNow(deps.clock);
  const listeners = new Set<() => void>();
  let sink: DonationSink | null = null;
  /** Goes up when the page changes or everything stops: what an older round still brings is dropped (lesson 18). */
  let epoch = 0;
  let stopping = new AbortController();
  let checking = 0;
  let trouble: string | null = null;
  let gone = false;
  let failures = 0;
  let checkedAt: number | null = null;

  // What is known about the page since it was last followed; nothing here needs to survive a restart.
  let tags: { page: string | null; donations: string | null } = { page: null, donations: null };
  let looks = LOOKS;
  let lastAsked: "page" | "donations" = "donations";
  let listedAt = -Infinity;
  const handed = new Set<string>();

  const follow = (): DonorDriveFollow | null => (deps.mode === "off" ? null : deps.settings.get(charitiesArea).donordrive);
  const save = (next: DonorDriveFollow | null): Promise<void> =>
    deps.settings
      .update(charitiesArea, (s) => ({ ...s, donordrive: next }))
      .catch((err: unknown) => log.warn("Could not save the DonorDrive page", { reason: String(err) }));
  function changed(): void {
    sink?.changed();
    for (const listener of [...listeners]) listener();
  }

  // ---------------------------------------------------------------- one question at a time

  let lastAt = -Infinity;
  let line: Promise<unknown> = Promise.resolve();

  function wait(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const stop = (): void => {
        cancel();
        reject(new ServiceCallError("stopped"));
      };
      const cancel = schedule(() => {
        signal.removeEventListener("abort", stop);
        resolve();
      }, ms);
      signal.addEventListener("abort", stop, { once: true });
    });
  }

  function ask(page: Pick<DonorDrivePage, "host">, path: string, etag: string | null, signal: AbortSignal): Promise<ServiceAnswer> {
    const turn = line.then(async () => {
      if (signal.aborted) throw new ServiceCallError("stopped");
      const left = lastAt + DONORDRIVE_GAP_MS - steady();
      if (left > 0) await wait(left, signal);
      lastAt = steady();
      const base = baseOf(deps.mode, `https://${page.host}`);
      if (base === null || signal.aborted) throw new ServiceCallError("stopped");
      return callService(fetchIt, `${base}/api/1.6/${path}`, { signal, ...(etag ? { headers: { "If-None-Match": etag } } : {}) });
    });
    line = turn.catch(() => undefined);
    return turn;
  }
  const pathOf = (page: Pick<DonorDrivePage, "kind" | "id">): string => `${page.kind}s/${encodeURIComponent(page.id)}`;

  // ---------------------------------------------------------------- following the page

  function failed(why: string, wait: number): number {
    failures++;
    if (trouble !== why) log.info("DonorDrive can't be read", { failures });
    trouble = why;
    changed();
    return wait;
  }

  async function round(): Promise<number> {
    const at = follow();
    if (!at) return 60 * 60_000;
    const mine = epoch;
    const listDue = (looks > 0 && lastAsked === "page") || steady() - listedAt >= ANYWAY_MS;
    const what = listDue ? "donations" : "page";
    lastAsked = what;
    let answer: ServiceAnswer;
    try {
      answer = await ask(at.page, listDue ? `${pathOf(at.page)}/donations?limit=100` : pathOf(at.page), tags[what], stopping.signal);
      if (mine !== epoch) return 0;
      const { status } = answer;
      if (status === 304 || status === 200) {
        if (status === 200) {
          if (listDue) await takeDonations(answer, at, mine);
          else takePage(answer, at);
          if (mine !== epoch) return 0;
          // Only once what it held has been dealt with: a round that failed half-way asks for it all again.
          tags[what] = answer.header("etag");
        }
        if (listDue) {
          listedAt = steady();
          if (looks > 0) looks--;
        }
        const news = trouble !== null || gone;
        failures = 0;
        trouble = null;
        gone = false;
        checkedAt = now();
        if (news || listDue || status === 200) changed();
        return DONORDRIVE_GAP_MS;
      }
      if (status === 404 || status === 410) {
        gone = true;
        return failed(WORDS.gone(at.page.host), GONE_AGAIN_MS);
      }
      if (status === 429) return failed(WORDS.slower(at.page.host), retryAfterMs(answer.header("retry-after"), now(), BUSY_MS));
      return failed(WORDS.down(at.page.host), backoffMs(failures + 1));
    } catch (err) {
      if (mine !== epoch || (err instanceof ServiceCallError && err.failure === "stopped")) return 0;
      if (!(err instanceof ServiceCallError)) log.warn("A DonorDrive round failed", { reason: err instanceof Error ? err.message : "unknown" });
      return failed(WORDS.down(at.page.host), backoffMs(failures + 1));
    }
  }

  function takePage(answer: ServiceAnswer, at: DonorDriveFollow): void {
    const read = readDonorDrivePage(answer.json(), at.page, now());
    if (!read) throw new ServiceCallError("unreadable");
    const next = { ...read.campaign, id: at.campaign.id };
    if (sameCampaign(next, at.campaign)) return;
    if (next.raised.value !== at.campaign.raised.value) looks = LOOKS;
    void save({ ...(follow() ?? at), campaign: next });
  }

  async function takeDonations(answer: ServiceAnswer, at: DonorDriveFollow, mine: number): Promise<void> {
    const body = answer.json();
    if (!Array.isArray(body)) throw new ServiceCallError("unreadable");
    const rows = rowsOf(body);
    let newest = at.seenTo;
    let hidden = 0;
    let unread = 0;
    const fresh: IncomingDonation[] = [];
    for (const row of rows) {
      const id = `${at.page.host}:${idOf(row.donationID)}`;
      if (handed.has(id)) continue;
      const made = donorDriveTime(row.createdDateUTC);
      if (made !== null && made < Math.max(at.from, at.seenTo - OVERLAP_MS)) continue;
      const donation = readDonorDriveDonation(row, at.page, at.campaign.charity);
      if (donation === null) {
        unread++;
        handed.add(id);
      } else if (donation === "skip") {
        handed.add(id);
        if (row.isRegFee !== true) hidden++;
      } else fresh.push(donation);
    }
    if (hidden > 0) log.info("DonorDrive donations without an amount were not shown: the donor chose to hide it", { count: hidden });
    if (unread > 0) log.warn("DonorDrive donations that could not be read were left out", { count: unread });
    const oldest = donorDriveTime(rows.at(-1)?.createdDateUTC);
    if (rows.length >= 100 && oldest !== null && oldest > at.seenTo)
      log.warn("More than 100 DonorDrive donations came while ShowSteward was closed. The oldest are not listed");
    fresh.sort((a, b) => a.at - b.at);
    const ahead = answer.serverTime === null ? 0 : now() - answer.serverTime;
    for (const donation of fresh) {
      await sink?.receive({ ...donation, at: donation.at + ahead });
      if (mine !== epoch) return;
      handed.add(donation.key);
      newest = Math.max(newest, donation.at);
      // Once more after this: another may be in the total and not in the list yet.
      looks = 2;
    }
    if (handed.size > DONATION_LIMITS.seen) for (const key of [...handed].slice(0, handed.size - 500)) handed.delete(key);
    // Never past the service's own time: a donation with a wrong date would hide the ones after it.
    newest = Math.min(newest, Math.max(at.seenTo, answer.serverTime ?? now()));
    const current = follow();
    if (current && newest > at.seenTo) await save({ ...current, seenTo: newest });
  }

  const poller = createPoller({
    clock: deps.clock,
    schedule,
    run: round,
    onWake: () => (failures = 0),
    onFault: (err) => log.warn("A DonorDrive round broke off", { reason: err instanceof Error ? err.message : "unknown" }),
  });

  /** Starts on the page that is saved, from the beginning. */
  function begin(tag: string | null = null): void {
    tags = { page: tag, donations: null };
    looks = 1;
    lastAsked = "page";
    listedAt = -Infinity;
    handed.clear();
    trouble = null;
    gone = false;
    failures = 0;
    poller.start();
    poller.now();
  }

  // ---------------------------------------------------------------- connecting

  /** Looks for one page, as a person's or as a team's. */
  async function look(page: DonorDrivePage, signal: AbortSignal): Promise<Looked> {
    const refused = (message: string): Looked => ({ found: "refused", message });
    let answer: ServiceAnswer;
    try {
      answer = await ask(page, pathOf(page), null, signal);
    } catch (err) {
      const failure = err instanceof ServiceCallError ? err.failure : "network";
      return refused(failure === "stopped" ? WORDS.stopped : failure === "unreadable" ? WORDS.notDonorDrive(page.host) : WORDS.unreachable(page.host));
    }
    const { status } = answer;
    if (status >= 300 && status < 400) {
      const to = redirectHost(answer.header("location"), page.host);
      // "extra-life.org" and "www.extra-life.org" are one site, and people type either. Nothing else is followed.
      if (to !== null && (to === `www.${page.host}` || `www.${to}` === page.host)) return { found: "twin", host: to };
      return refused(to === null || to === page.host ? WORDS.notDonorDrive(page.host) : WORDS.elsewhere(page.host));
    }
    if (status === 429) return refused(WORDS.busy(page.host));
    if (status >= 500) return refused(WORDS.busy(page.host));
    if (status === 404 || status === 400) return { found: "nothing" };
    if (status !== 200) return refused(WORDS.notDonorDrive(page.host));
    try {
      const read = readDonorDrivePage(answer.json(), page, now());
      if (!read) return refused(WORDS.notDonorDrive(page.host));
      return { found: "page", page: { ...page, id: read.id }, campaign: read.campaign, serverTime: answer.serverTime, etag: answer.header("etag") };
    } catch {
      return refused(WORDS.notDonorDrive(page.host));
    }
  }

  async function connect({ address }: { address: string }): Promise<DonationOutcome> {
    if (deps.mode === "off") return { ok: false, message: WORDS.off };
    const read = readDonorDriveAddress(address);
    if (!read.ok) return read;
    const { kind, id } = read.address;
    let { host } = read.address;
    const mine = epoch;
    const { signal } = stopping;
    checking++;
    changed();
    try {
      const kinds = kind ? [kind] : (["participant", "team"] as const);
      let twinTried = false;
      for (let i = 0; i < kinds.length; i++) {
        const seen = await look({ host, kind: kinds[i]!, id }, signal);
        if (mine !== epoch) return { ok: false, message: WORDS.stopped };
        if (seen.found === "refused") return { ok: false, message: seen.message };
        if (seen.found === "twin") {
          if (twinTried) return { ok: false, message: WORDS.elsewhere(host) };
          twinTried = true;
          host = seen.host;
          i--;
          continue;
        }
        if (seen.found === "nothing") continue;
        const before = follow();
        const same = before && before.page.host === seen.page.host && before.page.kind === seen.page.kind && before.page.id === seen.page.id;
        const from = seen.serverTime ?? now();
        epoch++;
        stopping.abort();
        stopping = new AbortController();
        await save(
          same ? { ...before, campaign: { ...seen.campaign, id: before.campaign.id } } : { page: seen.page, campaign: seen.campaign, from, seenTo: from },
        );
        checkedAt = now();
        begin(seen.etag);
        return { ok: true };
      }
      return { ok: false, message: WORDS.notFound(host) };
    } finally {
      checking--;
      changed();
    }
  }

  // ---------------------------------------------------------------- what others see

  function campaign(): DonationCampaign | null {
    const at = follow();
    if (!at) return null;
    const currency = deps.currency();
    const { raised, goal } = at.campaign;
    return { ...at.campaign, raised: { ...raised, currency }, goal: goal && { ...goal, currency } };
  }

  function status(): DonationStatus {
    if (!follow()) return checking > 0 ? "connecting" : "off";
    return gone ? "needs-you" : trouble ? "trouble" : "on";
  }

  return {
    provider: "donordrive",
    connectedTo: () => follow()?.campaign.id ?? "",
    state(): AdapterState<"donordrive"> {
      const total = campaign();
      return {
        provider: "donordrive",
        status: status(),
        problem: total ? trouble : null,
        account: textOf(total?.name, 200),
        checkedAt,
        campaign: total,
        ...(status() === "needs-you" ? { needs: "page" as const } : {}),
      };
    },
    start(to) {
      sink = to;
      if (stopping.signal.aborted) stopping = new AbortController();
      if (follow()) begin();
      return Promise.resolve();
    },
    stop() {
      epoch++;
      stopping.abort();
      poller.stop();
      sink = null;
      return Promise.resolve();
    },
    retry() {
      failures = 0;
      poller.now();
    },
    async disconnect() {
      epoch++;
      stopping.abort();
      stopping = new AbortController();
      poller.stop();
      trouble = null;
      gone = false;
      checkedAt = null;
      await save(null);
      changed();
      return { ok: true };
    },
    handlers: { "donations.donorDriveConnect": connect },
    campaign,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The public host a redirect leads to; null when it can't be read. */
function redirectHost(location: string | null, host: string): string | null {
  try {
    const url = new URL(location ?? "", `https://${host}/`);
    return location && url.protocol === "https:" && url.port === "" && isPublicHost(url.hostname) ? url.hostname : null;
  } catch {
    return null;
  }
}
