/** Shared by the kill-mid-write integration test and its child process (kill-child.ts). Test support only. */
import { defineArea } from "./area.js";

export interface KillValue {
  n: number;
  payload: string;
}

/** Value number n. Sizes vary from 0 to ~20 KB so a torn write would show as a mismatch or bad JSON. */
export function valueFor(n: number): KillValue {
  const length = (n * 7919) % 20_000;
  return { n, payload: `${n}:${"abcdefghij".repeat(Math.ceil(length / 10)).slice(0, length)}` };
}

export const killArea = defineArea<KillValue>({
  name: "kill",
  version: 1,
  defaults: { n: -1, payload: "" },
  parse(data) {
    const d = data as Partial<KillValue>;
    if (!Number.isInteger(d.n) || typeof d.payload !== "string") throw new Error("bad kill value");
    return { n: d.n!, payload: d.payload };
  },
});
