/* global document, navigator, window */
// ShowSteward website. Three small things, all optional: every page is complete without this file.
(() => {
  const root = document.documentElement;
  root.classList.remove("no-js");
  root.classList.add("js");

  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

  // The menu button on narrow screens. Without the script the links stay in view and wrap.
  const bar = document.querySelector(".top");
  const toggle = document.querySelector(".nav-toggle");
  if (bar && toggle) {
    toggle.hidden = false;
    const set = (open) => {
      bar.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", String(open));
    };
    toggle.addEventListener("click", () => set(!bar.classList.contains("is-open")));
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && bar.classList.contains("is-open")) {
        set(false);
        toggle.focus();
      }
    });
  }

  // Song and sound licences: a button on each row that copies its proof, for pasting into a dispute.
  for (const row of document.querySelectorAll(".rights tr[data-title]")) {
    const { title, by, licence } = row.dataset;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "copy-proof";
    button.textContent = "Copy proof";
    button.setAttribute("aria-label", `Copy proof for ${row.querySelector("th").textContent}`);
    button.addEventListener("click", async () => {
      // A fixed page is its own dated copy, so each address is given once.
      const seen = new Set();
      const links = [...row.querySelectorAll(".proof a")]
        .filter((link) => !seen.has(link.href) && seen.add(link.href))
        .map((link) => `${link.textContent}: ${link.href}`);
      const oneRecording = licence === "CC0 1.0";
      const what = oneRecording ? `The recording is "${title}" by ${by}.` : `The sound is "${title}".`;
      const free = oneRecording
        ? "Its maker released it under CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), which lets anyone use it for any purpose, including commercially, without permission."
        : "It was put together for ShowSteward using only recordings released under CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), which lets anyone use them for any purpose, including commercially, without permission.";
      const text = [what, free, ...links].join("\n");
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = "Copied";
      } catch {
        button.textContent = "Couldn't copy";
      }
      window.setTimeout(() => (button.textContent = "Copy proof"), 2500);
    });
    row.querySelector(".proof").append(" ", button);
  }

  // The spotlight sways across the stage as the page scrolls.
  let queued = false;
  const sway = () => {
    queued = false;
    if (calm.matches) {
      root.style.removeProperty("--sway");
      return;
    }
    const range = document.documentElement.scrollHeight - window.innerHeight;
    const progress = range > 0 ? window.scrollY / range : 0;
    const degrees = Math.sin(progress * Math.PI * 2.5) * 13 + progress * 6;
    root.style.setProperty("--sway", `${degrees.toFixed(2)}deg`);
  };
  const onScroll = () => {
    if (!queued) {
      queued = true;
      window.requestAnimationFrame(sway);
    }
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll, { passive: true });
  calm.addEventListener("change", onScroll);
  sway();
})();
