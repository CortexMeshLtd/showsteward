/** What my assistant hears of my chat, my events and my show. */
import { asksTo, gives } from "../../run/assistant-asks.js";

gives<{ messages: { from: string; text: string }[] }>("read_recent_chat", ({ messages }) => messages.map(({ from, text }) => ({ who: from, says: text })));
gives<{ events: { what: string }[] }>("read_recent_events", ({ events }) => events.map(({ what }) => ({ event: what })));

/** Of all there is to read, the running order: which of its parts is on. */
asksTo("Read the set-up", "get_setup", () => ({ args: { part: "running-order" } }));
gives<{ running: { show: { name: string }; part: { name: string; number: number }; parts: number } | null }>("get_setup", ({ running }) =>
  running
    ? [
        { what: "Show running", is: running.show.name },
        { what: "Part", is: running.part.name },
        { what: "Number", is: `${running.part.number} of ${running.parts}` },
      ]
    : [{ what: "Show running", is: "No" }],
);
