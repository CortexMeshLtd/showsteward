/**
 * K-03's side strip: chat and events, read only, beside a tablet's buttons in landscape. Replying
 * and moderating stay on the PC.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import { Icon, ICON_NAMES, type IconName } from "@showsteward/ui";
import type { DeckRecent } from "@showsteward/protocol";
import { rovingKeys } from "../shell/roving-keys.js";
import { formatClock } from "./deck-format.js";

const iconOf = (name: string): IconName => ((ICON_NAMES as readonly string[]).includes(name) ? (name as IconName) : "bell");

export function SideStrip({ recent }: { recent: DeckRecent | null }): ReactElement {
  const [tab, setTab] = useState<"chat" | "events">("chat");
  const chatBox = useRef<HTMLDivElement>(null);
  const chat = recent?.chat ?? [];
  const events = recent?.events ?? [];

  // Newest chat at the bottom, as on the dashboard, unless someone has scrolled up to read. The newest
  // line says whether there is more: the list is cut to a length, so its length stops changing.
  const following = useRef(true);
  const newest = chat.at(-1)?.key;
  useEffect(() => {
    following.current = true;
  }, [tab]);
  useEffect(() => {
    const box = chatBox.current;
    if (box && tab === "chat" && following.current) box.scrollTop = box.scrollHeight;
  }, [newest, tab]);

  return (
    <aside className="tab-side" aria-label="Chat and events, read only">
      <div className="tabs">
        <div role="tablist" aria-label="Chat or events" onKeyDown={rovingKeys}>
          {(["chat", "events"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              id={`dk-side-${t}`}
              aria-selected={tab === t}
              tabIndex={tab === t ? 0 : -1}
              aria-controls={`dk-side-panel-${t}`}
              className={tab === t ? "on" : undefined}
              onClick={() => setTab(t)}
            >
              {t === "chat" ? "Chat" : "Events"}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <span className="small dim dk-readonly">
          <Icon name="eye" size="sm" /> Read only
        </span>
      </div>
      {tab === "chat" ? (
        <div
          className="scroll grow dk-side-list"
          role="tabpanel"
          id="dk-side-panel-chat"
          aria-labelledby="dk-side-chat"
          ref={chatBox}
          tabIndex={0}
          onScroll={(e) => {
            const box = e.currentTarget;
            following.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
          }}
        >
          {chat.length === 0 && <p className="small dim dk-side-empty">No chat yet.</p>}
          {chat.map((line) => (
            <div className="chat-line" key={line.key}>
              <div>
                {line.badge && <span className={`badge ${line.badge}`}>{line.badge}</span>}
                {line.badge && " "}
                <span className="who" style={line.colour ? { color: line.colour } : undefined}>
                  {line.name}
                </span>
                : {line.text}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="scroll grow dk-side-list" role="tabpanel" id="dk-side-panel-events" aria-labelledby="dk-side-events" tabIndex={0}>
          {events.length === 0 && <p className="small dim dk-side-empty">No events yet.</p>}
          {events.map((e) => (
            <div className="sev" key={e.id}>
              <Icon name={iconOf(e.icon)} />
              <span>
                {e.who && <b>{e.who}</b>}
                {e.who && " "}
                {e.text}
              </span>
              <time>{formatClock(e.at)}</time>
            </div>
          ))}
        </div>
      )}
      <div className="small dim dk-side-foot">To reply or moderate, use the dashboard on your PC.</div>
    </aside>
  );
}
