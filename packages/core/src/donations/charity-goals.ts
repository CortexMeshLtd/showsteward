/**
 * A goal bar that follows a charity campaign (decision record 51), filled in just before the overlay
 * state is published, as a bar that follows Twitch's goal is (stream-info/goals.ts).
 *
 * The bar is saved with `follows: "charity"`, and:
 *   service    "tiltify", "donordrive" or "twitch-charity"; left out: the first that has a campaign
 *   nameFrom   "own" for the bar's own label; left out: the campaign's name
 *   whenNone   "keep": with no campaign running on Twitch, the last one stays with its final total.
 *              Left out: the bar is hidden. Tiltify and DonorDrive keep the campaign that was chosen.
 * With no goal set on the campaign there is nothing to fill a bar towards, so the bar is left out and
 * the total stands by itself: "£412 raised".
 */
import { CHARITY_PROVIDERS, withLive, type CharityProviderId, type DonationCampaign, type PlayerState, type WidgetLive } from "@showsteward/protocol";
import { textOf } from "./service-http.js";

const GOAL_WIDGET = "goal";
type Props = Record<string, unknown>;

/** What the bar needs from a service: the campaign it follows now, and the last one on Twitch. */
export interface CharitySource {
  campaign(): DonationCampaign | null;
  lastCampaign?(): DonationCampaign | null;
}
export type CharitySources = Readonly<Record<CharityProviderId, CharitySource>>;

/** The service a bar is saved with; null: the first that has a campaign. */
export const charityGoalService = (props: Props): CharityProviderId | null => CHARITY_PROVIDERS.find((p) => p === props.service) ?? null;

function pick(sources: CharitySources, service: CharityProviderId | null, keep: boolean): DonationCampaign | null {
  const asked = service ? [service] : CHARITY_PROVIDERS;
  for (const provider of asked) {
    const now = sources[provider].campaign();
    if (now) return now;
  }
  if (keep)
    for (const provider of asked) {
      const last = sources[provider].lastCampaign?.();
      if (last) return last;
    }
  return null;
}

export function charityGoalProps(campaign: DonationCampaign | null, own: Props): WidgetLive<"goal"> {
  if (!campaign) return { hidden: true };
  const label = typeof own.label === "string" ? own.label : "";
  return {
    label: own.nameFrom === "own" ? label : textOf(campaign.name, 60) || label,
    current: campaign.raised.value,
    // The widget needs a target above 0, whether or not it shows it.
    target: campaign.goal?.value ?? 1,
    noTarget: campaign.goal === null,
    currency: campaign.raised.currency,
    unit: "",
    reachedLabel: "Goal reached",
    hidden: false,
  };
}

/** A copy of the state with the campaign in each goal bar that follows one. Other widgets are untouched. */
export function withCharityGoals(state: PlayerState, sources: CharitySources): PlayerState {
  return withLive(state, GOAL_WIDGET, ({ props }) =>
    props.follows === "charity" ? charityGoalProps(pick(sources, charityGoalService(props), props.whenNone === "keep"), props) : null,
  );
}
