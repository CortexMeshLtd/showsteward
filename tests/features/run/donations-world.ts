/**
 * Money in a scenario: Ko-fi, Throne, Buy Me a Coffee, Patreon and Fourthwall with ShowSteward's relay, and the services that are asked or that send
 * themselves, all made up and in this process (packages/core/src/donations/testing.ts). Every donor is made up too. What the
 * streamer and the donors do on their websites goes through here.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { expect } from "vitest";
import type { CoreDeps } from "../../../packages/core/src/app/core-deps.js";
import { createRelayFeed, type RelayFeed } from "../../../packages/core/src/donations/relay-client.js";
import { newPrivateKey, publicKeyOf } from "../../../packages/core/src/donations/sealed.js";
import { silentLogger, systemClock, systemSchedule } from "../../../packages/core/src/ports/index.js";
import {
  createFakeDonorDrive,
  createFakeFourthwall,
  createFakePatreon,
  createFakeRelay,
  createFakeStreamElements,
  createFakeStreamlabs,
  createFakeTiltify,
  fourthwallData,
  kofiSample,
  type FakeDonorDrivePage,
  type FakePatron,
  type FakeSeChannel,
  type FakeSeTip,
  type FakeTiltifyCampaign,
} from "../../../packages/core/src/donations/testing.js";
import {
  DONATION_LIMITS,
  DONATION_PROVIDERS,
  DONATION_PROVIDER_WORDS,
  isSupporterProvider,
  isWishlistKind,
  RELAY_URL,
  type DonationKind,
  type DonationProviderId,
  type DonationRecord,
  type DonationService,
  type SupporterProviderId,
} from "../../../packages/protocol/src/index.js";
import { envelope, membership, nextId, payment, type Becomes, type BmacBody, type BmacMember } from "./bmac-site.js";
import { listPageOf } from "./list-page.js";
import { TwitchCharity } from "./twitch-charity.js";
import { bodyOf, keeps, passOn, redirect, signedByThrone, signsIn } from "./relay-half.js";
import { ME } from "./people.js";
import { MY_THRONE, ThronePictures, throneSends, type ThroneBody, type ThroneGift } from "./throne-site.js";
import type { World } from "./world.js";

export interface Money {
  value: number;
  currency: string;
}
/** What somebody pays for: a donation, where nothing is said. */
export interface Buys {
  kind: DonationKind;
  first?: boolean;
  tier?: string;
  count?: number;
  item?: string;
  /** A membership that is paid by the year. */
  yearly?: boolean;
  /** On a wishlist: nobody is told what it is. */
  isSurprise?: boolean;
}
export interface Gives {
  name: string;
  money: Money;
  message?: string;
  buys?: Buys;
  /** Buy Me a Coffee's own: how many coffees that is, that what they wrote is for me alone, and that it pays for all that was left. */
  coffees?: number;
  isHidden?: boolean;
  paysForAll?: boolean;
}
/** How far a campaign is, in the campaign's own currency. */
export interface Total {
  raised: Money;
  goal: number | null;
}
export type ServiceOf<P extends DonationProviderId> = Extract<DonationService, { provider: P }>;
/** What a charity's donations go to: a campaign on Tiltify or Twitch, a page on DonorDrive. */
export type Charity = "tiltify" | "donordrive" | "twitch-charity";
/** The campaign I follow, where a story doesn't say which. */
export const CAMPAIGN = "Cats in hats";
/** The longest wait between two looks at a service that has to be asked. */
const BETWEEN_LOOKS = 60_000;
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const TEST = "00000000-1111-2222-3333-444444444444";
/** What a month costs on Fourthwall. Patreon's tiers have theirs. */
const PRICES: Readonly<Record<string, number>> = { Bronze: 3, Silver: 5, Gold: 10 };

type Fakes = Awaited<ReturnType<DonationsWorld["make"]>>;
/** What can be away: a service, or the relay, which what Ko-fi, Throne, Buy Me a Coffee, Patreon and Fourthwall send comes through. */
export type Reached = keyof Fakes;
export const SERVICES: readonly Reached[] = ["relay", "tiltify", "donordrive", "streamelements", "streamlabs", "patreon", "fourthwall"];
/** The services I paste a link of ShowSteward's into. */
const PASTED = ["kofi", "throne", "bmac"] as const;
export type Pasted = (typeof PASTED)[number];
export const isPasted = (id: DonationProviderId): id is Pasted => (PASTED as readonly string[]).includes(id);
const throughRelay = (id: DonationProviderId): id is Pasted | "patreon" | "fourthwall" => isPasted(id) || isSupporterProvider(id);
/** Those are asked now and then what is new. */
const isAsked = (id: DonationProviderId): id is "tiltify" | "donordrive" => id === "tiltify" || id === "donordrive";
/** Decision 65: these wait for steps outside ShowSteward. */
const COMING_SOON = ["patreon", "fourthwall"] as const;
const THROUGH_RELAY = DONATION_PROVIDERS.filter(throughRelay);

/** How a message gets to my Throne link, where it isn't as usual: to another link, signed at another moment or by somebody else, with something else in it, or changed once it was signed. */
export interface ThroneWay {
  link?: string;
  at?: number;
  signs?: typeof signedByThrone;
  writes?: (sent: ThroneBody) => string;
  onItsWay?: (body: string) => string;
}

export class DonationsWorld {
  private made: Promise<Fakes> | null = null;
  /** All the relay was about to seal and keep, in turn, as text. */
  readonly toSeal: string[] = [];
  /** The link pasted into Ko-fi, the one before it, all there ever were, and the token Ko-fi sends with everything. */
  readonly kofi = { link: "", had: "", all: new Set<string>(), token: "11111111-2222-3333-4444-555555555555" };
  /** The same of the link pasted into Throne, which sends no token: it signs. */
  readonly throne = { link: "", had: "", all: new Set<string>() };
  /** And into Buy Me a Coffee, which has nothing but the link to show whose a message is. */
  readonly bmac = { link: "", had: "", all: new Set<string>() };
  /** What the relay answered Buy Me a Coffee last. */
  bmacWasTold = 0;
  readonly thronePictures = new ThronePictures();
  /** Services that somebody who runs ShowSteward has it try before they are ready, as that copy takes it (donations/service-environment.ts). */
  tried: Record<string, boolean> = {};
  private channel: FakeSeChannel | null = null;
  /** Which campaign or page donations go to: the one I follow. */
  private readonly following = new Map<Charity, string>();
  readonly away = new Set<Reached>();
  /** Who asked a service to keep them private: "kofi SubSam". */
  private readonly private = new Set<string>();
  /** What a service sends with every payment besides: a supporter's own details. */
  private readonly besides = new Map<DonationProviderId, { email?: string; street?: string; phone?: string }>();
  /** Sends the last donation of a service once more. */
  private readonly last = new Map<DonationProviderId, () => unknown>();
  /** When the ShowSteward that runs now started. */
  private began = 0;
  /** What a sign-in opened in my browser, and what the last page there said. */
  browser = { address: "", says: "" };
  private onTwitch: TwitchCharity | null = null;
  get charity(): TwitchCharity {
    return (this.onTwitch ??= new TwitchCharity(this.world));
  }

