/**
 * What a support bundle says about your settings. It is made to be given to somebody else, so the
 * parts that are about your viewers stay out of it: nothing in them helps anyone fix a problem.
 */

/** Settings areas left out whole. A new area that holds viewers' names or ids belongs here. */
export const BUNDLE_LEFT_OUT: readonly string[] = [
  "seen-chatters", // who has chatted
  "viewer-points",
  "quotes", // what people said, and who
  "overlay-events", // the event list widget's followers, subscribers and givers
  "overlay-latest", // latest follower, subscriber and so on
  "stream-tops", // top chatters and givers
  "donation-log", // who donated, and what they wrote
  "supporters", // decision record 65: patrons and members, and the viewers linked to them
  "music-session", // who asked for the songs in the queue
  "music-history", // who asked for the songs that have played
  "charities", // fundraisers' names, which can be the streamer's own
  "family-friendly", // the words it put on Twitch's blocked list
  "settings-import", // how to undo an import: the quotes and points as they were
  "viewer-records", // regulars, and the streamer's notes on them
  "discord", // a recap waiting to go names the viewers it thanks
  "raid-welcome-now", // raiders waiting to be welcomed (decision record 58)
  "raids", // the channels raided and starred (D-11 to D-13)
  "rehearsal-now", // the latest follower and top lists a rehearsal will put back (D-47)
  "recaps", // decision record 58: the people to thank in each past stream
  "recap-now", // this stream's followers, subscribers, givers and chatters
  "viewer-points-reset", // decision record 60: every viewer's balance before Reset everyone
  "points-bets", // who is in a heist under way, and their bets
  "giveaway-history", // decision 68: who entered and who won each giveaway
  "giveaway-now", // decision 68: who has entered the giveaway open now, and what they paid
  "home-assistant", // decision record 63: its address can be a Home Assistant Cloud one, reachable from the internet
  "web-and-programs", // decision record 63: the programs chosen on this PC, with the streamer's own folder names
  "sound-plays", // decision record 66: who played each sound last
  "mod-view", // decision record 64: the streamer's mods by name, and what each may use
  "mod-view-held", // decision record 64: mods' held changes and what became of them
  "look-suggestions", // decision 72: HTML and notes written by AI assistants, waiting for the streamer
  "mixer-here", // decision 81: the programs the mixer has moved Windows' slider of
  "profiles", // S-02: the profiles not in use, whole: they stay on this PC (only the one in use is described)
];

/** A name in the areas that do go in: who last ran a rule (rule-stats) or moved a counter (counters). Their `forExport` blanks it; this is for a file from a newer ShowSteward, which goes in as it is. */
const NAME_KEYS: ReadonlySet<string> = new Set(["lastBy", "by"]);

/** Decision 81: the mixer's sounds without which games and programs the streamer has: only how many. */
function withoutPrograms(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutPrograms);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, v]: [string, unknown]) => {
      if (key === "apps" && Array.isArray(v)) return [key, v.length];
      if (key === "earsBefore" && typeof v === "object" && v !== null) return [key, Object.keys(v).length];
      // A row for one program has its name.
      return [key, key === "name" ? "(a sound)" : withoutPrograms(v)];
    }),
  );
}

/** Decision 68: the giveaways' settings without the people who never enter: only how many. */
function withoutPeople(doc: unknown): unknown {
  const { data } = (doc ?? {}) as { data?: { settings?: { neverEnter?: unknown } } };
  const listed = data?.settings?.neverEnter;
  if (!Array.isArray(listed)) return doc;
  return { ...(doc as object), data: { ...data, settings: { ...data!.settings, neverEnter: listed.map(() => "(a viewer)") } } };
}

/** The same settings with those names replaced. */
export function withoutViewers(areas: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const scrub = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(scrub);
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, NAME_KEYS.has(key) && typeof v === "string" ? "(a viewer)" : scrub(v)]));
  };
  return Object.fromEntries(
    Object.entries(areas).map(([name, doc]) => [
      name,
      name === "rule-stats" || name === "counters" ? scrub(doc) : name === "mixer" ? withoutPrograms(doc) : name === "giveaways" ? withoutPeople(doc) : doc,
    ]),
  );
}
