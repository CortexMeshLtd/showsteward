/**
 * The chat panel's moderation pieces (mock-up dashboard.html): the message menu (D-06), the chat
 * modes menu (D-07), the slash-command list (D-08), the user card (D-09) and the Ban, Warn, Make
 * moderator and Clear chat dialogs (the chatters list, D-10, is chatters-list.tsx). Every action goes to the Core's
 * chat.moderate, which uses Twitch's moderation API with the streamer's own account; the result
 * shows as a toast, with "Allow on Twitch" when Twitch's permission is missing.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import type {
  ChatModerateParams,
  ChatModes,
  ChatPanelEntry,
  ChatSettingsState,
  ChatUserResult,
  ChatUserTarget,
  TwitchFeature,
  ViewerRole,
} from "@showsteward/protocol";
import { MAX_MODERATION_TEXT } from "@showsteward/protocol";
import { Banner, Button, Dialog, Drawer, Icon, Popover as SharedPopover, useFloating, useToaster, type IconName, type MenuItem } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { usePopoverClose, type PopoverClose } from "../shell/popover-focus.js";
import { RegularSection } from "../regulars/person-card.js";
import { PointsTile } from "../points/points-tile.js";
import { isActivationLink } from "../status/twitch-format.js";
import { SLASH_COMMANDS, type SlashCommand } from "./chat-commands.js";
import { caughtNote } from "./caught-format.js";
import { lineParts, lineTime } from "./chat-format.js";
import { initial, modeDetail, modesButton, slowWaitOptions, unknownNote, userTiles } from "./chat-people.js";
import { whyNot } from "../shell/why-not.js";

/** A viewer the tools act on. */
export interface Person {
  id: string;
  login: string;
  name: string;
}

/** By id when known; a name typed in a command is looked up by the Core. */
export const targetOf = (p: Person): ChatUserTarget => (p.id ? { id: p.id, name: p.name } : { login: p.login });

// ---------- running an action ----------

export type Moderate = (params: ChatModerateParams) => Promise<boolean>;

/** Runs one moderation action and says how it went in a toast. Resolves true when Twitch did it. */
export function useModerate(): Moderate {
  const bridge = useBridge();
  const toaster = useToaster();
  const allow = useAllowOnTwitch();
  return useMemo(() => {
    /** Undo runs the same way, with its own toast. */
    const run: Moderate = async (params) => {
      try {
        const result = await bridge.request("chat.moderate", params);
        if (result.ok) {
          // X-07: a timeout happens straight away, with Undo in its toast. A deleted message can't be brought back on Twitch, so it has none.
          const undo = params.action === "timeout" ? { label: "Undo", run: () => void run({ action: "untimeout", user: params.user }) } : null;
          toaster.show({
            kind: "done",
            title: result.done,
            ...(result.pretend ? { text: "Acted out in ShowSteward only: nothing was sent to Twitch." } : {}),
            ...(undo ? { action: undo } : {}),
          });
          return true;
        }
        const feature = result.feature;
        toaster.show({
          kind: "problem",
          title: "Not done",
          text: result.reason,
          ...(feature ? { action: { label: "Allow on Twitch", run: () => void allow(feature) } } : {}),
        });
      } catch (err) {
        toaster.show({ kind: "problem", title: "Not done", text: whyNot(err, "ShowSteward's background service did not answer. Try again.") });
      }
      return false;
    };
    return run;
  }, [bridge, toaster, allow]);
}

/** Asks Twitch for one more permission, as the rule editor's "Allow on Twitch" does (X-03). */
export function useAllowOnTwitch(): (feature: TwitchFeature) => Promise<boolean> {
  const bridge = useBridge();
  const toaster = useToaster();
  // The same function each time: every chat line is given what uses it, and is drawn again when it changes.
  return useCallback(
    async (feature) => {
      try {
        const signIn = await bridge.request("twitch.signIn", { slot: "broadcaster", features: [feature] });
        if (isActivationLink(signIn.verificationUri)) window.open(signIn.verificationUri, "_blank", "noopener");
        toaster.show({
          kind: "done",
          title: "Twitch's page is open in your browser",
          text: `Enter the code ${signIn.userCode} there if Twitch asks for it.`,
        });
        return true;
      } catch {
        toaster.show({ kind: "problem", title: "Twitch sign-in did not start", text: "Try again, or connect Twitch again on the Twitch page in the Studio." });
        return false;
      }
    },
    [bridge, toaster],
  );
}

// ---------- a menu that pops over the chat ----------

/** Arrow keys, Home and End move between the menu's buttons; Escape and Tab close it. */
function menuKeys(event: KeyboardEvent<HTMLElement>, close: (why: PopoverClose) => void): void {
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)")];
  const at = items.indexOf(document.activeElement as HTMLElement);
  if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "ArrowRight" || event.key === "ArrowLeft") {
    // Left and right only move along the timeout row; up and down go through everything.
    const row = (document.activeElement as HTMLElement | null)?.closest(".chat-menu-row");
    if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && !row) return;
    event.preventDefault();
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
    items[(at + step + items.length) % items.length]?.focus();
  } else if (event.key === "Home" || event.key === "End") {
    event.preventDefault();
    items[event.key === "Home" ? 0 : items.length - 1]?.focus();
  } else if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    close("escape");
  } else if (event.key === "Tab") {
    close("away");
  }
}

