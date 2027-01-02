/** The drawings on the square plates, one for each kind of event; the class of what they are in picks one. */
import { css, html } from "../theme-html.js";

const PATHS = {
  follow:
    "M12 21C5 15.500 2.500 12 2.500 8.400 2.500 5.400 4.800 3.200 7.500 3.200c1.900 0 3.500 1 4.500 2.600 1-1.600 2.600-2.600 4.500-2.600 2.700 0 5 2.200 5 5.200C21.500 12 19 15.500 12 21z",
  sub: "m12 2 3 6.400 7 .9-5.200 4.800 1.400 6.900L12 17.600 5.800 21l1.400-6.900L2 9.300l7-.9z",
  gift: "M3 8h8v4H3zM13 8h8v4h-8zM4 13.500h7V21H4zM13 13.500h7V21h-7zM12 7C9 7 6.500 6 6.500 4.200 6.500 2 10.500 1.800 12 5.500 13.500 1.800 17.500 2 17.500 4.200 17.500 6 15 7 12 7z",
  cheer: "M13.500 2 4 14h6.500L9.500 22 20 9.500h-7z",
  raid: "M2 9h11V4l9 8-9 8v-5H2z",
  money: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 4.500a5.500 5.500 0 1 1 0 11 5.500 5.500 0 0 1 0-11z",
  cup: "M6 2h12v3h4v3a5 5 0 0 1-5 5 5.500 5.500 0 0 1-3.500 2.800V18H17v4H7v-4h3.500v-2.200A5.500 5.500 0 0 1 7 13a5 5 0 0 1-5-5V5h4zM4.500 7.500V8A2.500 2.500 0 0 0 6 10.200V7.500zM18 7.500v2.700A2.500 2.500 0 0 0 19.500 8v-.5z",
  flag: "M4 2h2.500v20H4zM8 3.500c4-2 7.500 2 13 0v11c-5.500 2-9-2-13 0z",
  shield: "M12 2l8.500 3v6.500c0 5-3.500 8.500-8.500 10.500-5-2-8.500-5.500-8.500-10.500V5z",
} as const;
type Drawn = keyof typeof PATHS;

/** Which drawing each class of an event, an alert or a row of Top of the stream has. */
const ON: Readonly<Record<Drawn, string>> = {
  follow: ".follow, .top-donor",
  sub: ".sub, .resub, .upgrade, .membership, .hype",
  gift: ".gift, .top-gifter, .forward, .chat-gift, .wishlist-gift, .reward, .twitch-reward",
  cheer: ".cheer, .top-cheerer, .biggest-cheer, .badge, .power-up",
  raid: ".raid, .biggest-raid, .catch-up",
  money: ".donation, .biggest-donation, .order, .commission",
  cup: ".jackpot, .heist",
  flag: ".streak",
  shield: ".mod",
};

export const ICONS = html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${Object.entries(PATHS)
  .map(([kind, path]) => `<path class="on-${kind}" fill-rule="evenodd" d="${path}"></path>`)
  .join("")}</svg>`;
export const iconCss = (size: string): string => css`
.icon {
  flex: none;
  width: ${size};
  height: ${size};
  fill: currentColor;
}

.icon path {
  display: none;
}

${(Object.entries(ON) as [Drawn, string][]).map(([kind, classes]) => `:is(${classes}) .on-${kind}`).join(",\n")} {
  display: inline;
}
`;
