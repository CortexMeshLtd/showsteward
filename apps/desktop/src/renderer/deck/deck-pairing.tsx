/**
 * K-01, pairing: the phone opens the QR code's link (`/pair#<secret>`), or the person types the six
 * digits the PC shows under the code. Both screens then show the same four-digit check code; the
 * phone asks, and nothing works until the PC says yes. The key arrives once, with "allowed", and
 * is kept in localStorage.
 */
import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactElement } from "react";
import { Icon } from "@showsteward/ui";
import { PAIRING_MS, type DeckForm, type PairOpenResult, type PairStatusResult } from "@showsteward/protocol";
import { api, ApiError, storeKey, Unreachable } from "./deck-api.js";
import { codeDigits, formatCountdown, homeScreenPairsAgain } from "./deck-format.js";
import { useNow } from "./deck-hooks.js";
import { Checks, MessageScreen } from "./deck-messages.js";

type Ended = "refused" | "expired" | "cancelled" | "declined" | "failed";

type Step =
  | { kind: "enter"; error: string | null }
  | { kind: "opening" }
  | { kind: "confirm"; open: PairOpenResult; busy: boolean }
  | { kind: "waiting"; open: PairOpenResult; expiresAt: number }
  | { kind: "paired"; key: string; name: string }
  | { kind: "ended"; why: Ended; message?: string };

export interface PairingProps {
  form: DeckForm;
  /** The QR link's secret; null to start with the code entry. */
  secret: string | null;
  /** Shown on the code entry when pairing starts there (a removed device's "How pairing works"). */
  note?: string | null;
  /** "Open the deck", with the new key. */
  onOpenDeck: (key: string, name: string) => void;
}

const WIFI_NOTE = "This page isn't encrypted (http), so only pair on your home Wi-Fi. Other people on a shared network could listen in.";

function problem(err: unknown, form: DeckForm): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Unreachable) return `ShowSteward could not be reached. Check this ${form} is on the same Wi-Fi as your PC, then try again.`;
  return "Something went wrong. Try again.";
}

export function Pairing({ form, secret, note, onOpenDeck }: PairingProps): ReactElement {
  const [step, setStep] = useState<Step>(() => (secret ? { kind: "opening" } : { kind: "enter", error: null }));
  const opened = useRef(false);

  async function open(code: string): Promise<void> {
    setStep({ kind: "opening" });
    try {
      const result = await api<PairOpenResult>("/pair/open", { body: { code } });
      setStep({ kind: "confirm", open: result, busy: false });
    } catch (err) {
      setStep({ kind: "enter", error: problem(err, form) });
    }
  }

  // The QR link's code works once: open it once, even if this renders again.
  useEffect(() => {
    if (!secret || opened.current) return;
    opened.current = true;
    void open(secret);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each link: the code works once
  }, [secret]);

  function settle(result: PairStatusResult, open: PairOpenResult): void {
    switch (result.status) {
      case "allowed":
        if (result.token) {
          const name = result.name ?? open.name;
          storeKey(result.token, name);
          setStep({ kind: "paired", key: result.token, name });
        } else setStep({ kind: "ended", why: "failed", message: "The PC allowed it, but the key did not arrive. Pair again." });
        return;
      case "refused":
      case "expired":
      case "cancelled":
        setStep({ kind: "ended", why: result.status });
        return;
      default:
        // Counted from here: the phone's clock may be minutes from the PC's.
        setStep({ kind: "waiting", open, expiresAt: result.leftMs === undefined ? result.expiresAt : Date.now() + result.leftMs });
    }
  }

  async function ask(open: PairOpenResult): Promise<void> {
    setStep({ kind: "confirm", open, busy: true });
    try {
      settle(await api<PairStatusResult>("/pair/ask", { body: { request: open.request } }), open);
    } catch (err) {
      setStep({ kind: "ended", why: "failed", message: problem(err, form) });
    }
  }

  async function cancel(open: PairOpenResult, why: Ended): Promise<void> {
    setStep({ kind: "ended", why });
    try {
      await api("/pair/cancel", { body: { request: open.request } });
    } catch {
      // It runs out by itself in two minutes anyway.
    }
  }

  // While waiting: ask the PC about once a second.
  const waitingFor = step.kind === "waiting" ? step.open : null;
  useEffect(() => {
    if (!waitingFor) return;
    let busy = false;
    let live = true;
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      api<PairStatusResult>("/pair/status", { body: { request: waitingFor.request } })
        .then((result) => {
          if (live && result.status !== "waiting" && result.status !== "ready") settle(result, waitingFor);
        })
        .catch(() => undefined)
        .finally(() => (busy = false));
    }, 1000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [waitingFor]);

  switch (step.kind) {
    case "enter":
      return <CodeEntry form={form} error={step.error} note={note ?? null} onSubmit={(code) => void open(code)} />;
    case "opening":
      return (
        <MessageScreen screen="pair-opening" brand title={`Pairing this ${form}`}>
          <div className="progress dk-indeterminate" aria-hidden="true">
            <i />
          </div>
        </MessageScreen>
      );
    case "confirm":
      return (
        <MessageScreen screen="pair-confirm" brand title={`Pair this ${form} with ShowSteward?`}>
          <p>
            It will become a set of buttons for the stream on <b>{step.open.pc}</b>.
          </p>
          <CheckCode code={step.open.check} hint />
          <button type="button" className="btn primary lg" disabled={step.busy} aria-busy={step.busy || undefined} onClick={() => void ask(step.open)}>
            Pair this {form}
          </button>
          <button type="button" className="btn ghost" onClick={() => void cancel(step.open, "declined")}>
            Not now
          </button>
          <div className="small dim">{WIFI_NOTE}</div>
        </MessageScreen>
      );
    case "waiting":
      return <Waiting form={form} open={step.open} expiresAt={step.expiresAt} onCancel={() => void cancel(step.open, "cancelled")} />;
    case "paired":
      return (
        <MessageScreen screen="pair-paired" icon={{ name: "check", tone: "good" }} title="Paired" className="tight">
          <p>
            This {form} is now &quot;{step.name}&quot; in ShowSteward.
          </p>
          <Checks
            items={[
              {
                icon: "home",
                text: (
                  <>
                    <b>Add this page to your home screen.</b> Open the browser menu and choose &quot;Add to Home screen&quot;. It then opens like an app.
                    {homeScreenPairsAgain(navigator.userAgent, navigator.maxTouchPoints) &&
                      " The first time you open it there, it has to be paired once more, with a new code from your PC."}
                  </>
                ),
              },
              {
                icon: "lock",
                text: (
                  <>
                    <b>Set auto-lock to &quot;Never&quot; while you stream.</b> A web page cannot keep the screen awake by itself. Look under Display in your{" "}
                    {form}&apos;s settings.
                  </>
                ),
              },
            ]}
          />
          <button type="button" className="btn primary lg" onClick={() => onOpenDeck(step.key, step.name)}>
            Open the deck
          </button>
        </MessageScreen>
      );
    case "ended":
      return <Ended form={form} why={step.why} message={step.message} onAgain={() => setStep({ kind: "enter", error: null })} />;
  }
}

