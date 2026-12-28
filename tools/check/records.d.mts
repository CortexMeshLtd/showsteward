/** One check that passed on some contents. */
export interface PassRecord {
  check: string;
  hash: string;
  at: string;
  tree: string;
  commit: string;
  tests?: number;
  segments?: string;
  cargo?: string;
}
export interface Snapshot {
  files: Map<string, string>;
  hash(check: string): string;
  segmentHash(spec: string): string;
}
export function snapshot(root?: string): Snapshot;
export function passed(check: string, hash: string, root?: string): PassRecord | null;
export function record(check: string, hash: string, about?: Record<string, unknown>, root?: string): void;
