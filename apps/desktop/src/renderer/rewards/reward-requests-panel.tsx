/**
 * Reward requests: redemptions of rewards set to "I'll approve each one" (S-15), waiting for the
 * streamer. Accept marks one as done on Twitch, which plays what the reward does; Refund cancels
 * it and Twitch gives the viewer their points back (Update Redemption Status,
 * https://dev.twitch.tv/docs/api/reference/channel-points#update-redemption-status).
 *
 * One of the dashboard's panels, added from "Add a panel" (D-24, docs/v2/mockups/dashboard.html), its head the shared
 * one-row PanelHead (UX-009).
 * Self-contained: `useRewardRequests` reads `rewards.requests` and reads again on `rewards.changed` and `twitch.auth`.
 * The Reward requests icon (D-67) counts with it and shows the same list, small: Done is Accept there.
 * While Twitch is not connected, or the channel has no channel points, it says so in one line.
 */
import { useCallback, useEffect, useState, type ReactElement } from "react";
import type { RewardRequest, RewardRequests } from "@showsteward/protocol";
import { Button, EmptyState, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { PanelHead } from "../dashboard/panel-frame.js";
import { clockText, failureText } from "../commands/commands-format.js";
import { pointsText, requestLabel } from "./rewards-format.js";

export interface RequestsData {
  /** What Twitch has waiting, as last read; null before that. */
  state: RewardRequests | null;
  connected: boolean;
  waiting: number;
  /** The ones being accepted or refunded now. */
  busy: ReadonlySet<string>;
  resolve: (request: RewardRequest, status: "fulfilled" | "canceled") => Promise<void>;
}

export function useRewardRequests(connection: ConnectionState | null): RequestsData {
  const bridge = useBridge();
  const toaster = useToaster();
  const [state, setState] = useState<RewardRequests | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

  const load = useCallback(async (): Promise<void> => {
    try {
      setState(await bridge.request("rewards.requests", {}));
    } catch {
      // The background service is not there; the page says so already.
    }
  }, [bridge]);

  // Asked when the panel opens and whenever the background service comes back.
  const connected = connection === "connected";
  useEffect(() => {
    if (connected) void load();
  }, [connected, load]);
  useEffect(() => {
    const stops = [bridge.subscribe("rewards.changed", () => void load()), bridge.subscribe("twitch.auth", () => void load())];
    return () => {
      for (const stop of stops) stop();
    };
  }, [bridge, load]);

  async function resolve(request: RewardRequest, status: "fulfilled" | "canceled"): Promise<void> {
    setBusy((s) => new Set(s).add(request.id));
    try {
      const { done } = await bridge.request("rewards.resolve", { rewardId: request.rewardId, ids: [request.id], status });
      if (done === 0) toaster.show({ kind: "warning", title: "Already dealt with", text: "This redemption was accepted or refunded somewhere else." });
      else
        toaster.show(
          status === "fulfilled"
            ? { kind: "done", title: `Accepted ${request.user.name}'s ${request.rewardTitle}` }
            : { kind: "done", title: `Refunded ${pointsText(request.cost)} points to ${request.user.name}` },
        );
      setState((s) => (s ? { ...s, requests: s.requests.filter((r) => r.id !== request.id) } : s));
    } catch (err) {
      toaster.show({ kind: "problem", title: status === "fulfilled" ? "Could not accept it" : "Could not refund it", text: failureText(err, "change") });
    } finally {
      setBusy((s) => {
        const next = new Set(s);
        next.delete(request.id);
        return next;
      });
    }
  }

  return { state, connected, waiting: connected && state ? state.requests.length : 0, busy, resolve };
}

export function RewardRequestsPanel({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const data = useRewardRequests(connection);
  const { waiting } = data;
  const openRewards = (): void => void bridge.windows.open("studio", "#rewards");

  return (
    <section className="panel reward-requests live-data" aria-labelledby="reward-requests-title">
      {/* UX-009: one row; narrow, Channel rewards moves into the More menu, named the same. */}
      <PanelHead
        titleId="reward-requests-title"
        title="Reward requests"
        chips={waiting > 0 ? <span className="chip">{waiting} waiting</span> : undefined}
        measure={String(waiting)}
        actions={[
          {
            key: "rewards",
            priority: 10,
            render: () => (
              <a
                className="small"
                href="#rewards"
                onClick={(e) => {
                  e.preventDefault();
                  openRewards();
                }}
              >
                Channel rewards
              </a>
            ),
            menu: () => [{ label: "Channel rewards", icon: "award", onSelect: openRewards }],
          },
        ]}
      />
      <RequestList data={data} />
    </section>
  );
}

/** What waits, each with its two answers, or why nothing does. `small`: for the icon's panel (D-67). */
export function RequestList({ data, small = false }: { data: RequestsData; small?: boolean }): ReactElement {
  const { state, connected, busy, resolve } = data;
  const note = (words: string): ReactElement => (
    <p className="small muted reward-requests-note" role="status">
      {words}
    </p>
  );
  if (!connected && (!state || state.requests.length === 0)) return note("Reward requests show here again once ShowSteward's background service is back.");
  if (!state) return note("Checking for reward requests…");
  if (state.unavailable !== null) return note(state.unavailable);
  if (state.requests.length === 0)
    return small ? (
      note("Nothing waiting.")
    ) : (
      <EmptyState icon="award" title="Nothing waiting" text={`Rewards set to "I'll approve each one" wait here until you accept or refund them.`} />
    );
  return (
    <ul className={small ? "list rail-list" : "list"} aria-label="Waiting redemptions">
      {state.requests.map((r) => {
        const off = !connected || busy.has(r.id);
        const accept = (
          <Button
            key="accept"
            label={small ? "Done" : "Accept"}
            size="sm"
            variant="primary"
            disabled={off}
            aria-label={small ? `Done: ${requestLabel(r)}` : `Accept ${requestLabel(r)}`}
            onClick={() => void resolve(r, "fulfilled")}
          />
        );
        const refund = (
          <Button
            key="refund"
            label="Refund"
            size="sm"
            variant={small ? "default" : "ghost"}
            disabled={off}
            aria-label={`Refund ${requestLabel(r)}`}
            onClick={() => void resolve(r, "canceled")}
          />
        );
        return (
          <li key={r.id} className={small ? "rail-row" : "item"} data-request={r.id}>
            {small ? (
              <span className="grow">
                <b>{r.rewardTitle}</b>
                <small>{r.input ? `${r.user.name}: ${r.input}` : r.user.name}</small>
              </span>
            ) : (
              <div className="grow">
                <div className="t">{requestLabel(r)}</div>
                <div className="s">
                  {`${pointsText(r.cost)} points · ${clockText(r.redeemedAt)}`}
                  {r.input && <q className="reward-requests-input">{r.input}</q>}
                </div>
              </div>
            )}
            {small ? [refund, accept] : [accept, refund]}
          </li>
        );
      })}
    </ul>
  );
}
