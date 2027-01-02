/**
 * The Chat panel (screen D-05) on the dashboard: recent chat lines and a message box, with the
 * moderation tools of D-06 to D-10. Lines come from the Core on `chat.log` (kept in a ChatStore by app.tsx); sending
 * state on `chat.state`; the chat modes on `chat.settings`. Messages typed here always go from the
 * streamer's own account. Colours are set through CSSOM (React's style prop), which the CSP allows.
 *
 * - The list stays at the newest line unless the streamer has scrolled up to read; then a "New
 *   messages" button takes them back down.
 * - Clicking a line (or picking it with the arrow keys in the list and pressing Enter) opens its
 *   menu (D-06): reply, profile, only their messages, delete, timeout, warn, ban, shoutout, VIP,
 *   moderator. "Replying to" shows above the message box until the reply is sent or dropped.
 * - The header (UX-009: one row, panel-frame.tsx PanelHead) has Shield, the Chatters button with Twitch's count
 *   (D-10), Raid (D-11 to D-13, raids/raid-drawer.tsx; "Raiding <channel> 1:21" while a raid counts down, UX-045)
 *   and Chat modes (D-07), which names the modes that are on (UX-012). What does not fit is in the More menu.
 * - UX-012: with two or more of shield mode, shared chat, a pin and a message on stream, their bars are one strip.
 * - Typing "/" lists the commands (D-08); a command is done through the Core, not sent as text.
 * - D-34: the Shield button turns shield mode on or off at once; a red bar says who turned it on.
 * - D-35: while Twitch's shared chat is on, a blue bar names the other channels and holds "Show
 *   other channels"; their lines carry the channel's tag, and their menu offers no reply,
 *   timeout, ban or pin.
 * - D-40: what a chat filter took out is one quiet line in its place, with its buttons (chat-caught.tsx).
 * - D-25: before Twitch is connected the panel says so, with Connect Twitch (Studio, Twitch).
 * - D-54 (decision record 66): a message that named a sound has a small mark after its words, from the Core's
 *   `sounds.marks`: "played", "in the queue, 2nd", "waiting, 22 s", "turned away, queue full". Only here, never on Twitch.
 */
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import type { ChatPanelEntry, ChatStateMessage, ObsSourceCheck, ObsWindowState, TwitchAuthState } from "@showsteward/protocol";
import { Banner, Button, EmptyState, Icon, Tooltip, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { usePanelColour } from "../appearance.js";
import { useBridge, useTopic } from "../bridge.js";
import { useSetupLink } from "../setup/setup-links.js";
import { timeStyle, type TimeStyle } from "../clock.js";
import { PanelHead, type HeadAction } from "../dashboard/panel-frame.js";
import type { ChattersFeed } from "./chatters-feed.js";
import { PermissionOff, usePermissionAsk } from "../connections/twitch-shared.js";
import { useNow } from "../connections/use-now.js";
import { useGuidance } from "../shell/guidance.js";
import { countdown } from "../raids/raid-format.js";
import { ME_WORDS, parseSlash, SLASH_COMMANDS, slashSuggestions, startsWithMe, type SlashCommand } from "./chat-commands.js";
import {
  composerLook,
  heldNote,
  heldSystemLine,
  heldWaiting,
  heldWhy,
  hiddenWords,
  isOnStream,
  isOtherChannel,
  isPinned,
  lineGround,
  lineMarks,
  lineNote,
  lineTime,
  linkAllowedNote,
  noticeOf,
  notSentInRehearsal,
  otherCommandNote,
  pretendLine,
  sendFailureText,
  sentAsNote,
  stripChips,
  waitingHeld,
  type StripKey,
  tintedRow,
} from "./chat-format.js";
import { HighlightBar, OnStreamRow, PinBar, useChatExtras } from "./chat-extras.js";
import { ChatStateStrip } from "./chat-strip.js";
import { CaughtFold, CaughtLine, useAnswerCaught } from "./chat-caught.js";
import { chatRows, foldIsCut, isCaught, siteAllowed, waitsForPermission } from "./caught-format.js";
import { modesButton, peopleCount, talkers } from "./chat-people.js";
import { SharedBar, SourceTag } from "./chat-shared.js";
import { ShieldBar, ShieldButton, ShieldProblem } from "./chat-shield.js";
import { shieldByPanic } from "../dashboard/panic-format.js";
import { layoutRoute } from "../overlays/layouts-format.js";
import type { LayoutsData } from "../overlays/overlay-frame.js";
import { usePersonCardHost } from "../regulars/person-card.js";
import { RaidSuggestionCards, useRaidBoxHost, type RaidAsk } from "../modview-dash/raid-suggestions.js";
import { UnmuteAsks } from "../modview-dash/unmute-asks.js";
import type { ChatStore } from "./chat-store.js";
import { LineWords } from "./chat-words.js";
import { markFor, marksByMessage, type SoundMarkLook } from "./sound-marks-format.js";
import { useRehearsing } from "../rehearsal/rehearsal-ui.js";
import { RaidDrawer } from "../raids/raid-drawer.js";
import { COMPOSER_PLACEHOLDER } from "../rehearsal/rehearsal-format.js";
import { ChattersDrawer } from "./chatters-list.js";
import {
  HeldMenu,
  MessageMenu,
  ModerationDialog,
  ModesButton,
  modesMenu,
  SharedMenu,
  SlashList,
  UserDrawer,
  useAllowOnTwitch,
  useModerate,
  type DialogKind,
  type Person,
} from "./chat-tools.js";
import { whyNot } from "../shell/why-not.js";

/** How close to the bottom (in pixels) still counts as reading the newest line. */
const PINNED_SLACK = 32;
const MAX_INPUT = 1500;

/**
 * A line with a viewer behind it has a menu; ShowSteward's own notes and the grey line left by a denied held message
 * (D-29) do not. Test lines (D-21) and a rehearsal's pretend people (D-47) have one too: what is picked there is acted
 * out in ShowSteward only (pretendLine), and nothing goes to Twitch. ShowSteward's own pretend lines have none.
 */
const hasMenu = (entry: ChatPanelEntry): boolean =>
  entry.user !== null && heldSystemLine(entry) === null && (pretendLine(entry) || (!entry.test && entry.rehearsal !== true));

/** D-29: a message AutoMod holds, dimmed on an amber strip with why and Allow and Deny. */
export function HeldLine({
  entry,
  background,
  first,
  lineRef,
  onOpen,
  onAnswer,
}: {
  entry: ChatPanelEntry;
  background: string;
  first: boolean;
  lineRef: (el: HTMLDivElement | null) => void;
  onOpen: (entry: ChatPanelEntry, el: HTMLElement, x: number | null) => void;
  onAnswer: (entry: ChatPanelEntry, action: "allow" | "deny") => void;
}): ReactElement {
  const held = entry.held!;
  return (
    <div
      ref={lineRef}
      className="chat-line amod has-menu"
      data-key={entry.key}
      tabIndex={-1}
      aria-keyshortcuts="A D"
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("button")) return;
        if (window.getSelection()?.isCollapsed === false) return;
        onOpen(entry, event.currentTarget, event.clientX);
      }}
    >
      <time className="chat-time num" dateTime={new Date(entry.at).toISOString()}>
        {lineTime(entry.at)}
      </time>
      <div className="chat-body grow">
        <div className="chat-why">
          <Icon name="shield" size="sm" /> {heldWhy(held)}
        </div>
        <div className="chat-dimmed">
          <LineWords entry={entry} background={tintedRow(background)} />
        </div>
        <div className="chat-acts">
          {/* An answer that failed can be given again: one Twitch had already dropped is a grey line instead (HeldGone). */}
          <Button
            size="sm"
            variant="primary"
            label="Allow"
            busy={held.answering === "allow"}
            disabled={held.answering !== null}
            onClick={() => onAnswer(entry, "allow")}
          />
          <Button size="sm" label="Deny" busy={held.answering === "deny"} disabled={held.answering !== null} onClick={() => onAnswer(entry, "deny")} />
          {held.failure ? (
            <span className="small chat-held-failure">{held.failure}</span>
          ) : (
            first && <span className="small dim">Only you and your mods can see this.</span>
          )}
        </div>
      </div>
    </div>
  );
}

