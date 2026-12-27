/**
 * UX-012 (decision 62): while two or more of shield mode, shared chat, a pinned message and a message on stream are on,
 * their bars fold into one strip of chips under the Chat panel's header, so the messages keep their room. Each chip
 * opens its bar's words and buttons in the shared pop-over (Turn off, Show other channels, Unpin, Hide). With one
 * on, its bar shows as it always has (chat-view.tsx). In a narrow panel the chips say less ("Shield", "Shared · 2"),
 * and narrower still they are their icons, named for screen readers and in their tips: always one row.
 */
import { useId, useLayoutEffect, useRef, type ReactElement, type ReactNode } from "react";
import { Icon, Popover, type IconName } from "@showsteward/ui";
import { useFitSteps } from "../dashboard/panel-frame.js";
import type { StripChip, StripKey } from "./chat-format.js";

const LOOK: Readonly<Record<StripKey, { icon: IconName; tone: string; label: string }>> = {
  shield: { icon: "shield", tone: "bad", label: "Shield mode" },
  shared: { icon: "users", tone: "info", label: "Shared chat" },
  pinned: { icon: "pin", tone: "", label: "Pinned message" },
  onstream: { icon: "tv", tone: "accent", label: "On stream" },
};

export function ChatStateStrip({
  chips,
  panel,
  fallback,
}: {
  chips: readonly StripChip[];
  /** What each chip's pop-over holds: the bar it stands for. */
  panel: (key: StripKey) => ReactNode;
  /** Where the keyboard goes when the chip it was on goes (its state was turned off from its pop-over, lesson 168). */
  fallback: () => HTMLElement | null;
}): ReactElement {
  const id = useId();
  const row = useRef<HTMLDivElement>(null);
  const step = useFitSteps(row, 2, chips.map((c) => c.full).join("|"));
  const hadFocus = useRef(false);
  const handOn = useRef(fallback);
  handOn.current = fallback;
  /** After a chip went, or the strip itself: the keyboard goes on if it was left nowhere. */
  const lost = (): void => {
    const at = document.activeElement;
    if (!hadFocus.current || (at !== null && at !== document.body)) return;
    hadFocus.current = false;
    handOn.current()?.focus({ preventScroll: true });
  };
  const keys = chips.map((c) => c.key).join(",");
  // When a chip comes or goes.
  useLayoutEffect(lost, [keys]);
  // Once, when the strip goes (down to one state, its bar shows).
  useLayoutEffect(() => () => queueMicrotask(lost), []);
  return (
    <div
      ref={row}
      className="chat-strip"
      role="group"
      aria-label="What is on in chat"
      data-short={step > 0 ? "true" : undefined}
      onFocus={() => void (hadFocus.current = true)}
      onBlur={(event) => {
        // Gone to somewhere else (not just to nowhere, as when the chip it was on is taken away).
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) hadFocus.current = false;
      }}
    >
      {chips.map((chip) => {
        const look = LOOK[chip.key];
        const words = step > 1 ? null : step > 0 ? chip.short : chip.full;
        return (
          <span key={chip.key} className="chat-strip-item" data-key={chip.key}>
            <Popover
              id={`${id}-${chip.key}`}
              triggerClass={["chip", look.tone, "chat-strip-chip"].filter(Boolean).join(" ")}
              triggerLabel={chip.full}
              label={look.label}
              className={`chat-strip-pop chat-strip-${chip.key}`}
              align="left"
              trigger={
                // The whole words in a tip wherever the chip says less.
                <span className="chat-strip-face" title={words === chip.full ? undefined : chip.full}>
                  <Icon name={look.icon} size="sm" />
                  {words !== null && <span className="chat-strip-words">{words}</span>}
                  <Icon name="down" size="sm" />
                </span>
              }
            >
              {() => panel(chip.key)}
            </Popover>
          </span>
        );
      })}
    </div>
  );
}
