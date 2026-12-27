/**
 * Twitch's pictures in the chat panel and the compact strip (D-05, D-35; gap fixes 2026-12-22): emotes,
 * badges and cheermotes. The window loads nothing from the internet, so each picture comes from the Core
 * as a data: URL (`chat.getPicture`), asked for once per picture by every line in this window and kept
 * here (chat-pictures-format.ts PictureCache). Until a picture is in, or when there is none, the words
 * show: the emote's name, the role's badge words, the cheer as text.
 *
 * Emotes and cheermotes follow the app's theme (Appearance, <html data-theme>), and are still while Reduce
 * motion is on (<html data-motion="reduce">, or Windows' own setting when Appearance leaves it to Windows).
 */
import { useEffect, useState, useSyncExternalStore, type ReactElement } from "react";
import { CHAT_PICTURE_TOKEN, type ChatPanelEntry, type ChatPictureRequest, type ChatPictureResult, type ChatPictureTheme } from "@showsteward/protocol";
import { Badge } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { lessMotion } from "../less-motion.js";
import { readableColour } from "./chat-format.js";
import { cheerName, lineBadgeSlots, PictureCache, pictureKey, type BadgeSlot } from "./chat-pictures-format.js";

const cache = new PictureCache();
/** Asks on their way, so many lines with one picture ask once. */
const asking = new Map<string, Promise<void>>();

// ---------- the look: theme and motion ----------

const REDUCE = "(prefers-reduced-motion: reduce)";

function readLook(): string {
  const root = document.documentElement;
  const theme: ChatPictureTheme = root.dataset.theme === "light" ? "light" : "dark";
  return `${theme}/${lessMotion() ? "still" : "moving"}`;
}

/** One watcher for every line in the window. */
const lookListeners = new Set<() => void>();
let stopWatching: (() => void) | null = null;

function subscribeLook(listener: () => void): () => void {
  lookListeners.add(listener);
  if (!stopWatching) {
    const tell = (): void => {
      for (const l of [...lookListeners]) l();
    };
    const observer = new MutationObserver(tell);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-motion"] });
    const media = typeof matchMedia === "function" ? matchMedia(REDUCE) : null;
    media?.addEventListener("change", tell);
    stopWatching = () => {
      observer.disconnect();
      media?.removeEventListener("change", tell);
    };
  }
  return () => {
    lookListeners.delete(listener);
    if (lookListeners.size === 0) {
      stopWatching?.();
      stopWatching = null;
    }
  };
}

/** The theme pictures are drawn for, and whether they may move. */
export function useChatPictureLook(): { theme: ChatPictureTheme; moving: boolean } {
  const look = useSyncExternalStore(subscribeLook, readLook);
  return { theme: look.startsWith("light/") ? "light" : "dark", moving: look.endsWith("/moving") };
}

// ---------- asking the Core ----------

/** The Core's answer for one picture; null until it has come. Null `request`: nothing to ask. */
export function useChatPicture(request: ChatPictureRequest | null): ChatPictureResult | null {
  const bridge = useBridge();
  const key = request ? pictureKey(request) : null;
  const [, setAnswered] = useState(0);
  useEffect(() => {
    if (!key || !request || !cache.shouldAsk(key, Date.now())) return;
    let live = true;
    let ask = asking.get(key);
    if (!ask) {
      ask = bridge
        .request("chat.getPicture", request)
        .then(
          (answer) => cache.put(key, answer, Date.now()),
          () => cache.put(key, null, Date.now()),
        )
        .finally(() => asking.delete(key));
      asking.set(key, ask);
    }
    void ask.then(() => {
      if (live) setAnswered((n) => n + 1);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` says all there is to say about `request`, a new object each drawing.
  }, [bridge, key]);
  return key ? cache.answer(key) : null;
}

// ---------- the parts ----------

/** An emote: Twitch's picture once it is in, its name in a chip until then. */
export function EmotePicture({ part }: { part: { text: string; id: string; animated: boolean } }): ReactElement {
  const look = useChatPictureLook();
  const ok = part.id.length <= 128 && CHAT_PICTURE_TOKEN.test(part.id);
  const answer = useChatPicture(ok ? { kind: "emote", id: part.id, animated: part.animated && look.moving, theme: look.theme } : null);
  const title = `Emote: ${part.text}`;
  if (answer?.picture) return <img className="chat-emote-pic" src={answer.picture} alt={part.text} title={title} draggable={false} />;
  return (
    <span className="chat-emote" title={title}>
      {part.text}
    </span>
  );
}

/** A cheer: Twitch's picture for its prefix and tier, then the amount in the tier's colour; the plain words until the picture is in. */
export function CheerPicture({
  part,
  channel,
  background,
}: {
  part: { text: string; prefix: string; bits: number; tier: number };
  channel: string | undefined;
  background: string;
}): ReactElement {
  const look = useChatPictureLook();
  const ok = part.prefix.length <= 64 && CHAT_PICTURE_TOKEN.test(part.prefix);
  const answer = useChatPicture(
    ok ? { kind: "cheermote", prefix: part.prefix, tier: part.tier, animated: look.moving, theme: look.theme, ...(channel ? { channel } : {}) } : null,
  );
  if (!answer?.picture) return <>{part.text}</>;
  const name = cheerName(part);
  return (
    <span className="chat-cheer" title={part.text}>
      <img className="chat-cheer-pic" src={answer.picture} alt={name} draggable={false} />
      <span className="chat-cheer-bits" style={answer.colour ? { color: readableColour(answer.colour, background) } : undefined}>
        {part.bits}
      </span>
    </span>
  );
}

function TwitchBadge({ slot }: { slot: Extract<BadgeSlot, { kind: "twitch" }> }): ReactElement | null {
  const answer = useChatPicture(slot.request);
  if (answer?.picture) {
    const title = answer.title ?? slot.standIn?.title ?? slot.request.setId;
    return <img className="chat-badge-pic" src={answer.picture} alt={title} title={title} data-badge={slot.request.setId} draggable={false} />;
  }
  if (!slot.standIn) return null;
  return (
    <Badge kind={slot.standIn.kind} title={slot.standIn.title}>
      {slot.standIn.label}
    </Badge>
  );
}

/** The marks before a line's name: ShowSteward's own words, then Twitch's badges as Twitch draws them. */
export function LineBadgeMarks({ entry }: { entry: Parameters<typeof lineBadgeSlots>[0] & Pick<ChatPanelEntry, "display"> }): ReactElement {
  return (
    <>
      {lineBadgeSlots(entry).map((slot, i) =>
        slot.kind === "words" ? (
          <Badge key={i} kind={slot.badge.kind} title={slot.badge.title}>
            {slot.badge.label}
          </Badge>
        ) : (
          <TwitchBadge key={i} slot={slot} />
        ),
      )}
    </>
  );
}