/** A menu entry's press: the menu closes, then `run`. "moved" when what it opens takes focus itself. */
type Pick = (run: () => void, why?: PopoverClose) => () => void;

/**
 * A chat line's menu is the shared pop-over's placing (packages/ui useFloating, UX-004) with its own
 * insides (the timeout row), opened from where the line was clicked rather than from a button. In the
 * window's top layer, so the chat log never cuts one off; under its line, above it when there is no room
 * below, and scrolling inside itself in a short window (LIV-01, LIV-02).
 */
function LineMenu({
  label,
  heading,
  className,
  place,
  opener,
  onClose,
  children,
}: {
  label: string;
  /** The person's name as they write it (UX-107): one line, cut short with the whole of it in a tip. */
  heading?: string;
  className: string;
  /**
   * A line's menu: where it was clicked, in pixels from the chat area's top left (its left edge goes
   * there, under the line). null: under the button that opened it, right edges level.
   */
  place: { top: number; left: number } | null;
  /** The line or button it was opened from (popover-focus.ts). */
  opener: () => HTMLElement | null | undefined;
  onClose: () => void;
  children: (pick: Pick) => ReactNode;
}): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ getBoundingClientRect(): DOMRect } | null>(null);
  const anchoredAt = useRef<typeof place>(null);
  const close = usePopoverClose({ open: true, inside: box, opener, onClose });
  const pick: Pick =
    (run, why = "done") =>
    () => {
      close(why);
      run();
    };
  // What it is placed against: the button, or the line where it was clicked.
  useLayoutEffect(() => {
    const from = opener() ?? null;
    if (!place) anchor.current = from;
    else if (anchoredAt.current !== place && box.current?.parentElement) {
      anchoredAt.current = place;
      anchor.current = clickedPoint(box.current.parentElement, from, place);
    }
  });
  useFloating(true, anchor, box, place ? "left" : "right");
  useLayoutEffect(() => {
    box.current?.querySelector<HTMLElement>("button:not(:disabled), input:not(:disabled)")?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={box} popover="manual" className={`menu pop ${className}`} role="menu" aria-label={label} onKeyDown={(event) => menuKeys(event, close)}>
      {heading && (
        <h4 aria-hidden="true" className="chat-menu-name" title={heading}>
          {heading}
        </h4>
      )}
      {children(pick)}
    </div>
  );
}

/**
 * The box a line's menu is placed against: the line as it was when clicked (as tall as the line, so
 * the menu can open above it; as wide as a point where it was clicked). It stays put in the chat area
 * while new lines scroll the log, as the menu always has, so nothing moves under the pointer.
 */
function clickedPoint(host: HTMLElement, line: HTMLElement | null, place: { top: number; left: number }): { getBoundingClientRect(): DOMRect } {
  const tall = line?.getBoundingClientRect().height ?? 0;
  const box = (): DOMRect => {
    const area = host.getBoundingClientRect();
    // place.top is 2 px under the line.
    const bottom = area.top + place.top - 2;
    return new DOMRect(area.left + place.left, bottom - tall, 0, tall);
  };
  return { getBoundingClientRect: box };
}

function Item({ icon, label, danger, hint, onSelect }: { icon: IconName; label: string; danger?: boolean; hint?: string; onSelect: () => void }): ReactElement {
  return (
    <button type="button" role="menuitem" tabIndex={-1} className={danger ? "danger" : undefined} onClick={onSelect} aria-keyshortcuts={hint}>
      <Icon name={icon} />
      {label}
      {hint && (
        <span className="hint" aria-hidden="true">
          {hint}
        </span>
      )}
    </button>
  );
}

/** How long a timeout can be, from a menu. */
const TIMEOUTS = [
  ["1m", 60, "1 minute"],
  ["10m", 600, "10 minutes"],
  ["1h", 3600, "1 hour"],
] as const;

/** The moderation part of a line's menu: delete, timeout, warn and ban. */
function ModerationItems({
  person,
  messageId,
  warn,
  pick,
  moderate,
  onDialog,
}: {
  person: Person;
  messageId: string | null;
  warn: boolean;
  pick: Pick;
  moderate: Moderate;
  onDialog: (kind: DialogKind) => void;
}): ReactElement {
  return (
    <>
      {messageId && <Item icon="trash" label="Delete message" onSelect={pick(() => void moderate({ action: "delete", messageId }))} />}
      <div className="row chat-menu-row" role="group" aria-label="Timeout">
        <Icon name="clock" />
        <span className="grow" aria-hidden="true">
          Timeout
        </span>
        {TIMEOUTS.map(([label, seconds, words]) => (
          <button
            key={label}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="btn sm"
            aria-label={`Timeout for ${words}`}
            onClick={pick(() => void moderate({ action: "timeout", user: targetOf(person), seconds }))}
          >
            {label}
          </button>
        ))}
      </div>
      {warn && <Item icon="alert" label="Warn…" onSelect={pick(() => onDialog({ kind: "warn", person }), "moved")} />}
      <Item icon="ban" label="Ban…" danger onSelect={pick(() => onDialog({ kind: "ban", person }), "moved")} />
    </>
  );
}

