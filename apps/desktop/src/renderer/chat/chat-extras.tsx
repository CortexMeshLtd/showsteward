/**
 * D-30's two parts of the Chat panel: the pinned message bar at the top (with Unpin) and the
 * on-stream bar at the bottom (with Hide), and what the message menu's "Pin message" and "Show on
 * stream" do. The Core keeps both: `chat.pinned` (only the pin ShowSteward made itself, since
 * Twitch sends no event for pins) and `chatHighlight.state`.
 *
 * Decision record 61: "Show on stream" refused because the scene on air has no overlay says the Core's
 * words with "Give it a layout", which opens Overlay layouts in the Studio. A message already showing
 * when that happens gets D-30's "Not on stream: this scene has no overlay", with X-20's menu of
 * layouts, or Put it back when its layout's source was taken out.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import type { ChatHighlightState, ChatPanelEntry, ChatPinState, ObsSourceCheck, ObsWindowState, OverlayLayoutsState } from "@showsteward/protocol";
import { Badge, Banner, Button, Icon, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { ensureWords } from "../connections/connections-format.js";
import { noOverlayLook } from "../dashboard/overlay-scene-format.js";
import { OnAirFix, useOnAirDialog } from "../dashboard/overlay-scene-ui.js";
import { layoutRoute } from "../overlays/layouts-format.js";
import type { LayoutsData } from "../overlays/overlay-frame.js";
import { GiveLayoutMenu } from "../states/layout-overlay.js";
import { displayName, hidesIn, lineBadges, nameColour, notOnStream, onStreamWords, pinnedLine } from "./chat-format.js";
import { useAllowOnTwitch } from "./chat-tools.js";
import { whyNot } from "../shell/why-not.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";

export interface ChatExtras {
  pinned: ChatPinState["pinned"];
  highlight: ChatHighlightState | null;
  pin(entry: ChatPanelEntry): Promise<void>;
  unpin(): Promise<void>;
  show(entry: ChatPanelEntry): Promise<void>;
  hide(): Promise<void>;
  /** "Showing on stream, bottom left": the spot was added by the last Show on stream. */
  placed: string | null;
  dismissPlaced(): void;
}

/** The pin and the highlight, and the menu's actions with their toasts. `layouts`: the overlay layouts, read when an answer comes. */
export function useChatExtras(layouts: OverlayLayoutsState | null = null): ChatExtras {
  const bridge = useBridge();
  const toaster = useToaster();
  const allow = useAllowOnTwitch();
  const pinState = useTopic("chat.pinned");
  const highlight = useTopic("chatHighlight.state");
  const [placed, setPlaced] = useState<string | null>(null);
  // Read when "Show on stream" answers, not when it was pressed.
  const layoutsNow = useRef(layouts);
  layoutsNow.current = layouts;

  // The note about where the spot went stays while that message shows.
  const shown = highlight?.current ?? null;
  useEffect(() => {
    if (!shown) setPlaced(null);
  }, [shown]);

  return {
    pinned: pinState?.pinned ?? null,
    highlight,
    placed,
    dismissPlaced: () => setPlaced(null),
    async pin(entry) {
      const messageId = entry.messageIds[0];
      if (!messageId) return;
      try {
        const result = await bridge.request("chat.pin", { messageId });
        if (result.ok) toaster.show({ kind: "done", title: result.done });
        else {
          const feature = result.feature;
          toaster.show({
            kind: "problem",
            title: "Couldn't pin it",
            text: result.reason,
            ...(feature ? { action: { label: "Allow on Twitch", run: () => void allow(feature) } } : {}),
          });
        }
      } catch (err) {
        toaster.show({ kind: "problem", title: "Couldn't pin it", text: whyNot(err, NO_ANSWER) });
      }
    },
    async unpin() {
      try {
        const result = await bridge.request("chat.unpin", {});
        if (result.ok) toaster.show({ kind: "done", title: result.done });
        else toaster.show({ kind: "problem", title: "Couldn't unpin it", text: result.reason });
      } catch (err) {
        toaster.show({ kind: "problem", title: "Couldn't unpin it", text: whyNot(err, NO_ANSWER) });
      }
    },
    async show(entry) {
      const messageId = entry.messageIds[0];
      if (!messageId) return;
      try {
        const result = await bridge.request("chatHighlight.show", { messageId });
        if (!result.ok) {
          // The Core's own reason; when the scene on air has no overlay, the way to give it one.
          const noOverlay = noOverlayLook(layoutsNow.current) !== null;
          toaster.show({
            kind: "problem",
            title: "Couldn't show it",
            text: result.reason,
            ...(noOverlay ? { action: { label: "Give it a layout", run: () => void bridge.windows.open("studio", layoutRoute()) } } : {}),
          });
          return;
        }
        if (result.placed) setPlaced(result.where ?? "bottom left");
        else toaster.show({ kind: "done", title: result.done });
      } catch (err) {
        toaster.show({ kind: "problem", title: "Couldn't show it", text: whyNot(err, NO_ANSWER) });
      }
    },
    async hide() {
      try {
        await bridge.request("chatHighlight.hide", {});
        toaster.show({ kind: "done", title: "Hidden from stream" });
      } catch (err) {
        toaster.show({ kind: "problem", title: "Couldn't hide it", text: whyNot(err, NO_ANSWER) });
      }
    },
  };
}

