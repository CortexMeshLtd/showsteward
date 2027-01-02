/** The app's contract, one subject: Donations (milestone M10): the services they come from, and what is done with them. Joined in app-contract.ts. */
import { defineMethod, defineTopic } from "../contract.js";
import {
  donationOutcomeSchema,
  donationParams,
  donationRecordSchema,
  donationsStateSchema,
  serviceLinkSchema,
  streamlabsSignInSchema,
  supportersResultSchema,
  tiltifySignInSchema,
} from "../donations.js";
import { z } from "zod";

const noParams = z.object({});

export const donationsMethods = {
  // S-08-patreon and S-08-fourthwall (decision record 65): signing in through the relay, and linking supporters to viewers (D-09).
  /** Starts "Sign in with Patreon" or "Sign in with Fourthwall": the window opens the answer's address in the browser. */
  "donations.signIn": defineMethod({ params: donationParams.signIn, result: tiltifySignInSchema }),
  "donations.signInCancel": defineMethod({ params: donationParams.signIn, result: z.null() }),
  /** The patrons and members ShowSteward has heard of, newest first, each with the viewer linked to them. */
  "donations.supporters": defineMethod({ params: donationParams.supporters, result: supportersResultSchema }),
  /** Links a supporter to a viewer by hand, or unlinks them (`who` null). A linked viewer has the automatic role while they pay. */
  "donations.link": defineMethod({ params: donationParams.link, result: donationOutcomeSchema }),
  /**
   * S-07-streamelements (decision 65): connects StreamElements with the JWT the streamer pasted. The Core tries it on the gateway
   * first, then keeps it in the secret store only. Answers once StreamElements has accepted or refused it.
   */
  "donations.streamElementsConnect": defineMethod({ params: donationParams.streamElementsToken, result: donationOutcomeSchema }),
  // Streamlabs (decision record 65): its sign-in goes through the relay, as Tiltify's does. Its state is on `donations.state`.
  "donations.streamlabsSignIn": defineMethod({ params: noParams, result: streamlabsSignInSchema }),
  "donations.streamlabsCancel": defineMethod({ params: noParams, result: z.null() }),
  // S-06, S-07, S-08: donation services (decision record 51). Also on `donations.state`.
  "donations.get": defineMethod({ params: noParams, result: donationsStateSchema }),
  "donations.recent": defineMethod({ params: donationParams.recent, result: z.object({ events: z.array(donationRecordSchema) }) }),
  "donations.set": defineMethod({ params: donationParams.set, result: z.null() }),
  "donations.setCurrency": defineMethod({ params: donationParams.currency, result: z.null() }),
  "donations.test": defineMethod({ params: donationParams.test, result: donationOutcomeSchema }),
  /** "Replay": the same alert again. It is not counted or listed twice. */
  "donations.replay": defineMethod({ params: donationParams.replay, result: donationOutcomeSchema }),
  /** "Connect again": tries now instead of at the next retry. */
  "donations.retry": defineMethod({ params: donationParams.provider, result: z.null() }),
  /** Forgets the service and its keys. Alerts, rules and the last 30 days' list are kept. */
  "donations.disconnect": defineMethod({ params: donationParams.provider, result: donationOutcomeSchema }),
  /** S-08 step 1: makes the link the first time, then gives the same one. */
  "donations.kofiLink": defineMethod({ params: noParams, result: serviceLinkSchema }),
  /** S-08 "Make a new link": the old one stops at once. */
  "donations.kofiNewLink": defineMethod({ params: noParams, result: serviceLinkSchema }),
  /** S-08-throne "Make my link": makes it the first time, then gives the same one. */
  "donations.throneLink": defineMethod({ params: noParams, result: serviceLinkSchema }),
  /** S-08-throne "Make a new link": the old one stops at once, and the new one belongs to the Throne account of its first gift. */
  "donations.throneNewLink": defineMethod({ params: noParams, result: serviceLinkSchema }),
  /** S-08-bmac "Make my link": makes it the first time, then gives the same one. */
  "donations.bmacLink": defineMethod({ params: noParams, result: serviceLinkSchema }),
  /** S-08-bmac "Make a new link": the old one stops at once, which is how somebody who has seen it is stopped (decision 111). */
  "donations.bmacNewLink": defineMethod({ params: noParams, result: serviceLinkSchema }),
  /** Starts a sign-in to Tiltify: the window opens the answer's address in the streamer's browser, and the state says how it went. */
  "donations.tiltifySignIn": defineMethod({ params: noParams, result: tiltifySignInSchema }),
  "donations.tiltifyCancel": defineMethod({ params: noParams, result: z.null() }),
  "donations.tiltifyCampaign": defineMethod({ params: donationParams.tiltifyCampaign, result: donationOutcomeSchema }),
  /** Can take a minute: DonorDrive allows one question every 15 seconds, and an address may need more than one. */
  "donations.donorDriveConnect": defineMethod({ params: donationParams.donorDrivePage, result: donationOutcomeSchema }),
};

export const donationsTopics = {
  /** The donation services (S-06); arrives first on subscribe. Never a key, a link or a token. */
  "donations.state": defineTopic({ payload: donationsStateSchema }),
};