  constructor(private readonly world: World) {}

  fakes(): Promise<Fakes> {
    return (this.made ??= this.make());
  }
  private async make() {
    const { time } = this.world;
    const now = (): number => time.now();
    const [relay, tiltify, donordrive, streamelements, streamlabs, patreon, fourthwall] = await Promise.all([
      createFakeRelay({
        now,
        ...keeps(this.toSeal, now),
        also: (request, response) => this.atTheRelay(request, response),
        account: () => "me",
        alsoConnects: this.world.mods.connects,
      }),
      createFakeTiltify({ now }),
      createFakeDonorDrive({ now }),
      createFakeStreamElements({ now, schedule: time.schedule }),
      createFakeStreamlabs(time.schedule),
      createFakePatreon(),
      createFakeFourthwall(),
    ]);
    // Twitch can be asked about its charity from the start.
    void this.charity;
    // As the scenarios have them: three tiers on both, for moving up and down.
    patreon.tiers.splice(1, 0, { id: "tier-silver", title: "Silver", amountCents: 500 });
    fourthwall.tiers.unshift({ id: "mt_bronze", name: "Bronze" });
    const all = { relay, tiltify, donordrive, streamelements, streamlabs, patreon, fourthwall };
    this.world.after(() => Promise.all(Object.values(all).map((one) => ("stop" in one ? one.stop() : one.close()))));
    return all;
  }

  /** What ShowSteward starts with. The first time, the services with a link are as the story has them. */
  async begins(): Promise<Partial<CoreDeps>> {
    const first = this.made === null;
    this.began = this.world.time.now();
    const { relay, tiltify, donordrive, streamelements, streamlabs, patreon, fourthwall } = await this.fakes();
    if (first) for (const id of PASTED) if (this.had(id)) await this.pastedBefore(id);
    return {
      country: "GB",
      relay: { fake: relay.url },
      tiltify: { fake: tiltify.url },
      donordrive: { fake: donordrive.url },
      streamelements: { fake: streamelements.url },
      streamlabs: { fake: streamlabs.url },
      patreon: { fake: patreon.url },
      fourthwall: { fake: fourthwall.url },
      askPicture: this.thronePictures.ask,
      servicesReady: { ...Object.fromEntries(COMING_SOON.filter((id) => this.isReady(id)).map((id) => [id, true])), ...this.tried },
    };
  }
  /** Patreon and Fourthwall are in this version when the story has them connected, or says that they can be. */
  private isReady(id: DonationProviderId): boolean {
    const name = DONATION_PROVIDER_WORDS[id];
    if (id === "fourthwall" && this.world.story.includes("a gift to chat")) return true;
    return this.world.story.some((said) => new RegExp(`${name} (?:is connected|can be connected)|(?:on|from) ${name}\\b`).test(said));
  }

  // ------------------------------------------------------------ what ShowSteward has

  async state<P extends DonationProviderId>(id: P): Promise<ServiceOf<P>> {
    const { services } = await (await this.world.client()).request("donations.get", {});
    return services.find(({ provider }) => provider === id) as ServiceOf<P>;
  }
  async isConnected(id: DonationProviderId): Promise<boolean> {
    return (await this.state(id)).status === "on";
  }
  /** "Recent events", newest first. */
  async recent(id: DonationProviderId): Promise<DonationRecord[]> {
    return (await (await this.world.client()).request("donations.recent", { provider: id, limit: DONATION_LIMITS.keptEvents })).events;
  }
  /** The donations I have seen in a list, by who gave them: its page is still open when one has left the list. */
  private readonly listed = new Map<string, string>();
  /** "Replay" beside their last one. */
  async replays(name: string): Promise<void> {
    const all = await Promise.all(DONATION_PROVIDERS.map((id) => this.recent(id)));
    const last = all
      .flat()
      .filter(({ donorName }) => donorName === name)
      .sort((one, other) => other.at - one.at)[0];
    if (last) this.listed.set(name, last.id);
    const id = this.listed.get(name);
    if (id === undefined) throw new Error(`Nothing of ${name}'s has been in a list`);
    await this.world.does((client) => client.request("donations.replay", { id }));
  }
  /** ShowSteward has had all there is for it since it started, where it can: "0 recent events" is no answer before. */
  async hears(id: DonationProviderId): Promise<void> {
    const { time } = this.world;
    const { status } = await this.state(id);
    if (status !== "off" && status !== "needs-you" && !this.away.has(throughRelay(id) ? "relay" : (id as Reached))) {
      if (isAsked(id)) await time.sees(async () => expect((await this.state(id)).checkedAt ?? 0).toBeGreaterThanOrEqual(this.began), SECOND, BETWEEN_LOOKS);
      else await this.isReached(id);
    }
    await time.settle();
  }
  /** ShowSteward has started again, and is where it is a second later: listening to the relay, if it can. */
  async starts(): Promise<void> {
    if (this.made === null || this.away.has("relay")) return;
    for (const id of THROUGH_RELAY) if (["on", "connecting"].includes((await this.state(id)).status)) await this.isReached(id);
  }
  /** One that is asked now and then has been, about what is so there now. */
  async asksAgain(id: DonationProviderId): Promise<void> {
    const from = this.world.time.now();
    await this.world.time.sees(
      async () => {
        const { status, checkedAt } = await this.state(id);
        if (status !== "needs-you") expect(checkedAt ?? 0).toBeGreaterThan(from);
      },
      SECOND,
      5 * MINUTE,
    );
  }

  // ------------------------------------------------------------ connecting

  /** Whether the story begins with one of those connected: what it says first of it is so, or is what somebody gives there. */
  private had(id: Pasted): boolean {
    const name = DONATION_PROVIDER_WORDS[id];
    const first = this.world.story.find((said) => new RegExp(`${name} (?:is(?:n't)?|can be) connected|(?:on|from) ${name}\\b|${name} link`).test(said));
    return (
      first !== undefined &&
      !/isn't connected|can be connected|a test of/.test(first) &&
      (!first.includes(`${name} link`) || first.endsWith(`my ${name} link`)) &&
      !/^I (?:ask|have no)/.test(first)
    );
  }
  /**
   * I pasted my link there some time before the story: what ShowSteward has kept of that. Made this way because the service has to
   * send something for it to be connected, which would be in the list and in the month's count of every story.
   */
  private async pastedBefore(id: Pasted): Promise<void> {
    const privateKey = newPrivateKey();
    const { install, readKey, link } = await this.linkFor(publicKeyOf(privateKey), id);
    this.pasted(link, id);
    const known = id === "kofi" ? { token: this.kofi.token, oldToken: null } : { heard: true };
    await this.world.secrets.set(
      `donations.${id}`,
      JSON.stringify({ v: 2, install: { install, readKey, link, privateKey, ...known, oldSeq: 0, ignored: null, wrongKey: false }, leaving: [] }),
    );
    // My first gift has been, so the relay knows whose link it is.
    if (id === "throne") (await this.fakes()).relay.belongsTo(install, MY_THRONE.creator_id);
  }
  /** What the relay gives a ShowSteward of mine that asks for a link. */
  async linkFor(publicKey: string, id: Pasted = "kofi"): Promise<{ install: string; readKey: string; link: string }> {
    const { relay } = await this.fakes();
    const body = JSON.stringify({ publicKey, ...(id === "kofi" ? {} : { service: id }) });
    const answer = await fetch(`${relay.url}/v1/installs`, { method: "POST", headers: { authorization: "Twitch mine" }, body });
    return (await answer.json()) as { install: string; readKey: string; link: string };
  }
  /** This is the link there from now on. */
  pasted(link: string, id: Pasted = "kofi"): void {
    const its = this[id];
    its.had = its.link;
    its.link = link;
    its.all.add(link);
  }
  /** What the page has when I ask for my link, or for a new one; null when there is none, and I am told why. */
  async asksForLink(id: Pasted, which: "the one I have" | "a new one" = "the one I have"): Promise<string | null> {
    const methods = {
      kofi: ["donations.kofiLink", "donations.kofiNewLink"],
      throne: ["donations.throneLink", "donations.throneNewLink"],
      bmac: ["donations.bmacLink", "donations.bmacNewLink"],
    } as const;
    const method = methods[id][which === "a new one" ? 1 : 0];
    let link: string | null = null;
    await this.world.does(async (client) => {
      const made = await client.request(method, {});
      if (made.ok) link = made.link;
      return made;
    });
    if (link !== null) this.pasted(link, id);
    return link;
  }

