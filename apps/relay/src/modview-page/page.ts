/**
 * The mod view's page (decision record 64, MV-01 to MV-18): one HTML shell, served by the relay at /mods and
 * /mods/<channel>[/<area>] with a strict CSP (the relay's): its one style sheet and its one script are allowed by
 * the nonce and nothing else. The script (client/, bundled into client.generated.ts by scripts/modview-page.mjs)
 * draws every screen; the options reach it as JSON, never as code. No cookies, nothing from anyone else.
 */
import { MODVIEW_CLIENT } from "./client.generated.js";
import { MODVIEW_STYLE } from "./style.js";

export interface ModViewPageOptions {
  /** Echoed in the style and script tags; the relay's CSP names it. */
  nonce: string;
  /** The channel in the address, already checked as a Twitch login by the relay; null for /mods. */
  channel: string | null;
  /** ShowSteward's Twitch client ID; null until the relay has one. */
  clientId: string | null;
  /** https://id.twitch.tv, or a test's stand-in. */
  twitchAuthBase: string;
  /** https://api.twitch.tv, or a test's stand-in. Also in the CSP's connect-src. */
  twitchApiBase: string;
  /** <origin>/mods/, as registered with Twitch. */
  redirectUri: string;
}

const escapeHtml = (value: string): string =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

/** JSON that can't end its script element or start a comment in it, whatever the values hold. */
export const jsonForScript = (value: unknown): string =>
  JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");

export function renderModViewPage(options: ModViewPageOptions): string {
  const nonce = escapeHtml(options.nonce);
  const data = jsonForScript({
    channel: options.channel,
    clientId: options.clientId,
    twitchAuthBase: options.twitchAuthBase,
    twitchApiBase: options.twitchApiBase,
    redirectUri: options.redirectUri,
  });
  const title = options.channel === null ? "Mod view · ShowSteward" : `Mod view for ${escapeHtml(options.channel)} · ShowSteward`;
  return `<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#0f0d12">
<title>${title}</title>
<style nonce="${nonce}">${MODVIEW_STYLE}</style>
</head>
<body>
<div id="app"></div>
<noscript><p>The mod view needs JavaScript switched on.</p></noscript>
<script type="application/json" id="mv-options">${data}</script>
<script nonce="${nonce}">${MODVIEW_CLIENT}</script>
</body>
</html>
`;
}
