/**
 * D-09's Supporter part in words (decision record 65). Pure, so it is tested on its own.
 */
import { DONATION_PROVIDER_WORDS, SUPPORTER_ROLE_NAMES, type Supporter } from "@showsteward/protocol";

/** "Patron on Patreon", "Member on Fourthwall". */
const kindWords = (supporter: Supporter): string =>
  `${supporter.provider === "patreon" ? "Patron" : "Member"} on ${DONATION_PROVIDER_WORDS[supporter.provider]}`;

/** The supporter this viewer is linked to; null when none is. */
export const supporterOf = (supporters: readonly Supporter[], viewerId: string): Supporter | null => supporters.find((s) => s.viewer?.id === viewerId) ?? null;

/** "Link to a patron or member": those paying now and not linked to anybody, by name, with "Patreon · Gold" under each. */
export function supporterChoices(supporters: readonly Supporter[]): { supporter: Supporter; line: string }[] {
  return supporters
    .filter((s) => s.paying && s.viewer === null)
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB", { sensitivity: "base" }))
    .map((supporter) => ({ supporter, line: [DONATION_PROVIDER_WORDS[supporter.provider], supporter.tier].filter(Boolean).join(" · ") }));
}

/** "Patron on Patreon: Rookwood, Gold. Has the Patron role while they pay." */
export function linkedLine(supporter: Supporter): string {
  const role = SUPPORTER_ROLE_NAMES[supporter.provider];
  const who = supporter.tier ? `${supporter.name}, ${supporter.tier}` : supporter.name;
  return `${kindWords(supporter)}: ${who}. ${supporter.paying ? `Has the ${role} role while they pay.` : `Not paying now, so no ${role} role.`}`;
}

/** "Linked mossy_owl to Rookwood on Patreon". */
export const linkedToast = (viewer: string, supporter: Supporter): string =>
  `Linked ${viewer} to ${supporter.name} on ${DONATION_PROVIDER_WORDS[supporter.provider]}`;

/** "Unlinked. mossy_owl no longer has the Patron role." */
export const unlinkedToast = (viewer: string, supporter: Supporter): string =>
  `Unlinked. ${viewer} no longer has the ${SUPPORTER_ROLE_NAMES[supporter.provider]} role.`;
