/**
 * Connect your Twitch channel (mock-ups W-02, W-03 and, when it did not work, W-17). The same sign-in as
 * the Studio's Twitch page (S-03): what shows is always the Core's own sign-in state, so an approval, a
 * refusal or a sign-in made in the Studio meanwhile shows here by itself.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import type { TwitchAuthState, TwitchSignIn } from "@showsteward/protocol";
import { Banner, Button, Chip, Icon, useToaster, spell, type IconName } from "@showsteward/ui";
import { copyText } from "../app-pages/app-pages-data.js";
import { useBridge, useTopic } from "../bridge.js";
import { timeOfDay } from "../clock.js";
import { broadcasterLabel } from "../connections/connections-format.js";
import { errorWords, openTwitchPage, startTwitchSignIn, type SignInOptions } from "../connections/twitch-shared.js";
import { useNow } from "../connections/use-now.js";
import { numberWords } from "../music/music-format.js";
import { isActivationLink } from "../status/twitch-format.js";
import { codeLasts, signedInWords } from "./setup-facts.js";
import { SetupFrame } from "./setup-frame.js";
import { SetupProblem } from "./setup-problem.js";
import type { SetupStepProps } from "./setup-step.js";
import { dateLocale } from "../language.js";

/** What approving lets ShowSteward do, in six groups (decision record 52). */
const CAN: readonly { icon: IconName; name: string; text: string }[] = [
  {
    icon: "chat",
    name: "Read chat and events",
    text: "See messages, follows, subs, gifts, cheers and raids, so they can appear on your dashboard and as alerts.",
  },
  { icon: "send", name: "Send chat as you", text: "Post your own messages, command replies and timed announcements." },
  { icon: "shield", name: "Moderate", text: "Delete messages, time out, warn and ban, and change chat modes, when you or a command asks." },
  { icon: "megaphone", name: "Manage ads and raids", text: "Show the ad timer, snooze or run an ad, and start or cancel a raid." },
  { icon: "award", name: "Channel point rewards", text: "Create rewards and react when viewers redeem them. Affiliates and Partners only." },
  {
    icon: "sliders",
    name: "Run the show",
    text: "Change your title and category, make clips, run polls and predictions, and follow your goals and charity campaign.",
  },
];

const TITLE = "Setup · Connect Twitch";

interface Problem {
  heading: string;
  text: string;
  details: string[];
  /** Opened with "Something not working?": the sign-in may still be waiting. */
  asked?: boolean;
}

const whenWords = (at: number): string =>
  `${new Date(at).toLocaleDateString(dateLocale(), { day: "numeric", month: "short", year: "numeric" })}, ${timeOfDay(at)}`;

const stopped = (text: string): Problem => ({
  heading: "The Twitch sign-in did not finish",
  text,
  details: [`Twitch sign-in · ${text}`, whenWords(Date.now())],
});

/** The sign-in this page follows: one for a new account. One that adds a permission belongs to the page that asked for it. */
const waitingIn = (auth: TwitchAuthState | null): TwitchSignIn | null => {
  const signIn = auth?.broadcaster.signIn ?? null;
  return signIn && !signIn.adding && isActivationLink(signIn.verificationUri) ? signIn : null;
};