// ---------- D-06 message menu ----------

export interface MessageMenuProps {
  entry: ChatPanelEntry;
  place: { top: number; left: number };
  /** Showing only this person's messages now. */
  filtering: boolean;
  /** The line it was opened from. */
  opener: () => HTMLElement | null | undefined;
  onClose: () => void;
  onReply: (() => void) | null;
  /** Null on a pretend line: there is nobody on Twitch to look up. */
  onProfile: (() => void) | null;
  onFilter: () => void;
  onDialog: (kind: DialogKind) => void;
  moderate: Moderate;
  /** A test or rehearsal line (D-21, D-47): every action is acted out in ShowSteward only, and the menu says so. */
  pretend?: boolean;
  /** D-30: Pin message, or Unpin message on the pinned one; null where a line cannot be pinned. */
  pin: { pinned: boolean; run: () => void } | null;
  /** D-30: Show on stream, or Hide from stream on the one showing; null where it cannot be shown. */
  stream: { showing: boolean; run: () => void } | null;
}

/** D-06 on a test or rehearsal line (gap fixes 2026-12-22): every action is acted out in ShowSteward only. */
function pretendWords(entry: ChatPanelEntry): string {
  return `${entry.rehearsal ? "A pretend viewer" : "A test line"}: what you pick here happens in ShowSteward only. Nothing is sent to Twitch.`;
}

export function MessageMenu({
  entry,
  place,
  filtering,
  opener,
  onClose,
  onReply,
  onProfile,
  onFilter,
  onDialog,
  moderate,
  pin,
  stream,
  pretend = false,
}: MessageMenuProps): ReactElement {
  const user = entry.user!;
  const person: Person = { id: user.id, login: user.login, name: user.displayName || user.login };
  const own = user.roles.includes("broadcaster");
  const messageId = entry.messageIds[0];
  return (
    <LineMenu
      label={pretend ? `${person.name}: message menu. ${pretendWords(entry)}` : `${person.name}: message menu`}
      heading={person.name}
      className="chat-msg-menu"
      place={place}
      opener={opener}
      onClose={onClose}
    >
      {(pick) => (
        <>
          {pretend && (
            // Said in the menu's name for screen readers; a role="menu" holds only its items.
            <p className="desc chat-test-why" aria-hidden="true">
              {pretendWords(entry)}
            </p>
          )}
          {onReply && <Item icon="reply" label="Reply" onSelect={pick(onReply, "moved")} />}
          {onProfile && <Item icon="user" label="View profile" onSelect={pick(onProfile, "moved")} />}
          <Item icon="filter" label={filtering ? "Show everyone's messages" : "Show only their messages"} onSelect={pick(onFilter)} />
          {(pin || stream) && (
            <>
              <hr role="separator" />
              {pin && <Item icon="pin" label={pin.pinned ? "Unpin message" : "Pin message"} onSelect={pick(pin.run)} />}
              {stream && (
                <Item icon={stream.showing ? "eyeoff" : "tv"} label={stream.showing ? "Hide from stream" : "Show on stream"} onSelect={pick(stream.run)} />
              )}
            </>
          )}
          {!own && (
            <>
              <hr role="separator" />
              <ModerationItems
                person={person}
                messageId={!entry.deleted && messageId ? messageId : null}
                warn
                pick={pick}
                moderate={moderate}
                onDialog={onDialog}
              />
              <hr role="separator" />
              <Item icon="megaphone" label="Shoutout" onSelect={pick(() => void moderate({ action: "shoutout", user: targetOf(person) }))} />
              {user.roles.includes("vip") ? (
                <Item icon="star" label="Remove VIP" onSelect={pick(() => void moderate({ action: "vip", user: targetOf(person), on: false }))} />
              ) : (
                <Item icon="star" label="Make VIP" onSelect={pick(() => void moderate({ action: "vip", user: targetOf(person), on: true }))} />
              )}
              {user.roles.includes("moderator") ? (
                <Item icon="shield" label="Remove moderator…" onSelect={pick(() => onDialog({ kind: "unmod", person }), "moved")} />
              ) : (
                <Item icon="shield" label="Make moderator…" onSelect={pick(() => onDialog({ kind: "mod", person }), "moved")} />
              )}
            </>
          )}
        </>
      )}
    </LineMenu>
  );
}

// ---------- D-66 a person's menu ----------

/**
 * What a chat line's menu offers about the person, for a list of people (the Chatters icon's panel). VIP and moderator
 * only when `roles` are known: Twitch refuses to give somebody what they have.
 */
