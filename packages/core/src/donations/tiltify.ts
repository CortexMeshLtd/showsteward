/**
 * Tiltify (S-07, decision record 51): the streamer signs in, chooses one of their campaigns, and its
 * donations, total and milestones are followed.
 *
 * - The sign-in goes through ShowSteward's relay, which adds the secret Tiltify asks for and keeps
 *   nothing (packages/protocol/src/relay.ts). The browser comes back to this computer
 *   (browser-return.ts), and the tokens are in the secret store (service-session.ts).
 * - Donations are asked for from a little before the newest one seen. Tiltify does not say what order
 *   they come in, so nothing is concluded from the order: how far it has got only moves on once every
 *   page has been read and handed on. Repeats are dropped here, and by the framework after a restart.
 * - Tiltify states no limit, so it is asked gently: every 12 seconds for a live campaign, less for one
 *   that is not.
 * - `epoch` goes up when the account, the campaign or the connection changes; after every wait, work
 *   from before is dropped (lesson 18).
 */
import {
  DONATION_LIMITS,
  RELAY_SIGN_INS,
  RELAY_WAITING_WORDS,
  type AppMethodHandlers,
  type DonationCampaign,
  type DonationNeeds,
  type DonationOutcome,
  type DonationStatus,
  type TiltifySignIn,
} from "@showsteward/protocol";
import { steadyNow, systemSchedule, type Clock, type Logger, type Schedule, type SecretStore } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { openBrowserReturn, type BrowserReturn, type Returned } from "./browser-return.js";
import { charitiesArea, sameCampaign, type CharitiesSettings, type TiltifyFollow, type TiltifyPhase } from "./charities-area.js";
import { baseOf, type ServiceMode } from "./service-environment.js";
import { backoffMs, createPoller } from "./poller.js";
import { idOf, isRow, rowsOf, textOf, type ServiceFetch } from "./service-http.js";
import {
  dataOf,
  listTiltifyCampaigns,
  nextPage,
  readTiltifyCampaign,
  readTiltifyCause,
  readTiltifyDonation,
  readTiltifyMilestones,
  type ListedCampaign,
  type TiltifyCampaign,
} from "./tiltify-answers.js";
import { createServiceSession, SessionError, sessionFailureOf, type ServiceTokens, type SessionFailure } from "./service-session.js";
import type { AdapterState, DonationAdapter, DonationSink, IncomingDonation } from "./types.js";

export const TILTIFY_API = "https://v5api.tiltify.com";
/** The streamer has this long in the browser. */
export const SIGN_IN_MS = 10 * 60_000;
export const POLL_MS: Readonly<Record<TiltifyPhase, number>> = { live: 12_000, draft: 60_000, ended: 5 * 60_000 };
/** The campaign itself is read this often, and after every new donation; its milestones less. */
const TOTAL_EVERY_MS = 45_000;
const MILESTONES_EVERY_MS = 5 * 60_000;
/** The list to choose from: while choosing, and otherwise. */
const LIST_EVERY_MS = { choosing: 60_000, following: 10 * 60_000 } as const;
/** A timer may come a little early; what is due then is not put off for a whole round. */
const EARLY_MS = 2_000;
/** Donations this much older than the newest one seen are asked for again, in case one was listed late. */
const OVERLAP_MS = 15 * 60_000;
/** Pages read in one round (of 100 each); the next round carries on from there. */
const PAGES = 10;
const LIST_PAGES = 5;
const GONE_AGAIN_MS = 10 * 60_000;
const UNREADABLE_AGAIN_MS = 60_000;
/** Nothing to do until the streamer does something, which starts a round itself. */
const IDLE_MS = 60 * 60_000;

