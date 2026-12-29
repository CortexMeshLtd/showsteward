/**
 * The Chatters panel (D-24-panels): the Chatters drawer's list (D-10, chat/chatters-list.tsx) kept in sight, with the
 * same search, counts and words. A click on somebody opens their card (D-09) in the Chat panel when it is on the
 * dashboard (`openPersonCard`, as Activity does), or else a card of its own (D-48's RegularDrawer). Before Twitch is
 * connected it offers Connect Twitch (D-25).
 *
 * A dashboard panel ("Add a panel", D-24). Twitch's list is the window's (chatters-feed.ts, asked every two minutes and
 * again when the panel opens or Refresh is pressed); who has talked comes from the window's chat lines and Viewers.
 */
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactElement } from "react";
import type { RegularWho, TwitchAuthState } from "@showsteward/protocol";
import { Button } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { isOtherChannel } from "../chat/chat-format.js";
import { talkers, type Talker } from "../chat/chat-people.js";
import type { ChatStore } from "../chat/chat-store.js";
import { ChattersList } from "../chat/chatters-list.js";
import type { ChattersFeed } from "../chat/chatters-feed.js";
import { useNow } from "../connections/use-now.js";
import { openPersonCard, RegularDrawer } from "../regulars/person-card.js";
import { channelSignedIn, ConnectTwitch } from "./ads-panel.js";
import { PanelHead } from "./panel-frame.js";

/** Who the list is made of: who has talked in this window's chat lines, and the streamer, who is never in Watching. */
export function useChatters({ auth, chat, feed }: { auth: TwitchAuthState | null; chat: ChatStore; feed: ChattersFeed }): {
  talking: readonly Talker[];
  own: string | null;
  signedIn: boolean | null;
  now: number;
} {
  const version = useSyncExternalStore(chat.subscribe, chat.getVersion);
  // Other channels' viewers in shared chat are not in your chat (D-35).
  const talking = useMemo(
    () => talkers(chat.lines.order.map((key) => chat.lines.byKey.get(key)!).filter((l) => !isOtherChannel(l))),
    // The store changes in place; its version says when.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chat, version],
  );
  const own = auth?.broadcaster.status === "signed-in" ? (auth.broadcaster.account?.userId ?? null) : null;
  // "2m ago" moves on while the list shows.
  const now = useNow(30_000);
  const { canAsk, load } = feed;
  // Fresh when it opens, as the drawer is.
  useEffect(() => {
    if (canAsk) void load();
  }, [canAsk, load]);
  return { talking, own, signedIn: channelSignedIn(auth), now };
}

export function ChattersPanel({
  connection,
  auth,
  chat,
  feed,
}: {
  connection: ConnectionState | null;
  auth: TwitchAuthState | null;
  chat: ChatStore;
  feed: ChattersFeed;
}): ReactElement {
  const { talking, own, signedIn, now } = useChatters({ auth, chat, feed });
  const [card, setCard] = useState<RegularWho | null>(null);
  const { canAsk, load } = feed;
  const refresh = (): void => void load();

  return (
    <section className="panel chatters-panel live-data" aria-labelledby="chatters-panel-title">
      {/* UX-009: one row; narrow, Refresh moves into the More menu, named the same. */}
      <PanelHead
        titleId="chatters-panel-title"
        title="Chatters"
        actions={
          canAsk
            ? [
                {
                  key: "refresh",
                  priority: 10,
                  render: () => (
                    <Button label="Refresh" icon="refresh" iconOnly title="Refresh" variant="ghost" size="sm" disabled={feed.busy} onClick={refresh} />
                  ),
                  menu: () => [{ label: "Refresh", icon: "refresh", onSelect: refresh }],
                },
              ]
            : []
        }
      />
      {signedIn === false ? (
        <ConnectTwitch icon="users" title="Connect Twitch to see who is in chat" auth={auth} />
      ) : (
        <div className="panel-body chatters-panel-body">
          <ChattersList
            answer={feed.answer}
            loading={feed.busy}
            talking={talking}
            own={own}
            now={now}
            connection={connection}
            onOpen={(person) => {
              const who = { id: person.id, login: person.login, name: person.name };
              if (!openPersonCard(who)) setCard(who);
            }}
          />
        </div>
      )}
      {card && <RegularDrawer key={card.id} who={card} onClose={() => setCard(null)} />}
    </section>
  );
}