export function personMenu({
  person,
  roles,
  onProfile,
  onNote,
  onDialog,
  moderate,
}: {
  person: Person;
  roles: readonly ViewerRole[] | null;
  onProfile: () => void;
  onNote: () => void;
  onDialog: (kind: DialogKind) => void;
  moderate: Moderate;
}): MenuItem[] {
  const user = targetOf(person);
  const vip = roles?.includes("vip") ?? false;
  const moderator = roles?.includes("moderator") ?? false;
  return [
    { label: "View profile", icon: "user", onSelect: onProfile },
    { label: "Write a note", icon: "edit", onSelect: onNote },
    { label: "Shoutout", icon: "megaphone", onSelect: () => void moderate({ action: "shoutout", user }) },
    {
      label: "Timeout",
      icon: "clock",
      divider: true,
      submenu: () =>
        TIMEOUTS.map(([, seconds, words]) => ({ label: words, icon: "clock", onSelect: () => void moderate({ action: "timeout", user, seconds }) })),
    },
    { label: "Warn…", icon: "alert", onSelect: () => onDialog({ kind: "warn", person }) },
    { label: "Ban…", icon: "ban", danger: true, onSelect: () => onDialog({ kind: "ban", person }) },
    ...(roles === null
      ? []
      : ([
          { label: vip ? "Remove VIP" : "Make VIP", icon: "star", divider: true, onSelect: () => void moderate({ action: "vip", user, on: !vip }) },
          {
            label: moderator ? "Remove moderator…" : "Make moderator…",
            icon: "shield",
            onSelect: () => onDialog({ kind: moderator ? "unmod" : "mod", person }),
          },
        ] satisfies MenuItem[])),
  ];
}

// ---------- D-35 a line from another channel ----------

export interface SharedMenuProps {
  entry: ChatPanelEntry;
  place: { top: number; left: number };
  filtering: boolean;
  opener: () => HTMLElement | null | undefined;
  onClose: () => void;
  onProfile: () => void;
  onFilter: () => void;
  /** D-30: Show on stream, or Hide from stream on the one showing; null where it cannot be shown. */
  stream: { showing: boolean; run: () => void } | null;
}

/**
 * Enter on a line from another channel in shared chat (D-35): their profile, only their
 * messages, and Show on stream. They are the other streamer's viewer, so there is no reply,
 * timeout, ban or pin.
 */
export function SharedMenu({ entry, place, filtering, opener, onClose, onProfile, onFilter, stream }: SharedMenuProps): ReactElement {
  const user = entry.user!;
  const name = user.displayName || user.login;
  const channel = entry.source?.name ?? "another channel";
  return (
    <LineMenu
      label={`${name}: message menu`}
      heading={`${name} · from ${channel}'s chat`}
      className="chat-msg-menu chat-shared-menu"
      place={place}
      opener={opener}
      onClose={onClose}
    >
      {(pick) => (
        <>
          <Item icon="user" label="View profile" onSelect={pick(onProfile, "moved")} />
          <Item icon="filter" label={filtering ? "Show everyone's messages" : "Show only their messages"} onSelect={pick(onFilter)} />
          {stream && (
            <>
              <hr role="separator" />
              <Item icon={stream.showing ? "eyeoff" : "tv"} label={stream.showing ? "Hide from stream" : "Show on stream"} onSelect={pick(stream.run)} />
            </>
          )}
          <p className="desc chat-shared-why">They are {channel}'s viewer, so ShowSteward doesn't offer replies, timeouts, bans or pins for them.</p>
        </>
      )}
    </LineMenu>
  );
}

// ---------- D-29 a held line's menu ----------

export interface HeldMenuProps {
  entry: ChatPanelEntry;
  place: { top: number; left: number };
  filtering: boolean;
  opener: () => HTMLElement | null | undefined;
  onClose: () => void;
  /** Allow or Deny; the line shows how it went. */
  onAnswer: (action: "allow" | "deny") => void;
  onProfile: () => void;
  onFilter: () => void;
  onDialog: (kind: DialogKind) => void;
  moderate: Moderate;
}

/** Enter on a held line (D-29): Allow and Deny first, then the viewer's tools. A and D answer straight from the line too. */
export function HeldMenu({ entry, place, filtering, opener, onClose, onAnswer, onProfile, onFilter, onDialog, moderate }: HeldMenuProps): ReactElement {
  const user = entry.user!;
  const person: Person = { id: user.id, login: user.login, name: user.displayName || user.login };
  return (
    <LineMenu
      label={`${person.name}: held message menu`}
      heading={`${person.name} · held`}
      className="chat-msg-menu"
      place={place}
      opener={opener}
      onClose={onClose}
    >
      {(pick) => (
        <>
          <Item icon="check" label="Allow" hint="A" onSelect={pick(() => onAnswer("allow"))} />
          <Item icon="x" label="Deny" hint="D" onSelect={pick(() => onAnswer("deny"))} />
          <hr role="separator" />
          <Item icon="user" label="View profile" onSelect={pick(onProfile, "moved")} />
          <Item icon="filter" label={filtering ? "Show everyone's messages" : "Show only their messages"} onSelect={pick(onFilter)} />
          <hr role="separator" />
          <ModerationItems person={person} messageId={null} warn={false} pick={pick} moderate={moderate} onDialog={onDialog} />
        </>
      )}
    </LineMenu>
  );
}

