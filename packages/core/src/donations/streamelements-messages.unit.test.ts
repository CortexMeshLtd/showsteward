import { describe, expect, it } from "vitest";
import { looksLikeJwt, readGatewayMessage, readTip, subscribeMessage } from "./streamelements-messages.js";

/** The documents' channel.tips example (docs.streamelements.com/websockets/topics/channel-tips), as it arrives. */
const example = (change: Record<string, unknown> = {}, donation: Record<string, unknown> = {}): Record<string, unknown> => ({
  donation: {
    user: { username: "Styler", geo: "ZZ", email: "styler@streamelements.com", channel: "5ad23dcc18fff500d78c5348" },
    message: "",
    amount: 4.2,
    currency: "USD",
    paymentMethod: "scheme",
    ...donation,
  },
  _id: "67b5f39d07ecd4c594e60f73",
  channel: "5ad23dcc18fff500d78c5348",
  provider: "paypal",
  approved: "allowed",
  status: "success",
  createdAt: "2025-02-19T15:07:09.302Z",
  updatedAt: "2025-02-19T15:07:17.099Z",
  transactionId: "2YH79902JR1691017",
  ...change,
});

describe("a StreamElements tip", () => {
  it("is a donation by its _id, with the donor's name, the amount, the currency and the message, made when it arrived", () => {
    expect(readTip(example({}, { message: "for the nether fund" }), 1_700_000_000_000)).toEqual({
      kind: "tip",
      id: "67b5f39d07ecd4c594e60f73",
      donation: {
        key: "tip:67b5f39d07ecd4c594e60f73",
        kind: "donation",
        at: 1_700_000_000_000,
        donorName: "Styler",
        amount: 4.2,
        currency: "USD",
        message: "for the nether fund",
        test: false,
      },
    });
  });

  it("keeps nothing of the donor's email or country, which the message carries", () => {
    const read = readTip(example(), 1);
    expect(JSON.stringify(read)).not.toMatch(/styler@streamelements\.com|ZZ|email|geo|2YH79902JR1691017/);
  });

  it("plays only a payment that went through and is allowed; a held one waits, a rejected one never plays", () => {
    expect(readTip(example({ status: "failed" }), 1)).toEqual({ kind: "skip", id: "67b5f39d07ecd4c594e60f73", why: "not-paid" });
    expect(readTip(example({ status: undefined }), 1)).toMatchObject({ kind: "skip", why: "not-paid" });
    expect(readTip(example({ approved: "pending" }), 1)).toEqual({ kind: "held", id: "67b5f39d07ecd4c594e60f73" });
    expect(readTip(example({ approved: "rejected" }), 1)).toEqual({ kind: "rejected", id: "67b5f39d07ecd4c594e60f73" });
    // A state the documents don't name is not taken for "allowed".
    expect(readTip(example({ approved: "denied" }), 1)).toMatchObject({ kind: "skip", why: "unknown-state" });
    expect(readTip(example({ approved: undefined }), 1)).toMatchObject({ kind: "skip", why: "unknown-state" });
    // A pending payment that is held is not held: it hasn't been paid.
    expect(readTip(example({ status: "pending", approved: "pending" }), 1)).toMatchObject({ kind: "skip", why: "not-paid" });
  });

  it("is read from the moderation topic's message the same way, so an approved one plays", () => {
    expect(readTip({ ...example({ approved: "allowed" }), approvedBy: "comedymonkey" }, 5)).toMatchObject({
      kind: "tip",
      donation: { key: "tip:67b5f39d07ecd4c594e60f73" },
    });
  });

  it("names nobody for a blank or Anonymous name, and leaves out a currency that isn't three letters", () => {
    expect(readTip(example({}, { user: { username: "  " } }), 1)).toMatchObject({ donation: { donorName: null } });
    expect(readTip(example({}, { user: { username: "anonymous" } }), 1)).toMatchObject({ donation: { donorName: null } });
    expect(readTip(example({}, { user: undefined }), 1)).toMatchObject({ donation: { donorName: null } });
    expect(readTip(example({}, { currency: "gbp" }), 1)).toMatchObject({ donation: { currency: "GBP" } });
    expect(readTip(example({}, { currency: "£" }), 1)).toMatchObject({ donation: { currency: null } });
  });

  it("can't be read without an id, or without an amount that is a number of nought or more", () => {
    expect(readTip(example({ _id: "" }), 1)).toBeNull();
    expect(readTip(example({ _id: 7 }), 1)).toBeNull();
    expect(readTip(example({}, { amount: "4.20" }), 1)).toBeNull();
    expect(readTip(example({}, { amount: -1 }), 1)).toBeNull();
    expect(readTip(example({ donation: null }), 1)).toBeNull();
    expect(readTip("tip", 1)).toBeNull();
  });

  it("rounds the amount to pennies and cuts a long message and name", () => {
    const read = readTip(example({}, { amount: 4.199999, message: "x".repeat(5000), user: { username: "n".repeat(300) } }), 1);
    expect(read).toMatchObject({ donation: { amount: 4.2 } });
    expect(read?.kind === "tip" && read.donation.message.length).toBe(1000);
    expect(read?.kind === "tip" && read.donation.donorName?.length).toBe(100);
  });
});

