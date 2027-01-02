/**
 * The Ads panel (D-24-panels): Advertisements (D-14) kept in sight. The next ad, its length, the pre-roll free time and
 * the snoozes left, Snooze the next ad, and Run an ad now with D-14's five lengths, each asked first (X-07). Without
 * Twitch's ads permission it offers Allow on Twitch; offline, or on a channel Twitch runs no ads for, it says so in one
 * line; before Twitch is connected it offers Connect Twitch (D-25). The figures sit side by side in a wide panel and
 * one to a row in a narrow one, by the panel's own width (lesson 188).
 *
 * A dashboard panel ("Add a panel", D-24). It follows `streamStats.state` and `stream.live` itself, and acts through
 * the pop-over's own `useAdActions` and `AdsMenu` (ads-popover.tsx).
 */
import type { ReactElement } from "react";
import type { TwitchAuthState } from "@showsteward/protocol";
import { Button, EmptyState, type IconName } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { PermissionOff } from "../connections/twitch-shared.js";
import { useNow } from "../connections/use-now.js";
import { useTopic } from "../bridge.js";
import { useSetupLink } from "../setup/setup-links.js";
import { ADS_PERMISSION_WORDS, AdsMenu, useAdActions } from "./ads-popover.js";
import { PanelHead } from "./panel-frame.js";
import { adsPanelLook } from "./stream-panels-format.js";

/** Twitch's sign-in as a panel needs it: true signed in, false not (or sign-in is off), null not known yet. */
export function channelSignedIn(auth: TwitchAuthState | null): boolean | null {
  if (!auth) return null;
  return auth.available && auth.broadcaster.status === "signed-in";
}

/** D-25: a panel that needs Twitch offers Connect Twitch, or says why sign-in is off. */
export function ConnectTwitch({ icon, title, auth }: { icon: IconName; title: string; auth: TwitchAuthState | null }): ReactElement {
  const setUp = useSetupLink();
  if (auth && !auth.available)
    return (
      <EmptyState icon={icon} title="Twitch sign-in is off" text={auth.unavailableReason ?? "This copy of ShowSteward cannot sign in to Twitch."} asWritten />
    );
  return (
    <EmptyState
      icon={icon}
      title={title}
      asWritten
      text="One click, no developer account. You approve the connection in your browser."
      action={<Button label="Connect Twitch" variant="primary" icon="plug" onClick={() => setUp("twitch", "#twitch")} />}
    />
  );
}

export function AdsPanel({ connection, auth }: { connection: ConnectionState | null; auth: TwitchAuthState | null }): ReactElement {
  const connected = connection === "connected";
  const stream = useTopic("stream.live");
  const stats = useTopic("streamStats.state");
  const actions = useAdActions(auth);
  const look = adsPanelLook(connected, channelSignedIn(auth), stats, stream?.live ?? null);
  const now = useNow(look.kind === "schedule" ? 1_000 : null);

  let body: ReactElement;
  switch (look.kind) {
    case "note":
      body = (
        <p className="small muted ads-panel-note" role="status">
          {look.text}
        </p>
      );
      break;
    case "signed-out":
      body = <ConnectTwitch icon="megaphone" title="Connect Twitch to see your ads" auth={auth} />;
      break;
    case "permission":
      body = actions.switchedOff ? (
        <PermissionOff feature="ads" onAsk={actions.allow} />
      ) : (
        <div className="ads-panel-ask">
          <p className="small muted">{ADS_PERMISSION_WORDS}</p>
          <Button label="Allow on Twitch" icon="external" size="sm" onClick={actions.allow} />
        </div>
      );
      break;
    case "schedule":
      body = (
        <div className="ads-panel-body">
          <AdsMenu
            place="panel"
            stats={look.stats}
            now={now}
            busy={actions.busy}
            onSnooze={() => void actions.snooze()}
            onRun={(seconds) => void actions.run(seconds)}
          />
        </div>
      );
  }

  return (
    <section className="panel ads-panel live-data" aria-labelledby="ads-panel-title" data-look={look.kind}>
      <PanelHead titleId="ads-panel-title" title="Ads" actions={[]} />
      {body}
      {actions.dialogs}
    </section>
  );
}
