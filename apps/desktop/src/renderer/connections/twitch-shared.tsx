/**
 * Twitch pieces shared by the Connections pages and the connection states:
 *
 *   useTwitchSignIn   starts a short-code sign-in, opens twitch.tv/activate in the browser, and
 *                     says the code in a toast (S-03, X-02, X-03).
 *   SignInCode        the waiting code, with its link and Cancel.
 *   usePermissionAsk  X-03: asks for one more permission at the moment a feature needs it. Other
 *                     screens call `await needs("ads")` before acting: true once it is granted
 *                     (straight away if it already is), false after "Not now".
 *   PermissionOff     X-03 "If you choose Not now": the quiet banner with "Ask Twitch".
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { TWITCH_FEATURES, type TwitchAuthState, type TwitchFeature, type TwitchSignIn, type TwitchSlot, type TwitchSlotState } from "@showsteward/protocol";
import { autofocus, Banner, Button, buttonClass, Dialog, Icon, useToaster } from "@showsteward/ui";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { timeOfDay } from "../clock.js";
import { isActivationLink } from "../status/twitch-format.js";
import { alertsCanCome, askFor, chatWorks } from "./connections-format.js";

export const errorWords = (err: unknown): string => {
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : "The background service did not answer. Try again.";
};

/** Whether chat works now, for a question's "Still working". */
export function useChatWorks(): boolean {
  const auth = useTopic("twitch.auth");
  const live = useTopic("twitch.connection");
  return chatWorks({ auth, live });
}

/** Whether an alert can come now, for the same. */
export function useAlertsCanCome(): boolean {
  const auth = useTopic("twitch.auth");
  const live = useTopic("twitch.connection");
  const donations = useTopic("donations.state");
  return alertsCanCome({ auth, live, donations });
}

export interface SignInOptions {
  features?: TwitchFeature[];
  switchAccount?: boolean;
}

/**
 * Starts a sign-in for `slot` (adding `features`, or switching account) and opens Twitch's page.
 * Without `features` the streamer's account is asked for everything, so they approve once (decision
 * record 52); `[]` asks for the basics alone. Rejects when it did not start.
 */
export async function startTwitchSignIn(bridge: ShowStewardBridge, slot: TwitchSlot, options: SignInOptions = {}): Promise<TwitchSignIn> {
  const features = options.features ?? (slot === "broadcaster" ? [...TWITCH_FEATURES] : undefined);
  const signIn = await bridge.request("twitch.signIn", {
    slot,
    ...(features ? { features } : {}),
    ...(options.switchAccount ? { switchAccount: true } : {}),
  });
  openTwitchPage(signIn);
  return signIn;
}

/** Pages open only Twitch's https activation page, and only in the browser. */
export function openTwitchPage(signIn: TwitchSignIn): void {
  if (isActivationLink(signIn.verificationUri)) window.open(signIn.verificationUri, "_blank", "noopener");
}

/** The message with each account's code. Once the sign-in is called off there is nothing to approve, so it goes. */
const toldCodes = new Map<TwitchSlot, number>();

/** startTwitchSignIn with a toast for how it went. Resolves false when it did not start. */
export function useTwitchSignIn(): (slot: TwitchSlot, options?: SignInOptions) => Promise<boolean> {
  const bridge = useBridge();
  const toaster = useToaster();
  return useCallback(
    async (slot, options = {}) => {
      try {
        const signIn = await startTwitchSignIn(bridge, slot, options);
        toldCodes.set(slot, toaster.show({ kind: "info", title: `Twitch opened in your browser. Approve the code ${signIn.userCode}.` }));
        return true;
      } catch (err) {
        toaster.show({ kind: "problem", title: "Twitch sign-in did not start", text: errorWords(err) });
        return false;
      }
    },
    [bridge, toaster],
  );
}

/** The code waiting for approval, its link, and Cancel. Nothing when no sign-in waits. */
export function SignInCode({ state, compact }: { state: TwitchSlotState; compact?: boolean }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const sign = state.signIn;
  if (!sign || !isActivationLink(sign.verificationUri)) return null;
  return (
    <div className="conn-code" role="status">
      <code className="num">{sign.userCode}</code>
      <a className={buttonClass({ size: compact ? "sm" : "md" })} href={sign.verificationUri} target="_blank" rel="noopener noreferrer">
        <Icon name="external" size="sm" />
        <span>Open twitch.tv/activate</span>
      </a>
      <Button
        label={sign.adding ? "Stop adding permissions" : "Cancel"}
        variant="ghost"
        size="sm"
        onClick={() => {
          const told = toldCodes.get(state.slot);
          if (told !== undefined) toaster.dismiss(told);
          void bridge.request("twitch.cancelSignIn", { slot: state.slot }).catch((err: unknown) => {
            toaster.show({ kind: "problem", title: "ShowSteward could not cancel the sign-in", text: errorWords(err) });
          });
        }}
      />
      <span className="muted small">Waiting for you to approve on Twitch. The code works until {timeOfDay(sign.expiresAt)}.</span>
    </div>
  );
}