describe("the gateway's messages", () => {
  it("reads welcome, a subscribe's answer with its room, an error, the command limit without a nonce, a topic message and reconnect", () => {
    expect(readGatewayMessage('{"id":"01","ts":"2025-02-19T15:07:17Z","type":"welcome","data":{"message":"welcome","client_id":"01J"}}')).toEqual({
      type: "welcome",
    });
    expect(
      readGatewayMessage(
        '{"id":"01","ts":"t","type":"response","nonce":"n1","data":{"message":"successfully subscribed to topic","topic":"channel.tips","room":"5ad2"}}',
      ),
    ).toEqual({ type: "response", nonce: "n1", error: null, room: "5ad2" });
    expect(readGatewayMessage('{"type":"response","nonce":"n2","error":"err_unauthorized","data":{"message":"unauthorized"}}')).toEqual({
      type: "response",
      nonce: "n2",
      error: "err_unauthorized",
      room: "",
    });
    expect(readGatewayMessage('{"type":"response","error":"rate_limit_exceeded","data":{"message":"slow down"}}')).toEqual({
      type: "response",
      nonce: null,
      error: "rate_limit_exceeded",
      room: "",
    });
    expect(readGatewayMessage('{"type":"response","nonce":"n3","error":"err_new_kind","data":{}}')).toMatchObject({ error: "other" });
    expect(readGatewayMessage('{"type":"message","topic":"channel.tips","room":"5ad2","data":{"_id":"x"}}')).toEqual({
      type: "message",
      topic: "channel.tips",
      data: { _id: "x" },
    });
    expect(readGatewayMessage('{"type":"reconnect","data":{"message":"server shutting down","reconnect_token":"abc"}}')).toEqual({
      type: "reconnect",
      token: "abc",
    });
  });

  it("reads anything else as unknown", () => {
    for (const text of ["", "not json", "[]", '"welcome"', '{"type":"hello"}', '{"type":"reconnect","data":{}}', '{"type":"message"}'])
      expect(readGatewayMessage(text)).toEqual({ type: "unknown" });
  });

  it("subscribes with the JWT as the token, of type jwt, and no room", () => {
    expect(JSON.parse(subscribeMessage("channel.tips", "n1", "a.b.c"))).toEqual({
      type: "subscribe",
      nonce: "n1",
      data: { topic: "channel.tips", token: "a.b.c", token_type: "jwt" },
    });
  });
});

describe("what was pasted", () => {
  const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString("base64url");
  const jwt = `${part({ alg: "HS256", typ: "JWT" })}.${part({ channel: "5ad2", role: "owner" })}.c2lnbmF0dXJl`;

  it("is taken when it is a JWT", () => {
    expect(looksLikeJwt(jwt)).toBe(true);
  });

  it("is refused when it is something else, such as an Overlay Token, part of a JWT or one with spaces in it", () => {
    for (const token of [
      "",
      "8b2f3c1d9e7a4f60b5c2d8e1f3a7b9c0",
      jwt.split(".").slice(0, 2).join("."),
      `${jwt}.more`,
      `${jwt} `,
      jwt.replace(".", " ."),
      `x${jwt}`,
    ])
      expect(looksLikeJwt(token), token.slice(0, 30)).toBe(false);
  });
});
