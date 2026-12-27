/** What a look for alerts starts from (S-O66): the cards of the four alert sets as HTML and CSS, and "Just the words". */
import type { AlertLookSet } from "@showsteward/protocol";

const ALERT_LINES = `  <span class="main">{main}</span>
  <b class="title">{title}</b>
  <p class="second">{second}</p>
</div>`;
/** Three lines at most of what the viewer wrote. */
const SECOND = `.second {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  margin: 4px 0 0;
  overflow-wrap: anywhere;`;

/**
 * S-O66: the cards of the four alert sets (packages/player/src/animation-packs), still, on the 960 x 360 card every look for
 * alerts has. The confetti, the light and the sound are the animation's, so they aren't in the copy.
 */
export const ALERT_CARDS: Readonly<Record<AlertLookSet, { readonly html: string; readonly css: string }>> = {
  marquee: {
    html: `<div class="card">
  <div class="bulbs"></div>
${ALERT_LINES}`,
    css: `.card {
  position: relative;
  min-width: 560px;
  max-width: 920px;
  padding: 34px 64px 36px;
  text-align: center;
  font-family: var(--ss-font);
  color: #fff;
  background: linear-gradient(#200c22f0, #100713f0);
  border: 5px solid #ff5fa8;
  border-radius: 20px;
}

/* The bulbs round the edge take turns */
.bulbs {
  position: absolute;
  inset: 5px;
  border: 8px dotted #ffdf9e;
  border-radius: 14px;
  animation: blink 0.8s steps(2) infinite alternate;
}

@keyframes blink {
  to {
    opacity: 0.45;
  }
}

.main {
  font-size: 28px;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: #6fd8ee;
}

.title {
  display: block;
  font-size: 66px;
  line-height: 1.2;
  font-weight: 400;
}

/* A name of more than 14 letters is made smaller */
.long-name .title {
  font-size: 40px;
}

${SECOND}
  font: 600 28px/1.3 "Segoe UI", sans-serif;
}
`,
  },
  clean: {
    html: `<div class="card">
${ALERT_LINES}`,
    css: `.card {
  max-width: 920px;
  text-align: center;
  font-family: "Segoe UI", sans-serif;
  color: #fff;
  text-shadow: 0 3px 8px #000c;
}

.main {
  font-size: 30px;
  letter-spacing: 5px;
  text-transform: uppercase;
}

/* The line over the name */
.title {
  display: block;
  margin-top: 8px;
  padding-top: 8px;
  font-size: 74px;
  font-weight: 300;
  border-top: 4px solid #fff;
}

/* A name of more than 14 letters is made smaller */
.long-name .title {
  font-size: 46px;
}

${SECOND}
  font-size: 28px;
}
`,
  },
  neon: {
    html: `<div class="card">
${ALERT_LINES}`,
    css: `.card {
  max-width: 900px;
  padding: 30px 60px;
  text-align: center;
  font: italic 800 28px "Segoe UI", sans-serif;
  color: #fff;
  background: #060418d0;
  border: 8px solid #39f3ff;
  box-shadow: 0 0 34px #39f3ff;
}

.main {
  text-transform: uppercase;
  color: #ff4fd8;
}

.title {
  display: block;
  font-size: 66px;
}

/* A name of more than 14 letters is made smaller */
.long-name .title {
  font-size: 42px;
}

${SECOND}
}
`,
  },
  cosy: {
    html: `<div class="card">
${ALERT_LINES}`,
    css: `.card {
  max-width: 920px;
  padding: 32px 60px;
  text-align: center;
  font: 700 28px Georgia, serif;
  color: #5a4636;
  background: #fff4ea;
  border-radius: 60px;
  box-shadow: 0 10px 0 #f0cdb0;
}

.main {
  color: #c4557f;
}

.title {
  display: block;
  font-size: 66px;
}

/* A name of more than 14 letters is made smaller */
.long-name .title {
  font-size: 42px;
}

${SECOND}
}
`,
  },
};

/** "Just the words": the three lines, with almost no styling. */
export const ALERT_WORDS = {
  html: "<p>{main}</p>\n<p>{title}</p>\n<p>{second}</p>",
  css: "p {\n  margin: 0;\n  text-align: center;\n  color: #fff;\n  font: 32px serif;\n}\n",
};