// ------------------------------------------------------------ X-03

type Stage = "ask" | "waiting" | "done";

/** X-03's dialog for one feature. Follows `twitch.auth` while open: done once Twitch grants it. */
function PermissionAskDialog({ feature, onDone }: { feature: TwitchFeature; onDone: (granted: boolean) => void }): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const signIn = useTwitchSignIn();
  const [stage, setStage] = useState<Stage>("ask");
  const [busy, setBusy] = useState(false);
  const ask = askFor(feature);
  const auth = useTopic("twitch.auth");
  const granted = auth?.broadcaster.status === "signed-in" && auth.broadcaster.granted.includes(feature);
  useEffect(() => {
    if (granted && stage !== "done") setStage("done");
  }, [granted, stage]);
  // The Ask Twitch button has gone once Twitch says yes: focus moves to Carry on.
  const carryOn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (stage === "done") carryOn.current?.focus();
  }, [stage]);
  const close = (value: "granted" | "no"): void => dialog.current?.close(value);
  const failed = stage === "waiting" && auth && !auth.broadcaster.signIn && !granted ? auth.broadcaster.reason : null;

  return (
    <Dialog ref={dialog} question labelledBy={`ask-${id}`} onClose={(value) => onDone(value === "granted" || granted)}>
      {stage === "done" ? (
        <>
          <div className="row">
            <Icon name="check" size="lg" className="conn-good" />
            <h2 className="grow" id={`ask-${id}`}>
              {ask.done}
            </h2>
          </div>
          {/* X-03 "After you approve": what works now, in the feature's own words. */}
          <p>{ask.ready}</p>
          <div className="row end">
            <button type="button" className="btn primary" ref={carryOn} onClick={() => close("granted")}>
              Carry on
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="row">
            <Icon name={ask.icon} size="lg" className="conn-info" />
            <h2 className="grow" id={`ask-${id}`}>
              {ask.title}
            </h2>
          </div>
          <p>You have not needed this until now, so ShowSteward never asked for it. With it, ShowSteward can:</p>
          <ul className="conn-can">
            {ask.can.map((line) => (
              <li key={line}>
                <Icon name="check" size="sm" className="conn-good" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
          <p className="small">{ask.not}</p>
          {auth && stage === "waiting" && <SignInCode state={auth.broadcaster} compact />}
          {failed && <Banner tone="warn" title="Twitch did not give the permission" text={failed} asWritten />}
          <div className="row end">
            <button type="button" className="btn ghost" ref={autofocus} onClick={() => close("no")}>
              Not now
            </button>
            <Button
              label={stage === "waiting" ? "Ask Twitch again" : "Ask Twitch"}
              icon="external"
              variant="primary"
              busy={busy}
              onClick={() => {
                setBusy(true);
                void signIn("broadcaster", { features: [feature] }).then((started) => {
                  setBusy(false);
                  if (started) setStage("waiting");
                });
              }}
            />
          </div>
        </>
      )}
    </Dialog>
  );
}

/**
 * X-03: `const [needs, dialog] = usePermissionAsk(auth)`, render `{dialog}`, then
 * `if (!(await needs("ads"))) return;` before doing something that needs the permission.
 */
export function usePermissionAsk(auth: TwitchAuthState | null): [needs: (feature: TwitchFeature) => Promise<boolean>, dialog: ReactNode] {
  const [pending, setPending] = useState<{ feature: TwitchFeature; resolve: (granted: boolean) => void } | null>(null);
  const has = useRef(auth);
  has.current = auth;
  const needs = useCallback((feature: TwitchFeature) => {
    const b = has.current?.broadcaster;
    if (b?.status === "signed-in" && b.granted.includes(feature)) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => setPending({ feature, resolve }));
  }, []);
  const dialog = pending && (
    <PermissionAskDialog
      key={pending.feature}
      feature={pending.feature}
      onDone={(granted) => {
        setPending(null);
        pending.resolve(granted);
      }}
    />
  );
  return [needs, dialog];
}

/** X-03 after "Not now": the feature is off in ShowSteward, and Twitch carries on as normal. */
export function PermissionOff({ feature, onAsk }: { feature: TwitchFeature; onAsk: () => void }): ReactElement {
  return (
    <Banner
      icon="lock"
      tone="neutral"
      title={askFor(feature).off}
      text="Nothing else changes. Twitch still works as normal."
      actions={<Button label="Ask Twitch" size="sm" onClick={onAsk} />}
    />
  );
}
