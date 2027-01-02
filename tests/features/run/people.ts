/** Everybody the scenarios speak of (README.md, "Who is speaking"), as Twitch knows them. */
export interface Person {
  id: string;
  login: string;
  name: string;
  /** What Twitch shows beside their name in my chat. */
  badges: string[];
}
const person = (id: string, name: string, ...badges: string[]): Person => ({ id, login: name.toLowerCase(), name, badges });

export const ME = person("1001", "MyChannel", "broadcaster");
/** The account ShowSteward talks from by itself, where a story gives it no name. */
export const BOT = person("1002", "CosyBot");
export const PEOPLE: Readonly<Record<string, Person>> = Object.fromEntries(
  [
    person("2001", "Kettle_Kat"),
    person("2002", "Rookwood"),
    person("2003", "NewHere"),
    person("2004", "SubSam", "subscriber"),
    person("2005", "VipVera", "vip"),
    person("2006", "ModMina", "moderator"),
    person("2007", "ModOtto", "moderator"),
    person("2008", "OtherStreamer"),
    person("2009", "CosyBuilder"),
    person("2010", "BlockByBlockBea"),
    // Who the pages' own made-up chat has.
    person("2011", "mossy_owl"),
    person("2012", "alexplays"),
    person("2013", "Nightbot"),
    person("2014", "StreamBot"),
    person("2015", "StreamElements"),
    person("2016", "PixelWarden", "moderator"),
  ].map((one) => [one.name, one]),
);

/** Anybody else a scenario names, the same each time. */
const others = new Map<string, Person>();
/** The account ShowSteward talks from in this story: once it has a name, "my bot account" is that one. */
let myBot = BOT;
export const myBotIs = (who: Person | null): void => void (myBot = who ?? BOT);
export function personCalled(name: string): Person {
  if ([ME.login, "me", "my own account"].includes(name.toLowerCase())) return ME;
  if (name === "a bot that earns nothing") return PEOPLE.Nightbot!;
  if (name === "my bot account") return myBot;
  const known = PEOPLE[name] ?? others.get(name.toLowerCase()) ?? Object.values(PEOPLE).find((one) => one.name === name);
  if (known) return known;
  const one = person(String(3_001 + others.size), name);
  others.set(one.login, one);
  return one;
}
/** Somebody else, who has taken a name its owner gave up: "the new Kettle_Kat". And how that is forgotten when the story ends. */
export function newPersonCalled(name: string): () => void {
  const key = `the new ${name}`.toLowerCase();
  others.set(key, person(String(3_001 + others.size), name));
  return () => void others.delete(key);
}
/** What viewers may see somebody called: their name, or what covers one they took with a swear word in it. */
export const shownAs = (who: Person): string[] => [
  who.name,
  ...(Object.keys(PEOPLE).some((usual) => PEOPLE[usual] === who && usual !== who.name) ? ["A viewer"] : []),
];
/** Everybody Twitch can be asked about by now. */
export const everybody = (): Person[] => [ME, BOT, ...Object.values(PEOPLE), ...others.values()];
