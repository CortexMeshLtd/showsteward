/**
 * Characters taken off the ends of a text, each looked at once. A pattern such as /-+$/ starts again at every
 * character of a long run that isn't at the end, so 80,000 of them hold everything up for seconds.
 */

/** `text` without any of `chars` at its end. */
export function withoutTail(text: string, chars: string): string {
  let end = text.length;
  while (end > 0 && chars.includes(text.charAt(end - 1))) end--;
  return text.slice(0, end);
}

/** `text` without any of `chars` at either end. */
export function withoutEnds(text: string, chars: string): string {
  const cut = withoutTail(text, chars);
  let start = 0;
  while (start < cut.length && chars.includes(cut.charAt(start))) start++;
  return cut.slice(start);
}
