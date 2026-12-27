/**
 * The donation services as the screens use them: what the Core last said, and the things a page can
 * ask for, each with its own words when it does not work. Shared by S-06 to S-08, the goal bar's
 * charity choice (S-O16) and "Currency for donations" (S-02).
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { DONATION_PROVIDER_WORDS, type DonationKind, type DonationProviderId, type DonationsState, type SupporterProviderId } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { musicFailure as failure } from "../music/failure.js";
import { useMusicLive, type Live } from "../music/live.js";
import { showingNow } from "../overlays/layouts-format.js";
import { widgetRoute } from "../overlays/overlays-format.js";
import { isRelaySignIn, isStreamlabsSignIn, isTiltifySignIn, moneyWords, refusalWords, type ServiceOf } from "./donations-format.js";

export type DonationsLive = Live<DonationsState>;

export const useDonations = (connection: ConnectionState | null): DonationsLive => useMusicLive("donations.state", connection);

export const serviceIn = <P extends DonationProviderId>(state: DonationsState, provider: P): ServiceOf<P> =>
  state.services.find((s): s is ServiceOf<P> => s.provider === provider)!;

export interface DonationActions {
  /** One of the settings of a service, or the currency: saved, then read back, so what shows is what was kept. */
  save: (provider: DonationProviderId, patch: { playAlerts?: boolean; smallest?: number; hideNames?: boolean; noteSeen?: true }) => Promise<void>;
  setCurrency: (currency: string) => Promise<void>;
  /** "Send a test". Resolves once it has been said how it went. `done`: what the toast says when it played. */
  test: (provider: DonationProviderId, kind: DonationKind, amount: number, done?: string) => Promise<void>;
  /** `quiet`: no "Replaying alert" for this one (Replay them says it once). */
  replay: (id: string, quiet?: boolean) => Promise<void>;
  /** "Try now", "Look again" and "Connect again". False when the Core could not be asked. */
  retry: (provider: DonationProviderId) => Promise<boolean>;
  /** True once it is disconnected. */
  disconnect: (provider: DonationProviderId, done: string) => Promise<boolean>;
  tiltifySignIn: () => Promise<boolean>;
  /** Decision record 65: the same as Tiltify's, through the relay. */
  streamlabsSignIn: () => Promise<boolean>;
  /** Patreon and Fourthwall (decision record 65): "Sign in with …", "Open it again" and "Sign in again". */
  signIn: (provider: SupporterProviderId) => Promise<boolean>;
  signInCancel: (provider: SupporterProviderId) => Promise<void>;
  /** Adds a goal bar that follows this service to the layout on stream (or the default), and opens its settings. */
  addGoalBar: (provider: DonationProviderId, campaign: string) => Promise<void>;
  problem: (title: string, err: unknown) => void;
  /** The Core's own refusal, as a notice. */
  refused: (message: string) => void;
}