// ---------- D-07 chat modes ----------

/** Slow mode's wait when it is turned on here before one has been picked: Twitch's own default. */
export const SLOW_WHEN_ON = 30;

/**
 * The wait slow mode is turned on with, from D-07 or the More menu (gap fixes 2026-12-22): the last one picked in
 * D-07's list, or the last one Twitch reported in use, for as long as ShowSteward runs.
 */
let slowWait = SLOW_WHEN_ON;
export const rememberSlowWait = (seconds: number): void => {
  slowWait = seconds;
};

/** One chat mode as the switches and the More menu show it: its name, the line under it, whether it is on, and what pressing it sets. */
export interface ModeToggle {
  key: keyof ChatModes;
  title: string;
  detail: string | null;
  on: boolean;
  next: ChatModes[keyof ChatModes];
}

/** D-07's five modes, in the drawing's order. */
export function modeToggles(modes: ChatModes | null): ModeToggle[] {
  return [
    {
      key: "slowSeconds",
      title: "Slow mode",
      detail: modeDetail("slow", modes, slowWait),
      on: modes?.slowSeconds != null,
      next: modes?.slowSeconds != null ? null : slowWait,
    },
    {
      key: "followersMinutes",
      title: "Followers only",
      detail: modeDetail("followers", modes, SLOW_WHEN_ON),
      on: modes?.followersMinutes != null,
      next: modes?.followersMinutes != null ? null : 0,
    },
    { key: "subscribersOnly", title: "Subscribers only", detail: null, on: modes?.subscribersOnly === true, next: !modes?.subscribersOnly },
    { key: "emotesOnly", title: "Emotes only", detail: null, on: modes?.emotesOnly === true, next: !modes?.emotesOnly },
    { key: "uniqueChat", title: "Unique chat", detail: modeDetail("unique", modes, SLOW_WHEN_ON), on: modes?.uniqueChat === true, next: !modes?.uniqueChat },
  ];
}

/** Turns one mode on or off through the Core. */
export const setMode = (moderate: Moderate, toggle: ModeToggle): Promise<boolean> => moderate({ action: "modes", modes: { [toggle.key]: toggle.next } });

