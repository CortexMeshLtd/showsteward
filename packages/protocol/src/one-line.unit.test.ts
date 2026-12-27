import { expect, it } from "vitest";
import { oneLine, withoutDirection } from "./one-line.js";

it("takes out what breaks a line or turns the text after it round, and leaves other languages and emoji alone", () => {
  for (const sign of "\u202A\u202B\u202C\u202D\u202E\u2066\u2067\u2068\u2069") expect(oneLine(`Jo${sign} gave £10.00`)).toBe("Jo gave £10.00");
  expect(oneLine("one\r\ntwo\u0000\u2028three\u0085four")).toBe("one two three four");
  for (const fine of ["\u0634\u0643\u0631\u0627 Jo", "\u05E9\u05DC\u05D5\u05DD\u200F", "\u{1F469}\u200D\u{1F4BB}", "a  b"]) expect(oneLine(fine)).toBe(fine);
  expect(withoutDirection("a\n\u202Eb")).toBe("a\nb");
});
