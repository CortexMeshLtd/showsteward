/**
 * Donations (milestone M10, decision records 51 and 65): the services they come from, and what is done with them.
 */
import { randomUUID } from "node:crypto";
import {
  DONATION_PROVIDER_WORDS,
  DONATION_PROVIDERS,
  RELAY_ONLINE,
  RELAY_URL,
  serviceReady,
  type StreamEvent,
  type AppMethodHandlers,
} from "@showsteward/protocol";
import {
  askOnInternet,
  baseOf,
  createAlertDesk,
  createBmac,
  createDonations,
  createDonorDrive,
  createFourthwall,
  createGiftPictures,
  type LinkDeps,
  createKofi,
  createPatreon,
  createStreamElements,
  createStreamlabs,
  createSupporters,
  createThrone,
  createTiltify,
  createTwitchCharity,
  currencyOf,
  donationsArea,
  recentFourthwallEvents,
  relayReady,
} from "../../donations/index.js";
import type { Activity } from "../../activity/index.js";
import type { createRegulars } from "../../regulars/index.js";
import { partTopic } from "../state-topics.js";
import type { Shared } from "./shared.js";

/** The charity services, made early because goal bars follow their campaigns. assembleDonations, below, runs them. */
export function assembleCharities(
  { deps, settings, secrets, clock, logger, diagnostics }: Shared,
  {
    twitch,
    eventSub,
    helix,
  }: Pick<Parameters<typeof createTwitchCharity>[0], "eventSub" | "helix"> & { twitch: Parameters<typeof createTwitchCharity>[0]["auth"] },
) {
  const tiltifyMode = deps.tiltify ?? "off";
  // From the setting, never from donations.state(): that asks the adapters, which ask for this.
  const donationCurrency = (): string => settings.get(donationsArea).currency || currencyOf(deps.country);
  const tiltify = createTiltify({
    settings,
    secrets,
    registerSecret: (value) => diagnostics.registerSecret(value),
    clock,
    logger,
    currency: donationCurrency,
    mode: tiltifyMode,
    // A fake Tiltify is its own relay, beside Ko-fi's fake one too: the sign-in never goes to the real one from there.
    relay: typeof tiltifyMode === "object" ? tiltifyMode.fake : baseOf(deps.relay ?? "off", RELAY_URL),
    relayReady: typeof tiltifyMode === "object" || relayReady(deps.relay ?? "off", deps.relayOnline ?? RELAY_ONLINE.donations),
  });
  const donordrive = createDonorDrive({ settings, clock, logger, currency: donationCurrency, mode: deps.donordrive ?? "off" });
  const twitchCharity = createTwitchCharity({ auth: twitch, eventSub, helix, settings, clock, logger });
  const charityCampaigns = { tiltify, donordrive, "twitch-charity": twitchCharity };

  return { tiltify, donordrive, twitchCharity, charityCampaigns, donationCurrency };
}

type Desk = Parameters<typeof createAlertDesk>[0];
export interface DonationNeeds extends Pick<Desk, "rules" | "engine" | "scheduler"> {
  charities: ReturnType<typeof assembleCharities>;
  /** Why alerts aren't on stream, or null. */
  alertsNotOnStream: Desk["notOnStream"];
  stream: Parameters<typeof createDonations>[0]["stream"];
  regulars: ReturnType<typeof createRegulars>;
  activity: Pick<Activity, "noteRefund">;
  /** Twitch's live events are connected, so this PC's internet works. */
  internetWorks: () => boolean;
  /** The streamer's Twitch access token, for the relay to check whose an install is. Throws when not signed in. */
  twitchToken: () => Promise<string>;
}

