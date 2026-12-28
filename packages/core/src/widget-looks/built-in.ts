/**
 * What a widget's own HTML starts from: the HTML its theme draws it with (decision 91, packages/player/src/themes), or
 * "Almost empty" (S-O32). A copy stays as it was made, so a later change to a theme never changes one.
 */
import type { LookContent, LookType, OverlayThemeId } from "@showsteward/protocol";
import { themeHtml } from "@showsteward/player/theme-html";

const EMPTY_HTML: Readonly<Record<LookType, string>> = {
  goal: "<p>{name}</p>\n<p>{amount} of {target}</p>",
  counter: "<p>{name}</p>\n<p>{amount}</p>",
  "latest-follower": "<p>{name}</p>",
  "latest-donation": "<p>{name}</p>\n<p>{amount}</p>",
  chat: '<p each="message">{name}: {message}</p>',
  poll: '<p>{question}</p>\n<p each="choice">{name}: {share}</p>\n<p>{status}</p>',
  prediction: '<p>{question}</p>\n<p each="outcome">{name}: {share}</p>\n<p>{status}</p>',
  "hype-train": "<p>Level {level}</p>\n<p>{line}</p>\n<p>{time}</p>",
  "chat-highlight": "<p>{name}</p>\n<p>{message}</p>",
  "giveaway-card": "<p>{heading}</p>\n<p>{how}</p>\n<p>{name}</p>\n<p>{status} {time}</p>",
  "heist-card": '<p>{heading}</p>\n<p>{time}</p>\n<p each="person">{name} {amount}</p>',
  "event-list": '<p each="event">{name} {amount}</p>',
  leaderboard: '<p each="viewer">{place} {name} {amount}</p>\n<p>{nobody}</p>',
  "stream-tops": '<p each="row">{kind}: {name} {amount}</p>',
  "now-playing": "<p>{title}</p>\n<p>{artist}</p>",
  "next-stream": "<p>{when}</p>\n<p>{what}</p>",
  countdown: "<p>{label}</p>\n<p>{time}</p>",
  "text-label": "<p>{text}</p>",
  "end-credits": '<p>{first}</p>\n<div each="group">\n  <p>{label}</p>\n  <p>{names}</p>\n</div>\n<p>{last}</p>\n<p>{time}</p>',
  "sound-alert": "<p>{line}</p>",
  alert: "<p>{main}</p>\n<p>{title}</p>\n<p>{second}</p>",
};
const emptyCss = (type: LookType): string => `p {\n  margin: 0;\n${type === "alert" ? "  text-align: center;\n" : ""}  color: #fff;\n  font: 32px serif;\n}\n`;

/**
 * A theme's HTML may have a place for a picture or a video of ShowSteward's own, `<slot name="picture">`. HTML of the
 * streamer's is in a closed frame, where none can go: what the theme has in that place for when there is none stands in for
 * it, and a note says so.
 */
const withoutSlots = (html: string): string =>
  html.replace(
    /<slot\b[^>]*?\bname="([\w-]+)"[^>]*>([^]*?)<\/slot>/g,
    (_, name: string, instead: string) =>
      `<!-- The theme's own shows the ${name.replaceAll("-", " ")} here. HTML of your own can't, so this is what stands in for it. -->${instead}`,
  );

/** `theme`: whose, one of ShowSteward's own. */
export function builtInLook(type: LookType, theme: OverlayThemeId = "marquee"): LookContent {
  const { html, css, copied } = themeHtml(theme, type);
  return { html: withoutSlots(html), css: [css, copied].filter(Boolean).join("\n"), files: [] };
}
export const emptyLook = (type: LookType): LookContent => ({ html: EMPTY_HTML[type], css: emptyCss(type), files: [] });
