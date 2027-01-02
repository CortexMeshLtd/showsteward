/** The things a scenario has a table of "what | is" for: a wheel, a giveaway. Each part of one, by what its page calls it. */
import { expect } from "vitest";

export interface Field<T> {
  /** What it says now, as its page says it. */
  get(of: T): string;
  /** The same thing, with this in it. */
  set(of: T, to: string): T;
}
export type Fields<T> = Readonly<Record<string, Field<T>>>;
type Rows = Record<string, string>[];

function field<T>(fields: Fields<T>, what: string): Field<T> {
  const found = fields[what];
  if (!found) throw new Error(`Say what "${what}" is, where its other parts are. There are: ${Object.keys(fields).join(" · ")}`);
  return found;
}
/** With all these changes in it. */
export const changed = <T>(fields: Fields<T>, it: T, rows: Rows): T => rows.reduce((now, { what = "", is = "" }) => field(fields, what).set(now, is), it);
/** What it says of these. */
export const reads = <T>(fields: Fields<T>, it: T, rows: Rows): void =>
  expect(rows.map(({ what = "" }) => ({ what, is: field(fields, what).get(it) }))).toEqual(rows);

/** A switch in such a table. */
export const onOff = (on: boolean): string => (on ? "on" : "off");
export function isOn(said: string): boolean {
  if (said !== "on" && said !== "off") throw new Error(`It is on or off, and never "${said}"`);
  return said === "on";
}
/** "No armour, No sprinting". */
export const listed = (said: string): string[] =>
  said
    .split(",")
    .map((one) => one.trim())
    .filter(Boolean);