/** D-29: the grey line a denied held message leaves, with "Show it" to see the words again. */
function HeldGone({ entry, text, background }: { entry: ChatPanelEntry; text: string; background: string }): ReactElement {
  const [shown, setShown] = useState(false);
  return (
    <div className="chat-line sys" data-key={entry.key}>
      <time className="chat-time num" dateTime={new Date(entry.at).toISOString()}>
        {lineTime(entry.at)}
      </time>
      <div className="chat-body">
        {text}{" "}
        <button type="button" className="chat-link chat-show-it" aria-expanded={shown} onClick={() => setShown((s) => !s)}>
          {shown ? "Hide it" : "Show it"}
        </button>
        {shown && (
          <div className="chat-dimmed">
            <LineWords entry={entry} background={background} />
          </div>
        )}
      </div>
    </div>
  );
}

const ChatLine = memo(function ChatLine({
  entry,
  background,
  lineRef,
  onOpen,
  onAnswer,
  firstHeld,
  onStream,
  soundMark,
}: {
  entry: ChatPanelEntry;
  background: string;
  lineRef: (el: HTMLDivElement | null) => void;
  onOpen: (entry: ChatPanelEntry, el: HTMLElement, x: number | null) => void;
  onAnswer: (entry: ChatPanelEntry, action: "allow" | "deny") => void;
  /** The oldest held line: it says who can see held messages. */
  firstHeld: boolean;
  /** D-30: the line is on the overlay's chat highlight now. */
  onStream: boolean;
  /** S-02's Clock and Language, so a line kept from before shows its time the new way when either changes. */
  clock: TimeStyle;
  /** D-54: what became of the sound the message named; null when it named none. */
  soundMark: SoundMarkLook | null;
}): ReactElement {
  const notice = noticeOf(entry);
  if (notice !== null)
    return (
      <div className="chat-line sys" data-key={entry.key}>
        <time className="chat-time num" dateTime={new Date(entry.at).toISOString()}>
          {lineTime(entry.at)}
        </time>
        <div className="chat-body">{notice}</div>
      </div>
    );
  if (waitingHeld(entry)) return <HeldLine entry={entry} background={background} first={firstHeld} lineRef={lineRef} onOpen={onOpen} onAnswer={onAnswer} />;
  const gone = heldSystemLine(entry);
  if (gone !== null) return <HeldGone entry={entry} text={gone} background={background} />;
  const own = entry.fromShowSteward && !entry.typedInApp;
  const note = lineNote(entry);
  const allowed = heldNote(entry.held) ?? linkAllowedNote(entry);
  const reply = entry.display?.reply;
  const menu = hasMenu(entry);
  const commandNote = otherCommandNote(entry);
  const marks = lineMarks(entry);
  const className = [
    "chat-line",
    entry.source && "other",
    own && "auto",
    entry.deleted && "deleted",
    entry.status === "failed" && "failed",
    entry.test && "test",
    entry.rehearsal && "rehearsal",
    menu && "has-menu",
    onStream && "shown",
    ...marks,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      ref={lineRef}
      className={className}
      data-key={entry.key}
      data-announce={entry.display?.announcement?.colour}
      tabIndex={menu ? -1 : undefined}
      onClick={
        menu
          ? (event) => {
              // Selecting text to copy is not a click on the line.
              if (window.getSelection()?.isCollapsed === false) return;
              onOpen(entry, event.currentTarget, event.clientX);
            }
          : undefined
      }
    >
      <time className="chat-time num" dateTime={new Date(entry.at).toISOString()}>
        {lineTime(entry.at)}
      </time>
      <div className="chat-body">
        {reply && (
          <div className="chat-reply">
            <Icon name="reply" size="sm" />
            {` ${reply.userDisplayName}: `}
            {reply.text}
          </div>
        )}
        {entry.source && (
          <>
            <SourceTag channel={entry.source} />{" "}
          </>
        )}
        <LineWords entry={entry} background={lineGround(marks, background)} />
        {soundMark && (
          <span className={soundMark.played ? "chat-sound-mark played" : "chat-sound-mark"} title={soundMark.title}>
            {soundMark.played && <Icon name="volume" size="sm" />}
            {soundMark.text}
          </span>
        )}
        {notSentInRehearsal(entry) && <span className="chip reh-not-sent">not sent</span>}
        {commandNote && <span className="chat-note">{commandNote}</span>}
        {allowed && <span className="chat-note">{allowed}</span>}
        {note && <span className={note.tone === "bad" ? "chat-note bad" : "chat-note"}>{note.text}</span>}
        {onStream && (
          <span className="chat-onair">
            <Icon name="tv" size="sm" /> On stream
          </span>
        )}
      </div>
    </div>
  );
});

