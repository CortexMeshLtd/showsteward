/**
 * S-O16 (decision record 51): a goal bar that follows a charity campaign's total. Which campaign the
 * bar shows, as the Core picks it (packages/core/src/donations/charity-goals.ts), and the words for
 * it. Pure, so it is tested on its own.
 */
import { CHARITY_PROVIDERS, type CharityProviderId, type DonationCampaign, type DonationsState } from "@showsteward/protocol";
import { isComingSoon, isConnected, moneyWords, SERVICE_LOOK, type CharityService } from "../donations/donations-format.js";

type Props = Readonly<Record<string, unknown>>;

/** The service a bar follows; null: the first that has a campaign. */
export const goalService = (props: Props): CharityProviderId | null => CHARITY_PROVIDERS.find((p) => p === props.service) ?? null;

/** S-O16 "Which campaign". "" is "Whichever is connected". */
export const GOAL_SERVICE_CHOICES: readonly { value: CharityProviderId | ""; label: string }[] = [
  { value: "", label: "Whichever is connected" },
  ...CHARITY_PROVIDERS.map((p) => ({ value: p, label: SERVICE_LOOK[p].name })),
];

export type CharityGoal =
  | { kind: "loading" }
  /** None of the three is connected. */
  | { kind: "nothing" }
  /** The one it follows isn't, though another is. */
  | { kind: "not-connected"; service: CharityService }
  /** Twitch charity is connected and no campaign is running there. The other two keep the one that was chosen. */
  | { kind: "none" }
  | { kind: "campaign"; service: CharityService; campaign: DonationCampaign };

export function charityGoal(state: DonationsState | null, props: Props): CharityGoal {
  if (!state) return { kind: "loading" };
  const all = CHARITY_PROVIDERS.flatMap((p) => state.services.filter((s): s is CharityService => s.provider === p));
  const wanted = goalService(props);
  const asked = wanted ? all.filter((s) => s.provider === wanted) : all;
  const found = asked.find((s) => s.campaign !== null);
  if (found?.campaign) return { kind: "campaign", service: found, campaign: found.campaign };
  if (!all.some(isConnected)) return { kind: "nothing" };
  if (asked.some(isConnected)) return { kind: "none" };
  return asked[0] ? { kind: "not-connected", service: asked[0] } : { kind: "nothing" };
}

/** "Connect Tiltify, DonorDrive or Twitch charity": only the ones that can be connected, so none "Coming soon" (decision 65). */
export function connectableCharities(state: Pick<DonationsState, "comingSoon"> | null): string {
  const names = CHARITY_PROVIDERS.filter((p) => !state || !isComingSoon(state, p)).map((p) => SERVICE_LOOK[p].name);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : (names[0] ?? "");
}

/** The card's line: "£340.00 of £500.00", or "£340.00 raised · no goal set on Tiltify". */
export function charityGoalLine({ service, campaign }: Extract<CharityGoal, { kind: "campaign" }>): string {
  const raised = moneyWords(campaign.raised);
  const { name } = SERVICE_LOOK[service.provider];
  return campaign.goal
    ? `${raised} of ${moneyWords(campaign.goal)}`
    : `${raised} raised · no goal set on ${service.provider === "twitch-charity" ? "Twitch" : name}`;
}

/** What the preview says when there is no campaign to draw. */
export function noCharityWords(goal: CharityGoal, props: Props): string {
  switch (goal.kind) {
    case "loading":
      return "Asking about your campaign…";
    case "not-connected":
      return `Hidden: ${SERVICE_LOOK[goal.service.provider].name} isn't connected`;
    case "none":
      return props.whenNone === "keep" ? "No campaign running: the last one stays on stream" : "Hidden: no campaign running";
    default:
      return "Hidden: no charity connected";
  }
}
