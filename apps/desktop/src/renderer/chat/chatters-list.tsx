/**
 * D-10's list of who is in chat, shared by the Chat panel's Chatters drawer, the Chatters panel (D-24-panels) and the Chatters icon's (D-66):
 * "Find someone", the line with Twitch's count ("143 people are in chat. 31 have talked this stream."), "Chatting"
 * with each person's messages, last line and how long ago, and "Watching": the rest of Twitch's list.
 *
 * While the channel is live, who has talked and their message counts are the Viewers records' for this stream
 * (`regulars.talkedThisStream`), asked again whenever Viewers changes; the last line, roles, "new" and how long ago
 * come from the chat panel's lines while it still holds them, and are left out when it doesn't. While not live, with
 * no channel, during a rehearsal, or before the Core has answered, the list is the chat panel's own lines, worded
 * "talked recently" (Viewers counts messages only while live).
 */
import { useEffect, useState, type ReactElement } from "react";
import { REGULARS_LIMITS, type ChatChattersResult, type Chatter, type RegularsTalked, type ViewerRole } from "@showsteward/protocol";
import { Badge, Banner, Button, Drawer, Icon, MenuButton, type MenuItem } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { agoShort, chatting, chattersSummary, KNOWN_BOTS, matches, messagesWords, peopleCount, watchers, type Talker } from "./chat-people.js";
import { Avatar, useAllowOnTwitch, type Person } from "./chat-tools.js";

const SHOWN_WATCHING = 200;

const ROLE_BADGE = { moderator: ["mod", "mod"], vip: ["vip", "vip"], subscriber: ["sub", "sub"] } as const;

/**
 * Viewers' answer for who has talked this stream, asked again when Viewers changes (`regulars.state`'s version), the
 * stream starts or ends, or the search changes. Null while the Core is not there or has not answered.
 */
export function useTalkedThisStream(connection: ConnectionState | null, find: string): RegularsTalked | null {
  const bridge = useBridge();
  const connected = connection === "connected";
  const version = useTopic("regulars.state")?.version ?? -1;
  const live = useTopic("stream.live")?.live ?? null;
  const [answer, setAnswer] = useState<RegularsTalked | null>(null);
  const asked = find.trim().slice(0, REGULARS_LIMITS.find);
  useEffect(() => {
    if (!connected) return;
    // An answer that comes after the next question is thrown away (lesson 18).
    let current = true;
    bridge.request("regulars.talkedThisStream", { find: asked }).then(
      (got) => current && setAnswer(got),
      () => current && setAnswer(null),
    );
    return () => {
      current = false;
    };
  }, [bridge, connected, version, live, asked]);
  // Lesson 10: what the Core said before the connection went is not what is true now.
  return connected ? answer : null;
}

export interface ChattersListProps {
  /** Twitch's list (Get Chatters), kept by the window (chatters-feed.ts). */
  answer: ChatChattersResult | null;
  /** Twitch's list is being asked for. */
  loading: boolean;
  /** Who has talked in the chat panel's lines (chat-people.ts talkers), other channels' viewers left out. */
  talking: readonly Talker[];
  /** The streamer's own id: never in Watching. */
  own: string | null;
  now: number;
  connection: ConnectionState | null;
  onOpen: (person: Person) => void;
  /** A "More for …" menu on each row (the icon's panel, D-66). `roles`: null when they aren't known here. */
  menu?: (person: Person, roles: readonly ViewerRole[] | null) => MenuItem[];
}