/** The switches inside the Chat modes pop-over. Asks Twitch which modes are on when it opens without knowing. */
function ModesPanel({ settings, moderate, onClear }: { settings: ChatSettingsState | null; moderate: Moderate; onClear: () => void }): ReactElement {
  const bridge = useBridge();
  const modes = settings?.modes ?? null;
  const [busy, setBusy] = useState<keyof ChatModes | null>(null);
  const [wait, setWait] = useState(() => modes?.slowSeconds ?? slowWait);
  const id = useId();
  useEffect(() => {
    if (!modes) void bridge.request("chat.getSettings", {}).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as it opens
  }, []);
  // The wait Twitch reports in use is the one turning slow mode on again uses.
  const twitchWait = modes?.slowSeconds ?? null;
  useEffect(() => {
    if (twitchWait !== null) rememberSlowWait(twitchWait);
  }, [twitchWait]);
  const shownWait = twitchWait ?? wait;
  /** One change at a time; the control keeps focus meanwhile. */
  const change = (key: keyof ChatModes, run: () => Promise<boolean>): void => {
    if (busy !== null) return;
    setBusy(key);
    void run().finally(() => setBusy(null));
  };
  return (
    <>
      <h4 aria-hidden="true">Chat modes</h4>
      {!modes && <p className="small muted chat-modes-why">{settings?.reason ?? "Asking Twitch which chat modes are on…"}</p>}
      {modeToggles(modes).map((t) => (
        <div key={t.key} className="setting chat-mode">
          <div className="grow">
            <b id={`${id}-${t.key}`}>{t.title}</b>
            {t.key === "slowSeconds" ? (
              <select
                className="select chat-slow-wait"
                aria-label="Slow mode wait between messages"
                value={shownWait}
                disabled={!modes}
                aria-busy={busy === "slowSeconds" || undefined}
                onChange={(event) => {
                  const seconds = Number(event.currentTarget.value);
                  setWait(seconds);
                  rememberSlowWait(seconds);
                  // While slow mode is on the new wait goes to Twitch now; while off, it is the one turning it on uses.
                  if (twitchWait !== null) change("slowSeconds", () => moderate({ action: "modes", modes: { slowSeconds: seconds } }));
                }}
              >
                {slowWaitOptions(twitchWait).map((o) => (
                  <option key={o.seconds} value={o.seconds}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              t.detail && <span>{t.detail}</span>
            )}
          </div>
          <input
            type="checkbox"
            role="switch"
            className="switch"
            aria-labelledby={`${id}-${t.key}`}
            checked={t.on}
            disabled={!modes}
            aria-busy={busy === t.key || undefined}
            onChange={() => change(t.key, () => setMode(moderate, t.key === "slowSeconds" && !t.on ? { ...t, next: wait } : t))}
          />
        </div>
      ))}
      <hr role="separator" />
      <button type="button" className="danger chat-modes-clear" onClick={onClear}>
        <Icon name="trash" />
        Clear chat…
      </button>
    </>
  );
}

/**
 * D-07's button in the Chat panel's header, with the modes that are on in its label (UX-012): "Chat modes: Slow 10s,
 * Followers", or "Modes: 2 on" when `short`. The shared pop-over (UX-004), so the one-row header never cuts it off.
 */
export function ModesButton({
  settings,
  disabled,
  short,
  moderate,
  onClear,
}: {
  settings: ChatSettingsState | null;
  disabled: boolean;
  short: boolean;
  moderate: Moderate;
  onClear: () => void;
}): ReactElement {
  const id = `chat-modes-${useId()}`;
  const look = modesButton(settings?.modes ?? null);
  const shown = short ? look.short : look.full;
  // The name says what the label says, with "Chat" in front of the short form.
  const name = short && shown !== look.full ? `Chat ${shown.charAt(0).toLowerCase()}${shown.slice(1)}` : shown;
  const trigger = (
    <>
      <span title={look.title}>{shown}</span> <Icon name="down" size="sm" />
    </>
  );
  if (disabled)
    return (
      <button type="button" className="btn ghost sm chat-modes-btn" aria-label={name} disabled>
        {trigger}
      </button>
    );
  return (
    <SharedPopover id={id} trigger={trigger} triggerClass="btn ghost sm chat-modes-btn" triggerLabel={name} label="Chat modes" className="chat-modes-menu">
      {(close) => (
        <ModesPanel
          settings={settings}
          moderate={moderate}
          onClear={() => {
            close();
            onClear();
          }}
        />
      )}
    </SharedPopover>
  );
}

/**
 * Chat modes in the panel's More menu, once the header has no room for it (UX-009): a second list of the same
 * switches (on or off, as menu check boxes), and Clear chat…. `ask`: asks Twitch which modes are on, when that is not known.
 */
export function modesMenu(settings: ChatSettingsState | null, moderate: Moderate, onClear: () => void, ask: () => void): MenuItem {
  const modes = settings?.modes ?? null;
  return {
    label: modesButton(modes).full,
    icon: "sliders",
    submenu: () => {
      if (!modes) ask();
      return [
        ...modeToggles(modes).map((t): MenuItem => ({
          label: t.title,
          toggle: true,
          checked: t.on,
          ...(t.detail ? { description: t.detail } : {}),
          ...(modes ? { onSelect: () => void setMode(moderate, t) } : { later: settings?.reason ? "Not known" : "Asking Twitch…" }),
        })),
        { label: "Clear chat…", icon: "trash", danger: true, divider: true, onSelect: onClear },
      ];
    },
  };
}

// ---------- D-08 slash commands ----------

export function SlashList({
  id,
  commands,
  active,
  total,
  onPick,
  onAll,
}: {
  id: string;
  commands: readonly SlashCommand[];
  active: number;
  /** All commands are listed (after /help or "See all"). */
  total: boolean;
  onPick: (command: SlashCommand) => void;
  onAll: () => void;
}): ReactElement {
  return (
    <div className="menu pop chat-slash" role="listbox" id={id} aria-label="Commands">
      <h4 aria-hidden="true">Commands</h4>
      {commands.map((c, i) => (
        <button
          key={c.name}
          id={`${id}-${i}`}
          type="button"
          role="option"
          aria-selected={i === active}
          tabIndex={-1}
          className={i === active ? "on" : undefined}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => onPick(c)}
        >
          <span className="mono">/{c.name}</span>
          {c.args && <span className="dim">{c.args}</span>}
          <span className="hint">{c.hint}</span>
        </button>
      ))}
      {!total && (
        <>
          <hr role="separator" />
          <button type="button" tabIndex={-1} onPointerDown={(event) => event.preventDefault()} onClick={onAll}>
            <span className="mono">/help</span>
            <span className="hint">See all {SLASH_COMMANDS.length} commands</span>
          </button>
        </>
      )}
    </div>
  );
}

// ---------- dialogs ----------

export type DialogKind = { kind: "ban" | "warn" | "mod" | "unmod"; person: Person } | { kind: "clear" };

export function ModerationDialog({ dialog, onDone, moderate }: { dialog: DialogKind; onDone: () => void; moderate: Moderate }): ReactElement {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const name = dialog.kind === "clear" ? "" : dialog.person.name;
  const look = {
    ban: {
      title: `Ban ${name}?`,
      body: "They won't be able to chat until you unban them. Their recent messages will be removed.",
      verb: "Ban",
      tone: "danger",
    },
    warn: { title: `Warn ${name}`, body: "They must acknowledge the warning before they can chat again.", verb: "Send warning", tone: "primary" },
    mod: {
      title: `Make ${name} a moderator?`,
      body: "Moderators can delete messages, time out and ban viewers, and change chat modes.",
      verb: "Make moderator",
      tone: "primary",
    },
    unmod: {
      title: `Remove ${name} as a moderator?`,
      body: "They can no longer delete messages, time out or ban viewers, or change chat modes.",
      verb: "Remove moderator",
      tone: "danger",
    },
    clear: {
      title: "Clear chat for everyone?",
      body: "This removes every message from chat for all viewers. It can't be undone.",
      verb: "Clear chat",
      tone: "danger",
    },
  }[dialog.kind];
  const needsReason = dialog.kind === "warn";
  const params = (): ChatModerateParams => {
    const text = reason.trim();
    switch (dialog.kind) {
      case "ban":
        return { action: "ban", user: targetOf(dialog.person), ...(text ? { reason: text } : {}) };
      case "warn":
        return { action: "warn", user: targetOf(dialog.person), reason: text };
      case "mod":
      case "unmod":
        return { action: "mod", user: targetOf(dialog.person), on: dialog.kind === "mod" };
      case "clear":
        return { action: "clear" };
    }
  };
  return (
    <Dialog ref={ref} question labelledBy={`${id}-title`} describedBy={`${id}-body`} onClose={onDone}>
      <form
        className="chat-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || (needsReason && !reason.trim())) return;
          setBusy(true);
          void moderate(params()).then((ok) => {
            setBusy(false);
            if (ok) ref.current?.close("done");
          });
        }}
      >
        <h2 id={`${id}-title`}>{look.title}</h2>
        <p id={`${id}-body`}>{look.body}</p>
        {(dialog.kind === "ban" || dialog.kind === "warn") && (
          <div className="field">
            <label htmlFor={`${id}-reason`}>{needsReason ? "Reason (required, shown to them)" : "Reason (optional, shown to moderators)"}</label>
            <input
              id={`${id}-reason`}
              className="input"
              autoFocus
              maxLength={MAX_MODERATION_TEXT}
              placeholder={needsReason ? "Please keep spoilers out of chat" : "Spam"}
              value={reason}
              onChange={(event) => setReason(event.currentTarget.value)}
            />
          </div>
        )}
        <div className="row end">
          <button className="btn ghost" type="button" autoFocus={dialog.kind !== "ban" && dialog.kind !== "warn"} onClick={() => ref.current?.close("cancel")}>
            Cancel
          </button>
          <Button
            label={look.verb}
            variant={look.tone === "danger" ? "danger" : "primary"}
            type="submit"
            busy={busy}
            disabled={needsReason && !reason.trim()}
          />
        </div>
      </form>
    </Dialog>
  );
}

