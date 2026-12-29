/** A bar in a bottom corner with a name or a few words, and a line under them: the lower third and the two for ad breaks. */
import { css, html } from "../base.js";

export const bar = (words: string): string =>
  html`<div class="bar">
    <p class="words" data-line="main" data-fit data-keep-width dir="auto">${words}</p>
    <p class="under" data-line="second" data-hide-blank dir="auto"></p>
  </div> `;

export const barCss = (place: string, size: string, stripeTo: string): string => css`
  .bar {
    position: absolute;
    ${place}
    bottom: 120px;
    isolation: isolate;
    width: max-content;
    box-sizing: border-box;
    font-family: "Nunito", "Segoe UI", sans-serif;
    text-align: left;
    animation: slide-in 0.65s ease-out backwards;
  }

  /* The bar itself, behind its words, and the stripe that draws itself down its left side. */
  .bar::before,
  .bar::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
  }

  .bar::before {
    border-radius: 10px;
    background: linear-gradient(90deg, #1c1226f2, #0e0c16e6);
    filter: drop-shadow(0 0 20px #00000080);
  }

  .bar::after {
    width: 2.2%;
    background: linear-gradient(180deg, var(--ss-accent), ${stripeTo});
    animation: draw 0.4s ease-out 0.4s backwards;
  }

  .bar p {
    margin: 0;
    white-space: nowrap;
  }

  .words {
    ${size}
    font-weight: 800;
    color: #ffffff;
  }

  .bar .under {
    overflow: hidden;
    margin-top: 2px;
    font-weight: 500;
    line-height: 1.3;
    text-overflow: ellipsis;
    color: #ffd6ea;
  }

  /* However long it stayed, it goes the way it came. */
  .going-out .bar {
    animation: slide-out 0.6s ease-in-out forwards;
  }

  .going-out .bar::after {
    animation: none;
  }

  @keyframes slide-in {
    from {
      translate: var(--off) 0;
    }
  }

  @keyframes slide-out {
    to {
      translate: var(--off) 0;
    }
  }

  @keyframes draw {
    from {
      scale: 1 0;
    }
  }
`;