export function ChattersList({ answer, loading, talking, own, now, connection, onOpen, menu }: ChattersListProps): ReactElement {
  const [search, setSearch] = useState("");
  const allow = useAllowOnTwitch();
  const talked = useTalkedThisStream(connection, search);
  const list: readonly Chatter[] = answer?.ok ? answer.chatters : [];
  const people = chatting(talked, talking, search);
  const quiet = watchers(list, people.rows, own).filter((c) => matches(search, c.login, c.displayName));
  const total = answer?.ok ? answer.total : null;
  /** The row, with its menu beside it where there is one. */
  const withMenu = (person: Person, roles: readonly ViewerRole[] | null, row: ReactElement): ReactElement =>
    menu ? (
      <div key={person.id} className="chat-person">
        {row}
        <MenuButton
          label={`More for ${person.name}`}
          heading={person.name}
          trigger={<Button label={`More for ${person.name}`} title={`More for ${person.name}`} asWritten icon="more" iconOnly variant="ghost" size="sm" />}
          items={() => menu(person, roles)}
        />
      </div>
    ) : (
      row
    );
  return (
    <div className="chatters-list" data-counts={people.thisStream ? "stream" : "recent"}>
      <div className="search">
        <Icon name="search" size="sm" />
        <input
          className="input"
          placeholder="Find someone"
          aria-label="Find someone"
          value={search}
          maxLength={REGULARS_LIMITS.find}
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
      </div>
      {answer && !answer.ok && (
        <Banner
          tone="warn"
          title="Twitch did not say who is in chat"
          text={answer.reason}
          asWritten
          actions={answer.feature ? <Button size="sm" label="Allow on Twitch" onClick={() => void allow(answer.feature!)} /> : undefined}
        />
      )}
      <p className="small muted chatters-summary">{chattersSummary(total, loading, people)}</p>
      <h4 className="chatters-chatting-head">Chatting · {peopleCount(people.found)}</h4>
      {people.rows.length > 0 && (
        <div className="list chat-people chatters-chatting">
          {people.rows.map((t) => {
            const person = { id: t.id, login: t.login, name: t.name };
            return withMenu(
              person,
              t.lastAt === null ? null : t.roles,
              <button key={t.id} type="button" className="item hover" data-person={t.id} onClick={() => onOpen(person)}>
                <Avatar name={t.name} size="sm" />
                <span className="grow">
                  <span className="t">
                    {t.name}{" "}
                    {t.roles
                      .flatMap((r) => (r in ROLE_BADGE ? [ROLE_BADGE[r as keyof typeof ROLE_BADGE]] : []))
                      .map(([label, kind]) => (
                        <Badge key={label} kind={kind}>
                          {label}
                        </Badge>
                      ))}
                    {t.firstTime && (
                      <Badge kind="new" title="Their first message in your chat is in the chat panel">
                        new
                      </Badge>
                    )}
                  </span>
                  {t.lastText && <span className="s truncate">{t.lastText}</span>}
                </span>
                <span className="small dim chat-people-when">
                  <span className="chatters-msgs">{messagesWords(t.messages)}</span>
                  {t.lastAt !== null && (
                    <>
                      <br />
                      <span className="chatters-ago">{agoShort(t.lastAt, now)}</span>
                    </>
                  )}
                </span>
              </button>,
            );
          })}
        </div>
      )}
      {people.found > people.rows.length && (
        <p className="small dim">{`Showing ${peopleCount(people.rows.length)} of ${peopleCount(people.found)}. Find someone to see the rest.`}</p>
      )}
      {answer?.ok && (
        <>
          <h4 className="chatters-watching-head">Watching · {peopleCount(quiet.length)}</h4>
          {quiet.length > 0 && (
            <div className="list chat-people chatters-watching">
              {quiet.slice(0, SHOWN_WATCHING).map((c) => {
                const person = { id: c.id, login: c.login, name: c.displayName || c.login };
                return withMenu(
                  person,
                  null,
                  <button key={c.id} type="button" className="item hover" data-person={c.id} onClick={() => onOpen(person)}>
                    <Avatar name={person.name} size="sm" />
                    <span className="grow t">
                      {person.name} {KNOWN_BOTS.has(c.login.toLowerCase()) && <Badge>bot</Badge>}
                    </span>
                  </button>,
                );
              })}
            </div>
          )}
          {quiet.length > SHOWN_WATCHING && (
            <p className="small dim">{`Showing ${SHOWN_WATCHING} of ${peopleCount(quiet.length)}. Find someone to see the rest.`}</p>
          )}
        </>
      )}
    </div>
  );
}

/** D-10: the list in a drawer, opened from the Chat panel's Chatters. */
export function ChattersDrawer({
  onRefresh,
  onClose,
  fallbackFocus,
  ...list
}: ChattersListProps & {
  onRefresh: () => void;
  onClose: () => void;
  fallbackFocus: () => HTMLElement | null;
}): ReactElement {
  return (
    <Drawer
      title="Chatters"
      id="chat-chatters"
      onClose={onClose}
      fallbackFocus={fallbackFocus}
      aside={
        <button type="button" className="btn ghost icon sm" aria-label="Refresh" title="Refresh" disabled={list.loading} onClick={onRefresh}>
          <Icon name="refresh" size="sm" />
        </button>
      }
    >
      <ChattersList {...list} />
    </Drawer>
  );
}
