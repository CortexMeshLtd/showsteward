/** Chat's settings, lists and buttons, by the words on them (run/by-name.ts). */
import {
  AUTOMOD_LEVELS,
  CAPITALS_PERCENT,
  CAPITALS_SHORTEST,
  CHAT_FILTER_LIMITS,
  CHAT_FILTER_TIMEOUTS,
  CHAT_HIGHLIGHT_WIDGET,
  parseChatHighlightSettings,
  PERMIT_SECONDS,
  SAY_WHY,
  STEP_FEATURES,
  SWEAR_LEVELS,
  type ChatFilterSave,
  type ChatFilterSettings,
  type ChatModes,
  type FamilyPartId,
  type PlayerWidget,
} from "../../../../packages/protocol/src/index.js";
import {
  AUTOMOD_LABELS,
  automodLine,
  blockedLine,
  familyLine,
  LEVELS,
  minutes,
  SAY_WHY_LABELS,
  STEP_TITLES,
  stepLabel,
} from "../../../../apps/desktop/src/renderer/chat-filters/chat-filters-format.js";
import { aList, aSwitch, button, list, setting } from "../../run/by-name.js";
import { alsoSays } from "../../run/telling.js";
import { lasting } from "../../run/twitch-sent.js";
import type { Client } from "../../run/world.js";

// ------------------------------------------------------------ the chat filters

const filters = async (client: Client): Promise<ChatFilterSettings> => (await client.request("chatFilters.get", {})).settings;
const save = (client: Client, change: ChatFilterSave): Promise<unknown> => client.request("chatFilters.save", change);
const filterSwitch = (words: string, get: (now: ChatFilterSettings) => boolean, change: (on: boolean) => ChatFilterSave): void =>
  aSwitch(
    words,
    async (client) => get(await filters(client)),
    (client, on) => save(client, change(on)),
  );
/** One of a few: the words the page has for each. */
const choice = <T>(
  words: string,
  all: readonly T[],
  label: (one: T) => string,
  get: (now: ChatFilterSettings) => T,
  change: (to: T, now: ChatFilterSettings) => ChatFilterSave,
): void =>
  setting(words, {
    get: async (world) => label(get(await filters(await world.client()))),
    set: async (world, to) => {
      const it = all.find((one) => label(one) === to);
      if (it === undefined) throw new Error(`"${words}" has no "${to}". There are: ${all.map(label).join(" · ")}`);
      const client = await world.client();
      return save(client, change(it, await filters(client)));
    },
  });

filterSwitch(
  "Cover swear words",
  (now) => now.cover,
  (cover) => ({ cover }),
);
filterSwitch(
  "Catch links written to get round this",
  (now) => now.links.disguised,
  (disguised) => ({ links: { disguised } }),
);
// The card on the page and the filter's own page call it differently.
for (const words of ["How strict about swearing", "How strict"])
  choice(
    words,
    SWEAR_LEVELS,
    (level) => LEVELS[level].label,
    (now) => now.swearing.level,
    (level) => ({ swearing: { level } }),
  );
choice(
  "How long they have",
  PERMIT_SECONDS,
  minutes,
  (now) => now.links.permitSeconds,
  (permitSeconds) => ({ links: { permitSeconds } }),
);
choice(
  "How much of the message",
  CAPITALS_PERCENT,
  (value) => (value === 100 ? "All of it" : `More than ${value}%`),
  (now) => now.capitals.percent,
  (percent) => ({ capitals: { percent } }),
);
choice(
  "Leave short messages alone",
  CAPITALS_SHORTEST,
  (value) => `Shorter than ${value} letters`,
  (now) => now.capitals.shortest,
  (shortest) => ({ capitals: { shortest } }),
);
choice(
  "Say why in chat",
  SAY_WHY,
  (value) => SAY_WHY_LABELS[value],
  (now) => now.sayWhy,
  (sayWhy) => ({ sayWhy }),
);
STEP_TITLES.forEach((title, i) =>
  choice(
    title,
    CHAT_FILTER_TIMEOUTS,
    stepLabel,
    (now) => now.steps[i]!,
    (to, { steps }) => ({ steps: steps.map((one, j) => (j === i ? to : one)) as ChatFilterSettings["steps"] }),
  ),
);
setting("Most emotes in one message", {
  get: async (world) => String((await filters(await world.client())).emotes.most),
  set: async (world, to) => save(await world.client(), { emotes: { most: Number(to) } }),
});

list("Sites anyone can link to", {
  has: async (world) => (await filters(await world.client())).links.sites,
  add: async (world, site) => {
    const client = await world.client();
    return save(client, { links: { sites: [...(await filters(client)).links.sites, site] } });
  },
  takeOff: async (world, site) => {
    const client = await world.client();
    return save(client, { links: { sites: (await filters(client)).links.sites.filter((one) => one !== site) } });
  },
});
list("Never catch", {
  has: async (world) => (await filters(await world.client())).swearing.never,
  add: async (world, word) => {
    const client = await world.client();
    return save(client, { swearing: { never: [...(await filters(client)).swearing.never, word] } });
  },
  takeOff: async (world, word) => {
    const client = await world.client();
    return save(client, { swearing: { never: (await filters(client)).swearing.never.filter((one) => one !== word) } });
  },
});

