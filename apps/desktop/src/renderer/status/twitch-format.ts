/** Wording for Twitch sign-in states (tasks 2.1 and 2.2). Pure. */

/**
 * The only link the card opens: Twitch's https activation page. The protocol schema already
 * checks this on arrival (isTwitchActivationUrl); pages cannot load protocol code, so the same
 * rule is repeated here before anything becomes a link.
 */
export function isActivationLink(url: string): boolean {
  return url.length <= 500 && /^https:\/\/(www\.)?twitch\.tv\/activate(\?[A-Za-z0-9\-._~%=&+]*)?$/.test(url);
}
