/**
 * The Chatters icon and its panel (D-66): who is in chat, as the Chatters panel lists them (D-10), with a search and
 * each person's menu: their card, a note, a shoutout, timeout, warn, ban, VIP and moderator. Their card opens in the
 * Chat panel when it is on the dashboard, or else on its own; a dialog opens over the panel, which stays.
 */
import { useState, type ReactElement } from "react";
import { createPortal } from "react-dom";
import { Button, RailItem, RailPanel, useRailPanel } from "@showsteward/ui";
import type { ConnectionState } from "../../../bridge/api.js";
import { ChattersList, type ChattersListProps } from "../../chat/chatters-list.js";
import { ModerationDialog, personMenu, useModerate, type DialogKind, type Person } from "../../chat/chat-tools.js";
import { openPersonCard, RegularDrawer } from "../../regulars/person-card.js";
import { ConnectTwitch } from "../ads-panel.js";
import { useChatters } from "../chatters-panel.js";
import type { PanelData } from "../panels.js";
import type { ToolProps } from "./tool.js";

export function ChattersTool({ data }: ToolProps): ReactElement {
  const { auth, chat, chatters: feed } = data;
  const panel = useRailPanel("chatters");
  const moderate = useModerate();
  const [card, setCard] = useState<{ who: Person; note: boolean } | null>(null);
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  /** A note is written on the card drawn here, which opens with its box ready. */
  const openCard = (who: Person, note = false): void => {
    if (note || !openPersonCard(who)) setCard({ who, note });
    panel.close("moved");
  };
  return (
    <>
      <RailItem label="Chatters" icon="users" panel={panel} />
      <RailPanel
        panel={panel}
        title="Chatters"
        icon="users"
        width={320}
        height={auth?.broadcaster.status === "signed-in" ? 480 : undefined}
        className="rail-chatters"
        actions={
          feed.canAsk && (
            <Button label="Refresh" title="Refresh" icon="refresh" iconOnly variant="ghost" size="sm" disabled={feed.busy} onClick={() => void feed.load()} />
          )
        }
      >
        <ChattersBody
          connection={data.connection}
          auth={auth}
          chat={chat}
          feed={feed}
          onOpen={(person) => openCard(person)}
          menu={(person, roles) =>
            personMenu({
              person,
              roles,
              onProfile: () => openCard(person),
              onNote: () => openCard(person, true),
              onDialog: setDialog,
              moderate,
            })
          }
        />
      </RailPanel>
      {dialog && <ModerationDialog dialog={dialog} moderate={moderate} onDone={() => setDialog(null)} />}
      {card &&
        createPortal(
          <div className="rail-card">
            <RegularDrawer key={card.who.id} who={card.who} focusNote={card.note} onClose={() => setCard(null)} fallbackFocus={() => panel.button.current} />
          </div>,
          document.body,
        )}
    </>
  );
}

/** Only while the panel is open, so Twitch is asked as it opens. */
function ChattersBody({
  connection,
  auth,
  chat,
  feed,
  onOpen,
  menu,
}: { connection: ConnectionState | null; feed: PanelData["chatters"] } & Pick<PanelData, "auth" | "chat"> &
  Pick<ChattersListProps, "onOpen" | "menu">): ReactElement {
  const { talking, own, signedIn, now } = useChatters({ auth, chat, feed });
  if (signedIn === false) return <ConnectTwitch icon="users" title="Connect Twitch to see who is in chat" auth={auth} />;
  return (
    <div className="rail-pad">
      <ChattersList answer={feed.answer} loading={feed.busy} talking={talking} own={own} now={now} connection={connection} onOpen={onOpen} menu={menu} />
    </div>
  );
}
