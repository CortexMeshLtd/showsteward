/**
 * What the chat filters took out, in the Chat panel and in Activity (mock-up D-40, decision record 54).
 *
 * - In chat, one quiet line in the message's place: what went and why, "Show it" (the message, dimmed),
 *   and the quickest way to put it right. More than five within a minute are one line, counting up.
 * - One Twitch would not delete is amber, with "Try again". Without Twitch's permission the message
 *   stays as it is, and that is said once.
 * - In Activity, the same buttons after the Core's words. What the message said is asked for when
 *   "Show it" is pressed; the list itself never holds it.
 * - A press that changes the line keeps the keyboard there (useKeepFocus).
 */
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode, type RefObject } from "react";
import type { ChatCaught, ChatFilterAnswerParams } from "@showsteward/protocol";
import { Button, Icon, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import type { TimeStyle } from "../clock.js";
import {
  caughtButtons,
  caughtNote,
  caughtSince,
  caughtWords,
  foldButtons,
  foldWords,
  notDeletedWords,
  timeoutEnds,
  waitsForPermission,
  type CaughtEntry,
} from "./caught-format.js";
import { lineTime } from "./chat-format.js";
import { useAllowOnTwitch } from "./chat-tools.js";
import { LineWords } from "./chat-words.js";
import { whyNot } from "../shell/why-not.js";

type Answer = ChatFilterAnswerParams["answer"];

/** What a wave's button did for several at once (UX-109). */
const manyDone = (answer: Answer, n: number): string =>
  answer === "let-through" ? `${n} people can post one link` : answer === "undo-timeout" ? `${n} people can chat again` : `${n} messages deleted`;
/** Presses a button on one caught message, or on several (a fold's "Try again"). Resolves once Twitch has answered. */
export type AnswerCaught = (messageIds: readonly string[], answer: Answer) => Promise<void>;

/** Says how it went in a message. The line itself follows from the Core's state. */
export function useAnswerCaught(): AnswerCaught {
  const bridge = useBridge();
  const toaster = useToaster();
  const allow = useAllowOnTwitch();
  return useCallback(
    async (messageIds, answer) => {
      let done = "";
      let worked = 0;
      try {
        for (const messageId of messageIds) {
          const result = await bridge.request("chatFilters.answer", { messageId, answer });
          if (!result.ok) {
            const { feature } = result;
            toaster.show({
              kind: "problem",
              title: worked > 0 ? `${worked} done, the rest not` : "Not done",
              text: result.reason,
              ...(feature ? { action: { label: "Allow on Twitch", run: () => void allow(feature) } } : {}),
            });
            return;
          }
          done = result.done;
          worked++;
        }
        toaster.show({ kind: "done", title: worked > 1 ? manyDone(answer, worked) : done });
      } catch (err) {
        toaster.show({ kind: "problem", title: "Not done", text: whyNot(err, "ShowSteward's background service did not answer. Try again.") });
      }
    },
    [bridge, toaster, allow],
  );
}

/** True once `at` has passed (null: never), drawn again when it does. */
function useAfter(at: number | null): boolean {
  const [, again] = useState(0);
  const over = at !== null && Date.now() >= at;
  useEffect(() => {
    if (at === null || over) return;
    const timer = setTimeout(() => again((n) => n + 1), Math.max(0, at - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [at, over]);
  return over;
}

/** The line the keyboard is in, by key: kept when the button pressed goes, or the line is folded into another. */
export type KeptFocus = RefObject<string | null>;

function useKeepFocus(keys: readonly string[], kept: KeptFocus) {
  const line = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (kept.current === null || !keys.includes(kept.current) || !line.current) return;
    const at = document.activeElement;
    if (at === null || at === document.body) (line.current.querySelector<HTMLElement>("button") ?? line.current).focus({ preventScroll: true });
  });
  return {
    line,
    // React says nothing when a button with the keyboard in it is taken away, only when the person leaves it.
    onFocus: () => void (kept.current = keys[0] ?? null),
    onBlur: () => void (kept.current = null),
  };
}

function Link({
  label,
  spoken,
  onPress,
  ...rest
}: {
  label: string;
  spoken?: string;
  onPress: () => void;
  busy?: boolean;
  expanded?: boolean;
  off?: boolean;
}): ReactElement {
  return (
    <button
      type="button"
      className="chat-link"
      aria-label={spoken}
      aria-expanded={rest.expanded}
      // Not `disabled`, which would drop the keyboard.
      aria-disabled={rest.busy || rest.off || undefined}
      onClick={() => {
        if (!rest.busy && !rest.off) onPress();
      }}
    >
      {label}
    </button>
  );
}

const between = (parts: ReactNode[]): ReactNode =>
  parts.filter(Boolean).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && " "}
      <span className="chat-caught-act">
        {i > 0 && (
          <span className="dim" aria-hidden="true">
            {"· "}
          </span>
        )}
        {part}
      </span>
    </Fragment>
  ));

