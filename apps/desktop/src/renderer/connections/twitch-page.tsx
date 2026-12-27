/**
 * S-03 Twitch (Studio, Connections): the channel account and the optional bot account, and exactly
 * what ShowSteward may do with them. "Ask now" adds one permission with the same short-code sign-in;
 * "Use a different account" signs in another account, and the one signed in keeps working until it
 * is approved. Everything comes from `twitch.auth`; tokens never reach the window.
 *
 * Under the account, above the permissions, the Ad breaks card (S-48, warnings/ad-breaks-card.tsx): a scene for while
 * ads play (UX-070). #twitch/ad-breaks, from the Warnings page's Ad breaks row, opens the page at that card.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { TwitchSlotState } from "@showsteward/protocol";
import { autofocus, Banner, Button, Chip, Dialog, Icon, PageHeader, useConfirm, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { broadcasterLabel, permissionRows, signedInWords } from "./connections-format.js";
import { errorWords, SignInCode, useTwitchSignIn } from "./twitch-shared.js";
import { AdBreaksCard } from "../warnings/ad-breaks-card.js";

export function TwitchPage({ hash = "#twitch", connection }: { hash?: string; connection: ConnectionState | null }): ReactElement {
  const auth = useTopic("twitch.auth");
  const bridge = useBridge();
  const toaster = useToaster();
  const signIn = useTwitchSignIn();
  const [confirm, confirmDialog] = useConfirm();
  const [switching, setSwitching] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const offline = connection !== null && connection !== "connected";

  const run = async (key: string, work: () => Promise<unknown>): Promise<void> => {
    setBusy(key);
    try {
      await work();
    } finally {
      setBusy(null);
    }
  };

  async function signOut(state: TwitchSlotState): Promise<void> {
    const bot = state.slot === "bot";
    const name = state.account?.displayName ?? "";
    const sure = await confirm({
      title: bot ? `Remove the bot account ${name}?` : "Sign out of Twitch?",
      body: bot
        ? "Automatic chat messages are sent from your own account instead. You can connect a bot account again at any time."
        : "Chat, alerts and rewards stop until you sign in again. Your commands, alerts and other settings are kept.",
      confirmLabel: bot ? "Remove bot account" : "Sign out",
      cancelLabel: bot ? "Keep it" : "Stay signed in",
      icon: "power",
    });
    if (!sure) return;
    try {
      await bridge.request("twitch.signOut", { slot: state.slot });
      toaster.show({ kind: "done", title: bot ? "Bot account removed" : "Signed out of Twitch" });
    } catch (err) {
      toaster.show({ kind: "problem", title: "ShowSteward could not sign out of Twitch", text: errorWords(err) });
    }
  }

  // #twitch/ad-breaks: the Ad breaks card, once it is drawn, at the top of the view with its heading focused.
  const atAds = hash === "#twitch/ad-breaks";
  useEffect(() => {
    if (!atAds) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      const heading = document.getElementById("ad-breaks-title");
      if (heading || ++tries > 40) window.clearInterval(timer);
      if (!heading) return;
      heading.tabIndex = -1;
      heading.closest(".wn-ads")?.scrollIntoView({ block: "start" });
      heading.focus({ preventScroll: true });
    }, 50);
    return () => window.clearInterval(timer);
  }, [atAds]);

  /** The account first, then (after the Ad breaks card) the permissions and the bot account. */
  const body = (): { account: ReactElement; rest: ReactElement | null } => {
    if (!auth) return { account: <p className="muted">{offline ? "Waiting for the background service…" : "Checking the Twitch sign-in…"}</p>, rest: null };
    if (!auth.available) return { account: <Banner tone="info" title="Twitch sign-in is off" text={auth.unavailableReason} asWritten />, rest: null };
    const b = auth.broadcaster;
    const rows = permissionRows(b);
    const signedIn = b.status === "signed-in";
    const missing = rows.filter((row) => row.status === "missing");
    const account = (
      <AccountCard
        state={b}
        busy={busy}
        onConnect={() => void run("connect:broadcaster", () => signIn("broadcaster"))}
        onBasics={() => void run("connect:basics", () => signIn("broadcaster", { features: [] }))}
        onSwitch={() => setSwitching(true)}
        onSignOut={() => void signOut(b)}
      />
    );
    const rest = (
      <>
        <div className="sec">
          <div className="sec-head">
            <h2>Permissions</h2>
            {signedIn && missing.length > 0 && (
              <Button
                label="Allow everything"
                icon="external"
                busy={busy === "ask:all"}
                disabled={offline || b.signIn !== null}
                onClick={() => void run("ask:all", () => signIn("broadcaster"))}
              />
            )}
          </div>
          <p className="muted small conn-lead">
            {signedIn && missing.length > 0
              ? '"Allow everything" asks Twitch once for all that is left, and "Ask now" for one thing. Twitch opens in your browser with a short code to approve.'
              : "Connecting asks Twitch for all of these at once, so you approve one time. There is no developer account or key to set up."}
          </p>
          <section className="panel" aria-label="Permissions">
            <ul className="list">
              {rows.map((row) => (
                <li key={row.key} className="item">
                  <Icon name={row.icon} />
                  <div className="grow">
                    <div className="t">{row.title}</div>
                    <div className="s">{row.text}</div>
                  </div>
                  {signedIn && row.status === "granted" ? (
                    <Chip tone="good" icon="check">
                      Granted
                    </Chip>
                  ) : (
                    <Chip>{signedIn ? "Not asked yet" : "Not connected"}</Chip>
                  )}
                  {signedIn && row.status === "missing" && (
                    <Button
                      label="Ask now"
                      size="sm"
                      busy={busy === `ask:${row.key}`}
                      disabled={offline || b.signIn !== null}
                      onClick={() => void run(`ask:${row.key}`, () => signIn("broadcaster", { features: row.ask }))}
                    />
                  )}
                </li>
              ))}
            </ul>
          </section>
          <p className="small dim conn-foot">
            Twitch doesn't share watch time or which other channels a viewer follows, so no permission here can show them. You can also remove ShowSteward at
            any time from Twitch's own Connections page.
          </p>
        </div>

        <div className="sec">
          <h2>Bot account</h2>
          <p className="muted small conn-lead">
            Optional. A second Twitch account that sends ShowSteward's automatic chat messages instead of your own. It only ever sends chat.
          </p>
          <AccountCard state={auth.bot} busy={busy} onConnect={() => void run("connect:bot", () => signIn("bot"))} onSignOut={() => void signOut(auth.bot)} />
        </div>
        {switching && b.account && (
          <SwitchDialog
            name={b.account.displayName}
            onDone={(go) => {
              setSwitching(false);
              if (go) void run("switch", () => signIn("broadcaster", { switchAccount: true }));
            }}
          />
        )}
      </>
    );
    return { account, rest };
  };
  const { account, rest } = body();

  return (
    <section className="conn-page" aria-labelledby="twitch-title" data-stale={offline ? "true" : undefined}>
      <PageHeader
        title="Twitch"
        headingId="twitch-title"
        lead="Your account, and exactly what ShowSteward is allowed to do with it. You approve it once, when you connect."
      />
      <div className="conn-body" aria-live="polite">
        {account}
      </div>
      <AdBreaksCard connection={connection} />
      {rest && (
        <div className="conn-body tw-rest" aria-live="polite">
          {rest}
        </div>
      )}
      {confirmDialog}
    </section>
  );
}

