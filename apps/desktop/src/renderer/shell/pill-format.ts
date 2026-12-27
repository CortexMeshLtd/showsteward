/**
 * The dashboard top bar's health pill (D-01, D-04), once the background service answers (decision 62, UX-006 and
 * UX-034). The pill follows the worst thing on screen, from the same state as the cards under the top bar, so it
 * never says All good beside a card:
 *
 *   - a stream warning (D-18, D-45) or a connection card (X-01, X-02, X-04, X-05, X-13): amber or red. One card names its
 *     problem in two or three words ("OBS not found"); more say how many ("2 to look at", "1 problem").
 *   - OBS closed: amber "OBS not found" while live or rehearsing, when alerts can't reach the stream; a quiet grey
 *     "OBS closed" while offline. Red is for the app (lesson 74).
 *   - a health check that is degraded or failed: "Needs a look" or "Not working", as before.
 *   - Twitch or OBS never set up: grey, saying which.
 *   - otherwise "All good".
 *
 * Pure, so it is tested alone.
 */
import {
  DONATION_PROVIDER_WORDS,
  type AppStatus,
  type DonationsState,
  type HealthReport,
  type ObsSourceCheck,
  type ObsWindowState,
  type PlexState,
  type TwitchAuthState,
  type TwitchConnectionState,
} from "@showsteward/protocol";
import { missingLook, movedLook, obsDownLook, signInLook, twitchDownLook } from "../connections/connections-format.js";
import { donationCards } from "../connections/provider-cards-format.js";
import { pillCount } from "../warnings/warnings-format.js";

export interface PillLook {
  /** "neutral" is the quiet grey pill. */
  tone: "good" | "neutral" | "warn" | "bad";
  label: string;
  /** The pill's data-state, which tests and the gallery read. */
  state: "ok" | "off" | "degraded" | "failed" | "warnings" | "obs-closed";
  icon: "check" | "alert" | "minus";
}

export interface PillFacts {
  health: HealthReport | null;
  /** The stream warnings showing (D-18, D-45), by tone. */
  warnings: readonly ("bad" | "warn")[];
  obs: ObsWindowState | null;
  sources: ObsSourceCheck | null;
  auth: TwitchAuthState | null;
  live: TwitchConnectionState | null;
  status: AppStatus | null;
  /** Decision 61: a source for each layout, so a missing one is X-20's (a stream warning), not X-05's. */
  perLayout: boolean;
  /** Live on Twitch, or rehearsing (D-47): OBS being closed then keeps alerts off the stream. */
  onAir: boolean;
  /** D-25's banner already says OBS is still to set up, so its card does not show (and the pill does not count it). */
  obsNotSetUp: boolean;
  /** X-01 and X-04 for the donation services, and X-04 for Plex: absent where not followed. */
  donations?: DonationsState | null;
  plex?: PlexState | null;
}

/** The connection cards on screen now, each with the pill's words for it. */
function cards(f: PillFacts): { tone: "warn" | "bad"; label: string }[] {
  const found: { tone: "warn" | "bad"; label: string }[] = [];
  const signIn = signInLook(f.auth, new Set());
  if (signIn) found.push({ tone: "warn", label: signIn.key === "bot-signin" ? "Bot signed out" : "Twitch signed out" });
  if (twitchDownLook(f.live, f.auth)) found.push({ tone: "warn", label: "Twitch not reached" });
  const obsDown = f.obsNotSetUp ? null : obsDownLook(f.obs);
  // OBS closed while offline is no card problem: the pill says it in grey below.
  if (obsDown && (!obsDown.closed || f.onAir)) found.push({ tone: "warn", label: obsDown.closed ? "OBS not found" : "OBS needs a look" });
  if (!f.obsNotSetUp && movedLook(f.status, f.sources, f.obs)?.kind === "not-fixed") found.push({ tone: "warn", label: "Overlay needs fixing" });
  if (missingLook(f.sources, f.perLayout)) found.push({ tone: "warn", label: "Overlay missing" });
  const facts = { live: f.live, auth: f.auth, obs: f.obs, status: f.status, music: null, donations: f.donations ?? null };
  for (const card of donationCards(f.donations ?? null, facts, 0))
    found.push({ tone: "warn", label: `${DONATION_PROVIDER_WORDS[card.provider]} ${card.variant}` });
  if (f.plex?.server?.connection === "offline" && f.plex.account.status === "signed-in") found.push({ tone: "warn", label: "Plex offline" });
  return found;
}

/** The pill's look, or null while there is no health report yet (the pill says "Checking…"). */
export function pillLook(f: PillFacts): PillLook | null {
  const shown = cards(f);
  const all = [...f.warnings, ...shown.map((c) => c.tone)];
  if (shown.length === 1 && f.warnings.length === 0) return { tone: shown[0]!.tone, label: shown[0]!.label, state: "warnings", icon: "alert" };
  const counted = pillCount(all);
  if (counted) return { tone: counted.tone, label: counted.label, state: "warnings", icon: "alert" };
  if (f.health?.overall === "failed") return { tone: "bad", label: "Not working", state: "failed", icon: "alert" };
  if (f.health?.overall === "degraded") return { tone: "warn", label: "Needs a look", state: "degraded", icon: "alert" };
  const obsDown = obsDownLook(f.obs);
  // Never found on this computer while setup is unfinished (D-25): not set up, rather than closed.
  if (obsDown?.closed)
    return f.obsNotSetUp
      ? { tone: "neutral", label: "OBS not set up", state: "off", icon: "minus" }
      : { tone: "neutral", label: "OBS closed", state: "obs-closed", icon: "minus" };
  if (!f.health) return null;
  const off = (name: string): boolean => f.health!.checks.some((c) => c.name === name && c.state === "off" && c.off !== "closed" && c.off !== "waiting");
  const twitch = off("twitch");
  const obs = off("OBS");
  if (twitch && obs) return { tone: "neutral", label: "Not set up", state: "off", icon: "minus" };
  if (twitch) return { tone: "neutral", label: "Twitch not set up", state: "off", icon: "minus" };
  if (obs)
    return {
      tone: "neutral",
      label: f.health.checks.find((c) => c.name === "OBS")?.off === "switched-off" ? "OBS switched off" : "OBS not set up",
      state: "off",
      icon: "minus",
    };
  return { tone: "good", label: "All good", state: "ok", icon: "check" };
}
