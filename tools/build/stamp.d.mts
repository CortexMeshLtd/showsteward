/** A hash of the source as it is now. */
export function sourceHash(root?: string): string;
/** Null when the built app is this source, else what is wrong, in words. */
export function staleBuild(root?: string): string | null;
/** Whether everything built here came from a source with this `built` hash (tools/check/records.mjs). */
export function builtFrom(hash: string, root?: string): boolean;
