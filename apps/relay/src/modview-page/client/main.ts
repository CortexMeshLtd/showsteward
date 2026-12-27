/**
 * The page's start: its options (escaped JSON the relay put in the page, read with zod), the ShowSteward window's
 * bridge when there is one (MV-18), the window's size (phone below 760 px; chat beside everything from 1,240 px),
 * the address bar's Back and Forward, and the clocks.
 */
import type { ModViewWindowBridge } from "@showsteward/protocol/modview";
import { App } from "./app.js";
import { readOptions } from "./options.js";
import { watchPresses } from "./press.js";
import { render, tick } from "./render.js";

function bridgeOf(given: unknown): ModViewWindowBridge | null {
  if (typeof given !== "object" || given === null) return null;
  const { session, call } = given as Partial<Record<keyof ModViewWindowBridge, unknown>>;
  return typeof session === "function" && typeof call === "function" ? (given as ModViewWindowBridge) : null;
}

function start(): void {
  const root = document.getElementById("app");
  const options = readOptions(document.getElementById("mv-options")?.textContent);
  if (root === null) return;
  if (options === null) {
    root.textContent = "This page couldn't start. Load it again.";
    return;
  }
  const app = new App(options, bridgeOf((window as { showstewardModView?: unknown }).showstewardModView), render);
  app.pressing = watchPresses(window, () => app.pressEnded());
  const phone = matchMedia("(max-width: 759px)");
  const wide = matchMedia("(min-width: 1240px)");
  const size = (): void => app.setSize(phone.matches, wide.matches);
  phone.addEventListener("change", size);
  wide.addEventListener("change", size);
  size();
  addEventListener("popstate", () => app.onPopState());
  setInterval(() => tick(app), 1000);
  void app.boot();
}

start();