// ---------- the round picture (D-09, and D-10 in chatters-list.tsx) ----------

export function Avatar({ name, size }: { name: string; size?: "sm" | "lg" }): ReactElement {
  let sum = 0;
  for (const ch of name.toLowerCase()) sum += ch.codePointAt(0)!;
  return (
    <span className={size ? `chat-avatar ${size}` : "chat-avatar"} data-tone={sum % 6} aria-hidden="true">
      {initial(name)}
    </span>
  );
}

// ---------- D-09 user details ----------

export function UserDrawer({
  person,
  lines,
  own,
  channel = null,
  now,
  onBack,
  onClose,
  onDialog,
  moderate,
  fallbackFocus,
}: {
  fallbackFocus: () => HTMLElement | null;
  person: Person;
  lines: readonly ChatPanelEntry[];
  own: boolean;
  /** D-35: the other channel in shared chat they chat in; then no moderation is offered. */
  channel?: string | null;
  now: number;
  /** Back to the chatters list, when the card was opened from it. */
  onBack: (() => void) | null;
  onClose: () => void;
  onDialog: (kind: DialogKind) => void;
  moderate: Moderate;
}): ReactElement {
  const bridge = useBridge();
  const allow = useAllowOnTwitch();
  const [answer, setAnswer] = useState<ChatUserResult | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    bridge.request("chat.getUser", { user: { id: person.id } }).then(
      (result) => current && setAnswer(result),
      () => current && setAnswer({ ok: false, reason: "ShowSteward's background service did not answer.", feature: null }),
    );
    return () => {
      current = false;
    };
  }, [bridge, person.id, round]);
  // A moderator can stop them while the card is open: what it offers then is to undo that.
  useEffect(() => bridge.subscribe("chat.userChanged", ({ userId }) => void (userId === person.id && setRound((n) => n + 1))), [bridge, person.id]);
  const user = answer?.ok ? answer.user : null;
  const name = user?.displayName || person.name;
  const act = (params: ChatModerateParams) => () => void moderate(params).then((ok) => ok && setRound((n) => n + 1));
  const target = targetOf({ ...person, name });
  const mine = lines
    .filter((l) => l.user?.id === person.id && !l.test && !l.event && !(l.caught && l.text === ""))
    .slice(-10)
    .reverse();
  const note = user ? unknownNote(user) : null;
  return (
    <Drawer
      title={name}
      id="chat-user"
      onClose={onClose}
      fallbackFocus={fallbackFocus}
      lead={
        onBack ? (
          <button type="button" className="btn ghost icon sm" aria-label="Back to chatters" onClick={onBack}>
            <Icon name="left" size="sm" />
          </button>
        ) : undefined
      }
    >
      <div className="row chat-user-head">
        <Avatar name={name} size="lg" />
        <div className="grow">
          <b className="chat-user-name">{name}</b>
          {user?.description && <div className="muted small">{user.description}</div>}
        </div>
        <button
          type="button"
          className="btn ghost icon sm"
          aria-label="Open on Twitch"
          title="Open on Twitch"
          onClick={() => window.open(`https://www.twitch.tv/${encodeURIComponent(user?.login || person.login)}`, "_blank", "noopener")}
        >
          <Icon name="external" size="sm" />
        </button>
      </div>
      {/* UX-044: the actions come first, under the name: the card is opened to act on someone far more often than to read. */}
      {channel !== null && (
        <p className="small muted chat-user-other">They are {channel}'s viewer, so ShowSteward doesn't offer timeouts, bans or other moderation for them.</p>
      )}
      {!own && channel === null && (
        <div className="row wrap chat-user-acts" role="group" aria-label="Actions">
          {user?.ban.state === "timed-out" ? (
            <Button size="sm" icon="clock" label="End timeout" onClick={act({ action: "untimeout", user: target })} />
          ) : (
            <Button size="sm" icon="clock" label="Timeout 10m" onClick={act({ action: "timeout", user: target, seconds: 600 })} />
          )}
          <Button size="sm" icon="alert" label="Warn" onClick={() => onDialog({ kind: "warn", person: { ...person, name } })} />
          {user?.ban.state === "banned" ? (
            <Button size="sm" icon="ban" label="Unban" onClick={act({ action: "unban", user: target })} />
          ) : (
            <Button size="sm" icon="ban" label="Ban" variant="danger" onClick={() => onDialog({ kind: "ban", person: { ...person, name } })} />
          )}
          <Button size="sm" icon="megaphone" label="Shoutout" onClick={act({ action: "shoutout", user: target })} />
          {user?.role === "vip" ? (
            <Button size="sm" icon="star" label="Remove VIP" onClick={act({ action: "vip", user: target, on: false })} />
          ) : (
            <Button size="sm" icon="star" label="Make VIP" onClick={act({ action: "vip", user: target, on: true })} />
          )}
          {user?.role === "moderator" ? (
            <Button size="sm" icon="shield" label="Remove moderator" onClick={() => onDialog({ kind: "unmod", person: { ...person, name } })} />
          ) : (
            <Button size="sm" icon="shield" label="Make moderator" onClick={() => onDialog({ kind: "mod", person: { ...person, name } })} />
          )}
        </div>
      )}
      {answer && !answer.ok && (
        <Banner
          tone="warn"
          title="Twitch did not answer"
          text={answer.reason}
          asWritten
          actions={answer.feature ? <Button size="sm" label="Allow on Twitch" onClick={() => void allow(answer.feature!)} /> : undefined}
        />
      )}
      <div className="chat-tiles">
        {user
          ? userTiles(user, now).map((t) => (
              <div key={t.label} className="tile">
                <span>{t.label}</span>
                <b>{t.value}</b>
                {t.note && <small>{t.note}</small>}
              </div>
            ))
          : !answer && <p className="small muted">Asking Twitch…</p>}
      </div>
      {/* Decision record 60: their viewer points. Not for you, nor another channel's viewer. */}
      {!own && channel === null && person.id && <PointsTile who={{ id: person.id, login: user?.login || person.login, name }} />}
      {/* D-09 "With you" (decision record 63): what ShowSteward keeps on them, your roles and your note. Not for you, nor another channel's viewer. */}
      {!own && channel === null && person.id && <RegularSection who={{ id: person.id, login: user?.login || person.login, name }} now={now} />}
      <h4>Recent messages · {mine.length}</h4>
      {mine.length > 0 && (
        <div className="card chat-user-lines">
          {mine.map((l) => (
            <div key={l.key} className="chat-line">
              <time className="chat-time num">{lineTime(l.at)}</time>
              <div className="chat-body">
                <span className={l.caught ? "chat-dimmed" : undefined}>{lineParts(l).map((p) => p.text)}</span>
                {l.caught && <span className="chat-note">{caughtNote(l.caught)}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="small dim">
        Watch time is ShowSteward's own count, from Twitch's list of who is in your chat while you're live. Twitch doesn't share a viewer's other channels.
        {note ? ` ${note}` : ""}
      </p>
    </Drawer>
  );
}