export function TwitchStep({ connection, back, done, skip }: SetupStepProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const auth = useTopic("twitch.auth");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [starting, setStarting] = useState(false);
  /** The code being replaced, shown until the new one is there. */
  const [old, setOld] = useState<TwitchSignIn | null>(null);
  /** What was last asked for, so "Try again" and "Get a new code" ask for the same. */
  const asked = useRef<SignInOptions>({});
  const waiting = waitingIn(auth);

  // A sign-in that was waiting here and is gone, with a reason it did not have before, did not finish.
  const before = useRef<{ waiting: boolean; reason: string | null }>({ waiting: false, reason: null });
  /** A new code was asked for: the one that was waiting goes first, and what comes of asking is said by `start`. */
  const replacing = useRef(false);
  const reason = auth?.broadcaster.reason ?? null;
  useEffect(() => {
    if (!auth) return;
    const was = before.current;
    before.current = { waiting: waiting !== null, reason };
    if (waiting) {
      replacing.current = false;
      setProblem((p) => (p?.asked ? p : null));
    } else if (replacing.current) return;
    else if (was.waiting && reason !== null && reason !== was.reason) setProblem(stopped(reason));
    // Approved, or stopped somewhere else: what is asked about here is over.
    else if (was.waiting) setProblem(null);
  }, [auth, waiting, reason]);

  const start = async (options: SignInOptions): Promise<void> => {
    if (starting) return;
    asked.current = options;
    setStarting(true);
    setOld(waiting);
    replacing.current = waiting !== null;
    try {
      await startTwitchSignIn(bridge, "broadcaster", options);
      setProblem(null);
      if (waiting) toaster.show({ kind: "done", title: "New code ready" });
    } catch (err) {
      const words = errorWords(err);
      const code = (err as { code?: unknown } | null)?.code;
      setProblem(
        code === "unavailable"
          ? { ...stopped(words), heading: "We could not reach Twitch" }
          : { ...stopped(words), heading: "The Twitch sign-in did not start" },
      );
    } finally {
      setStarting(false);
      setOld(null);
    }
  };
  /** Nothing is left waiting on Twitch once this page is left without it. */
  const stop = (): void => {
    if (waiting) void bridge.request("twitch.cancelSignIn", { slot: "broadcaster" }).catch(() => undefined);
  };
  const skipStep = (): void => {
    stop();
    void skip();
  };

  const signedIn = auth?.broadcaster.status === "signed-in";
  const code = waiting ?? old;
  const toStart = (): void => {
    stop();
    setProblem(null);
  };

  if (problem)
    return (
      <SetupProblem
        step="twitch"
        title={TITLE}
        heading={problem.heading}
        text={problem.text}
        details={problem.details}
        retrying={starting}
        onRetry={() => void start(asked.current)}
        onSkip={skipStep}
        // Back to the code while it still works.
        onBack={() => setProblem(null)}
      />
    );

  if (code)
    return (
      <CodePage
        signIn={code}
        busy={starting}
        onNewCode={() => void start(asked.current)}
        onHelp={() =>
          setProblem({
            heading: "The Twitch sign-in has not finished yet",
            text: "If it stays like this, it is usually a short break in the internet connection, or the code ran out before it was approved.",
            details: [`Twitch sign-in · waiting for approval · the code works until ${timeOfDay(code.expiresAt)}`, whenWords(Date.now())],
            asked: true,
          })
        }
        onBack={toStart}
        onSkip={skipStep}
      />
    );

  if (auth && signedIn)
    return (
      <SignedIn
        auth={auth}
        onSwitch={() => void start({ ...asked.current, switchAccount: true })}
        busy={starting}
        onBack={back}
        onSkip={skipStep}
        onNext={() => void done()}
      />
    );

  // The Core says why when there is no Twitch in this copy; setup goes on without it.
  const unavailable = auth !== null && !auth.available;
  return (
    <SetupFrame
      view="ask"
      step="twitch"
      heading="Connect your Twitch channel"
      lead="You approve the connection on Twitch's own website. There is no developer account to make and no keys to copy. You approve once, and this is what ShowSteward can then do."
      onBack={back}
      onSkip={unavailable ? undefined : skipStep}
      primary={
        unavailable ? (
          <Button label="Continue without Twitch" variant="primary" onClick={skipStep} />
        ) : (
          <Button
            label="Connect Twitch"
            variant="primary"
            busy={starting}
            disabled={auth === null || connection !== "connected"}
            onClick={() => void start({})}
          />
        )
      }
    >
      {unavailable && (
        <Banner
          tone="warn"
          title="This copy of ShowSteward can't sign in to Twitch"
          text={auth.unavailableReason ?? "Everything else works without it."}
          asWritten
        />
      )}
      {auth?.broadcaster.status === "needs-sign-in" && (
        <Banner tone="warn" title="Twitch needs you to sign in again" text={auth.broadcaster.reason} asWritten />
      )}
      <div className="card setup-list">
        {CAN.map(({ icon, name, text }) => (
          <div className="perm" key={name}>
            <Icon name={icon} />
            <div className="grow">
              <b>{name}</b>
              <span>{text}</span>
            </div>
          </div>
        ))}
      </div>
      <Banner
        tone="neutral"
        icon="lock"
        title="Nothing happens on your channel until you, a command or a rule asks"
        text="You can disconnect at any time, here or in your Twitch settings."
      />
      {!unavailable && (
        <p className="small dim">
          Rather allow less?{" "}
          <button
            type="button"
            className="linklike"
            disabled={auth === null || connection !== "connected" || starting}
            onClick={() => void start({ features: [] })}
          >
            Connect with the basics only
          </button>
          : chat, alerts and who is in chat. ShowSteward asks for the rest when you first use it.
        </p>
      )}
    </SetupFrame>
  );
}