/** "Show it · Let them post it · Always allow imgur.com". */
function CaughtActions({
  caught,
  shown,
  onShow,
  siteAllowed,
  onAnswer,
  off = false,
  extra,
}: {
  caught: ChatCaught;
  /** Null: there is nothing to show (it is on the screen already, or no longer kept). */
  shown: boolean | null;
  onShow: () => void;
  siteAllowed: boolean;
  onAnswer: AnswerCaught;
  off?: boolean;
  extra?: ReactNode;
}): ReactElement {
  const [busy, setBusy] = useState<Answer | null>(null);
  const ends = timeoutEnds(caught);
  const over = useAfter(ends);
  const buttons = caughtButtons(caught, { timedOut: ends !== null && !over, siteAllowed });
  return (
    <span className="chat-caught-acts">
      {between([
        shown !== null && (
          <Link
            label={shown ? "Hide it" : "Show it"}
            spoken={`${shown ? "Hide it" : "Show it"}: the message from ${caught.name}`}
            expanded={shown}
            off={off && !shown}
            onPress={onShow}
          />
        ),
        ...buttons.map((b) => (
          <Link
            key={b.answer}
            label={b.label}
            busy={busy !== null}
            off={off}
            onPress={() => {
              setBusy(b.answer);
              void onAnswer([caught.messageId], b.answer).finally(() => setBusy(null));
            }}
          />
        )),
        extra,
      ])}
    </span>
  );
}

function Time({ at }: { at: number }): ReactElement {
  return (
    <time className="chat-time num" dateTime={new Date(at).toISOString()}>
      {lineTime(at)}
    </time>
  );
}

/** The message itself, dimmed, with what was done: "deleted: a link". */
function Dimmed({ entry, background }: { entry: CaughtEntry; background: string }): ReactElement {
  return (
    <>
      <span className="chat-dimmed">
        <LineWords entry={entry} background={background} />
      </span>
      <span className={entry.caught.status === "failed" ? "chat-note bad" : "chat-note"}>{caughtNote(entry.caught)}</span>
    </>
  );
}

const since = (caught: ChatCaught): string => {
  const words = caughtSince(caught);
  return words ? ` ${words}.` : "";
};

interface LineProps {
  background: string;
  /** Deleting waits for Twitch's permission. */
  needs: boolean;
  /** The first line that waits for it says so, for all of them. */
  saysNeeds: boolean;
  kept: KeptFocus;
  onAnswer: AnswerCaught;
  onAllow: () => void;
  /** S-02's Clock and Language: every line is drawn again when either changes. */
  clock: TimeStyle;
}

function NeedsPermission({ at, onAllow }: { at: number; onAllow: () => void }): ReactElement {
  return (
    <div className="chat-line sys chat-caught-needs">
      <Time at={at} />
      <div className="chat-body">
        The filters can't delete anything until Twitch allows it. <Link label="Allow on Twitch" onPress={onAllow} />
      </div>
    </div>
  );
}

/** One caught message, in its place in chat. */
export const CaughtLine = memo(function CaughtLine({
  entry,
  allowed,
  lineRef,
  background,
  needs,
  saysNeeds,
  kept,
  onAnswer,
  onAllow,
}: LineProps & {
  entry: CaughtEntry;
  /** Links to its site are allowed already. */
  allowed: boolean;
  lineRef: (el: HTMLDivElement | null) => void;
}): ReactElement {
  const { caught } = entry;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const { line, ...focus } = useKeepFocus([entry.key], kept);
  const known = entry.text !== "";
  const shown = open && known;
  const ref = (el: HTMLDivElement | null): void => {
    line.current = el;
    lineRef(el);
  };

  if (waitsForPermission(caught, needs))
    return (
      <>
        {saysNeeds && <NeedsPermission at={entry.at} onAllow={onAllow} />}
        {/* Everybody in chat can read it, so it is not dimmed. */}
        <div ref={ref} className="chat-line" data-key={entry.key}>
          <Time at={entry.at} />
          <div className="chat-body">
            <LineWords entry={entry} background={background} />
            <span className="chat-note">{caughtNote(caught)}</span>
          </div>
        </div>
      </>
    );
  if (caught.status === "failed")
    return (
      <div ref={ref} className="chat-line amod" data-key={entry.key} {...focus}>
        <Time at={entry.at} />
        <div className="chat-body grow">
          <div className="chat-why">
            <Icon name="alert" size="sm" /> {notDeletedWords(caught)}
          </div>
          {known && (
            <div>
              <LineWords entry={entry} background={background} />
            </div>
          )}
          <div className="chat-acts">
            <Button
              size="sm"
              label="Try again"
              busy={busy}
              onClick={() => {
                setBusy(true);
                void onAnswer([caught.messageId], "delete-again").finally(() => setBusy(false));
              }}
            />
            {/* With the permission given since, why it failed is no longer so. */}
            {caught.reason && caught.feature === null && <span className="small dim">{caught.reason}</span>}
          </div>
        </div>
      </div>
    );
  const words = caughtWords(caught);
  return (
    <div ref={ref} className={shown ? "chat-line" : "chat-line sys"} data-key={entry.key} {...focus}>
      <Time at={entry.at} />
      <div className="chat-body">
        {shown ? <Dimmed entry={entry} background={background} /> : <span>{`${words.before}${caught.name}${words.after}${since(caught)}`}</span>}{" "}
        <CaughtActions caught={caught} shown={known ? shown : null} onShow={() => setOpen(!shown)} siteAllowed={allowed} onAnswer={onAnswer} />
      </div>
    </div>
  );
});

