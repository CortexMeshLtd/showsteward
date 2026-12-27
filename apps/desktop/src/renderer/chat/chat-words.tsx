/**
 * The sender and the words of a chat message, as every line of the Chat panel and the compact strip draws
 * them: the badges, the name, and the message with Twitch's emotes and cheermotes as pictures (chat-pictures.tsx).
 */
import type { ReactElement } from "react";
import type { ChatPanelEntry } from "@showsteward/protocol";
import { displayName, lineHighlight, lineParts, nameColour } from "./chat-format.js";
import { CheerPicture, EmotePicture, LineBadgeMarks } from "./chat-pictures.js";

export function LineWords({ entry, background }: { entry: ChatPanelEntry; background: string }): ReactElement {
  const colour = nameColour(entry, background);
  const action = entry.display?.isAction === true;
  // D-05: "mossy_owl followed", "alexplays gifted 5 subs to the community", with what they wrote under it.
  if (entry.event)
    return (
      <>
        {entry.user && (
          <>
            {(entry.event.kind !== "follow" || entry.test) && <LineBadgeMarks entry={entry} />}
            {/* A follow is a quiet grey line, as D-05 draws it; the name keeps its colour on the highlighted ones. */}
            <span className="chat-who" style={entry.event.kind === "follow" ? undefined : { color: colour }}>
              {displayName(entry)}
            </span>{" "}
          </>
        )}
        <span className="chat-event-words">{entry.event.words}</span>
        {entry.text && <span className="chat-event-says">{entry.text}</span>}
      </>
    );
  const highlight = lineHighlight(entry);
  return (
    <>
      {highlight && (
        <span className="chip chat-hl-chip" title={highlight.title}>
          {highlight.label}
        </span>
      )}
      <LineBadgeMarks entry={entry} />
      <span className="chat-who" style={{ color: colour }}>
        {displayName(entry)}
      </span>
      {action ? (
        " "
      ) : (
        <span className="chat-sep" aria-hidden="true">
          {": "}
        </span>
      )}
      <span className="chat-text" style={action ? { color: colour } : undefined}>
        {lineParts(entry).map((part, i) => {
          switch (part.kind) {
            case "emote":
              return <EmotePicture key={i} part={part} />;
            case "cheermote":
              return <CheerPicture key={i} part={part} channel={entry.display?.channelId} background={background} />;
            case "mention":
              return (
                <span key={i} className="chat-mention">
                  {part.text}
                </span>
              );
            case "text":
              return part.text;
          }
        })}
      </span>
    </>
  );
}
