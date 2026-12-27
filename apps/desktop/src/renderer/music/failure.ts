/**
 * A failed music call in plain words: the Core's own when it gave one. When it did not answer, a
 * page that was being read says what is not shown (`nothing`: "The album could not be shown"); a
 * change may have been made all the same, so it is not said that nothing was.
 */
export function musicFailure(err: unknown, nothing?: string): string {
  const code = typeof err === "object" && err !== null && "code" in err ? String(err.code) : "";
  const message = err instanceof Error ? err.message : "";
  const spoken = ["bad_request", "internal", "unavailable", "forbidden"].includes(code);
  if (spoken && message && !/^params of |^The Core |^method /i.test(message)) return message;
  return nothing
    ? `${nothing} because ShowSteward's background service did not answer. Try again in a moment.`
    : "ShowSteward's background service did not answer, so this may not have happened. Look before you try again.";
}
