import { ICONS, type BuiltIn } from "./parts.js";

export const NOW_PLAYING: BuiltIn = {
  html: `<div class="card">
  <div class="art">
    <svg class="note" viewBox="0 0 24 24">
      <path d="${ICONS.note}" />
    </svg>
    {cover}
  </div>
  <div class="words">
    <div class="label">Now playing <span class="tag">Test</span></div>
    <div class="title">{title}</div>
    <div class="artist">{artist}</div>
    <div class="asked">{requested}</div>
  </div>
  <div class="bars">
    <i></i>
    <i></i>
    <i></i>
  </div>
</div>`,
  css: `/* It sits in the corner nearest the edge of the stream, and comes in from that side. */
body {
  --x: 0em;
  --y: 2.5em;
  box-sizing: border-box;
  display: flex;
  align-items: flex-end;
  justify-content: var(--ss-align);
  padding: 1.261em;
  font: 700 calc(36.48px * var(--ss-size)) / 1.3 var(--ss-font);
}

body.at-top {
  --y: -2.5em;
  align-items: flex-start;
}

body.at-left {
  --x: -4em;
  --y: 0em;
}

body.at-right {
  --x: 4em;
  --y: 0em;
}

.card {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 0.632em;
  max-width: min(100%, 21.05em);
  padding: 0.526em 1.053em;
  color: var(--ss-card-text);
  background: var(--ss-card);
  border: 0.105em solid var(--ss-accent);
  border-radius: 0.632em;
  box-shadow: 0 0 1.263em color-mix(in srgb, var(--ss-accent) 45%, transparent);
}

.new .card {
  animation: come 0.4s cubic-bezier(0.2, 0.8, 0.2, 1) backwards;
}

.leaving .card {
  animation: go 0.4s ease-in forwards;
}

.art {
  display: none;
  flex: none;
  place-items: center;
  width: 2.842em;
  height: 2.842em;
  overflow: hidden;
  border-radius: 0.421em;
  background: linear-gradient(135deg, #3a2a55, #a13d75);
}

.artwork .art {
  display: grid;
}

.artwork .card {
  padding-left: 0.526em;
}

.note {
  width: 1.158em;
  height: 1.158em;
  fill: none;
  stroke: #ffffffb3;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* The note stands in for a track with no picture. */
.art:has(img) .note {
  display: none;
}

.words {
  min-width: 0;
}

.label {
  font-size: 0.605em;
  letter-spacing: 0.3em;
  text-transform: uppercase;
  white-space: nowrap;
  color: var(--ss-accent);
}

.tag {
  display: none;
  letter-spacing: 0.1em;
  opacity: 0.7;
}

.test .tag {
  display: inline;
}

.title,
.artist,
.asked {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.artist {
  font-size: 0.816em;
  font-weight: 500;
  opacity: 0.75;
}

.asked {
  font-size: 0.684em;
  font-weight: 600;
  color: var(--ss-accent);
}

.bars {
  flex: none;
  display: flex;
  gap: 0.184em;
  height: 1.368em;
  margin-left: 0.316em;
}

.bars i {
  width: 0.263em;
  background: var(--ss-accent);
  transform-origin: bottom;
  animation: dance 0.8s ease-in-out infinite alternate;
}

.bars i:nth-child(2) {
  animation-delay: -0.3s;
}

.bars i:nth-child(3) {
  animation-delay: -0.55s;
}

@keyframes dance {
  from {
    transform: scaleY(0.25);
  }
}

@keyframes come {
  from {
    opacity: 0;
    transform: translate(var(--x), var(--y));
  }
}

@keyframes go {
  to {
    opacity: 0;
    transform: translate(var(--x), var(--y));
  }
}
`,
  empty: "<p>{title}</p>\n<p>{artist}</p>",
};
