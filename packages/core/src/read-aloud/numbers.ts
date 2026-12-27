/**
 * Numbers read as words (decision record 40, from spike 0.11): Pocket TTS skips anything it cannot
 * say, so digits, times, ordinals, years and £/$ amounts are written out before reading.
 */
const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split(" ");

const one = (n: number): string => ONES[n] ?? String(n);

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${one(h)} hundred`);
  if (r) {
    const w = r < 20 ? one(r) : `${TENS[Math.floor(r / 10)] ?? ""}${r % 10 ? ` ${one(r % 10)}` : ""}`;
    parts.push(h ? `and ${w}` : w);
  }
  return parts.join(" ");
}

/**
 * 1234 -> "one thousand two hundred and thirty four". A trillion or more is read digit by digit, from
 * the digits as they were written: a number that long is not exact as a number ("1e+24").
 */
export function numberWords(value: number | string): string {
  const digits = typeof value === "string" ? value.replace(/\D/g, "").replace(/^0+(?=\d)/, "") : "";
  let n = typeof value === "string" ? Number(digits) : Math.floor(Math.abs(value));
  if (n === 0) return "zero";
  if (n >= 1e12) return [...(digits || BigInt(Math.min(n, Number.MAX_VALUE)).toString())].map((d) => one(Number(d))).join(" ");
  const parts: string[] = [];
  for (const [size, name] of [
    [1e9, "billion"],
    [1e6, "million"],
    [1e3, "thousand"],
  ] as const) {
    if (n >= size) {
      parts.push(`${below1000(Math.floor(n / size))} ${name}`);
      n %= size;
    }
  }
  if (n) parts.push(parts.length && n < 100 ? `and ${below1000(n)}` : below1000(n));
  return parts.join(" ");
}

const ORDINALS: Readonly<Record<string, string>> = {
  one: "first",
  two: "second",
  three: "third",
  five: "fifth",
  eight: "eighth",
  nine: "ninth",
  twelve: "twelfth",
};

function ordinal(words: string): string {
  return words.replace(/(\w+)$/, (w) => ORDINALS[w] ?? (w.endsWith("y") ? `${w.slice(0, -1)}ieth` : `${w}th`));
}

function year(n: number): string {
  if (n >= 2000 && n < 2010) return numberWords(n);
  const rest = n % 100;
  return `${below1000(Math.floor(n / 100))} ${rest === 0 ? "hundred" : rest < 10 ? `oh ${one(rest)}` : below1000(rest)}`;
}

const minutes = (m: number): string => (m < 10 ? `oh ${one(m)}` : numberWords(m));

/** "10:30pm, £5.50 and the 3rd in 1999" -> "ten thirty p m, five pounds fifty pence and the third in nineteen ninety nine". */
export function spellNumbers(text: string): string {
  return text
    .replace(/&/g, " and ")
    .replace(/\b(\d{1,2}):(\d{2})\s*([ap])\.?m\.?(?![a-z])/gi, (_, h: string, m: string, ap: string) => {
      const mm = Number(m);
      return `${numberWords(Number(h))} ${mm === 0 ? "" : minutes(mm)} ${ap.toLowerCase()} m`;
    })
    .replace(/\b(\d{1,2}):(\d{2})\b/g, (_, h: string, m: string) => `${numberWords(Number(h))} ${minutes(Number(m))}`)
    .replace(/\b(\d{1,2})\s*([ap])m\b/gi, (_, h: string, ap: string) => `${numberWords(Number(h))} ${ap.toLowerCase()} m`)
    .replace(/\b(\d+)(st|nd|rd|th)\b/gi, (_, n: string) => ordinal(numberWords(n)))
    .replace(/\b(1[1-9]\d\d|20\d\d)\b/g, (_, n: string) => year(Number(n)))
    .replace(/£(\d[\d,]*)(?:\.(\d\d))?/g, (_, a: string, p?: string) => {
      const pence = p ? Number(p) : 0;
      return `${numberWords(a)} pounds${pence ? ` ${numberWords(pence)} pence` : ""}`;
    })
    .replace(/\$(\d[\d,]*)(?:\.(\d\d))?/g, (_, a: string, p?: string) => {
      const cents = p ? Number(p) : 0;
      return `${numberWords(a)} dollars${cents ? ` ${numberWords(cents)} cents` : ""}`;
    })
    .replace(/\b\d{1,3}(?:,\d{3})+\b|\b\d+\b/g, (n) => numberWords(n))
    .replace(/\s+/g, " ")
    .trim();
}