/** On the page of each filter; the one a story speaks of is Links. */
setting("What ShowSteward says", {
  get: async (world) => (await filters(await world.client())).links.says,
  set: async (world, says) => save(await world.client(), { links: { says } }),
});
/** "[100 other sites]": as full as the list gets. */
setting("Sites anyone can link to", {
  get: async (world) => {
    const { sites } = (await filters(await world.client())).links;
    return sites.length === CHAT_FILTER_LIMITS.maxSites ? FULL : sites.join(", ");
  },
  set: async (world, to) => {
    const sites = to === FULL ? Array.from({ length: CHAT_FILTER_LIMITS.maxSites }, (_, i) => `site-${i + 1}.com`) : to.split(", ");
    return save(await world.client(), { links: { sites } });
  },
});
const FULL = "[100 other sites]";

aSwitch(
  "!permit name",
  async (client) => (await client.request("chatFilters.get", {})).permit.on,
  (client, enabled) => client.request("builtinCommands.save", { id: "permit", enabled }),
);
button("Keep the built-in", async (world) => {
  const client = await world.client();
  const { clash } = (await client.request("chatFilters.get", {})).permit;
  if (!clash) throw new Error("None of my commands has the name of !permit");
  return client.request("builtinCommands.resolveClash", { id: "permit", word: clash.word, keep: "builtin" });
});

// ------------------------------------------------------------ family friendly

/** Its line under that switch, and what stands beside the same thing further down the page. */
const PARTS: Record<string, FamilyPartId> = { AutoMod: "automod", "Blocked words": "blocked-words" };
alsoSays(async (world, name) => {
  const part = PARTS[name];
  if (!part) return undefined;
  const { family, automod, blockedWords } = await (await world.client()).request("chatFilters.get", {});
  const { text, reason } = familyLine(
    family.parts.find(({ id }) => id === part)!,
    family.on,
  );
  return [text, reason, part === "automod" ? automodLine(automod, family.on) : blockedLine(blockedWords)];
});
/** Beside each line of it that I have changed since. */
button("Put it back on", async (world) => {
  const client = await world.client();
  const { on, parts } = (await client.request("chatFilters.get", {})).family;
  const changed = parts.filter((part) => familyLine(part, on).offer === "put-back");
  if (changed.length === 0) throw new Error("Nothing of family friendly has been changed since");
  for (const { id } of changed) await client.request("chatFilters.retryFamily", { part: id });
});
setting("AutoMod", {
  get: async (world) => {
    const { level } = (await (await world.client()).request("chatFilters.get", {})).automod;
    return level === null ? "not known" : level === "mix" ? "a mix" : AUTOMOD_LABELS[level];
  },
  set: async (world, to) => {
    const level = AUTOMOD_LEVELS.find((one) => AUTOMOD_LABELS[one] === to);
    if (level === undefined) throw new Error(`AutoMod has no "${to}". There are: ${AUTOMOD_LABELS.join(" · ")}`);
    return (await world.client()).request("chatFilters.setAutomod", { level });
  },
});

// ------------------------------------------------------------ Chat on stream

/** On the page of the widget, wherever it is on the layout every scene has. */
aSwitch(
  "Hide commands",
  async (client) => (await chatOnStream(client)).widget.props.hideCommands === true,
  async (client, hideCommands) => {
    const { layout, widget } = await chatOnStream(client);
    return client.request("overlayWidgets.setProps", { layout, id: widget.id, props: { hideCommands }, merge: true });
  },
);
async function chatOnStream(client: Client): Promise<{ layout: string; widget: PlayerWidget }> {
  const { defaultLayout: layout } = await client.request("overlayLayouts.get", {});
  const widget = (await client.request("overlayWidgets.list", { layout })).widgets.find(({ type }) => type === "chat");
  if (!widget) throw new Error("My overlay has no Chat");
  return { layout, widget };
}

// ------------------------------------------------------------ the modes my chat is in

