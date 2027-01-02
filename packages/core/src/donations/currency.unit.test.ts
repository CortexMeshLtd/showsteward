import { expect, it } from "vitest";
import { donationsArea } from "./area.js";

it("keeps the currency a settings file has, and knows one that was never chosen", () => {
  const read = (data: object) => donationsArea.parse(data).currency;
  expect(read({ currency: "GBP", services: {} })).toBe("GBP");
  expect([read({ services: {} }), read({ currency: "pounds" }), donationsArea.defaults.currency]).toEqual(["", "", ""]);
});