const WORDS = {
  off: "Tiltify can't be used in this copy of ShowSteward.",
  notOnline: `Tiltify can't be connected yet: its sign-in goes through ShowSteward's relay. ${RELAY_WAITING_WORDS}`,
  noDoor: "ShowSteward couldn't get ready for your browser to come back to it. Try again, or restart your computer.",
  late: "The Tiltify sign-in wasn't finished in time. Try again.",
  declined: "The sign-in was stopped on Tiltify. Try again if you want to connect it.",
  replaced: "That sign-in was stopped. Try again from ShowSteward.",
  notFinished: "ShowSteward couldn't finish the Tiltify sign-in. Check your internet connection, then try again.",
  refused: "Tiltify didn't accept that sign-in. Try again.",
  nobody: "Tiltify didn't say whose account that is. Wait a minute, then try again.",
  notSaved: "ShowSteward couldn't save the sign-in in your computer's password store, so it wasn't kept. Try again.",
  notRemoved: "Tiltify is disconnected, but ShowSteward couldn't remove the saved sign-in from your computer's password store. Disconnect it once more.",
  signInAgain:
    "Tiltify ended ShowSteward's sign-in, so new donations don't reach your alerts. They still reach your campaign. Your campaign and settings here are kept.",
  unreadable: "ShowSteward couldn't read the saved Tiltify sign-in from your computer's password store. It keeps trying.",
  down: "ShowSteward can't reach Tiltify just now. It keeps trying, and donations made meanwhile are not lost.",
  slower: "Tiltify asked ShowSteward to wait before asking again. It carries on by itself.",
  notSignedIn: "Sign in to Tiltify first.",
  notListed: "That campaign is no longer in your list on Tiltify. Choose another one.",
  retired: (name: string) => `"${name}" has ended on Tiltify. Choose a campaign that is still running.`,
  ended: (name: string) => `"${name}" has ended on Tiltify, so no more donations come from it. Choose another campaign when you start one.`,
  gone: (name: string) => `ShowSteward can't find "${name}" on Tiltify any more. Choose another campaign.`,
} as const;
/** A campaign's name in a sentence: cut short, so it stays a sentence. */
const short = (name: string): string => (name.length > 80 ? `${textOf(name, 79)}…` : name);

/** Tiltify answers "not allowed" for a campaign that isn't this account's, so it is as one that isn't there. */
const failureOf = (err: unknown): Exclude<SessionFailure, "refused"> => {
  const failure = sessionFailureOf(err);
  return failure === "refused" ? "missing" : failure;
};

export interface TiltifyDeps {
  settings: Settings;
  secrets: SecretStore;
  registerSecret: (value: string) => void;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  /** The streamer's own currency: stands in for a campaign that names none yet. */
  currency: () => string;
  /** "off" (tests, and any Core not told otherwise): nothing is ever contacted. Or a fake's address. */
  mode: ServiceMode;
  /** ShowSteward's relay, for the sign-in (RELAY_URL); null when it is switched off. */
  relay: string | null;
  /** The relay is online (RELAY_ONLINE, or a test's own): until it is, Sign in is refused before the browser opens. Default true. */
  relayReady?: boolean;
  fetch?: ServiceFetch;
}

export interface Tiltify extends DonationAdapter<"tiltify"> {
  readonly handlers: Pick<AppMethodHandlers, "donations.tiltifySignIn" | "donations.tiltifyCancel" | "donations.tiltifyCampaign">;
  /** The campaign's total, while one is followed: a goal bar can follow it. */
  campaign(): DonationCampaign | null;
  subscribe(listener: () => void): () => void;
}

/** Reading the pages of new donations, which can take more than one round. Only what has been handed on counts as read. */
interface Walk {
  since: number;
  /** Where the next round starts: the first page when null. */
  after: string | null;
  newest: number;
  /** Where each page started, so that going round in a circle is noticed. */
  starts: Set<string>;
}