function AccountCard({
  state,
  busy,
  onConnect,
  onBasics,
  onSwitch,
  onSignOut,
}: {
  state: TwitchSlotState;
  busy: string | null;
  onConnect: () => void;
  /** Signs in with chat, alerts and who is in chat only; the rest is asked for when it is first used. */
  onBasics?: () => void;
  onSwitch?: () => void;
  onSignOut: () => void;
}): ReactElement {
  const bot = state.slot === "bot";
  const name = state.account?.displayName ?? (bot ? "No bot account" : "Not connected");
  const type = broadcasterLabel(state.broadcasterType);
  let chip: ReactElement | null = null;
  let note: string;
  switch (state.status) {
    case "signed-in":
      chip = (
        <Chip tone="good" icon="check">
          Signed in
        </Chip>
      );
      note = [
        signedInWords(state.signedInAt, Date.now()),
        bot ? "Automatic chat messages are sent from this account." : "ShowSteward keeps you signed in and renews the connection by itself.",
        state.reason,
      ]
        .filter(Boolean)
        .join(" ");
      break;
    case "needs-sign-in":
      chip = (
        <Chip tone="warn" icon="alert">
          Needs signing in again
        </Chip>
      );
      note = state.reason ?? "Twitch ended the sign-in.";
      break;
    case "awaiting-approval":
      chip = <Chip tone="info">Waiting for approval</Chip>;
      note = spell("Type the code on twitch.tv/activate and press Authorise.");
      break;
    default:
      note =
        state.reason ??
        (bot
          ? "Connect a second Twitch account and ShowSteward's automatic chat messages come from it instead of your own."
          : "Connect your Twitch channel so ShowSteward can read chat and show alerts.");
  }
  const key = `connect:${state.slot}`;
  return (
    <div className="card conn-account" data-slot={state.slot}>
      <div className="row conn-account-row">
        <span className={bot ? "avatar" : "avatar lg"} aria-hidden="true">
          {state.account ? state.account.displayName.slice(0, 1).toUpperCase() : <Icon name="user" size="sm" />}
        </span>
        <div className="grow">
          <div className="row conn-name">
            <b>{name}</b>
            {chip}
            {type && <Chip>{type}</Chip>}
          </div>
          <div className="muted small">{note}</div>
        </div>
        {state.status === "signed-in" ? (
          <>
            {onSwitch && <Button label="Use a different account" busy={busy === "switch"} disabled={state.signIn !== null} onClick={onSwitch} />}
            <Button label={bot ? "Remove" : "Sign out"} variant="danger" onClick={onSignOut} />
          </>
        ) : state.status === "awaiting-approval" ? null : (
          <Button
            label={state.status === "needs-sign-in" ? "Sign in again" : bot ? "Connect bot account" : "Connect Twitch"}
            icon="plug"
            variant={bot ? "default" : "primary"}
            busy={busy === key}
            onClick={onConnect}
          />
        )}
      </div>
      {onBasics && state.status === "signed-out" && (
        <div className="row small muted">
          <span>This asks for everything ShowSteward can do on Twitch. If you would rather add things one at a time:</span>
          <Button label="Connect with the basics only" size="sm" variant="ghost" busy={busy === "connect:basics"} onClick={onBasics} />
        </div>
      )}
      <SignInCode state={state} />
    </div>
  );
}

function SwitchDialog({ name, onDone }: { name: string; onDone: (go: boolean) => void }): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <Dialog ref={dialog} question labelledBy={`switch-${id}`} onClose={(value) => onDone(value === "go")}>
      <h2 id={`switch-${id}`}>Use a different Twitch account</h2>
      <p>We will open twitch.tv/activate in your browser and show a short code to approve. Check the browser is signed in to the account you want first.</p>
      <p className="small">
        Rewards made in ShowSteward belong to the channel they were made on, so they stay with {name}. {name} stays signed in until the other account is
        approved.
      </p>
      <div className="row end">
        <button type="button" className="btn ghost" ref={autofocus} onClick={() => dialog.current?.close("cancel")}>
          Cancel
        </button>
        <button type="button" className="btn primary" onClick={() => dialog.current?.close("go")}>
          Continue
        </button>
      </div>
    </Dialog>
  );
}
