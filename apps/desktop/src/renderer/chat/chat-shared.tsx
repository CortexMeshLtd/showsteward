/**
 * Shared chat in the chat panel (mock-up D-35, decision record 40): the blue bar naming the other
 * channels with their pictures and holding "Show other channels", and the small tag each line
 * from another channel carries. The pictures come from the Core as data: URLs
 * (`chat.getSharedPicture`), because the window loads nothing from the internet; until one
 * arrives, or when there is none, the channel's first letter stands in.
 */
import { useEffect, useState, type ReactElement } from "react";
import type { ChatSharedState, SharedChannel } from "@showsteward/protocol";
import { Icon } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { channelNames } from "./chat-format.js";

/** Pictures already in this window, by channel id. */
const pictures = new Map<string, string>();
/** Asks on their way, so many lines from one channel ask once. */
const asking = new Map<string, Promise<void>>();
/** When an ask came back without a picture: asked again only after a minute. */
const missing = new Map<string, number>();
const RETRY_MS = 60_000;

function usePicture(id: string): string | null {
  const bridge = useBridge();
  const [picture, setPicture] = useState<string | null>(() => pictures.get(id) ?? null);
  useEffect(() => {
    const known = pictures.get(id);
    if (known) {
      setPicture(known);
      return;
    }
    const failed = missing.get(id);
    if (failed !== undefined && Date.now() - failed < RETRY_MS) return;
    let live = true;
    let ask = asking.get(id);
    if (!ask) {
      ask = bridge
        .request("chat.getSharedPicture", { id })
        .then(
          (result) => {
            if (result.picture) pictures.set(id, result.picture);
            else missing.set(id, Date.now());
          },
          () => void missing.set(id, Date.now()),
        )
        .finally(() => asking.delete(id));
      asking.set(id, ask);
    }
    void ask.then(() => {
      if (live) setPicture(pictures.get(id) ?? null);
    });
    return () => {
      live = false;
    };
  }, [bridge, id]);
  return picture;
}

/** The channel's picture, or its first letter on a colour of its own. */
export function ChannelPicture({ channel }: { channel: SharedChannel }): ReactElement {
  const picture = usePicture(channel.id);
  if (picture) return <img className="chat-src-pic" src={picture} alt="" aria-hidden="true" />;
  let sum = 0;
  for (const ch of channel.login || channel.name) sum += ch.codePointAt(0)!;
  return (
    <span className="chat-src-pic" data-tone={sum % 6} aria-hidden="true">
      {(channel.name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

/** The tag on a line from another channel: its picture and name. */
export function SourceTag({ channel }: { channel: SharedChannel }): ReactElement {
  return (
    <span className="chat-src" title={`From ${channel.name}'s chat`}>
      <ChannelPicture channel={channel} />
      {channel.name}
    </span>
  );
}

/** The blue bar while shared chat is on: who with, and "Show other channels". */
export function SharedBar({
  shared,
  hidden,
  disabled,
  onShow,
}: {
  shared: ChatSharedState;
  /** "14 messages from their chats hidden", while the switch is off. */
  hidden: string;
  disabled: boolean;
  onShow: (show: boolean) => void;
}): ReactElement {
  return (
    <div className="chat-sharedbar">
      <Icon name="users" size="sm" />
      <div className="grow">
        <b>Shared chat</b>{" "}
        {shared.showOthers ? (
          <>
            {shared.channels.length > 0 && <span className="muted">with </span>}
            {shared.channels.map((c) => (
              <span key={c.id}>
                <SourceTag channel={c} />{" "}
              </span>
            ))}
          </>
        ) : (
          <>
            {shared.channels.length > 0 && <span className="muted">with {channelNames(shared.channels)}</span>}
            <div className="small muted">{hidden}</div>
          </>
        )}
      </div>
      <label className="row chat-shared-switch">
        <span className="small">Show other channels</span>
        <input
          className="switch"
          type="checkbox"
          role="switch"
          aria-label="Show messages from other channels"
          checked={shared.showOthers}
          disabled={disabled}
          onChange={(event) => onShow(event.currentTarget.checked)}
        />
      </label>
    </div>
  );
}