export function createTiltify(deps: TiltifyDeps): Tiltify {
  const log = deps.logger.child("tiltify");
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();
  const steady = steadyNow(deps.clock);
  const apiBase = baseOf(deps.mode, TILTIFY_API);
  const { relay } = deps;
  const session =
    apiBase === null || relay === null
      ? null
      : createServiceSession({
          id: "tiltify",
          name: "Tiltify",
          refreshBeforeMs: 5 * 60_000,
          secrets: deps.secrets,
          registerSecret: deps.registerSecret,
          fetch: deps.fetch ?? ((url, init) => fetch(url, init)),
          now,
          logger: log,
          apiBase,
          relay,
        });
  const listeners = new Set<() => void>();

  let sink: DonationSink | null = null;
  let running = false;
  let epoch = 0;
  let stopping = new AbortController();

  let signIn: { door: BrowserReturn; cancelTimer: () => void } | null = null;
  let signInRun = 0;
  let signInStop = new AbortController();
  let signInProblem: string | null = null;

  let trouble: string | null = null;
  let gone = false;
  let failures = 0;
  let checkedAt: number | null = null;

  let list: ListedCampaign[] | null = null;
  let listAt = -Infinity;
  let totalAt = -Infinity;
  let milestonesAt = -Infinity;
  let walk: Walk | null = null;
  const handed = new Map<string, number>();

  const saved = (): CharitiesSettings["tiltify"] => (session ? deps.settings.get(charitiesArea).tiltify : { account: null, follow: null });
  const save = (next: CharitiesSettings["tiltify"]): Promise<void> =>
    deps.settings
      .update(charitiesArea, (s) => ({ ...s, tiltify: next }))
      .catch((err: unknown) => log.warn("Could not save the Tiltify campaign", { reason: String(err) }));
  function saveFollow(change: Partial<TiltifyFollow>): Promise<void> {
    const { account, follow } = saved();
    return follow ? save({ account, follow: { ...follow, ...change } }) : Promise.resolve();
  }
  function changed(): void {
    sink?.changed();
    for (const listener of [...listeners]) listener();
  }

  /** A question, unless something has changed by the time it is answered. */
  async function ask(path: string, query: Record<string, string> = {}): Promise<{ body: unknown; serverTime: number | null }> {
    const mine = epoch;
    if (!session) throw new SessionError("stopped");
    const answer = await session.askTimed(path, { query }, stopping.signal);
    if (mine !== epoch) throw new SessionError("stopped");
    return answer;
  }

  // ---------------------------------------------------------------- the campaigns

  async function wholeList(path: string): Promise<unknown[]> {
    const rows: unknown[] = [];
    let after: string | null = null;
    for (let page = 0; page < LIST_PAGES; page++) {
      const { body }: { body: unknown } = await ask(path, { limit: "100", ...(after ? { after } : {}) });
      const data = dataOf(body);
      if (!Array.isArray(data)) throw new SessionError("down");
      rows.push(...(data as unknown[]));
      const next = nextPage(body);
      if (next === null || next === after) break;
      after = next;
    }
    return rows;
  }

  async function readList(account: string): Promise<void> {
    const user = `/api/public/users/${encodeURIComponent(account)}`;
    const own = await wholeList(`${user}/campaigns`);
    const everything = await wholeList(`${user}/integration_events`);
    list = listTiltifyCampaigns(own, everything, deps.currency());
    listAt = steady();
  }

  const pathOf = (id: string, team: boolean): string => `/api/public/${team ? "team_campaigns" : "campaigns"}/${encodeURIComponent(id)}`;

  interface Found extends TiltifyCampaign {
    team: boolean;
    serverTime: number | null;
  }
  /** Charities' names by their id: asked for once each. */
  const charities = new Map<string, string>();
  async function charityName(causeId: string): Promise<string> {
    const known = charities.get(causeId);
    if (causeId === "" || known !== undefined) return known ?? "";
    try {
      const { body } = await ask(`/api/public/causes/${encodeURIComponent(causeId)}`);
      const name = readTiltifyCause(dataOf(body));
      charities.set(causeId, name);
      return name;
    } catch (err) {
      const failure = failureOf(err);
      if (failure !== "missing" && failure !== "down") throw err;
      // The donations and the total matter more: the name is asked for again with the next total.
      return "";
    }
  }
  async function readCampaignAs(id: string, team: boolean): Promise<Found> {
    const { body, serverTime } = await ask(pathOf(id, team));
    const read = readTiltifyCampaign(dataOf(body), now(), deps.currency());
    if (!read) throw new SessionError("down");
    const charity = (await charityName(read.causeId)) || read.campaign.charity;
    return { ...read, campaign: { ...read.campaign, charity }, team, serverTime };
  }
  /** The campaign as it is now. Looked for as the other kind too: what is a team's was worked out, not said. */
  async function readCampaign(id: string, team: boolean): Promise<Found> {
    try {
      return await readCampaignAs(id, team);
    } catch (err) {
      if (failureOf(err) !== "missing") throw err;
      return readCampaignAs(id, !team);
    }
  }

  async function readMilestones(id: string, team: boolean, before: DonationCampaign["milestones"]): Promise<DonationCampaign["milestones"]> {
    if (steady() - milestonesAt < MILESTONES_EVERY_MS) return before;
    try {
      const { body } = await ask(`${pathOf(id, team)}/milestones`, { limit: "100" });
      milestonesAt = steady();
      return readTiltifyMilestones(dataOf(body));
    } catch (err) {
      const failure = failureOf(err);
      if (failure !== "missing" && failure !== "down") throw err;
      // The total and the donations matter more: the milestones stay as they were until the next time.
      milestonesAt = steady();
      return before;
    }
  }

  async function readTotal(at: TiltifyFollow): Promise<void> {
    const read = await readCampaign(at.id, at.team);
    const milestones = await readMilestones(at.id, read.team, at.campaign.milestones);
    totalAt = steady();
    const campaign = { ...read.campaign, charity: read.campaign.charity || at.campaign.charity, milestones };
    const phase = read.phase ?? at.phase;
    if (phase !== at.phase || read.team !== at.team || !sameCampaign(campaign, at.campaign)) await saveFollow({ team: read.team, phase, campaign });
  }

  // ---------------------------------------------------------------- the donations

  /** Reads what is new, and hands it on oldest first. `more`: there are more pages, which the next round carries on with. */
  async function readDonations(at: TiltifyFollow): Promise<{ more: boolean; found: number }> {
    const mine = epoch;
    const kept = now() - DONATION_LIMITS.keptDays * 86_400_000;
    // A second early: whether "after" takes in the moment itself is not stated. What is too old is left out below.
    walk ??= { since: Math.max(at.from - 1_000, at.seenTo - OVERLAP_MS, kept), after: null, newest: at.seenTo, starts: new Set() };
    const reading = walk;
    const fresh = new Map<string, IncomingDonation>();
    const starts = new Set(reading.starts);
    let { after } = reading;
    let unread = 0;
    let more = true;
    let serverTime = now();
    let ahead = 0;
    let stopped: Error | null = null;
    for (let page = 0; page < PAGES && more; page++) {
      let answer: Awaited<ReturnType<typeof ask>>;
      try {
        answer = await ask(`${pathOf(at.id, at.team)}/donations`, {
          completed_after: new Date(reading.since).toISOString(),
          limit: "100",
          ...(after ? { after } : {}),
        });
      } catch (err) {
        // A place in the list that is refused may be one Tiltify no longer knows, so the next round starts from the first page.
        if (page === 0 && failureOf(err) !== "busy") walk = null;
        if (page === 0 || failureOf(err) === "stopped") throw err;
        // What the pages before it held is handed on first, and the next round carries on from here.
        stopped = err instanceof Error ? err : new Error(String(err));
        break;
      }
      serverTime = answer.serverTime ?? serverTime;
      if (answer.serverTime !== null) ahead = now() - answer.serverTime;
      const data = dataOf(answer.body);
      if (!Array.isArray(data)) throw new SessionError("down");
      for (const row of rowsOf(data)) {
        const donation = readTiltifyDonation(row, at.campaign.charity);
        if (donation === null) unread++;
        else if (donation !== "unfinished" && donation.at >= at.from && !handed.has(donation.key)) fresh.set(donation.key, donation);
      }
      const next = nextPage(answer.body);
      more = next !== null && !starts.has(next);
      if (next !== null) starts.add(next);
      after = next;
    }
    if (unread > 0) log.warn("Tiltify donations that could not be read were left out", { count: unread });
    for (const donation of [...fresh.values()].sort((a, b) => a.at - b.at)) {
      await sink?.receive({ ...donation, at: donation.at + ahead });
      if (mine !== epoch) throw new SessionError("stopped");
      handed.set(donation.key, donation.at);
      reading.newest = Math.max(reading.newest, donation.at);
    }
    Object.assign(reading, { after, starts });
    if (stopped) throw stopped;
    if (!more) {
      walk = null;
      // Never past Tiltify's own time: a donation with a wrong date would hide the ones after it.
      const seenTo = Math.min(reading.newest, Math.max(at.seenTo, serverTime));
      for (const [key, made] of handed) if (made < seenTo - 2 * OVERLAP_MS) handed.delete(key);
      if (seenTo > at.seenTo) await saveFollow({ seenTo });
    }
    return { more, found: fresh.size };
  }

  // ---------------------------------------------------------------- one round

  async function round(): Promise<number> {
    const mine = epoch;
    const { account, follow } = saved();
    if (!account || session?.ended !== false) return IDLE_MS;
    try {
      const wait = follow ? await followRound(follow) : LIST_EVERY_MS.choosing;
      const choosing = !follow || saved().follow?.phase === "ended";
      if (steady() - listAt >= (choosing ? LIST_EVERY_MS.choosing : LIST_EVERY_MS.following) - EARLY_MS) {
        try {
          await readList(account.id);
        } catch (err) {
          // While a campaign is followed, the list to choose another from can wait.
          if (!follow || (failureOf(err) !== "down" && failureOf(err) !== "missing")) throw err;
          listAt = steady();
        }
      }
      worked();
      return wait;
    } catch (err) {
      if (mine !== epoch) return 0;
      if (!(err instanceof SessionError)) log.warn("A Tiltify round failed", { reason: err instanceof Error ? err.message : "unknown" });
      switch (failureOf(err)) {
        case "stopped":
          return 0;
        case "signed-out":
          changed();
          return IDLE_MS;
        case "busy":
          return failed(WORDS.slower, err instanceof SessionError ? err.waitMs : 0);
        case "unreadable":
          return failed(WORDS.unreadable, UNREADABLE_AGAIN_MS);
        case "missing":
          walk = null;
          if (!follow) return failed(WORDS.down, backoffMs(failures + 1));
          gone = true;
          return failed(WORDS.gone(short(follow.campaign.name)), GONE_AGAIN_MS);
        case "down":
          return failed(WORDS.down, backoffMs(failures + 1));
      }
    }
  }

  /** The donations and the total of the campaign followed. Returns how long until the next round. */
  async function followRound(at: TiltifyFollow): Promise<number> {
    // The total first when it has not been read yet: it finds out whether this is a team's campaign, which the donations need.
    if (steady() - totalAt >= Math.max(TOTAL_EVERY_MS, POLL_MS[at.phase] - EARLY_MS)) await readTotal(at);
    const { more, found } = await readDonations(saved().follow ?? at);
    if (found > 0) await readTotal(saved().follow ?? at);
    return more ? 1_000 : POLL_MS[saved().follow?.phase ?? at.phase];
  }

  function worked(): void {
    failures = 0;
    trouble = null;
    gone = false;
    checkedAt = now();
    changed();
  }

  function failed(why: string, wait: number): number {
    failures++;
    if (trouble !== why) log.info("Tiltify can't be read", { failures });
    trouble = why;
    changed();
    return wait;
  }

  const poller = createPoller({
    clock: deps.clock,
    schedule,
    run: round,
    onWake: () => (failures = 0),
    onFault: (err) => log.warn("A Tiltify round broke off", { reason: err instanceof Error ? err.message : "unknown" }),
  });

  /** Forgets how far this run had got: another campaign or account, or a new start. */
  function afresh(): void {
    epoch++;
    stopping.abort();
    stopping = new AbortController();
    walk = null;
    handed.clear();
    totalAt = -Infinity;
    milestonesAt = -Infinity;
    trouble = null;
    gone = false;
    failures = 0;
  }

  // ---------------------------------------------------------------- signing in

  function endSignIn(why: string | null): void {
    signInRun++;
    signInStop.abort();
    signInStop = new AbortController();
    signIn?.cancelTimer();
    signIn?.door.close();
    signIn = null;
    signInProblem = why;
  }

  async function startSignIn(): Promise<TiltifySignIn> {
    if (deps.relayReady === false) return { ok: false, message: WORDS.notOnline };
    if (!session) return { ok: false, message: WORDS.off };
    endSignIn(null);
    const mine = signInRun;
    let door: BrowserReturn;
    try {
      door = await openBrowserReturn({ path: RELAY_SIGN_INS.tiltify, onReturn: (returned) => finishSignIn(returned, mine) });
    } catch {
      return { ok: false, message: WORDS.noDoor };
    }
    if (mine !== signInRun) {
      door.close();
      return { ok: false, message: WORDS.replaced };
    }
    const cancelTimer = schedule(() => {
      if (mine !== signInRun) return;
      endSignIn(WORDS.late);
      changed();
    }, SIGN_IN_MS);
    signIn = { door, cancelTimer };
    changed();
    return { ok: true, url: `${relay}/oauth/tiltify/start?port=${door.port}&state=${door.state}` };
  }

  /** The browser is back. What this returns is said on its page; the windows hear it from the state. */
  async function finishSignIn(returned: Returned, mine: number): Promise<{ title: string; text: string }> {
    const didNot = (why: string): { title: string; text: string } => {
      if (mine === signInRun) {
        endSignIn(why);
        changed();
      }
      return { title: "You're not signed in to Tiltify", text: why };
    };
    if (mine !== signInRun || !session) return didNot(WORDS.replaced);
    if (!returned) return didNot(WORDS.declined);
    signIn?.cancelTimer();
    const { signal } = signInStop;
    let next: ServiceTokens | null;
    let who: unknown;
    try {
      next = await session.trade(returned.code, signal);
      if (!next) return didNot(WORDS.refused);
      who = dataOf(await session.askWith(next, "/api/public/current-user", {}, signal));
    } catch {
      return didNot(mine === signInRun ? WORDS.notFinished : WORDS.replaced);
    }
    if (mine !== signInRun) return didNot(WORDS.replaced);
    const id = isRow(who) ? idOf(who.id) : "";
    if (!isRow(who) || id === "") return didNot(WORDS.nobody);
    const account = { id, name: textOf(who.username, 200) || textOf(who.slug, 200) || "Your Tiltify account" };
    try {
      if (!(await session.begin(next))) return didNot(WORDS.replaced);
    } catch {
      return didNot(WORDS.notSaved);
    }
    endSignIn(null);
    afresh();
    list = null;
    listAt = -Infinity;
    const before = saved();
    // The same account again carries on with its campaign, from where it was.
    await save({ account, follow: before.account?.id === id ? before.follow : null });
    checkedAt = now();
    if (running) {
      poller.start();
      poller.now();
    }
    changed();
    return { title: "You're signed in to Tiltify", text: "You can close this page and go back to ShowSteward." };
  }

  // ---------------------------------------------------------------- choosing

  async function choose({ id }: { id: string }): Promise<DonationOutcome> {
    const { account, follow } = saved();
    if (!account || session?.ended !== false) return { ok: false, message: WORDS.notSignedIn };
    if (follow?.id === id && follow.phase !== "ended" && !gone) return { ok: true };
    const listed = list?.find((c) => c.id === id);
    if (!listed) return { ok: false, message: WORDS.notListed };
    let read: Found;
    try {
      read = await readCampaign(id, listed.team);
    } catch (err) {
      const failure = failureOf(err);
      if (failure === "signed-out") changed();
      const message = failure === "signed-out" ? WORDS.signInAgain : failure === "busy" ? WORDS.slower : failure === "missing" ? WORDS.notListed : WORDS.down;
      return { ok: false, message };
    }
    if (read.phase === "ended") return { ok: false, message: WORDS.retired(short(read.campaign.name)) };
    const from = read.serverTime ?? now();
    afresh();
    await save({ account, follow: { id, team: read.team, phase: read.phase ?? "live", campaign: read.campaign, from, seenTo: from } });
    checkedAt = now();
    poller.now();
    changed();
    return { ok: true };
  }

  // ---------------------------------------------------------------- what others see

  function standing(): { status: DonationStatus; problem: string | null; needs?: DonationNeeds } {
    const { account, follow } = saved();
    if (signIn) return { status: "connecting", problem: null };
    if (!account) return { status: "off", problem: signInProblem };
    if (session?.ended) return { status: "needs-you", problem: signInProblem ?? WORDS.signInAgain, needs: "sign-in" };
    if (trouble) return gone ? { status: "needs-you", problem: trouble, needs: "campaign" } : { status: "trouble", problem: trouble };
    if (!follow) return { status: "connecting", problem: signInProblem };
    if (follow.phase === "ended") return { status: "needs-you", problem: WORDS.ended(short(follow.campaign.name)), needs: "campaign" };
    return { status: "on", problem: null };
  }

  const campaign = (): DonationCampaign | null => saved().follow?.campaign ?? null;

  return {
    provider: "tiltify",
    connectedTo: () => `${saved().account?.id ?? ""}/${saved().follow?.id ?? ""}`,
    state(): AdapterState<"tiltify"> {
      const { account } = saved();
      const campaigns = account && !session?.ended ? list : null;
      return {
        provider: "tiltify",
        ...standing(),
        account: account?.name ?? "",
        checkedAt,
        relayReady: deps.relayReady !== false,
        campaigns,
        campaign: campaign(),
      };
    },
    start(to) {
      sink = to;
      running = true;
      afresh();
      if (saved().account) poller.start();
      return Promise.resolve();
    },
    async stop() {
      running = false;
      endSignIn(null);
      afresh();
      poller.stop();
      sink = null;
      await session?.settle();
    },
    retry() {
      failures = 0;
      listAt = -Infinity;
      totalAt = -Infinity;
      poller.now();
    },
    async disconnect() {
      endSignIn(null);
      afresh();
      poller.stop();
      list = null;
      listAt = -Infinity;
      checkedAt = null;
      await save({ account: null, follow: null });
      changed();
      try {
        await session?.forget();
      } catch {
        return { ok: false, message: WORDS.notRemoved };
      }
      return { ok: true };
    },
    handlers: {
      "donations.tiltifySignIn": startSignIn,
      "donations.tiltifyCancel": () => {
        endSignIn(null);
        changed();
        return null;
      },
      "donations.tiltifyCampaign": choose,
    },
    campaign,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