/** Every service donations come from, one adapter each, and the donations themselves (decision record 51). */
export function assembleDonations({ deps, settings, secrets, clock, logger, diagnostics, bus, steps }: Shared, needs: DonationNeeds) {
  const { tiltify, donordrive, twitchCharity, donationCurrency } = needs.charities;
  const { rules, engine, scheduler, regulars } = needs;

  // Donations (milestone M10, decision record 51). Each service is an adapter: add it to the list here.
  const linkDeps: LinkDeps = {
    secrets,
    settings,
    registerSecret: (value) => diagnostics.registerSecret(value),
    relay: deps.relay ?? "off",
    online: deps.relayOnline ?? RELAY_ONLINE.donations,
    // Twitch's live events are connected, so this PC's internet works: a relay that doesn't answer is the relay's fault.
    internetWorks: needs.internetWorks,
    twitchToken: needs.twitchToken,
    clock,
    logger,
  };
  const kofi = createKofi(linkDeps);
  // Decision 110: gifts from a wishlist, by a link of the same kind, and their pictures.
  const throne = createThrone(linkDeps);
  // Decision 111: Buy Me a Coffee, by a link of the same kind.
  const bmac = createBmac(linkDeps);
  const pictures = createGiftPictures({ ask: deps.askPicture ?? (deps.http ? null : askOnInternet()), clock, logger });
  // Patreon and Fourthwall (decision record 65): their sign-ins and webhooks go through ShowSteward's relay, so they wait for it too.
  const supporters = createSupporters({
    settings,
    roles: {
      roles: () => regulars.state().roles,
      saveRole: (role) => regulars.saveRole(role),
      giveRole: (who, role, has) => regulars.giveRole(who, role, has),
    },
    logger,
    newId: randomUUID,
  });
  const supporterDeps = {
    settings,
    secrets,
    registerSecret: (value: string) => diagnostics.registerSecret(value),
    supporters,
    publish(event: StreamEvent, test: boolean) {
      const result = bus.publish(event, test ? { test: true } : {});
      if (!result.ok) logger.warn("a supporter event could not be published", { type: event.type, reason: result.error });
    },
    relayReady: relayReady(deps.relay ?? "off", deps.relayOnline ?? RELAY_ONLINE.donations),
    relay: deps.relay ?? "off",
    relayUrl: RELAY_URL,
    twitchToken: needs.twitchToken,
    currency: donationCurrency,
    clock,
    logger,
    newId: randomUUID,
  } as const;
  const patreon = createPatreon({ ...supporterDeps, mode: deps.patreon ?? "off" });
  const fourthwall = createFourthwall({ ...supporterDeps, mode: deps.fourthwall ?? "off" });
  const supporterServices = { patreon, fourthwall } as const;
  // Decision record 65, "Fourthwall and Streamlabs together": a Streamlabs tip that is a Fourthwall payment seen again plays once.
  const streamlabs = createStreamlabs({
    settings,
    secrets,
    registerSecret: (value) => diagnostics.registerSecret(value),
    clock,
    logger,
    mode: deps.streamlabs ?? "off",
    relay: baseOf(deps.relay ?? "off", RELAY_URL),
    relayReady: relayReady(deps.relay ?? "off", deps.relayOnline ?? RELAY_ONLINE.donations),
    fourthwall: () =>
      recentFourthwallEvents(fourthwall).map((seen) => ({ donorName: seen.name, amount: seen.amount.value, currency: seen.amount.currency, at: seen.at })),
  });
  // Decision 65: StreamElements tips through its gateway, with the JWT kept in the secret store only.
  const streamElements = createStreamElements({
    secrets,
    registerSecret: (value) => diagnostics.registerSecret(value),
    clock,
    logger,
    mode: deps.streamelements ?? "off",
  });
  /** What a sign-in that is asked for anyway answers. */
  const COMING_SOON_WORDS = (name: string): string => `${name} is coming soon. It can't be connected yet.`;
  const noLinkFor = (provider: "throne" | "bmac") => () => ({ ok: false as const, message: COMING_SOON_WORDS(DONATION_PROVIDER_WORDS[provider]) });
  // Decision 65, "Greyed until each one is finished": these show "Coming soon", and nothing starts their sign-in.
  const comingSoon = DONATION_PROVIDERS.filter((provider) => !serviceReady(provider, deps.servicesReady));
  const donations = createDonations({
    adapters: [kofi, throne, bmac, tiltify, donordrive, twitchCharity, streamElements, streamlabs, patreon, fourthwall],
    comingSoon,
    settings,
    bus,
    alerts: createAlertDesk({ rules, engine, scheduler, notOnStream: needs.alertsNotOnStream, clock }),
    stream: needs.stream,
    currency: donationCurrency,
    pictures,
    noteInActivity: (line) => needs.activity.noteRefund(line),
    clock,
    logger,
  });
  diagnostics.registerHealth("Ko-fi relay", () => kofi.health());
  diagnostics.registerHealth("Throne relay", () => throne.health());
  diagnostics.registerHealth("Buy Me a Coffee relay", () => bmac.health());
  for (const adapter of [tiltify, donordrive, twitchCharity, streamElements, streamlabs, patreon, fourthwall])
    diagnostics.registerHealth(DONATION_PROVIDER_WORDS[adapter.provider], () => {
      const { status, problem } = adapter.state();
      const name = DONATION_PROVIDER_WORDS[adapter.provider];
      if (status === "off") return { state: "off", off: "not-set-up", reason: `${name} isn't connected.` };
      if (!problem || (status !== "trouble" && status !== "needs-you")) return { state: "ok" };
      return { state: "degraded", reason: status === "needs-you" ? `${problem} Open ${name} in the Studio, under Integrations.` : problem };
    });

  const handlers = {
    ...kofi.handlers,
    ...throne.handlers,
    ...bmac.handlers,
    ...tiltify.handlers,
    ...donordrive.handlers,
    ...streamElements.handlers,
    ...streamlabs.handlers,
    // Decision 65: a service that is "Coming soon" starts no sign-in, whoever asks.
    ...(comingSoon.includes("tiltify") ? { "donations.tiltifySignIn": () => ({ ok: false as const, message: COMING_SOON_WORDS("Tiltify") }) } : {}),
    ...(comingSoon.includes("streamlabs") ? { "donations.streamlabsSignIn": () => ({ ok: false as const, message: COMING_SOON_WORDS("Streamlabs") }) } : {}),
    // Nor is a link made for one.
    ...(comingSoon.includes("throne") ? { "donations.throneLink": noLinkFor("throne"), "donations.throneNewLink": noLinkFor("throne") } : {}),
    ...(comingSoon.includes("bmac") ? { "donations.bmacLink": noLinkFor("bmac"), "donations.bmacNewLink": noLinkFor("bmac") } : {}),
    ...donations.handlers,
    // Decision record 65: Patreon's and Fourthwall's sign-ins, and D-09's links to viewers.
    "donations.signIn": ({ provider }) =>
      comingSoon.includes(provider)
        ? { ok: false as const, message: COMING_SOON_WORDS(DONATION_PROVIDER_WORDS[provider]) }
        : supporterServices[provider].signIn(),
    "donations.signInCancel"({ provider }) {
      supporterServices[provider].cancelSignIn();
      return null;
    },
    "donations.supporters": () => ({ supporters: supporters.list() }),
    "donations.link": ({ provider, id, who }) => supporters.link(provider, id, who),
  } satisfies Partial<AppMethodHandlers>;
  return {
    donations,
    pictures,
    handlers,
    topics: [partTopic("donations.state", donations)],
    start: () => steps.start("Donations", () => donations.start()),
    stop: () => donations.stop(),
  };
}
