/**
 * A Discord webhook's address, as Discord's Copy Webhook URL gives it:
 * https://discord.com/api/webhooks/<id>/<token>. Read with `new URL()`, as a browser would, and taken only
 * from Discord's own hosts, so a pasted address can't send the posts, or the token, anywhere else.
 */

/** Discord's hosts: the app, and its test builds' own (ptb, canary). discordapp.com is the old name. */
const HOSTS = new Set(["discord.com", "ptb.discord.com", "canary.discord.com", "discordapp.com", "ptb.discordapp.com", "canary.discordapp.com"]);
const PATH = /^\/api(?:\/v\d{1,2})?\/webhooks\/(\d{15,22})\/([A-Za-z0-9_-]{20,100})\/?$/;

export interface WebhookAddress {
  id: string;
  token: string;
}

export function parseWebhookAddress(text: string): WebhookAddress | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !HOSTS.has(url.hostname) || url.port !== "" || url.username !== "" || url.password !== "") return null;
  if (url.search !== "" || url.hash !== "") return null;
  const match = PATH.exec(url.pathname);
  return match ? { id: match[1]!, token: match[2]! } : null;
}

/** The address as it is kept: one spelling, whichever was pasted. */
export const webhookAddress = (hook: WebhookAddress): string => `https://discord.com/api/webhooks/${hook.id}/${hook.token}`;
