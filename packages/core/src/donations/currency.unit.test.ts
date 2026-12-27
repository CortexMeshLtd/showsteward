import { expect, it } from "vitest";
import { donationsArea } from "./area.js";
import { currencyOf } from "./currency.js";

it("starts in the currency of the computer's region, and in pounds where that is not one of those offered", () => {
  const starts = (country?: string) => currencyOf(country);
  expect(["US", "CA", "AU", "IE", "de", "GB"].map(starts)).toEqual(["USD", "CAD", "AUD", "EUR", "EUR", "GBP"]);
  expect([undefined, "", "JP", "USD", "U"].map(starts)).toEqual(["GBP", "GBP", "GBP", "GBP", "GBP"]);
});

it("keeps the currency a settings file has, and knows one that was never chosen", () => {
  const read = (data: object) => donationsArea.parse(data).currency;
  expect(read({ currency: "GBP", services: {} })).toBe("GBP");
  expect([read({ services: {} }), read({ currency: "pounds" }), donationsArea.defaults.currency]).toEqual(["", "", ""]);
});