/** D-30: the pinned message, at the top of the panel, with Unpin. */
export function PinBar({
  pinned,
  background,
  onUnpin,
}: {
  pinned: NonNullable<ChatPinState["pinned"]>;
  background: string;
  onUnpin: () => void;
}): ReactElement {
  const entry = pinned.entry;
  return (
    <div className="chat-pinbar" role="status">
      <Icon name="pin" size="sm" />
      <div className="grow">
        <div className="small muted">{pinnedLine(pinned)}</div>
        <div className="chat-pinned-words">
          {lineBadges(entry).map((b, i) => (
            <Badge key={i} kind={b.kind} title={b.title}>
              {b.label}
            </Badge>
          ))}
          <span className="chat-who" style={{ color: nameColour(entry, background) }}>
            {displayName(entry)}
          </span>
          {": "}
          {entry.text}
        </div>
      </div>
      <Button variant="ghost" size="sm" label="Unpin" onClick={onUnpin} />
    </div>
  );
}

/** "Hides in 0:24", counting down each second; "Stays until you hide it" without an auto-hide time. */
function HidesIn({ hideAt }: { hideAt: number | null }): ReactElement {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (hideAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hideAt]);
  return <span className="small muted num chat-hides-in">{hidesIn(hideAt, now)}</span>;
}

/**
 * D-30: the message on stream, above the message box, with Hide. The first time a spot is added it
 * says where, with a way to the layout editor; if the overlay is not in the scene on air, it says so.
 */
export function HighlightBar({
  current,
  placed,
  obs,
  sources,
  layouts,
  onHide,
  onMove,
  row = true,
}: {
  current: NonNullable<ChatHighlightState["current"]>;
  placed: string | null;
  obs: ObsWindowState | null;
  sources: ObsSourceCheck | null;
  /** The overlay layouts (decision record 61); null where the window has none. */
  layouts: LayoutsData | null;
  onHide: () => void;
  onMove: () => void;
  /** Its own row, "On stream: … Hide"; left out while the chat's state bars are one strip of chips (UX-012), which has it. */
  row?: boolean;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const onAirDialog = useOnAirDialog(layouts);
  const missing = notOnStream(obs, sources, layouts?.state ?? null);
  const scene = obs?.currentScene ?? null;
  const putBack = async (): Promise<void> => {
    if (!scene) return;
    try {
      const words = ensureWords(await bridge.request("obs.ensureSources", { scenes: [{ sceneUuid: scene.uuid }] }), "Back in place");
      toaster.show(words.ok ? { kind: "done", title: words.title } : { kind: "problem", title: "Not put back", text: words.problem });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not put back", text: whyNot(err, NO_ANSWER) });
    }
  };
  return (
    <div className="chat-onstream-wrap">
      {placed && (
        <div className="card row chat-placed" role="status">
          <Icon name="check" className="good" />
          <div className="grow">
            <b>Showing on stream, {placed}</b>
            <div className="small muted">
              That's where chat highlights go until you move them.{" "}
              <button type="button" className="chat-link" onClick={onMove}>
                Move it in Overlay layouts
              </button>
            </div>
          </div>
        </div>
      )}
      {onAirDialog.dialog}
      {missing?.look && layouts?.state ? (
        // Decision record 61: the Banner's own markup, with a name for the plan suite.
        <div className="banner warn" data-testid="d30-no-overlay">
          <Icon name="tv" />
          <div className="grow">
            <b>{missing.title}</b>
            <span>{missing.text}</span>
          </div>
          <div className="actions">
            {missing.look.problem?.kind === "taken-out" ? (
              <OnAirFix problem={missing.look.problem} layouts={layouts} testId="d30-put-back" onPutBack={onAirDialog.open} />
            ) : (
              <GiveLayoutMenu scene={missing.look.scene} state={layouts.state} settle={layouts.settle} />
            )}
          </div>
        </div>
      ) : (
        missing && (
          <Banner
            tone="warn"
            icon="tv"
            title={missing.title}
            text={missing.text}
            asWritten
            actions={scene ? <Button size="sm" label="Put it back" onClick={() => void putBack()} /> : undefined}
          />
        )
      )}
      {row && <OnStreamRow current={current} onHide={onHide} />}
    </div>
  );
}

/** D-30's row: the message on stream, how long until it hides, and Hide. */
export function OnStreamRow({ current, onHide }: { current: NonNullable<ChatHighlightState["current"]>; onHide: () => void }): ReactElement {
  return (
    <div className="chat-onstream">
      <Icon name="tv" size="sm" />
      {/* Read out when it changes; the countdown beside it is not. */}
      <span className="grow truncate" role="status">
        <b>On stream{current.test ? " (test)" : ""}:</b> {onStreamWords(current.entry)}
      </span>
      <HidesIn hideAt={current.hideAt} />
      <Button size="sm" label="Hide" onClick={onHide} />
    </div>
  );
}
