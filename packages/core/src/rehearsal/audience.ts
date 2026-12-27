/**
 * Rehearsal's pretend audience (D-47): names that say they are made up, and the sort of things people say.
 * Their ids start with "rehearsal-", which no Twitch id does.
 */

export interface PretendPerson {
  id: string;
  login: string;
  name: string;
  /** Their name's colour in chat. */
  color: string;
  sub: boolean;
}

const PEOPLE: readonly [string, string, boolean][] = [
  ["pretend_penny", "#B8FFCF", false],
  ["madeup_max", "#FF8FC4", true],
  ["notreal_nia", "#FFD27A", false],
  ["imaginary_ian", "#8EC5FF", false],
  ["practice_pat", "#C9A7FF", true],
  ["makebelieve_mo", "#FFB38E", false],
  ["standin_sam", "#9EF0E0", false],
  ["pretend_priya", "#F7A1A1", true],
  ["madeup_milo", "#B5E48C", false],
  ["notreal_noor", "#FFE08A", false],
  ["dummy_dot", "#A0C4FF", false],
  ["rehearsal_rae", "#FFADDE", true],
  ["fictional_finn", "#CDEAC0", false],
  ["madeup_meg", "#FFC6A5", false],
  ["practice_pip", "#BDB2FF", false],
  ["pretend_pablo", "#9BF6FF", true],
];

export const PRETEND_PEOPLE: readonly PretendPerson[] = PEOPLE.map(([login, color, sub], i) => ({
  id: `rehearsal-${i + 1}`,
  login,
  name: login,
  color,
  sub,
}));

export const PRETEND_LINES: readonly string[] = [
  "hello everyone!",
  "what are we building tonight?",
  "hi from a rainy afternoon",
  "this looks great",
  "how long have you been streaming today?",
  "lol",
  "first time here, hi!",
  "the music is a vibe",
  "GG",
  "can you show that again?",
  "good luck!",
  "I love this scene",
  "what game is next?",
  "brb, kettle",
  "back",
  "nice one",
  "is that a new overlay?",
  "how are you doing?",
  "haha",
  "that was close",
  "hydrate!",
  "evening all",
  "this is my favourite part",
  "how did you do that?",
];
