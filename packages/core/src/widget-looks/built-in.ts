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
  image: "{picture}\n<p>{label}</p>",
  wheel: '<p each="slice">{choice}</p>\n<p>{label}</p>\n<p>{result}</p>',
  "emote-wall": '<div each="emote">{emote}</div>\n<p each="combo">{emote} {times}</p>',
  sounds: "{video}\n<p>{name}</p>\n<p>{by}</p>",
  "sound-alert": "<p>{line}</p>",
  "name-tag": "<p>{name} {verb} {what}</p>",
  replay: "{video}\n<p>{at} of {length}</p>",
  alert: "<p>{main}</p>\n<p>{title}</p>\n<p>{second}</p>",
};
/** A picture or a video is as big as its file until something is said of it. */
const EMPTY_CSS: Readonly<Partial<Record<LookType, string>>> = {
  image: ".ss-picture {\n  max-width: 100%;\n  max-height: 100%;\n}\n",
  "emote-wall": ".ss-picture {\n  height: calc(var(--size) * 1px);\n}\n",
  sounds: ".ss-video {\n  max-width: 100%;\n  max-height: 100%;\n}\n",
  replay: ".ss-video {\n  width: 100%;\n}\n",
};
const emptyCss = (type: LookType): string =>
  `p {\n  margin: 0;\n${type === "alert" ? "  text-align: center;\n" : ""}  color: #fff;\n  font: 32px serif;\n}\n${EMPTY_CSS[type] ?? ""}`;

/** `theme`: whose, one of ShowSteward's own. */
export function builtInLook(type: LookType, theme: OverlayThemeId = "marquee"): LookContent {
  const { html, css, copied } = themeHtml(theme, type);
  return { html, css: [css, copied].filter(Boolean).join("\n"), files: [] };
}
export const emptyLook = (type: LookType): LookContent => ({ html: EMPTY_HTML[type], css: emptyCss(type), files: [] });