/** W-03 "Waiting for approval". */
function CodePage({
  signIn,
  busy,
  onNewCode,
  onHelp,
  onBack,
  onSkip,
}: {
  signIn: TwitchSignIn;
  busy: boolean;
  onNewCode: () => void;
  onHelp: () => void;
  onBack: () => void;
  onSkip: () => void;
}): ReactElement {
  const toaster = useToaster();
  const now = useNow(10_000);
  const copy = async (): Promise<void> => {
    const copied = await copyText(signIn.userCode);
    toaster.show(
      copied ? { kind: "done", title: "Code copied" } : { kind: "problem", title: "The code could not be copied", text: "Type it on Twitch's page instead." },
    );
  };
  return (
    <SetupFrame
      view="code"
      step="twitch"
      cardClass="setup-code-page"
      heading="Enter this code on Twitch"
      lead={
        <>
          We have opened <b>twitch.tv/activate</b>
          {spell(" in your browser. Type the code there and press Authorise.")}
        </>
      }
      onBack={onBack}
      onSkip={onSkip}
      primary={<Button label="Continue" variant="primary" disabled title="Waiting for you to approve on Twitch" />}
    >
      <div className="row">
        <code className="setup-code" aria-live="polite">
          {signIn.userCode}
        </code>
        <Button label="Copy the code" icon="copy" iconOnly title="Copy the code" onClick={() => void copy()} />
      </div>
      <Button label="Open Twitch" icon="external" variant="primary" size="lg" onClick={() => openTwitchPage(signIn)} />
      <div className="row muted" role="status">
        <span className="spin" aria-hidden="true" /> Waiting for you to approve on Twitch. This screen moves on by itself.
      </div>
      <p className="small dim">
        {codeLasts(signIn.expiresAt, now)}{" "}
        <button type="button" className="linklike" aria-disabled={busy} onClick={onNewCode}>
          Get a new code
        </button>{" "}
        ·{" "}
        <button type="button" className="linklike" onClick={onHelp}>
          Something not working?
        </button>
      </p>
    </SetupFrame>
  );
}

/** W-03 "Signed in". */
function SignedIn({
  auth,
  busy,
  onSwitch,
  onBack,
  onSkip,
  onNext,
}: {
  auth: TwitchAuthState;
  busy: boolean;
  onSwitch: () => void;
  onBack: () => void;
  onSkip: () => void;
  onNext: () => void;
}): ReactElement {
  const stats = useTopic("streamStats.state");
  const slot = auth.broadcaster;
  const name = slot.account?.displayName ?? "Your channel";
  const followers = stats?.signedIn ? stats.followers : null;
  const line = [followers === null ? null : `${numberWords(followers)} ${followers === 1 ? "follower" : "followers"}`, broadcasterLabel(slot.broadcasterType)]
    .filter(Boolean)
    .join(" · ");
  return (
    <SetupFrame
      view="signed-in"
      step="twitch"
      cardClass="setup-code-page"
      heading={
        <span className="setup-welcome good">
          <Icon name="check" size="xl" />
          You are signed in
        </span>
      }
      onBack={onBack}
      onSkip={onSkip}
      primary={<Button label="Continue" variant="primary" onClick={onNext} />}
    >
      <div className="card row setup-account">
        <span className="avatar lg" aria-hidden="true">
          {name.slice(0, 1).toUpperCase()}
        </span>
        <div className="grow">
          <b>{name}</b>
          {line && <div className="muted small">{line}</div>}
        </div>
        <Chip tone="good" icon="check">
          Connected
        </Chip>
      </div>
      <p className="lead">{signedInWords(slot)}</p>
      <p className="small dim">
        Not the right account?{" "}
        <button type="button" className="linklike" aria-disabled={busy} onClick={onSwitch}>
          Sign in with a different one
        </button>
      </p>
    </SetupFrame>
  );
}