  /** Another ShowSteward of mine that has the same link, as after moving to another computer: the part of it that collects. */
  private second: RelayFeed | null = null;
  async secondOpens(): Promise<void> {
    const { relay } = await this.fakes();
    const { install } = JSON.parse((await this.world.secrets.get("donations.kofi"))!) as { install: { install: string; readKey: string } };
    const second = createRelayFeed({
      url: `${relay.url.replace("http", "ws")}/v1/events`,
      onEvent: () => Promise.resolve(),
      onMissed: () => undefined,
      onTurnedAway: () => undefined,
      sender: () => null,
      onChange: () => undefined,
      clock: systemClock,
      schedule: systemSchedule,
      logger: silentLogger,
    });
    this.second = second;
    this.world.after(() => second.stop());
    second.start(install);
    await this.world.time.sees(() => expect(second.state().relay).toBe("online"), 250, 30 * SECOND);
    await this.world.time.settle();
  }
  async secondCloses(): Promise<void> {
    this.second!.stop();
    await this.world.time.settle();
  }

  private readonly connecting: Record<DonationProviderId, () => Promise<unknown>> = {
    // As in life, Ko-fi's test stays in the list.
    kofi: async () => {
      if ((await this.asksForLink("kofi")) === null) throw new Error(this.world.answered.join());
      await this.sendsTest({ value: 3, currency: "GBP" });
    },
    // It is connected from the first gift on.
    throne: async () => {
      if ((await this.asksForLink("throne")) === null) throw new Error(this.world.answered.join());
      await this.toThronesLink({ kind: "wishlist-gift", name: "Mossy Owl", item: "Teapot", money: { value: 12, currency: "GBP" } });
    },
    bmac: async () => {
      if ((await this.asksForLink("bmac")) === null) throw new Error(this.world.answered.join());
      await this.sendsTest({ value: 3, currency: "GBP" }, "bmac");
    },
    tiltify: async () => {
      await this.signsIn("tiltify");
      await this.follow("tiltify", this.nameOf("tiltify"));
    },
    donordrive: async () => this.follow("donordrive", this.nameOf("donordrive")),
    "twitch-charity": async () => {
      const client = await this.world.client();
      if (!(await this.state("twitch-charity")).allowed) {
        const { userCode } = await client.request("twitch.signIn", { slot: "broadcaster", features: ["charity"] });
        this.world.twitch.approve(userCode, { id: ME.id, login: ME.login, displayName: ME.name });
      }
      await this.world.time.during(client.request("donations.retry", { provider: "twitch-charity" }), 50);
    },
    streamelements: async () => this.world.does(async (client) => client.request("donations.streamElementsConnect", { token: (await this.mine()).jwt })),
    streamlabs: () => this.signsIn("streamlabs"),
    patreon: () => this.signsIn("patreon"),
    fourthwall: () => this.signsIn("fourthwall"),
  };
  /** Off again since, it is because I disconnected it. */
  private readonly wasConnected = new Set<DonationProviderId>();
  /** From its button in ShowSteward to its donations arriving, as I would do it. Nothing, when it is connected. */
  async connect(id: DonationProviderId): Promise<void> {
    const { world } = this;
    await world.client();
    // Without an overlay in OBS every donation is only listed. A story about that says how OBS is first.
    if (!world.obs.spokenOf) await world.overlay.ready();
    if (!(await this.isConnected(id))) await this.connecting[id]();
    await world.time.sees(async () => expect(await this.state(id)).toMatchObject({ status: "on", problem: null }));
    await this.isReached(id);
    this.wasConnected.add(id);
    world.answered = [];
  }

  /** My channel on StreamElements, and its JWT. */
  async mine(another = false): Promise<FakeSeChannel> {
    const { streamelements } = await this.fakes();
    if (another) this.channel = null;
    // By the name the story has for it, if it has one.
    const said = this.world.story.flatMap((words) => /the StreamElements channel (\w+)$/.exec(words)?.[1] ?? [])[0];
    return (this.channel ??= streamelements.addChannel(another ? undefined : said));
  }

