import type { Feature, Scenario } from "./read.mjs";

/** A feature, and the area whose folder it is in. */
export interface PartFeature extends Feature {
  part: string;
}
/** A scenario for a person, and its area. */
export interface HandsOn extends Scenario {
  part: string;
}
export function features(): { found: PartFeature[]; problems: string[] };
export function leftForAPerson(found: readonly PartFeature[], steps: readonly string[]): HandsOn[];
