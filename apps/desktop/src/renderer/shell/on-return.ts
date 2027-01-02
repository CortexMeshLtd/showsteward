/**
 * What another program has and doesn't announce, such as OBS's canvas: asked now, and again each time the window comes back
 * to the front. Only the newest question's answer is taken (lesson 18), null when there was none. Returns what stops it.
 */
export function askOnReturn<T>(ask: () => Promise<T>, take: (answer: T | null) => void, front: EventTarget = window): () => void {
  let asked = 0;
  const now = (): void => {
    const mine = ++asked;
    ask().then(
      (answer) => mine === asked && take(answer),
      () => mine === asked && take(null),
    );
  };
  now();
  front.addEventListener("focus", now);
  return () => {
    asked = -1;
    front.removeEventListener("focus", now);
  };
}