  /** "Sign in with …": what it opens in my browser, or why there is nothing. */
  async startsSignIn(id: DonationProviderId): Promise<void> {
    await this.world.does(async (client) => {
      const answer = await (id === "tiltify"
        ? client.request("donations.tiltifySignIn", {})
        : id === "streamlabs"
          ? client.request("donations.streamlabsSignIn", {})
          : client.request("donations.signIn", { provider: id as "patreon" }));
      this.browser = { address: answer.ok ? answer.url : "", says: "" };
      return answer;
    });
  }
  /** What a page is given for a sign-in is at the real relay, as a page opens no other; and what really answers there. */
  private readonly signIns = new Map<string, string>();
  forAPage(answer: unknown): unknown {
    const { result } = (answer ?? {}) as { result?: { url?: unknown } | null };
    const url = result?.url;
    if (typeof url !== "string" || !/^http:\/\/127\.0\.0\.1:\d+\/oauth\//.test(url)) return answer;
    const real = url.replace(new URL(url).origin, RELAY_URL);
    this.signIns.set(real, url);
    return { ...(answer as object), result: { ...result, url: real } };
  }
  /** Where that sign-in ends up in a browser: at the service. */
  siteOf(address: string): string {
    const [, service] = /\/oauth\/(\w+)\//.exec(address) ?? [];
    return this.signIns.has(address) ? `https://${service}.com/` : address;
  }
  /** I press this on the page that is open there, and the browser goes on by itself until it is back. */
  async answersSignIn(id: DonationProviderId, how: "yes" | "no" | "not-let-in" = "yes"): Promise<void> {
    const fakes = await this.fakes();
    if (this.browser.address === "") throw new Error(`No sign-in of ${DONATION_PROVIDER_WORDS[id]}'s is open in my browser`);
    (fakes[id as "streamlabs"] satisfies { answersSignIn: string }).answersSignIn = how;
    this.browser.says = await this.world.time.during(
      fetch(this.browser.address).then((page) => page.text()),
      50,
    );
    await this.world.time.settle();
  }
  async signsIn(id: DonationProviderId, as?: string): Promise<void> {
    if (as !== undefined) await this.isCalled(id, as);
    await this.beginsInSetup(id);
    // The one a button on the page has opened, or one of its own.
    const opened = this.world.windows.computer.opened.findLast((address) => address.includes(`/oauth/${id}/`));
    const waits = opened === undefined ? undefined : this.signIns.get(opened);
    if (waits === undefined || !(await this.isWaiting(id))) await this.startsSignIn(id);
    else this.browser = { address: waits, says: "" };
    if (this.browser.address === "") throw new Error(`The sign-in didn't begin: ${this.world.answered.join()}`);
    await this.answersSignIn(id);
    await this.shows();
  }
  /** In setup a service is opened by its button first, and signed in to there. */
  private async beginsInSetup(id: DonationProviderId): Promise<void> {
    const page = this.world.windows.at("dashboard");
    const connect = `Connect ${DONATION_PROVIDER_WORDS[id]}`;
    if (!page || (await page.setupPlace()) === null || !(await page.offers(connect))) return;
    await page.press(connect);
    // Tiltify's is opened by that already.
    if (!(await this.isWaiting(id))) await page.press(`Sign in with ${DONATION_PROVIDER_WORDS[id]}`);
  }
  private async isWaiting(id: DonationProviderId): Promise<boolean> {
    const state = await this.state(id);
    // Tiltify's has no word of its own for it.
    return "signingIn" in state ? Boolean(state.signingIn) : id === "tiltify" && state.status === "connecting";
  }
  /** What I am called there: my name, my campaign's or my shop's. */
  private async isCalled(id: DonationProviderId, name: string): Promise<void> {
    const { tiltify, streamlabs, patreon, fourthwall } = await this.fakes();
    if (id === "tiltify") tiltify.user.username = name;
    else if (id === "streamlabs") streamlabs.user.display_name = name;
    else if (id === "patreon") patreon.campaign.name = name;
    else if (id === "fourthwall") fourthwall.shop.name = name;
    else throw new Error(`Nobody signs in to ${DONATION_PROVIDER_WORDS[id]} by a name`);
  }
  /** The service lets go of ShowSteward, and ShowSteward has found that out: at the latest when it next asks for something. */
  async endsSignIn(id: DonationProviderId): Promise<void> {
    const fakes = await this.fakes();
    if (id === "streamelements") {
      fakes.streamelements.revoke((await this.mine()).jwt);
      fakes.streamelements.dropAll();
    } else if (id === "fourthwall") {
      await fakes.fourthwall.send("PLATFORM_APP_DISCONNECTED", {});
      fakes.fourthwall.webhooks.length = 0;
      fakes.fourthwall.endSignIns();
    } else {
      if (id !== "tiltify" && id !== "streamlabs" && id !== "patreon") throw new Error(`${DONATION_PROVIDER_WORDS[id]} has no sign-in of its own`);
      fakes[id].endSignIns();
      if (id === "streamlabs") fakes.streamlabs.dropSockets();
      // It asks Patreon nothing until it starts.
      if (id === "patreon") {
        await this.world.closeShowSteward();
        await this.world.startShowSteward();
      }
    }
    await this.world.time.sees(async () => expect((await this.state(id)).status).toBe("needs-you"), 5 * SECOND, 10 * MINUTE);
  }

  /** The line to it is open, for one that sends its donations by itself. */
  private async isReached(id: DonationProviderId): Promise<void> {
    const { relay, streamelements, streamlabs } = await this.fakes();
    const open: Partial<Record<DonationProviderId, () => boolean>> = {
      kofi: () => relay.connected("kofi"),
      throne: () => relay.connected("throne"),
      bmac: () => relay.connected("bmac"),
      patreon: () => relay.connected("patreon"),
      fourthwall: () => relay.connected("fourthwall"),
      streamelements: () => streamelements.open() > 0,
      streamlabs: () => streamlabs.sockets() > 0,
    };
    await this.world.time.sees(
      () => expect(open[id]?.() ?? true, `whether ShowSteward has reached ${DONATION_PROVIDER_WORDS[id]}`).toBe(true),
      SECOND,
      5 * MINUTE,
    );
  }

  // ------------------------------------------------------------ campaigns

  /** The one donations go to there: the one I follow, or the first the story names. */
  private nameOf(id: Charity, isOver: (name: string) => boolean = () => false): string {
    const name = DONATION_PROVIDER_WORDS[id];
    const said = this.world.story.flatMap((words) => new RegExp(`"([^"]+)" (?:on|ends on|starts on|is removed from) ${name}$`).exec(words)?.[1] ?? []);
    return this.following.get(id) ?? said.find((one) => !isOver(one)) ?? CAMPAIGN;
  }
  /** Where a campaign of this name is: where the story says, or on the one service it speaks of. */
  whereIs(name: string): Charity {
    const all: Charity[] = ["tiltify", "donordrive", "twitch-charity"];
    const { story } = this.world;
    return (
      all.find((id) => story.some((said) => said.includes(`"${name}"`) && said.endsWith(DONATION_PROVIDER_WORDS[id]))) ??
      all.find((id) => story.some((said) => said.startsWith(`"${DONATION_PROVIDER_WORDS[id]}" says "${name} `))) ??
      all.find((id) => story.some((said) => said.includes(DONATION_PROVIDER_WORDS[id]))) ??
      "tiltify"
    );
  }
  async campaign(called?: string, from: Partial<FakeTiltifyCampaign> = {}): Promise<FakeTiltifyCampaign> {
    const { tiltify } = await this.fakes();
    const name = called ?? this.nameOf("tiltify", (one) => tiltify.campaigns.some((it) => it.name === one && it.status === "retired"));
    return tiltify.campaigns.find((one) => one.name === name) ?? tiltify.addCampaign({ ...from, name });
  }
  async page(name = this.nameOf("donordrive"), from: Partial<FakeDonorDrivePage> = {}): Promise<FakeDonorDrivePage> {
    const { donordrive } = await this.fakes();
    // Its address is the one the story has for it, if it has one.
    const alias = this.world.story.flatMap((words) => /"https:\/\/www\.extra-life\.org\/participant\/([a-z]+)"/.exec(words)?.[1] ?? [])[0];
    const there = donordrive.pages.find((one) => one.displayName === name);
    return there ?? donordrive.addPage({ ...(alias === undefined ? {} : { alias }), ...from, displayName: name });
  }
  /** I choose this one in ShowSteward. */
  async follow(id: Charity, name: string): Promise<void> {
    const { world } = this;
    if (id === "tiltify") {
      const { id: campaign } = await this.campaign(name);
      if ((await this.state("tiltify")).status === "off") await this.signsIn("tiltify");
      await world.time.sees(async () => expect((await this.state("tiltify")).campaigns?.map((one) => one.name)).toContain(name));
      await world.does((client) => client.request("donations.tiltifyCampaign", { id: campaign }));
    } else if (id === "donordrive") {
      const { kind, id: page } = await this.page(name);
      await world.does((client) => client.request("donations.donorDriveConnect", { address: `https://www.extra-life.org/${kind}s/${page}` }));
    } else {
      await this.connect("twitch-charity");
      await this.charity.starts(name);
      await world.time.sees(async () => expect((await this.state("twitch-charity")).campaign?.name).toBe(name));
    }
    if ((await this.state(id)).campaign?.name === name) this.following.set(id, name);
  }
  /** So much has been raised there by now, whoever gave it. */
  async stands(name: string, { raised, goal }: Total): Promise<void> {
    const id = this.whereIs(name);
    if (id === "twitch-charity") {
      await this.charity.stands(name, raised, goal);
      return this.shows();
    }
    const gifts = (given: { amount?: number | { value: string } }[]): number =>
      given.reduce((sum, { amount = 0 }) => sum + (typeof amount === "number" ? amount : Number(amount.value)), 0);
    if (id === "tiltify") {
      const campaign = await this.campaign(name);
      Object.assign(campaign, { raisedBefore: raised.value - gifts(campaign.donations), goal: String(goal ?? 0), currency: raised.currency });
    } else {
      const page = await this.page(name);
      Object.assign(page, { raisedBefore: raised.value - gifts(page.donations), fundraisingGoal: goal ?? 0 });
    }
    // What it says next is that.
    if (this.world.isRunning && (await this.state(id)).campaign?.name === name)
      await this.world.time.sees(
        async () => {
          const { campaign } = await this.state(id);
          expect({ raised: campaign?.raised.value, goal: campaign?.goal?.value ?? null }).toEqual({ raised: raised.value, goal: goal || null });
        },
        SECOND,
        BETWEEN_LOOKS,
      );
  }

  // ------------------------------------------------------------ donations

  asksPrivacy(id: DonationProviderId, name: string): void {
    this.private.add(`${id} ${name}`);
  }
  sendsBesides(id: DonationProviderId, words: readonly string[]): void {
    const all = this.besides.get(id) ?? {};
    for (const one of words) all[one.includes("@") ? "email" : /^[\d ]+$/.test(one) ? "phone" : "street"] = one;
    this.besides.set(id, all);
  }

  private readonly paying: Record<DonationProviderId, (gives: Gives & Required<Pick<Gives, "buys">>) => Promise<unknown>> = {
    kofi: ({ name, money: { value, currency }, message, buys }) => {
      const { email, street, phone } = this.besides.get("kofi") ?? {};
      const what = {
        from_name: name,
        is_public: !this.private.has(`kofi ${name}`),
        amount: value.toFixed(2),
        currency,
        message: message ?? null,
        ...(buys.kind === "membership"
          ? { type: "Subscription", is_subscription_payment: true, is_first_subscription_payment: buys.first, tier_name: buys.tier ?? null }
          : buys.kind === "shop-order"
            ? { type: "Shop Order", shop_items: [{ direct_link_code: "1a2b3c4d5e", variation_name: "Blue", quantity: buys.count }] }
            : { type: buys.kind === "commission" ? "Commission" : "Donation" }),
        ...(email ? { email } : {}),
        ...(street || phone ? { shipping: { full_name: name, street_address: street, city: "Whitby", postal_code: "AB1 2CD", telephone: phone } } : {}),
      };
      return this.toKofisLink(what);
    },
    throne: ({ name, money, message, buys: { kind, item = "Mug", isSurprise } }) => {
      if (!isWishlistKind(kind)) throw new Error(`Nobody pays for a ${kind} on Throne`);
      return this.toThronesLink({
        kind,
        name: this.private.has(`throne ${name}`) ? null : name,
        item,
        money,
        ...(isSurprise === undefined ? {} : { isSurprise }),
        ...(message === undefined ? {} : { message }),
      });
    },
    bmac: ({ name, money, message, buys, coffees, isHidden, paysForAll }) => {
      // Without a level it is monthly or yearly support.
      if (buys.kind === "membership") return this.joinsBmac({ id: nextId(), name, level: buys.tier ?? null, money, ...(buys.yearly ? { yearly: true } : {}) });
      const { of, data } = payment({
        buys,
        name,
        money,
        besides: this.besides.get("bmac") ?? {},
        ...(message === undefined ? {} : { note: message }),
        ...(coffees === undefined ? {} : { coffees }),
        ...(isHidden === undefined ? {} : { noteHidden: isHidden }),
        ...(paysForAll === undefined ? {} : { paysForAll }),
      });
      this.paidOnBmac.set(name, { of, data });
      return this.toBmacsLink(envelope(`${of}.created`, data, this.world.time.now()));
    },
    tiltify: async ({ name, money: { value, currency }, message }) => {
      const { tiltify } = await this.fakes();
      const given = tiltify.donate(await this.campaign(), { name, amount: value.toFixed(2), currency, message: message ?? null });
      // It is in what Tiltify answers for as long as it is among the newest: changed there, it is the newest once more.
      this.last.set("tiltify", () => (given.completed_at = new Date(this.world.time.now()).toISOString()));
    },
    donordrive: async ({ name, money: { value }, message }) => {
      const { donordrive } = await this.fakes();
      const given = donordrive.donate(await this.page(), { name, amount: value, message: message ?? null });
      this.last.set("donordrive", () => (given.createdDateUTC = new Date(this.world.time.now()).toISOString().replace("Z", "+0000")));
    },
    "twitch-charity": async ({ name, money }) => {
      this.last.set("twitch-charity", await this.charity.donates(name, money));
    },
    streamelements: async ({ name, money: { value, currency }, message = "" }) => {
      const { streamelements } = await this.fakes();
      const { email } = this.besides.get("streamelements") ?? {};
      const channel = await this.mine();
      const tip = { name, amount: value, currency, message, ...(email ? { email } : {}) };
      const id = streamelements.tip(channel, { ...tip, ...(this.tips.isHeld ? { approved: "pending" } : {}) });
      if (this.tips.isHeld) this.tips.held.set(name, { ...tip, id });
      this.last.set("streamelements", () => streamelements.tip(channel, { ...tip, id }));
    },
    streamlabs: async ({ name, money: { value, currency }, message = "" }) => {
      const { streamlabs } = await this.fakes();
      // It has nothing to say so with: they give no name.
      const tip = { name: this.private.has(`streamlabs ${name}`) ? "" : name, amount: value.toFixed(2), currency, message };
      const id = streamlabs.tip(tip);
      this.last.set("streamlabs", () => streamlabs.tip({ ...tip, id }));
    },
    patreon: ({ name, money, buys }) => {
      if (buys.kind !== "membership") throw new Error(`Nobody pays for a ${buys.kind} on Patreon`);
      return this.asPatron(buys.first === false ? "members:update" : "members:pledge:create", name, { ...(buys.tier ? { tier: buys.tier } : {}), money });
    },
    fourthwall: async ({ name, money: { value, currency }, message = "", buys }) => {
      const { fourthwall } = await this.fakes();
      if (isWishlistKind(buys.kind)) throw new Error("Fourthwall has no wishlist");
      const [type, data] = {
        donation: () => {
          const given = fourthwallData.donation(name, value, message);
          // Fourthwall's own list has it too, whatever becomes of what it sends.
          fourthwall.donations.unshift({
            id: given.id as string,
            username: name,
            message,
            amount: value,
            currency,
            status: "COMPLETED",
            createdAt: new Date(this.world.time.now()).toISOString(),
          });
          return ["DONATION", given] as const;
        },
        "shop-order": () => ["ORDER_PLACED", fourthwallData.order(name, value, buys.count ?? 1, message)] as const,
        "chat-gift": () => ["GIFT_PURCHASE", fourthwallData.gift(name, value, buys.count ?? 1, buys.item ?? "Hoodie")] as const,
        membership: () => {
          const tier = buys.tier ?? "Gold";
          this.members.set(`fourthwall ${name}`, { tier, money: { value, currency } });
          return ["SUBSCRIPTION_PURCHASED", fourthwallData.membership(name, `mt_${tier.toLowerCase()}`, value)] as const;
        },
        commission: () => {
          throw new Error("Fourthwall has no commissions");
        },
      }[buys.kind]();
      await this.fromFourthwall(type, inCurrency(data, currency));
    },
  };

  /** Somebody gives this there, and ShowSteward has heard of it, unless it can't. */
  async pays(id: DonationProviderId, gives: Gives): Promise<void> {
    const { world } = this;
    const all = { buys: { kind: "donation" as const }, ...gives };
    if (world.isRunning && !world.obs.spokenOf) await world.overlay.ready();
    // The story begins with it, unless it is there from before I connect it.
    const isLater = world.story.some((said) =>
      new RegExp(`^I (?:sign in to|connect|follow .*on|start signing in to) ${DONATION_PROVIDER_WORDS[id]}\\b`).test(said),
    );
    if (!world.isRunning && this.made === null && !isLater) await this.connect(id);
    else if (world.isRunning && !isLater && !this.wasConnected.has(id) && (await this.state(id)).status === "off") await this.connect(id);
    const before = world.isRunning ? (await this.state(id)).changes : 0;
    await this.paying[id](all);
    await world.time.settle();
    // Nobody donates and I start it, in the same thousandth of a second.
    if (!world.isRunning) return world.time.advance(SECOND);
    if (world.asleep) return;
    const { status } = await this.state(id);
    if (this.away.has(throughRelay(id) ? "relay" : (id as Reached))) {
      // Or a story about what comes late would be about nothing.
      expect((await this.state(id)).changes, "what ShowSteward has heard from there, which it can't reach").toBe(before);
      return;
    }
    if (isAsked(id) && status !== "needs-you" && status !== "off") await this.isAskedAgain(id, before);
    await this.shows();
  }
  /** What came in by itself is on the page I look at, when there is one. */
  private async shows(): Promise<void> {
    if (this.world.windows.isOpen()) await this.world.moment();
  }
  private async isAskedAgain(id: "tiltify" | "donordrive", before: number): Promise<void> {
    const { time } = this.world;
    const asked = time.now();
    const since = (await this.state(id)).checkedAt ?? 0;
    while ((await this.state(id)).changes === before && time.now() - asked < BETWEEN_LOOKS) await time.advance(SECOND);
    if ((await this.state(id)).changes === before) expect((await this.state(id)).checkedAt).toBeGreaterThan(since);
  }
  /** So many at once, as after a raid: strangers, one after another. */
  async manyPay(id: DonationProviderId, count: number, money: Money): Promise<void> {
    if (this.world.isRunning && (await this.state(id)).status === "off") await this.connect(id);
    // Twenty at a time, as fast as they get there.
    for (let i = 1; i <= count; i += 20) {
      await Promise.all(
        Array.from({ length: Math.min(20, count - i + 1) }, (_, n) => this.paying[id]({ name: `Viewer ${i + n}`, money, buys: { kind: "donation" } })),
      );
      await this.world.time.settle();
    }
    if (!this.world.isRunning) await this.world.time.advance(SECOND);
    else if (isAsked(id) && !this.world.asleep) await this.asksAgain(id);
  }
  /** The same donation comes from there a second time. */
  async sendsAgain(id: DonationProviderId): Promise<void> {
    const again = this.last.get(id);
    if (!again) throw new Error(`Nobody has donated on ${DONATION_PROVIDER_WORDS[id]}`);
    await again();
    await this.world.time.settle();
    if (this.world.isRunning && isAsked(id)) await this.asksAgain(id);
  }

  /** Ko-fi sends this to the link I pasted there, or to another. */
  async fromKofi(message: Record<string, unknown>, link = this.kofi.link): Promise<number> {
    const status = await this.toKofisLink(message, link);
    await this.world.time.settle();
    // Not in the same thousandth of a second as I start it.
    if (!this.world.isRunning) await this.world.time.advance(SECOND);
    await this.shows();
    return status;
  }
  private async toKofisLink(message: Record<string, unknown>, link = this.kofi.link): Promise<number> {
    const { relay } = await this.fakes();
    if (link === "") throw new Error("No link of mine is pasted into Ko-fi");
    const sent = kofiSample({ verification_token: this.kofi.token, ...message });
    this.last.set("kofi", () => relay.fromKofi(this.kofi.link, sent));
    return relay.fromKofi(link, sent);
  }
  /** Throne sends this to the link I pasted there, or to another: signed by it, unless somebody else sends it. */
  async toThronesLink(gift: ThroneGift, how: ThroneWay = {}): Promise<number> {
    const { link = this.throne.link, at = this.world.time.now(), signs = signedByThrone, writes = JSON.stringify, onItsWay = (body) => body } = how;
    const { relay } = await this.fakes();
    if (link === "") throw new Error("No link of mine is pasted into Throne");
    const body = writes(throneSends({ besides: this.besides.get("throne") ?? {}, picture: this.thronePictures.addressOf(gift.item), ...gift }));
    const post = (to: string): Promise<number> => relay.fromService(to, onItsWay(body), signs(body, at));
    this.last.set("throne", () => post(this.throne.link));
    const status = await post(link);
    await this.world.time.settle();
    return status;
  }
  /** Buy Me a Coffee sends this to the link I pasted there, or to another. */
  async toBmacsLink(body: BmacBody | string, link = this.bmac.link): Promise<number> {
    const { relay } = await this.fakes();
    if (link === "") throw new Error("No link of mine is pasted into Buy Me a Coffee");
    const post = async (to: string, sent: BmacBody | string): Promise<number> =>
      (this.bmacWasTold = await relay.fromService(to, typeof sent === "string" ? sent : JSON.stringify(sent)));
    // Another try of it is another delivery, of the same payment.
    if (typeof body !== "string") this.last.set("bmac", () => post(this.bmac.link, { ...body, event_id: nextId(), attempt: 2 }));
    const status = await post(link, body);
    await this.world.time.settle();
    // Not in the same thousandth of a second as I start it.
    if (!this.world.isRunning) await this.world.time.advance(SECOND);
    await this.shows();
    return status;
  }
  /** What each supporter last paid for there, and my members there. */
  private readonly paidOnBmac = new Map<string, { of: string; data: Record<string, unknown> }>();
  private readonly onBmac = new Map<string, BmacMember>();
  private joinsBmac(member: BmacMember): Promise<number> {
    this.onBmac.set(member.name, member);
    return this.changesOnBmac(member, "started");
  }
  private changesOnBmac(member: BmacMember, becomes: Becomes): Promise<number> {
    const { type, data } = membership(member, becomes, this.besides.get("bmac"));
    return this.toBmacsLink(envelope(type, data, this.world.time.now()));
  }
  /** I give what somebody paid there back. */
  async refundsOnBmac(name: string, { value, currency }: Money): Promise<void> {
    const paid = this.paidOnBmac.get(name);
    if (!paid) throw new Error(`${name} has paid nothing on Buy Me a Coffee`);
    expect({ value: paid.data.amount, currency: paid.data.currency }, `what ${name} paid`).toEqual({ value, currency });
    const data = { ...paid.data, status: "refunded", refunded: "true" };
    await this.toBmacsLink(envelope(`${paid.of}.refunded`, data, this.world.time.now()));
  }

  /** I press the test button on Ko-fi's or Buy Me a Coffee's page. */
  async sendsTest({ value, currency }: Money, id: DonationProviderId = "kofi"): Promise<number> {
    if (id !== "kofi" && id !== "bmac") throw new Error(`${DONATION_PROVIDER_WORDS[id]} has no test button`);
    // The link a page of ShowSteward's has made for me is the one I paste there first.
    if (this[id].link === "" && (await this.state(id)).status === "connecting") await this.asksForLink(id);
    if (id === "bmac") {
      const { of, data } = payment({ buys: { kind: "donation" }, name: "Alex", money: { value, currency }, note: "Keep up the great work!" });
      // Each test of it is the same payment, with the same number.
      return this.toBmacsLink(envelope(`${of}.created`, { ...data, id: 98_765 }, this.world.time.now(), { live: false }));
    }
    return this.fromKofi({ from_name: "Ko-fi Team", amount: value.toFixed(2), currency, kofi_transaction_id: TEST });
  }
  /** What I paste there still gets through to the relay. */
  async takes(link: string, id: Pasted = "kofi"): Promise<boolean> {
    const { relay } = await this.fakes();
    // The relay knows no link of that address; one it knows would refuse what nobody has signed, or leave it out.
    if (id !== "kofi") return (await relay.fromService(link, "{}")) !== 404;
    return (await relay.fromKofi(link, kofiSample({ verification_token: "a look at whether it is there" }))) !== 404;
  }

  /** Tips that wait on StreamElements until I approve them, for whoever has that switched on there. */
  readonly tips = { isHeld: false, held: new Map<string, FakeSeTip & { id: string }>() };
  async answersTip(name: string, answer: "allowed" | "rejected"): Promise<void> {
    const { streamelements } = await this.fakes();
    const held = this.tips.held.get(name);
    if (!held) throw new Error(`No tip of ${name}'s waits for me. There are: ${[...this.tips.held.keys()].join(" · ") || "none"}`);
    const { id, ...tip } = held;
    this.tips.held.delete(name);
    streamelements.moderate(await this.mine(), id, answer, tip);
    await this.world.time.settle();
  }
  /** What Fourthwall sent me last never got to the relay. */
  async neverArrived(): Promise<void> {
    const { relay } = await this.fakes();
    if (this.world.isRunning) throw new Error("ShowSteward runs, and has it already");
    expect(relay.held(), "what the relay holds").toBeGreaterThan(0);
    relay.loses("fourthwall");
  }
  /** A gift draw on Fourthwall starts, for so many, or ends with these winners. */
  async draws(item: string, { count, winners = [] }: { count?: number; winners?: string[] }): Promise<void> {
    const [type, many] = count === undefined ? (["GIFT_DRAW_ENDED", Math.max(1, winners.length)] as const) : (["GIFT_DRAW_STARTED", count] as const);
    await this.fromFourthwall(type, fourthwallData.draw(item, many, winners));
  }
  /** Everybody the story made a member there. */
  membersOf(id: SupporterProviderId): string[] {
    return [...this.members.keys()].flatMap((key) => (key.startsWith(`${id} `) ? [key.slice(id.length + 1)] : []));
  }
  /** Something about a member of mine changes there, and ShowSteward is told as the service does. */
  async memberChanges(
    id: SupporterProviderId | "bmac",
    name: string,
    what: "moves" | "cancels" | "pauses" | "runs out" | "payment fails",
    to?: string,
  ): Promise<void> {
    if (id === "bmac") {
      const member = this.onBmac.get(name);
      if (!member) throw new Error(`${name} is no member of mine on Buy Me a Coffee`);
      const becomes = { moves: "updated", cancels: "cancelled", pauses: "paused", "runs out": null, "payment fails": null } as const;
      const now = becomes[what];
      if (now === null) throw new Error(`Buy Me a Coffee has no word for "${what}"`);
      const is = to === undefined ? member : { ...member, level: to };
      this.onBmac.set(name, is);
      await this.changesOnBmac(is, now);
      return;
    }
    if (what === "pauses") throw new Error(`Nobody pauses on ${DONATION_PROVIDER_WORDS[id]}`);
    const was = this.members.get(`${id} ${name}`);
    if (!was) throw new Error(`${name} is no member of mine on ${DONATION_PROVIDER_WORDS[id]}`);
    const tier = to ?? was.tier;
    if (id === "patreon") {
      const patreon = {
        moves: () => this.asPatron("members:pledge:update", name, { tier }),
        cancels: () => this.asPatron("members:pledge:delete", name, { tier }, { status: "former_patron" }),
        "payment fails": () => this.asPatron("members:update", name, { tier }, { status: "declined_patron", chargeStatus: "Declined" }),
        "runs out": () => this.asPatron("members:update", name, { tier }, { status: "former_patron" }),
      };
      return patreon[what]();
    }
    const value = to === undefined ? was.money.value : PRICES[to];
    if (value === undefined) throw new Error(`Say what "${to}" costs, in run/donations-world.ts. There are: ${Object.keys(PRICES).join(" · ")}`);
    if (what === "payment fails") throw new Error("Say how a payment fails on Fourthwall, in run/donations-world.ts");
    this.members.set(`fourthwall ${name}`, { tier, money: { value, currency: was.money.currency } });
    await this.fromFourthwall(
      what === "runs out" ? "SUBSCRIPTION_EXPIRED" : "SUBSCRIPTION_CHANGED",
      fourthwallData.membership(name, `mt_${tier.toLowerCase()}`, value, what === "cancels" ? "CANCELLED" : "ACTIVE"),
    );
  }

  /** Each member of mine, as Patreon and Fourthwall have them now: "patreon Rookwood". */
  private readonly members = new Map<string, { tier: string; money: Money }>();
  /** Patreon says this of one of my patrons. */
  async asPatron(event: string, name: string, now: { tier?: string; money?: Money } = {}, change: Partial<FakePatron> = {}): Promise<void> {
    const { patreon } = await this.fakes();
    const tierOf = (cents: number) => patreon.tiers.find(({ amountCents }) => amountCents === cents)?.title;
    const was = this.members.get(`patreon ${name}`);
    const given = now.money ? Math.round(now.money.value * 100) : undefined;
    const tier = now.tier ?? (given === undefined ? undefined : tierOf(given)) ?? was?.tier ?? "Gold";
    const is = patreon.tiers.find(({ title }) => title === tier);
    if (!is) throw new Error(`There is no "${tier}" on Patreon. There are: ${patreon.tiers.map(({ title }) => title).join(" · ")}`);
    const cents = given ?? is.amountCents;
    this.members.set(`patreon ${name}`, { tier, money: { value: cents / 100, currency: "GBP" } });
    const patron: FakePatron = {
      id: `member-${name}`,
      name: this.private.has(`patreon ${name}`) ? null : name,
      cents,
      tierId: is.id,
      chargeDate: new Date(this.world.time.now()).toISOString(),
      ...this.besides.get("patreon"),
      ...change,
    };
    if (patreon.webhooks.length === 0) return;
    await patreon.send(event, patron);
    await this.world.time.settle();
  }
  async fromFourthwall(type: string, data: Record<string, unknown>): Promise<void> {
    const { fourthwall } = await this.fakes();
    const { email, street, phone } = this.besides.get("fourthwall") ?? {};
    const address = { name: "Kat", address1: street, phone };
    const own = { ...(email ? { email } : {}), ...(street ? { billing: { address }, shipping: { address } } : {}) };
    // One that has let go of ShowSteward has nowhere to send it.
    if (fourthwall.webhooks.length === 0) return;
    await fourthwall.send(type, { ...data, ...own });
    await this.world.time.settle();
  }

  // ------------------------------------------------------------ going away

  /** ShowSteward can't reach it. What is donated there meanwhile still gets there. A line that has gone dead says nothing of this either. */
  async goesAway(...gone: Reached[]): Promise<void> {
    const { relay, tiltify, donordrive, streamelements, streamlabs } = await this.fakes();
    for (const one of gone) {
      this.away.add(one);
      if (one === "relay") {
        relay.feedDown = true;
        if (!relay.deaf) relay.drop();
        this.world.mods.losesTheRelay();
      } else if (one === "tiltify") tiltify.down = true;
      else if (one === "donordrive") donordrive.answers = "down";
      else if (one === "streamelements") {
        streamelements.draining = true;
        streamelements.dropAll();
      } else if (one === "streamlabs") {
        streamlabs.down = true;
        streamlabs.dropSockets();
      }
    }
    await this.world.time.settle();
  }
  /** ShowSteward has found out that it can't reach this one, if it is one that it asks now and then. */
  async misses(id: DonationProviderId): Promise<void> {
    if (!this.world.isRunning || !isAsked(id) || (await this.state(id)).status !== "on") return;
    await this.world.time.sees(async () => expect((await this.state(id)).status).toBe("trouble"), SECOND, BETWEEN_LOOKS);
  }
  async missesRelay(): Promise<void> {
    if (!this.world.isRunning || (await this.state("kofi")).status !== "on") return;
    await this.world.time.sees(async () => expect((await this.state("kofi")).status).toBe("trouble"), SECOND, BETWEEN_LOOKS);
  }
  /** It answers, and ShowSteward has found that out: it tries by itself, less often the longer it lasts. */
  async comesBack(...back: Reached[]): Promise<void> {
    const { relay, tiltify, donordrive, streamelements, streamlabs } = await this.fakes();
    const from = this.world.time.now();
    for (const one of back) {
      this.away.delete(one);
      if (one === "relay") {
        relay.feedDown = false;
        await this.world.mods.hasTheRelay();
      } else if (one === "tiltify") tiltify.down = false;
      else if (one === "donordrive") donordrive.answers = "properly";
      else if (one === "streamelements") streamelements.draining = false;
      else if (one === "streamlabs") streamlabs.down = false;
    }
    // Or it is for me to have it try at once.
    if (!this.world.isRunning || /^I press "Try now"/.test(this.world.next ?? "")) return this.world.time.settle();
    for (const id of back.flatMap((one): DonationProviderId[] => (one === "relay" ? THROUGH_RELAY : [one]))) {
      const { status } = await this.state(id);
      if (status === "off" || status === "needs-you") continue;
      if (isAsked(id)) await this.world.time.sees(async () => expect((await this.state(id)).checkedAt).toBeGreaterThan(from), SECOND, 5 * MINUTE);
      else await this.isReached(id);
    }
  }

  // ------------------------------------------------------------ the relay's other half

  /** What the relay does besides keeping messages. True: it was that. */
  private async atTheRelay(request: IncomingMessage, response: ServerResponse): Promise<boolean> {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    // Ko-fi's own road to it is another than mine.
    if (this.away.has("relay") && !url.pathname.startsWith("/k/")) {
      request.socket.destroy();
      return true;
    }
    if (await listPageOf(this.world).answers(request, response)) return true;
    if (await this.world.mods.atTheRelay(request, response)) return true;
    const [, service = "", step = ""] = /^\/oauth\/(\w+)\/(start|return|token)$/.exec(url.pathname) ?? [];
    if (service === "") return false;
    const { relay, tiltify, streamlabs, patreon, fourthwall } = await this.fakes();
    // That stand-in does the relay's half itself.
    if (service === "tiltify") {
      if (step === "token") await passOn(response, tiltify.url + url.pathname, "application/json", await bodyOf(request));
      else redirect(response, tiltify.url + url.pathname, Object.fromEntries(url.searchParams));
      return true;
    }
    const clientOf = ({ clientId, clientSecret }: { clientId: string; clientSecret: string }) => ({ id: clientId, secret: clientSecret });
    const services = {
      streamlabs: {
        page: `${streamlabs.url}/api/v2.0/authorize`,
        asks: { client_id: streamlabs.clientId, response_type: "code", scope: "socket.token" },
        tokens: `${streamlabs.url}/api/v2.0/token`,
        as: "json" as const,
        client: clientOf(streamlabs),
      },
      patreon: {
        page: `${patreon.url}/oauth2/authorize`,
        asks: { client_id: patreon.clientId, response_type: "code" },
        tokens: `${patreon.url}/api/oauth2/token`,
        as: "form" as const,
        client: clientOf(patreon),
      },
      fourthwall: {
        page: `${fourthwall.url}/admin/platform-apps/${fourthwall.clientId}/connect`,
        asks: {},
        tokens: `${fourthwall.url}/open-api/v1.0/platform/token`,
        as: "form" as const,
        client: clientOf(fourthwall),
      },
    };
    return signsIn(relay.url, service, step, services, request, response);
  }
}

/** Fourthwall's own examples are in pounds. */
const inCurrency = (data: Record<string, unknown>, currency: string): Record<string, unknown> =>
  currency === "GBP" ? data : (JSON.parse(JSON.stringify(data).replaceAll('"currency":"GBP"', `"currency":"${currency}"`)) as Record<string, unknown>);