export function useDonationActions(live: DonationsLive): DonationActions {
  const bridge = useBridge();
  const toaster = useToaster();
  const latest = useRef(live);
  latest.current = live;

  const problem = useCallback(
    (title: string, err: unknown): void => void toaster.show({ kind: "problem", title, text: typeof err === "string" ? err : failure(err) }),
    [toaster],
  );
  const refused = useCallback((message: string): void => void toaster.show({ kind: "problem", ...refusalWords(message) }), [toaster]);
  /** A page that has gone is told nothing. */
  const readBack = useCallback(async (): Promise<void> => latest.current.put(await bridge.request("donations.get", {})), [bridge]);

  return useMemo<DonationActions>(
    () => ({
      problem,
      refused,
      async save(provider, patch) {
        await bridge.request("donations.set", { provider, ...patch });
        await readBack();
      },
      async setCurrency(currency) {
        await bridge.request("donations.setCurrency", { currency });
        await readBack();
      },
      async test(provider, kind, amount, done) {
        try {
          const outcome = await bridge.request("donations.test", { provider, kind, amount });
          if (!outcome.ok) return refused(outcome.message);
          const currency = latest.current.value?.currency ?? "GBP";
          toaster.show({ kind: "done", title: done ?? `Test of ${moneyWords({ value: amount, currency })} played` });
        } catch (err) {
          problem("The test could not be played", err);
        }
      },
      async replay(id, quiet) {
        try {
          const outcome = await bridge.request("donations.replay", { id });
          if (!outcome.ok) refused(outcome.message);
          else if (!quiet) toaster.show({ kind: "done", title: "Replaying alert" });
        } catch (err) {
          problem("The alert could not be replayed", err);
        }
      },
      async retry(provider) {
        try {
          await bridge.request("donations.retry", { provider });
          return true;
        } catch (err) {
          problem(`${DONATION_PROVIDER_WORDS[provider]} could not be asked again`, err);
          return false;
        }
      },
      async disconnect(provider, done) {
        try {
          const outcome = await bridge.request("donations.disconnect", { provider });
          await readBack().catch(() => undefined);
          if (!outcome.ok) {
            refused(outcome.message);
            return false;
          }
          toaster.show({ kind: "done", title: done });
          return true;
        } catch (err) {
          problem(`${DONATION_PROVIDER_WORDS[provider]} could not be disconnected`, err);
          return false;
        }
      },
      async tiltifySignIn() {
        try {
          const started = await bridge.request("donations.tiltifySignIn", {});
          if (!started.ok) {
            refused(started.message);
            return false;
          }
          if (!isTiltifySignIn(started.url)) {
            problem("Tiltify could not be opened", "The address to sign in at wasn't Tiltify's, so ShowSteward didn't open it.");
            return false;
          }
          window.open(started.url, "_blank", "noopener");
          toaster.show({ kind: "info", title: "Tiltify opened in your browser" });
          return true;
        } catch (err) {
          problem("The Tiltify sign-in did not start", err);
          return false;
        }
      },
      async streamlabsSignIn() {
        try {
          const started = await bridge.request("donations.streamlabsSignIn", {});
          if (!started.ok) {
            refused(started.message);
            return false;
          }
          if (!isStreamlabsSignIn(started.url)) {
            problem("Streamlabs could not be opened", "The address to sign in at wasn't Streamlabs', so ShowSteward didn't open it.");
            return false;
          }
          window.open(started.url, "_blank", "noopener");
          toaster.show({ kind: "info", title: "Streamlabs opened in your browser" });
          return true;
        } catch (err) {
          problem("The Streamlabs sign-in did not start", err);
          return false;
        }
      },
      async signIn(provider) {
        const name = DONATION_PROVIDER_WORDS[provider];
        try {
          const started = await bridge.request("donations.signIn", { provider });
          if (!started.ok) {
            refused(started.message);
            return false;
          }
          if (!isRelaySignIn(started.url, provider)) {
            problem(`${name} could not be opened`, `The address to sign in at wasn't ${name}'s, so ShowSteward didn't open it.`);
            return false;
          }
          window.open(started.url, "_blank", "noopener");
          toaster.show({ kind: "info", title: `${name} opened in your browser` });
          return true;
        } catch (err) {
          problem(`The ${name} sign-in did not start`, err);
          return false;
        }
      },
      async signInCancel(provider) {
        try {
          await bridge.request("donations.signInCancel", { provider });
        } catch (err) {
          problem(`The ${DONATION_PROVIDER_WORDS[provider]} sign-in could not be stopped`, err);
        }
      },
      async addGoalBar(provider, campaign) {
        try {
          const layouts = await bridge.request("overlayLayouts.get", {});
          const layout = showingNow(layouts) ?? layouts.defaultLayout;
          const { widget } = await bridge.request("overlayLayout.add", { layout, widget: { type: "goal" } });
          // The bar shows the campaign's name as it is at the time; `label` is what the Studio's lists call it, and where "My own" starts.
          const label = campaign.slice(0, 60).trim() || "Goal";
          await bridge.request("overlayWidgets.setProps", { layout, id: widget.id, props: { follows: "charity", service: provider, label }, merge: true });
          toaster.show({ kind: "done", title: "Goal bar added" });
          location.hash = widgetRoute(widget.id, layout);
        } catch (err) {
          problem("The goal bar could not be added", err);
        }
      },
    }),
    [bridge, toaster, problem, refused, readBack],
  );
}

/**
 * When a press changes the page and its own button goes with it, the keyboard is put on the page's
 * heading, not left nowhere. `page` names what is showing.
 */
export function useHeadingFocus(page: string): React.RefObject<HTMLHeadingElement | null> {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (document.activeElement === null || document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, [page]);
  return heading;
}
