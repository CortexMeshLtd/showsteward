import { describe, expect, it } from "vitest";
import { decodeOverlayPageMessage, decodeOverlayServerMessage } from "./overlay.js";
import { OVERLAY_MAX_INBOUND_BYTES } from "./validate.js";

const send = (message: unknown) => JSON.stringify(message);

describe("overlay messages", () => {
  it("accepts a page's ready and status reports, typed", () => {
    const status = decodeOverlayPageMessage(send({ kind: "status", fps: 60, visible: true, errors: [] }));
    expect(status).toEqual({ ok: true, value: { kind: "status", fps: 60, visible: true, errors: [] } });
    expect(decodeOverlayPageMessage(send({ kind: "ready", protocolVersion: 1, overlay: "music" })).ok).toBe(true);
  });

  it("refuses every server-only message from a page", () => {
    for (const kind of ["hello", "state", "event"]) {
      const decoded = decodeOverlayPageMessage(send({ kind, protocolVersion: 1, state: {} }));
      expect(decoded.ok ? "" : decoded.error).toContain("an overlay page may not send");
    }
  });

  it("refuses oversize and malformed status reports", () => {
    const huge = send({ kind: "status", fps: 60, visible: true, errors: ["x".repeat(OVERLAY_MAX_INBOUND_BYTES)] });
    const oversize = decodeOverlayPageMessage(huge);
    expect(oversize.ok ? "" : oversize.error).toContain("too large");
    expect(decodeOverlayPageMessage(send({ kind: "status", fps: -1, visible: "yes", errors: [] })).ok).toBe(false);
  });

  it("decodes an event from the server and checks the event envelope", () => {
    const event = { id: "e1", type: "twitch.follow", timestamp: 1_700_000_000_000, source: "twitch", payload: { user: "ann" } };
    const decoded = decodeOverlayServerMessage(send({ kind: "event", event }));
    expect(decoded.ok && decoded.value.kind === "event" && decoded.value.event.type).toBe("twitch.follow");
    expect(decodeOverlayServerMessage(send({ kind: "event", event: { ...event, type: "Follow!" } })).ok).toBe(false);
  });
});