function CheckCode({ code, hint }: { code: string; hint?: boolean }): ReactElement {
  return (
    <div className="dk-check">
      <div className="label" id="dk-check-label">
        Check code
      </div>
      <div className="code num" aria-labelledby="dk-check-label" data-check-code>
        {code}
      </div>
      {hint && <div className="small dim">Your PC shows the same code.</div>}
    </div>
  );
}

function Waiting({ form, open, expiresAt, onCancel }: { form: DeckForm; open: PairOpenResult; expiresAt: number; onCancel: () => void }): ReactElement {
  const now = useNow(500);
  const left = Math.max(0, expiresAt - now);
  return (
    <MessageScreen screen="pair-waiting" icon={{ name: "monitor", tone: "info" }} title="Waiting for you to approve on your PC">
      <p>
        ShowSteward on {open.pc} is asking whether to allow this {form}. Choose <b>Allow</b> there.
      </p>
      <CheckCode code={open.check} />
      <div
        className="progress dk-full"
        role="progressbar"
        aria-label="Time left to approve"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round((left / PAIRING_MS) * 100)}
      >
        <i style={{ "--v": `${Math.min(100, (left / PAIRING_MS) * 100)}%` } as CSSProperties} />
      </div>
      <div className="small dim">
        This request lasts another <span className="num">{formatCountdown(left)}</span>.
      </div>
      <button type="button" className="btn ghost" onClick={onCancel}>
        Cancel
      </button>
    </MessageScreen>
  );
}

const ENDED: Readonly<Record<Ended, { title: string; body: (form: DeckForm) => string; icon: "x" | "clock" | "info" | "alert" }>> = {
  refused: {
    title: "Not allowed",
    body: (form) => `Your PC said no, so this ${form} was not paired. If that was a mistake, make a new code on the PC and pair again.`,
    icon: "x",
  },
  expired: {
    title: "The request ran out of time",
    body: () => "It has to be allowed on the PC within two minutes. Make a new code in Studio → Connections → Decks, then pair again.",
    icon: "clock",
  },
  cancelled: { title: "Pairing cancelled", body: () => "Nothing was paired. You can start again whenever you like.", icon: "info" },
  declined: { title: "Not paired", body: () => "Nothing was changed. To pair later, scan the code in Studio → Connections → Decks again.", icon: "info" },
  failed: { title: "Pairing did not finish", body: () => "Nothing was paired.", icon: "alert" },
};

function Ended({ form, why, message, onAgain }: { form: DeckForm; why: Ended; message: string | undefined; onAgain: () => void }): ReactElement {
  const look = ENDED[why];
  return (
    <MessageScreen screen={`pair-${why}`} icon={{ name: look.icon, tone: why === "refused" || why === "failed" ? "warn" : "dim" }} title={look.title}>
      <p>{message ?? look.body(form)}</p>
      <button type="button" className="btn primary lg" onClick={onAgain}>
        Start again
      </button>
    </MessageScreen>
  );
}

function CodeEntry({
  form,
  error,
  note,
  onSubmit,
}: {
  form: DeckForm;
  error: string | null;
  note: string | null;
  onSubmit: (code: string) => void;
}): ReactElement {
  const [code, setCode] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const ready = code.length === 6;
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (ready) onSubmit(code);
  };
  return (
    <MessageScreen screen="pair-enter" brand title={`Pair this ${form} with ShowSteward`}>
      {note && <p>{note}</p>}
      <p>
        On your PC, open <b>Studio → Connections → Decks</b>. Type the six digits shown under the code.
      </p>
      <form className="dk-code-form" onSubmit={submit} noValidate>
        <label className="label" htmlFor="dk-code">
          Pairing code
        </label>
        <input
          ref={input}
          id="dk-code"
          className="input code-input num"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          value={code}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "dk-code-error" : undefined}
          onChange={(e) => setCode(codeDigits(e.target.value))}
        />
        {error && (
          <div className="dk-error" id="dk-code-error" role="alert">
            <Icon name="alert" size="sm" />
            <span>{error}</span>
          </div>
        )}
        <button type="submit" className="btn primary lg" disabled={!ready}>
          Continue
        </button>
      </form>
      <div className="small dim">{WIFI_NOTE}</div>
    </MessageScreen>
  );
}