/** One message of an opened wave: only the message (UX-109); the wave's buttons are on its summary line, once. */
function FoldItem({ entry, background }: { entry: CaughtEntry; background: string }): ReactElement {
  return (
    <div className="chat-fold-item">
      <Dimmed entry={entry} background={background} />
    </div>
  );
}

/** The next time one of the wave's time-outs ends by itself, so its Undo goes then; null when none is running. */
const nextEnd = (fold: readonly CaughtEntry[], now: number): number | null =>
  fold.reduce<number | null>((soonest, e) => {
    const ends = timeoutEnds(e.caught);
    return ends !== null && ends > now && (soonest === null || ends < soonest) ? ends : soonest;
  }, null);

/** Many within a minute: one line in the first one's place, and each of them after "Show it". */
export function CaughtFold({
  fold,
  cut,
  sites,
  background,
  needs,
  saysNeeds,
  kept,
  onAnswer,
  onAllow,
  onShield,
}: LineProps & {
  fold: readonly CaughtEntry[];
  /** There may have been more than the panel holds. */
  cut: boolean;
  sites: readonly string[];
  /** Turns shield mode on; null while it is on already, or can't be. */
  onShield: (() => void) | null;
}): ReactElement {
  const first = fold[0]!;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const over = useAfter(first.at + 60_000);
  const { line, ...focus } = useKeepFocus(
    fold.map((e) => e.key),
    kept,
  );
  const failed = fold.filter((e) => e.caught.status === "failed" && !waitsForPermission(e.caught, needs)).map((e) => e.caught.messageId);
  // Drawn again when a time-out ends, so its Undo goes.
  useAfter(nextEnd(fold, Date.now()));
  const [answering, setAnswering] = useState(false);
  const waves = open
    ? foldButtons(
        fold.filter((e) => !waitsForPermission(e.caught, needs)),
        {
          timedOut: (caught) => {
            const ends = timeoutEnds(caught);
            return ends !== null && Date.now() < ends;
          },
          sites,
        },
      )
    : [];
  return (
    <>
      {saysNeeds && <NeedsPermission at={first.at} onAllow={onAllow} />}
      <div ref={line} className={failed.length > 0 ? "chat-line amod chat-fold" : "chat-line sys chat-fold"} data-key={`fold:${first.key}`} {...focus}>
        <Time at={first.at} />
        <div className="chat-body">
          <span>{foldWords(fold, { live: !over, cut })}</span>{" "}
          <span className="chat-caught-acts">
            {between([
              <Link key="show" label={open ? "Hide it" : "Show it"} expanded={open} onPress={() => setOpen(!open)} />,
              ...waves.map((b) => (
                <Link
                  key={b.answer + b.label}
                  label={b.label}
                  busy={answering}
                  onPress={() => {
                    setAnswering(true);
                    void onAnswer(b.messageIds, b.answer).finally(() => setAnswering(false));
                  }}
                />
              )),
              failed.length > 0 && (
                <Link
                  key="again"
                  label="Try again"
                  busy={busy}
                  onPress={() => {
                    setBusy(true);
                    void onAnswer(failed, "delete-again").finally(() => setBusy(false));
                  }}
                />
              ),
              onShield && <Link key="shield" label="Turn on shield mode" onPress={onShield} />,
            ])}
          </span>
          {open && (
            <div className="chat-fold-list">
              {fold.map((entry) => (
                <FoldItem key={entry.key} entry={entry} background={background} />
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/** The same buttons on Activity's line (its words are the Core's). */
export function CaughtInActivity({ caught, allowed, offline }: { caught: ChatCaught; allowed: boolean; offline: boolean }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const onAnswer = useAnswerCaught();
  /** What it said; "" when ShowSteward no longer has it. Null until it is asked for. */
  const [said, setSaid] = useState<string | null>(null);
  const asking = useRef(false);
  const kept = useRef<string | null>(null);
  const { line, ...focus } = useKeepFocus([caught.messageId], kept);
  const show = async (): Promise<void> => {
    if (said !== null) return setSaid(null);
    if (asking.current) return;
    asking.current = true;
    try {
      setSaid((await bridge.request("chatFilters.said", { messageId: caught.messageId })).text ?? "");
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not shown", text: whyNot(err, "ShowSteward's background service did not answer. Try again.") });
    } finally {
      asking.current = false;
    }
  };
  const after = caughtSince(caught);
  return (
    <div ref={line} className="ev-caught" {...focus}>
      {after && <span className="muted small">{`${after} · `}</span>}
      <CaughtActions caught={caught} shown={said !== null} onShow={() => void show()} siteAllowed={allowed} onAnswer={onAnswer} off={offline} />
      {said !== null && <div className={said === "" ? "small muted" : "ev-caught-said"}>{said === "" ? "ShowSteward no longer has what it said." : said}</div>}
    </div>
  );
}