export interface ChatViewProps {
  store: ChatStore;
  /** null until the window knows its connection to the Core. */
  connection: ConnectionState | null;
  auth: TwitchAuthState | null;
  state: ChatStateMessage | null;
  /** For D-30's "Not on stream" warning: OBS's scene on air, and where ShowSteward's overlay source is. */
  obs?: ObsWindowState | null;
  sources?: ObsSourceCheck | null;
  /** The overlay layouts and their sources in OBS (decision record 61), for the same warning and its button. */
  layouts?: LayoutsData | null;
  /** Twitch's chatters, kept by the window (the top bar shows the count too). */
  feed: ChattersFeed;
}

type DrawerState =
  | { kind: "chatters" }
  | { kind: "raid"; atCountdown: boolean; ask?: RaidAsk }
  | { kind: "user"; person: Person; fromChatters: boolean; channel?: string | null }
  | null;

export function ChatView({ store, connection, auth, state, obs = null, sources = null, layouts = null, feed }: ChatViewProps): ReactElement {
  const bridge = useBridge();
  const setUp = useSetupLink();
  const toaster = useToaster();
  const moderate = useModerate();
  const allowOnTwitch = useAllowOnTwitch();
  const extras = useChatExtras(layouts?.state ?? null);
  const [needs, askDialog] = usePermissionAsk(auth);
  const [automodOff, setAutomodOff] = useState(false);
  const [shieldOff, setShieldOff] = useState(false);
  const settings = useTopic("chat.settings");
  const shield = useTopic("shield.state");
  const panic = useTopic("panic.state");
  const shared = useTopic("chat.shared");
  const filters = useTopic("chatFilters.state");
  // D-54: the marks beside messages that named a sound, the whole list each time. One that has not changed keeps its object.
  const soundMarks = useTopic("sounds.marks");
  const knownMarks = useRef<Map<string, SoundMarkLook>>(new Map());
  const marks = useMemo(() => (knownMarks.current = marksByMessage(soundMarks?.marks, knownMarks.current)), [soundMarks]);
  // UX-045: a raid counting down shows on the Raid button.
  const raid = useTopic("raids.state")?.raid ?? null;
  const raidNow = useNow(raid ? 1_000 : null);
  const [guidance, saveGuidance] = useGuidance(connection);
  const version = useSyncExternalStore(store.subscribe, store.getVersion);
  const scroller = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const chattersButton = useRef<HTMLButtonElement>(null);
  const raidButton = useRef<HTMLButtonElement>(null);
  /** Where focus goes when a drawer closes and what opened it has gone (or moved into the More menu). */
  const usable = (button: HTMLButtonElement | null): HTMLElement | null => (button && !button.disabled ? button : scroller.current);
  const drawerFallback = (): HTMLElement | null => usable(chattersButton.current);
  const elements = useRef(new Map<string, HTMLDivElement>());
  const lineRefs = useRef(new Map<string, (el: HTMLDivElement | null) => void>());
  const pending = useRef({ lost: 0, added: 0, replaced: false });
  const background = usePanelColour();
  const [jump, setJumpState] = useState(store.jump);
  const [draft, setDraftState] = useState(store.draft);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState("");
  const [focusInput, setFocusInput] = useState(0);
  const [menu, setMenu] = useState<{ key: string; place: { top: number; left: number } } | null>(null);
  const [replyTo, setReplyTo] = useState<{ messageId: string; name: string } | null>(null);
  const [onlyUser, setOnlyUser] = useState<{ id: string; name: string } | null>(null);
  const [drawer, setDrawer] = useState<DrawerState>(null);
  // D-48: Activity's "Open" on a regular's line opens their card here.
  usePersonCardHost((who) => setDrawer({ kind: "user", person: { id: who.id, login: who.login, name: who.name || who.login }, fromChatters: false }));
  // D-52: a mod's raid suggestion opens the Raid drawer on its channel, from its card or from Activity.
  useRaidBoxHost((ask) => setDrawer({ kind: "raid", atCountdown: false, ask }));
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [slashActive, setSlashActive] = useState(0);
  const [slashAll, setSlashAll] = useState(false);
  const [slashClosed, setSlashClosed] = useState(false);
  const inputId = `chat-input-${useId()}`;
  const reasonId = `chat-reason-${useId()}`;
  const hintId = `chat-hint-${useId()}`;
  const slashId = `chat-slash-${useId()}`;

  const channel = auth?.broadcaster.status === "signed-in" ? auth.broadcaster : null;
  const ownId = channel?.account?.userId ?? null;

  const setJump = (on: boolean): void => {
    store.jump = on;
    setJumpState(on);
  };
  const setDraft = (text: string): void => {
    store.draft = text;
    setDraftState(text);
  };
  const atBottom = (el: HTMLElement): boolean => el.scrollHeight - el.scrollTop - el.clientHeight <= PINNED_SLACK;
  const toBottom = (): void => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  // Told about each change before it is drawn, while removed lines are still on screen.
  useEffect(() => {
    store.view = {
      beforeDraw(update) {
        if (update.replaced) pending.current.replaced = true;
        for (const key of update.removed) pending.current.lost += elements.current.get(key)?.offsetHeight ?? 0;
        pending.current.added += update.added.length;
      },
    };
    if (store.pinned) requestAnimationFrame(toBottom);
    return () => {
      store.view = null;
    };
  }, [store]);

  useLayoutEffect(() => {
    const { lost, added, replaced } = pending.current;
    pending.current = { lost: 0, added: 0, replaced: false };
    const el = scroller.current;
    if (!el) return;
    if (!replaced) {
      // Reading further up: keep the same lines in view while old ones leave the top.
      if (!store.pinned && lost > 0) el.scrollTop = Math.max(0, el.scrollTop - lost);
      if (!store.pinned && added > 0) setJump(true);
    }
    if (store.pinned) toBottom();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each change to the lines; pinned is read as it is then
  }, [version]);

  useLayoutEffect(() => {
    if (focusInput && input.current && !input.current.disabled) input.current.focus();
  }, [focusInput]);

  // ---------- chatters (D-10): Twitch's count in the header, the list in the drawer (the window keeps them: chatters-feed.ts) ----------
  const chatters = feed.answer;
  const chattersBusy = feed.busy;
  const canAskChatters = feed.canAsk && channel !== null;
  const loadChatters = feed.load;

  const lineRef = (key: string): ((el: HTMLDivElement | null) => void) => {
    let ref = lineRefs.current.get(key);
    if (!ref) {
      ref = (el) => {
        if (el) elements.current.set(key, el);
        else {
          elements.current.delete(key);
          lineRefs.current.delete(key);
        }
      };
      lineRefs.current.set(key, ref);
    }
    return ref;
  };

  // ---------- AutoMod's held messages (D-29) ----------
  const answer = useCallback(
    async (entry: ChatPanelEntry, action: "allow" | "deny"): Promise<void> => {
      const messageId = entry.messageIds[0];
      if (!messageId || entry.held?.answering) return;
      try {
        const result = await bridge.request("automod.answer", { messageId, action });
        if (result.ok) toaster.show({ kind: "done", title: result.done });
        // A refusal shows on the line itself; a missing permission also offers to ask for it.
        else if (result.feature) {
          const feature = result.feature;
          toaster.show({
            kind: "problem",
            title: "Not done",
            text: result.reason,
            action: { label: "Allow on Twitch", run: () => void allowOnTwitch(feature) },
          });
        }
      } catch (err) {
        toaster.show({ kind: "problem", title: "Not done", text: whyNot(err, "ShowSteward's background service did not answer. Try again.") });
      }
    },
    [bridge, toaster, allowOnTwitch],
  );
  /** The same function each time, so a new line or a key typed does not draw every kept line again. */
  const onAnswer = useCallback((entry: ChatPanelEntry, action: "allow" | "deny"): void => void answer(entry, action), [answer]);

  // ---------- what the chat filters took out (D-40) ----------
  const onCaught = useAnswerCaught();
  const keptFocus = useRef<string | null>(null);
  const allowDeleting = useCallback((): void => void needs("moderation"), [needs]);

  // ---------- shield mode (D-34) ----------
  /** One click, no check first: it is for emergencies. The first time, Twitch is asked for the permission (X-03). */
  const setShield = useCallback(
    async (on: boolean): Promise<void> => {
      if (!(await needs("shield-mode"))) {
        setShieldOff(true);
        return;
      }
      setShieldOff(false);
      try {
        const result = await bridge.request("shield.set", { on });
        // A refusal shows in the banner under the header, from the Core's state.
        if (result.ok) toaster.show({ kind: "done", title: result.done });
      } catch (err) {
        toaster.show({ kind: "problem", title: "Not done", text: whyNot(err, "ShowSteward's background service did not answer. Try again.") });
      }
    },
    [bridge, toaster, needs],
  );

  // ---------- shared chat (D-35) ----------
  const showOthers = async (show: boolean): Promise<void> => {
    try {
      await bridge.request("chat.setShowOthers", { show });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not changed", text: whyNot(err, "ShowSteward's background service did not answer. Try again.") });
    }
  };

  /** "Try the bot again" on the notice: the next automatic message goes from the bot. The notice goes from the Core's state. */
  const retryBot = async (): Promise<void> => {
    try {
      await bridge.request("chat.retryBot", {});
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not done", text: whyNot(err, "ShowSteward's background service did not answer. Try again.") });
    }
  };

  /** The chip: focus and scroll to the oldest held line. */
  const toOldestHeld = (): void => {
    const oldest = heldWaiting(store.lines.order.map((key) => store.lines.byKey.get(key)!))[0];
    const el = oldest ? elements.current.get(oldest.key) : undefined;
    if (!el) return;
    el.scrollIntoView({ block: "nearest" });
    el.focus({ preventScroll: true });
  };

  // ---------- the message menu (D-06) ----------
  const openMenu = useCallback((entry: ChatPanelEntry, el: HTMLElement, x: number | null): void => {
    const box = wrap.current?.getBoundingClientRect();
    if (!box) return;
    const line = el.getBoundingClientRect();
    setMenu({ key: entry.key, place: { top: line.bottom - box.top + 2, left: x === null ? 48 : x - box.left - 20 } });
  }, []);
  const closeMenu = (): void => setMenu(null);
  /** The line the menu was opened from, while it is still there. */
  const menuLine = (): HTMLElement | undefined => (menu ? elements.current.get(menu.key) : undefined);

  /** Arrow keys pick a line in the list; Enter, Space or the menu key opens its menu. */
  const onLogKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const items = [...(scroller.current?.querySelectorAll<HTMLElement>(".chat-line.has-menu") ?? [])];
    if (items.length === 0) return;
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const next = at < 0 ? items.length - 1 : Math.max(0, Math.min(items.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)));
      items[next]!.focus({ preventScroll: true });
      items[next]!.scrollIntoView({ block: "nearest" });
    } else if (at >= 0 && !event.ctrlKey && !event.altKey && !event.metaKey && (event.key.toLowerCase() === "a" || event.key.toLowerCase() === "d")) {
      // D-29: on a held line, A allows and D denies straight away.
      const entry = store.lines.byKey.get(items[at]!.dataset.key!);
      if (entry && waitingHeld(entry)) {
        event.preventDefault();
        void answer(entry, event.key.toLowerCase() === "a" ? "allow" : "deny");
      }
    } else if (at >= 0 && (event.key === "Enter" || event.key === " " || event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) {
      event.preventDefault();
      const key = items[at]!.dataset.key!;
      const entry = store.lines.byKey.get(key);
      if (entry) openMenu(entry, items[at]!, null);
    } else if (event.key === "Escape" && at >= 0) {
      scroller.current?.focus();
    }
  };

  const rehearsing = useRehearsing();
  const look = composerLook(connection ?? "connecting", state, auth, rehearsing);

  /** Whether focus is still at the message box (or nowhere): an answer from Twitch never pulls it back from another box. */
  const inComposer = (): boolean => {
    const at = document.activeElement;
    return at === null || at === document.body || input.current?.form?.contains(at) === true;
  };

  async function sendMessage(text: string): Promise<void> {
    setSending(true);
    setFailure("");
    setDraft("");
    const reply = replyTo;
    setReplyTo(null);
    // Back to the newest line: the message appears there as it is sent.
    store.pinned = true;
    toBottom();
    let problem: string | null;
    try {
      problem = sendFailureText(await bridge.request("chat.send", { text, ...(reply ? { replyTo: reply.messageId } : {}) }));
    } catch {
      problem = "Your message was not sent because ShowSteward's background service did not answer. Try again.";
    }
    setSending(false);
    const here = inComposer();
    if (problem) {
      setFailure(problem);
      // Give the words back so they can be sent again, unless something new is being typed.
      if (store.draft === "") setDraft(text);
      if (reply && !replyTo) setReplyTo(reply);
    }
    if (here) setFocusInput((n) => n + 1);
  }

  /** A typed command (D-08): done through the Core; the words stay when it did not work. */
  async function runCommand(text: string): Promise<void> {
    const parsed = parseSlash(text);
    if (parsed.kind === "message") return sendMessage(text);
    setFailure("");
    if (parsed.kind === "error") {
      setFailure(parsed.message);
      return;
    }
    if (parsed.kind === "help") {
      setDraft("/");
      setSlashAll(true);
      setSlashClosed(false);
      setFocusInput((n) => n + 1);
      return;
    }
    const params = parsed.params;
    if (parsed.confirm && params.action === "clear") {
      setDraft("");
      setDialog({ kind: "clear" });
      return;
    }
    if (parsed.confirm && params.action === "mod" && "login" in params.user) {
      setDraft("");
      const login = params.user.login;
      setDialog({ kind: "mod", person: { id: "", login, name: login } });
      return;
    }
    setSending(true);
    const ok = await moderate(params);
    setSending(false);
    // Something new may have been typed while Twitch answered.
    if (ok && store.draft === text) setDraft("");
    if (inComposer()) setFocusInput((n) => n + 1);
  }

  // ---------- the slash-command list (D-08) ----------
  const suggestions: readonly SlashCommand[] = slashAll && /^\/\w*$/.test(draft) ? SLASH_COMMANDS : slashSuggestions(draft);
  const slashOpen = !slashClosed && suggestions.length > 0 && look.canSend;
  const pickCommand = (command: SlashCommand): void => {
    if (command.name === "help") {
      setSlashAll(true);
      setDraft("/");
    } else {
      setDraft(`/${command.name}${command.args ? " " : ""}`);
      setSlashAll(false);
    }
    setSlashActive(0);
    input.current?.focus();
  };
  const onInputKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (!slashOpen) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const n = suggestions.length;
      setSlashActive((a) => (a + (event.key === "ArrowDown" ? 1 : -1) + n) % n);
    } else if (
      event.key === "Tab" ||
      (event.key === "Enter" && !/\s/.test(draft) && suggestions[slashActive] && draft !== `/${suggestions[slashActive].name}`)
    ) {
      event.preventDefault();
      const command = suggestions[slashActive];
      if (command) pickCommand(command);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setSlashClosed(true);
      setSlashAll(false);
    }
  };

  // ---------- what shows ----------
  const all = store.lines.order.map((key) => store.lines.byKey.get(key)!);
  // D-35: "Show other channels" off hides their lines; they come back when it is turned on.
  const hidingOthers = shared?.showOthers === false;
  const shown = hidingOthers ? all.filter((l) => !isOtherChannel(l)) : all;
  const lines = onlyUser ? shown.filter((l) => l.user?.id === onlyUser.id) : shown;
  const rows = chatRows(lines);
  const sites = filters?.settings.links.sites ?? [];
  const needsDeleting = filters !== null && filters.needs !== null;
  const saysNeeds = lines.find((l) => isCaught(l) && waitsForPermission(l.caught, needsDeleting))?.key;
  const menuEntry = menu ? store.lines.byKey.get(menu.key) : undefined;
  // Other channels' viewers are not in your chat (D-35).
  const people = drawer ? talkers(all.filter((l) => !isOtherChannel(l))) : [];
  const now = Date.now();
  const clock = timeStyle();
  const personOf = (entry: ChatPanelEntry): Person => ({ id: entry.user!.id, login: entry.user!.login, name: entry.user!.displayName || entry.user!.login });
  const held = heldWaiting(all);
  const firstHeld = held[0]?.key ?? null;
  const highlight = extras.highlight;
  const showing = highlight?.current ?? null;
  // D-29's first time: Twitch has not said yes to held messages yet.
  const askAutomod = channel !== null && channel.missing.includes("automod");
  const askForAutomod = async (): Promise<void> => {
    if (!(await needs("automod"))) setAutomodOff(true);
  };
  // D-34's first time: Twitch has not said yes to shield mode yet.
  const askShield = channel !== null && channel.missing.includes("shield-mode");
  const askForShield = async (): Promise<void> => {
    setShieldOff(!(await needs("shield-mode")));
  };
  const canShield = connection === "connected" && channel !== null;
  /** D-30: Pin and Show on stream for a line that is in chat (not removed, held, a test, a rehearsal's pretend viewer, or unsent). */
  const inChat = (entry: ChatPanelEntry): boolean =>
    !entry.deleted &&
    !entry.test &&
    !pretendLine(entry) &&
    entry.messageIds.length > 0 &&
    entry.status !== "failed" &&
    entry.status !== "pending" &&
    !waitingHeld(entry);

  // ---------- the header (UX-009): one row; what does not fit is in the More menu ----------
  const modesLook = modesButton(settings?.modes ?? null);
  const chattersLabel = chatters?.ok ? `Chatters ${peopleCount(chatters.total)}` : "Chatters";
  const raidLabel = raid ? `Raiding ${raid.to.name} ${countdown(raid.endsAt, raidNow)}` : "Raid";
  const signedOut = "Connect Twitch first";
  const openChatters = (): void => {
    setDrawer({ kind: "chatters" });
    void loadChatters();
  };
  const openRaid = (): void => setDrawer({ kind: "raid", atCountdown: raid !== null });
  const clearChat = (): void => setDialog({ kind: "clear" });
  const askedModes = useRef(false);
  const askModes = (): void => {
    if (askedModes.current) return;
    askedModes.current = true;
    void bridge.request("chat.getSettings", {}).catch(() => undefined);
  };
  const actions: HeadAction[] = [
    // While shield mode is on its bar (or its chip in the strip) says so, with Turn off (UX-012).
    ...(shield?.active === true
      ? []
      : [
          {
            key: "shield",
            priority: 5,
            movePriority: 11,
            shortens: true,
            render: (short: boolean) => <ShieldButton state={shield} short={short} disabled={!canShield} onToggle={(on) => void setShield(on)} />,
            menu: () => [
              {
                label: shield?.changing === "on" ? "Turning on…" : "Shield",
                icon: "shield" as const,
                ...(canShield && !shield?.changing ? { onSelect: () => void setShield(true) } : { later: shield?.changing ? "Wait a moment" : signedOut }),
              },
            ],
          },
        ]),
    {
      key: "chatters",
      priority: 3,
      movePriority: 12,
      shortens: true,
      render: (short) => {
        const common = {
          ref: chattersButton,
          "aria-haspopup": "dialog" as const,
          "aria-expanded": drawer?.kind === "chatters",
          disabled: !canAskChatters,
          onClick: openChatters,
        };
        // Short: the icon and the count, the name for screen readers and in a tip (decision 42's narrow form).
        if (short)
          return (
            <button type="button" className="btn ghost sm chat-chatters-short" aria-label={chattersLabel} title={chattersLabel} {...common}>
              <Icon name="users" size="sm" />
              {chatters?.ok && <span className="num">{peopleCount(chatters.total)}</span>}
            </button>
          );
        return <Button variant="ghost" size="sm" icon="users" label={chattersLabel} {...common} />;
      },
      menu: () => [{ label: chattersLabel, icon: "users", ...(canAskChatters ? { onSelect: openChatters } : { later: signedOut }) }],
    },
    {
      key: "raid",
      priority: 4,
      movePriority: 10,
      shortens: true,
      render: (short) => {
        const common = {
          ref: raidButton,
          "aria-haspopup": "dialog" as const,
          "aria-expanded": drawer?.kind === "raid",
          disabled: channel === null,
          onClick: openRaid,
        };
        if (raid)
          return (
            <button type="button" className="btn sm chat-raiding" aria-label={raidLabel} title={short ? raidLabel : "Open the raid's countdown"} {...common}>
              <Icon name="send" size="sm" />
              {!short && <span className="truncate chat-raiding-name">{`Raiding ${raid.to.name}`}</span>}
              <b className="num">{countdown(raid.endsAt, raidNow)}</b>
            </button>
          );
        return <Button variant="ghost" size="sm" icon="send" label="Raid" iconOnly={short} title={short ? "Raid" : undefined} {...common} />;
      },
      menu: () => [{ label: raidLabel, icon: "send", ...(channel ? { onSelect: openRaid } : { later: signedOut }) }],
    },
    {
      key: "modes",
      priority: 1,
      movePriority: 2,
      shortens: true,
      render: (short) => <ModesButton settings={settings} short={short} disabled={!canAskChatters} moderate={moderate} onClear={clearChat} />,
      menu: () => [canAskChatters ? modesMenu(settings, moderate, clearChat, askModes) : { label: modesLook.full, icon: "sliders", later: signedOut }],
    },
  ];
  const measure = [chattersLabel, modesLook.full, raid?.to.name ?? "", shield?.changing ?? "", held.length, rehearsing].join("|");

  // ---------- the state bars (D-30, D-34, D-35), or one strip of chips (UX-012) ----------
  const pinned = extras.pinned ?? null;
  const strip = stripChips({
    shield: shield?.active === true,
    shared: shared?.active ? shared.channels : null,
    pinned: pinned?.entry ?? null,
    onStream: showing ? { entry: showing.entry, test: showing.test } : null,
  });
  const shieldBar =
    shield?.active === true ? <ShieldBar state={shield} panic={shieldByPanic(panic)} disabled={!canShield} onOff={() => void setShield(false)} /> : null;
  const sharedBar = shared?.active ? (
    <SharedBar shared={shared} hidden={hiddenWords(all)} disabled={connection !== "connected"} onShow={(show) => void showOthers(show)} />
  ) : null;
  const pinBar = pinned ? <PinBar pinned={pinned} background={background} onUnpin={() => void extras.unpin()} /> : null;
  const stripPanel = (key: StripKey): ReactNode =>
    key === "shield"
      ? shieldBar
      : key === "shared"
        ? sharedBar
        : key === "pinned"
          ? pinBar
          : showing && <OnStreamRow current={showing} onHide={() => void extras.hide()} />;

  // ---------- the note under the message box (UX-103) ----------
  // D-25: before Twitch is connected the empty chat says so; nothing under the box says it again.
  const signInShown = lines.length === 0 && !!auth && !channel && !onlyUser;
  const sentAs = sentAsNote(state, auth);
  const showSentAs = sentAs !== null && guidance !== null && !guidance.chatNoteHidden && !signInShown;
  const hideSentAs = (): void => {
    // The Hide button goes with the note: the keyboard goes to the message box (lesson 168).
    const to = input.current && !input.current.disabled ? input.current : scroller.current;
    saveGuidance({ chatNoteHidden: true });
    to?.focus();
  };

  return (
    <>
      <section className="panel chat-panel" aria-labelledby="chat-title" data-stale={connection === null ? undefined : String(connection !== "connected")}>
        <PanelHead
          titleId="chat-title"
          title="Chat"
          className="chat-head"
          measure={measure}
          actions={actions}
          chips={
            rehearsing || held.length > 0 ? (
              <>
                {rehearsing && (
                  <span className="chip warn" id="chat-pretend" title="The people in chat are pretend. Nothing you type goes to Twitch.">
                    Pretend
                  </span>
                )}
                {held.length > 0 && (
                  <button
                    type="button"
                    className="chip warn chat-held-chip"
                    title="Messages AutoMod is holding back. Click to go to the oldest."
                    aria-label={`${held.length} held by AutoMod. Go to the oldest.`}
                    onClick={toOldestHeld}
                  >
                    <Icon name="shield" size="sm" /> {held.length} held
                  </button>
                )}
              </>
            ) : undefined
          }
        />
        <span className="sr-only" role="status">
          {settings?.modes ? modesLook.title : ""}
        </span>
        {state?.notice && (
          <div className="chat-notice" role="status">
            <Banner
              tone="warn"
              title={state.notice}
              asWritten
              actions={state.canRetryBot ? <Button size="sm" label="Try the bot again" onClick={() => void retryBot()} /> : undefined}
            />
          </div>
        )}
        {strip.length > 0 ? <ChatStateStrip chips={strip} panel={stripPanel} fallback={() => scroller.current} /> : shieldBar}
        {shield?.failure && (
          <ShieldProblem
            failure={shield.failure}
            onRetry={() => void setShield(shield.failure!.to === "on")}
            onAllow={shield.failure.feature ? () => void askForShield() : null}
          />
        )}
        {askShield &&
          (shieldOff ? (
            <PermissionOff feature="shield-mode" onAsk={() => void askForShield()} />
          ) : (
            <Banner
              tone="info"
              icon="shield"
              className="chat-automod-ask"
              title="Turn shield mode on and off from here"
              text="Twitch asks you to allow one more thing: letting ShowSteward turn shield mode on and off."
              actions={<Button size="sm" label="Allow it on Twitch" onClick={() => void askForShield()} />}
            />
          ))}
        {strip.length === 0 && sharedBar}
        {strip.length === 0 && pinBar}
        {askAutomod &&
          (automodOff ? (
            <PermissionOff feature="automod" onAsk={() => void askForAutomod()} />
          ) : (
            <Banner
              tone="info"
              icon="shield"
              className="chat-automod-ask"
              title="See AutoMod's held messages here"
              text="Twitch asks you to allow one more thing: letting ShowSteward show held messages and allow or deny them."
              actions={<Button size="sm" label="Allow it on Twitch" onClick={() => void askForAutomod()} />}
            />
          ))}
        {/* MV-20 and D-52: what mods ask, above the chat. */}
        <UnmuteAsks />
        <RaidSuggestionCards onRaid={(ask) => setDrawer({ kind: "raid", atCountdown: false, ask })} />
        {onlyUser && (
          <div className="row chat-filter" role="status">
            <Icon name="filter" size="sm" />
            <span className="grow">
              Showing only <b>{onlyUser.name}</b>'s messages
            </span>
            <Button size="sm" variant="ghost" label="Show everyone" onClick={() => setOnlyUser(null)} />
          </div>
        )}
        <div className="chat-log-wrap" ref={wrap}>
          <div
            ref={scroller}
            className="chat-scroller"
            role="log"
            aria-label="Chat messages"
            aria-describedby={hintId}
            aria-live="polite"
            aria-relevant="additions"
            tabIndex={0}
            onKeyDown={onLogKey}
            onScroll={(event) => {
              store.pinned = atBottom(event.currentTarget);
              if (store.pinned) setJump(false);
            }}
          >
            {lines.length === 0 && auth && !channel && !onlyUser ? (
              auth.available ? (
                <EmptyState
                  icon="chat"
                  title="Connect Twitch to see your chat"
                  text="One click, no developer account. You approve the connection in your browser."
                  action={<Button label="Connect Twitch" variant="primary" icon="plug" onClick={() => setUp("twitch", "#twitch")} />}
                />
              ) : (
                <EmptyState
                  icon="chat"
                  title="Twitch sign-in is off"
                  text={auth.unavailableReason ?? "This copy of ShowSteward cannot sign in to Twitch."}
                  asWritten
                />
              )
            ) : lines.length === 0 ? (
              <EmptyState
                icon="list"
                title={onlyUser ? `No messages from ${onlyUser.name} here` : "No chat messages yet"}
                asWritten
                text={onlyUser ? "Only the messages ShowSteward still holds are searched." : "Messages from your Twitch chat appear here as they arrive."}
              />
            ) : (
              rows.map(({ key, entry, fold }) => {
                const taken = { background, needs: needsDeleting, kept: keptFocus, onAnswer: onCaught, onAllow: allowDeleting, clock };
                if (fold)
                  return (
                    <CaughtFold
                      key={key}
                      {...taken}
                      fold={fold}
                      cut={foldIsCut(fold, lines)}
                      sites={sites}
                      saysNeeds={fold.some((e) => e.key === saysNeeds)}
                      onShield={canShield && shield?.active !== true && shield?.changing !== "on" ? () => void setShield(true) : null}
                    />
                  );
                if (isCaught(entry))
                  return (
                    <CaughtLine
                      key={key}
                      {...taken}
                      entry={entry}
                      allowed={siteAllowed(entry.caught.site, sites)}
                      lineRef={lineRef(key)}
                      saysNeeds={key === saysNeeds}
                    />
                  );
                return (
                  <ChatLine
                    key={key}
                    entry={entry}
                    background={background}
                    lineRef={lineRef(key)}
                    onOpen={openMenu}
                    onAnswer={onAnswer}
                    firstHeld={key === firstHeld}
                    onStream={isOnStream(entry, highlight)}
                    clock={clock}
                    soundMark={markFor(entry.messageIds, marks)}
                  />
                );
              })
            )}
          </div>
          <p className="sr-only" id={hintId}>
            Use the up and down arrow keys to pick a message, then Enter for its menu. On a held message, A allows it and D denies it.
          </p>
          {menu && menuEntry && hasMenu(menuEntry) && waitingHeld(menuEntry) && (
            <HeldMenu
              entry={menuEntry}
              place={menu.place}
              filtering={onlyUser?.id === menuEntry.user!.id}
              moderate={moderate}
              opener={menuLine}
              onClose={closeMenu}
              onAnswer={(action) => void answer(menuEntry, action)}
              onProfile={() => setDrawer({ kind: "user", person: personOf(menuEntry), fromChatters: false })}
              onFilter={() => setOnlyUser(onlyUser?.id === menuEntry.user!.id ? null : { id: menuEntry.user!.id, name: personOf(menuEntry).name })}
              onDialog={setDialog}
            />
          )}
          {menu && menuEntry && hasMenu(menuEntry) && isOtherChannel(menuEntry) && (
            <SharedMenu
              entry={menuEntry}
              place={menu.place}
              filtering={onlyUser?.id === menuEntry.user!.id}
              opener={menuLine}
              onClose={closeMenu}
              onProfile={() => setDrawer({ kind: "user", person: personOf(menuEntry), fromChatters: false, channel: menuEntry.source?.name ?? null })}
              onFilter={() => setOnlyUser(onlyUser?.id === menuEntry.user!.id ? null : { id: menuEntry.user!.id, name: personOf(menuEntry).name })}
              stream={
                inChat(menuEntry) && connection === "connected"
                  ? isOnStream(menuEntry, highlight)
                    ? { showing: true, run: () => void extras.hide() }
                    : { showing: false, run: () => void extras.show(menuEntry) }
                  : null
              }
            />
          )}
          {menu && menuEntry && hasMenu(menuEntry) && !waitingHeld(menuEntry) && !isOtherChannel(menuEntry) && (
            <MessageMenu
              entry={menuEntry}
              place={menu.place}
              filtering={onlyUser?.id === menuEntry.user!.id}
              moderate={moderate}
              opener={menuLine}
              onClose={closeMenu}
              pretend={pretendLine(menuEntry)}
              onReply={
                menuEntry.messageIds[0] && look.canSend && !menuEntry.deleted && !pretendLine(menuEntry)
                  ? () => {
                      setReplyTo({ messageId: menuEntry.messageIds[0]!, name: personOf(menuEntry).name });
                      setFocusInput((n) => n + 1);
                    }
                  : null
              }
              onProfile={pretendLine(menuEntry) ? null : () => setDrawer({ kind: "user", person: personOf(menuEntry), fromChatters: false })}
              onFilter={() => setOnlyUser(onlyUser?.id === menuEntry.user!.id ? null : { id: menuEntry.user!.id, name: personOf(menuEntry).name })}
              onDialog={setDialog}
              pin={
                inChat(menuEntry) && connection === "connected"
                  ? isPinned(menuEntry, extras.pinned)
                    ? { pinned: true, run: () => void extras.unpin() }
                    : { pinned: false, run: () => void extras.pin(menuEntry) }
                  : null
              }
              stream={
                inChat(menuEntry) && connection === "connected"
                  ? isOnStream(menuEntry, highlight)
                    ? { showing: true, run: () => void extras.hide() }
                    : { showing: false, run: () => void extras.show(menuEntry) }
                  : null
              }
            />
          )}
          <Button
            label="New messages below"
            icon="down"
            size="sm"
            variant="primary"
            className="chat-jump"
            hidden={!jump}
            onClick={() => {
              toBottom();
              store.pinned = true;
              setJump(false);
              scroller.current?.focus();
            }}
          />
        </div>
        {showing && (
          <HighlightBar
            current={showing}
            placed={extras.placed}
            obs={obs}
            sources={sources}
            layouts={layouts}
            row={strip.length === 0}
            onHide={() => void extras.hide()}
            onMove={() => {
              extras.dismissPlaced();
              void bridge.windows.open("studio", layoutRoute({ widget: "chat-highlight" }));
            }}
          />
        )}
        {replyTo && (
          <div className="row chat-replying" role="status">
            <Icon name="reply" size="sm" />
            <span className="grow">
              Replying to <b>{replyTo.name}</b>
            </span>
            <Button
              size="sm"
              variant="ghost"
              icon="x"
              iconOnly
              label="Stop replying"
              onClick={() => {
                setReplyTo(null);
                input.current?.focus();
              }}
            />
          </div>
        )}
        <form
          className="chat-composer"
          data-toasts-above=""
          aria-label="Send a chat message"
          onSubmit={(event) => {
            event.preventDefault();
            const text = input.current?.value ?? "";
            if (text.trim() === "" || sending || !look.canSend) {
              input.current?.focus();
              return;
            }
            setSlashAll(false);
            void runCommand(text);
          }}
        >
          {slashOpen && (
            <SlashList
              id={slashId}
              commands={suggestions}
              active={slashActive}
              total={slashAll || draft.length > 1}
              onPick={pickCommand}
              onAll={() => setSlashAll(true)}
            />
          )}
          <label className="sr-only" htmlFor={inputId}>
            Message
          </label>
          <input
            ref={input}
            className="input"
            id={inputId}
            type="text"
            autoComplete="off"
            spellCheck="true"
            maxLength={MAX_INPUT}
            placeholder={
              rehearsing ? COMPOSER_PLACEHOLDER : shared?.active ? "Send a message to everyone in shared chat" : "Send a message, or type / for commands"
            }
            aria-describedby={reasonId}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={slashOpen}
            aria-controls={slashOpen ? slashId : undefined}
            aria-activedescendant={slashOpen ? `${slashId}-${slashActive}` : undefined}
            disabled={!look.canSend}
            value={draft}
            onKeyDown={onInputKey}
            onBlur={() => setSlashClosed(true)}
            onFocus={() => setSlashClosed(false)}
            onChange={(event) => {
              setDraft(event.currentTarget.value);
              setSlashActive(0);
              setSlashClosed(false);
              if (!event.currentTarget.value.startsWith("/")) setSlashAll(false);
              if (failure) setFailure("");
            }}
          />
          <Button label="Chat" variant="primary" type="submit" disabled={!look.canSend} busy={sending} />
        </form>
        <div className="chat-foot">
          <p className="chat-reason small" id={reasonId} role="status">
            {(!signInShown && look.reason) || (look.canSend && !failure && startsWithMe(draft) ? ME_WORDS : null)}
          </p>
          <p className="chat-failure small" role="alert">
            {failure || null}
          </p>
          {showSentAs && (
            <div className="chat-sentas small">
              <Tooltip text={sentAs.full} asWritten placement="top">
                <button type="button" className="chat-sentas-info hit" aria-label="About who sends chat messages">
                  <Icon name="info" size="sm" />
                </button>
              </Tooltip>
              <span className="chat-sentas-words" title={sentAs.full}>
                {sentAs.text}
              </span>
              {!sentAs.bot && (
                <button type="button" className="chat-link" onClick={() => setUp("twitch", "#twitch")}>
                  Bot account
                </button>
              )}
              <button type="button" className="chat-link chat-sentas-hide" onClick={hideSentAs}>
                Hide
              </button>
            </div>
          )}
        </div>
      </section>
      {drawer?.kind === "chatters" && (
        <ChattersDrawer
          answer={chatters}
          loading={chattersBusy}
          talking={people}
          own={ownId}
          connection={connection}
          now={now}
          onRefresh={() => void loadChatters()}
          onOpen={(person) => {
            // The list goes; closing the card later brings focus back to the Chatters button.
            chattersButton.current?.focus();
            setDrawer({ kind: "user", person, fromChatters: true });
          }}
          onClose={() => setDrawer(null)}
          fallbackFocus={drawerFallback}
        />
      )}
      {drawer?.kind === "raid" && (
        <RaidDrawer
          key={drawer.ask?.login ?? ""}
          auth={auth}
          atCountdown={drawer.atCountdown}
          ask={drawer.ask ?? null}
          onClose={() => setDrawer(null)}
          fallbackFocus={() => usable(raidButton.current)}
        />
      )}
      {drawer?.kind === "user" && (
        <UserDrawer
          key={drawer.person.id}
          person={drawer.person}
          lines={all}
          own={drawer.person.id === ownId}
          channel={drawer.channel ?? null}
          now={now}
          moderate={moderate}
          onBack={drawer.fromChatters ? () => setDrawer({ kind: "chatters" }) : null}
          onClose={() => setDrawer(null)}
          onDialog={setDialog}
          fallbackFocus={drawerFallback}
        />
      )}
      {dialog && <ModerationDialog dialog={dialog} moderate={moderate} onDone={() => setDialog(null)} />}
      {askDialog}
    </>
  );
}
