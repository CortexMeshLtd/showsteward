/** The chat filters' own switches, by the names on their page: other parts' chat is caught by them too. */
import { FILTERS, switchFilter } from "../../../../apps/desktop/src/renderer/chat-filters/chat-filters-format.js";
import { CHAT_FILTER_IDS } from "../../../../packages/protocol/src/index.js";
import { aSwitch } from "../../run/by-name.js";

for (const id of CHAT_FILTER_IDS)
  aSwitch(
    FILTERS[id].name,
    async (client) => (await client.request("chatFilters.get", {})).settings[id].on,
    (client, on) => client.request("chatFilters.save", switchFilter(id, on)),
  );

/** Whom they leave alone, on the same page. */
for (const [words, who] of [
  ["VIPs", "vips"],
  ["Subscribers", "subscribers"],
] as const)
  aSwitch(
    words,
    async (client) => (await client.request("chatFilters.get", {})).settings.leaveAlone[who],
    (client, on) => client.request("chatFilters.save", { leaveAlone: { [who]: on } }),
  );