/** What each is turned on to, when nothing has been picked (the Chat modes menu). */
const MODES: Record<string, { key: keyof ChatModes; on: ChatModes[keyof ChatModes]; words: (seconds: number) => string }> = {
  "Slow mode": { key: "slowSeconds", on: 30, words: lasting },
  "Followers only": { key: "followersMinutes", on: 0, words: (minutes) => lasting(minutes * 60) },
  "Subscribers only": { key: "subscribersOnly", on: true, words: String },
  "Emotes only": { key: "emotesOnly", on: true, words: String },
  "Unique chat": { key: "uniqueChat", on: true, words: String },
};
for (const [words, { key, on, words: said }] of Object.entries(MODES))
  setting(words, {
    get: async (world) => {
      const now = (await (await world.client()).request("chat.getSettings", {})).modes?.[key] ?? null;
      return now === null || now === false ? "off" : now === true || now === 0 ? "on" : said(now);
    },
    set: async (world, to) => {
      const [count, unit = ""] = to.split(" ");
      const seconds = Number(count) * (unit.startsWith("minute") ? 60 : unit.startsWith("hour") ? 3_600 : 1);
      const value = to === "on" ? on : to === "off" ? (typeof on === "number" ? null : false) : key === "followersMinutes" ? seconds / 60 : seconds;
      return (await world.client()).request("chat.moderate", { action: "modes", modes: { [key]: value } });
    },
  });
button("Clear chat", async (world) => (await world.client()).request("chat.moderate", { action: "clear" }));
button("Try the bot again", async (world) => (await world.client()).request("chat.retryBot", {}));

/** "Sent as ComedyMonkey…", until I hide it. */
aSwitch(
  "The line under the chat box",
  async (client) => !((await client.request("settings.get", { area: "guidance" })).value as { chatNoteHidden?: boolean }).chatNoteHidden,
  async (client, on) => {
    const { value } = await client.request("settings.get", { area: "guidance" });
    return client.request("settings.set", { area: "guidance", value: { ...(value as object), chatNoteHidden: !on } });
  },
);

/** Seconds, of the chat highlight on the layout every scene has; "Off" for until I hide it. */
setting("Hide by itself", {
  get: async (world) => {
    const { widget } = await highlightSpot(await world.client());
    const read = parseChatHighlightSettings(widget?.props ?? {});
    return read.ok && read.value.autoHide ? String(read.value.autoHideSeconds) : "off";
  },
  set: async (world, to) => {
    const client = await world.client();
    const { layout, widget } = await highlightSpot(client);
    const props = to === "off" ? { autoHide: false } : { autoHide: true, autoHideSeconds: Number(to) };
    // None is on the overlay until a message is first shown, and then it takes the place it is given.
    if (!widget) return client.request("overlayLayout.add", { layout, widget: { type: CHAT_HIGHLIGHT_WIDGET, props } });
    return client.request("overlayWidgets.setProps", { layout, id: widget.id, props, merge: true });
  },
});
async function highlightSpot(client: Client) {
  const { defaultLayout: layout } = await client.request("overlayLayouts.get", {});
  const { widgets } = (await client.request("overlayLayout.get", { layout })).layout;
  return { layout, widget: widgets.find(({ type }) => type === CHAT_HIGHLIGHT_WIDGET) };
}

/** Whether the layout that has one shows it. */
aSwitch(
  "Chat highlight",
  async (client) => (await highlightAnywhere(client)).widget.visible,
  async (client, visible) => {
    const { layout, widget } = await highlightAnywhere(client);
    return client.request("overlayLayout.place", { layout, widgets: [{ id: widget.id, visible }] });
  },
);
async function highlightAnywhere(client: Client) {
  const { layouts } = await client.request("overlayLayouts.get", {});
  for (const { id: layout } of layouts) {
    const { widgets } = (await client.request("overlayLayout.get", { layout })).layout;
    const widget = widgets.find(({ type }) => type === CHAT_HIGHLIGHT_WIDGET);
    if (widget) return { layout, widget };
  }
  throw new Error("None of my layouts has a chat highlight");
}
/** Overlay layouts, while a rule hides all of them. */
button("Show it", async (world) => (await world.client()).request("overlayLayouts.show", {}));
/** The Chat panel, while the scene on air has lost its layout. */
button("Put it back", async (world) => (await world.client()).request("obs.ensureSources", { scenes: [{ sceneUuid: world.obs.it.programSceneUuid }] }));

// Setup's question about chat, answered as its page does.
for (const [words, on] of [
  ["Yes, keep it clean", true],
  ["No, leave chat as it is", false],
] as const)
  button(words, async (world) => {
    const client = await world.client();
    const { family, settings } = await client.request("chatFilters.get", {});
    if (on || family.on) await client.request("chatFilters.setFamily", on ? { on, level: settings.swearing.level } : { on });
    return client.request("setup.mark", { step: "family", as: "done" });
  });

/** Ko-fi's page, newest first: as it was written, whatever is covered on stream. */
aList("Donations", async (world) => (await world.donations.recent("kofi")).map(({ donorName, message }) => ({ who: donorName, message: message ?? "" })));

/** What is picked for my stream before setup asks about it. */
aSwitch(
  "Donations",
  async (client) => (await client.request("features.get", {})).shown.includes(STEP_FEATURES.donations!),
  (client, on) => client.request("features.set", { show: on ? [STEP_FEATURES.donations!] : [], hide: on ? [] : [STEP_FEATURES.donations!] }),
);
