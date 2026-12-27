/**
 * Rehearsal (D-47): which requests to Twitch's Helix API change something, and what each would have done,
 * in words. While a rehearsal runs the Helix client sends none of them (helix/client.ts).
 *
 * Reads still go, and so do EventSub's subscriptions: they are how ShowSteward hears that the stream went
 * live, which ends the rehearsal at once.
 */

/** Said to whoever asked, and in the log, when a change is held back. */
export const REHEARSAL_REFUSAL = "Nothing goes to Twitch while you rehearse. End the rehearsal, then try again.";

/** True for a request that may go while rehearsing. */
export function goesWhileRehearsing(method: string, path: string): boolean {
  return method === "GET" || path.replace(/^\/+/, "") === "eventsub/subscriptions";
}

const WORDS: readonly [RegExp, string, string?][] = [
  [/^chat\/messages$/, "a chat message on Twitch"],
  [/^chat\/shoutouts$/, "a shoutout on Twitch"],
  [/^chat\/announcements$/, "an announcement in chat"],
  [/^chat\/settings$/, "a change to chat's modes"],
  [/^chat\/pins$/, "pinning a chat message"],
  [/^channels$/, "a change to your title or category on Twitch"],
  [/^polls$/, "a poll on Twitch"],
  [/^predictions$/, "a prediction on Twitch"],
  [/^channels\/commercial$/, "an ad break"],
  [/^channels\/ads\/schedule\/snooze$/, "snoozing the next ad break"],
  [/^streams\/markers$/, "a stream marker"],
  [/^clips$/, "a clip"],
  [/^raids$/, "a raid", "calling off a raid"],
  [/^moderation\/bans$/, "a ban or a timeout", "letting someone back in"],
  [/^moderation\/chat$/, "deleting chat messages"],
  [/^moderation\/warnings$/, "a warning"],
  [/^channels\/vips$/, "making someone a VIP", "taking someone's VIP away"],
  [/^moderation\/shield_mode$/, "shield mode"],
  [/^channel_points\/custom_rewards\/redemptions$/, "completing or refunding a reward"],
  [/^channel_points\/custom_rewards$/, "a change to a channel point reward"],
  [/^moderation\/blocked_terms$/, "a change to your blocked words"],
  [/^moderation\/automod\/settings$/, "a change to AutoMod's level"],
  [/^moderation\/automod\/message$/, "an answer to AutoMod"],
  [/^schedule(\/|$)/, "a change to your schedule on Twitch"],
];

/** "a shoutout on Twitch": what a held request would have done. */
export function twitchWriteWords(method: string, path: string): string {
  const clean = path.replace(/^\/+/, "");
  const found = WORDS.find(([pattern]) => pattern.test(clean));
  if (!found) return "a change on Twitch";
  return method === "DELETE" && found[2] ? found[2] : found[1];
}

/** For the Helix client: null lets a request go; while rehearsing a change is listed instead, and refused with the reason. */
export function rehearsalHold(rehearsal: { active(): boolean; notSent(what: string): void }): (method: string, path: string) => string | null {
  return (method, path) => {
    if (!rehearsal.active() || goesWhileRehearsing(method, path)) return null;
    rehearsal.notSent(twitchWriteWords(method, path));
    return REHEARSAL_REFUSAL;
  };
}
