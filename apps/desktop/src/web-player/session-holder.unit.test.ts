import { beforeEach, describe, expect, it } from "vitest";
import { createSessionHolders, HEARD_WITHIN_MS, SETTLE_MS, type SessionHolders } from "./session-holder.js";

const PANEL = 1;
const STUDIO = 2;
const LISTEN = 3;

describe("whose media session Windows shows (as measured with Electron 45)", () => {
  let at: number;
  let s: SessionHolders;
  const plays = (page: number): void => {
    s.started(page, false);
    s.heard(page);
  };
  beforeEach(() => {
    at = 0;
    s = createSessionHolders(() => at);
  });

  it("is the page's that started last, also after it pauses", () => {
    expect(s.holder(PANEL)).toBe("other");
    plays(LISTEN);
    plays(PANEL);
    expect(s.holder(PANEL)).toBe("panel");
    s.stopped(LISTEN);
    s.stopped(PANEL);
    expect(s.holder(PANEL)).toBe("panel");
    plays(LISTEN); // ShowSteward's own music plays on
    expect(s.holder(PANEL)).toBe("other");
  });

  it("does not come back for a second sound on a page that plays already, but does when it starts afresh", () => {
    plays(PANEL);
    plays(STUDIO);
    s.started(PANEL, false);
    expect(s.holder(PANEL)).toBe("other");
    s.stopped(PANEL);
    s.stopped(PANEL);
    s.started(PANEL, false);
    expect(s.holder(PANEL)).toBe("panel");
  });

  it("can't be told for certain once the other page has stopped, only that nothing else plays", () => {
    plays(PANEL);
    plays(STUDIO);
    s.stopped(STUDIO);
    expect(s.holder(PANEL)).toBe("other");
    at = SETTLE_MS;
    expect(s.holder(PANEL)).toBe("unsure");
  });

  it("goes back when the other page closes or moves on, and is lost when the panel's does", () => {
    plays(PANEL);
    plays(STUDIO);
    s.left(STUDIO);
    expect(s.holder(PANEL)).toBe("panel");
    s.left(PANEL);
    expect(s.holder(PANEL)).toBe("other");
  });

  it("is never taken by a muted page, or kept by one without sound", () => {
    plays(PANEL);
    s.started(LISTEN, true);
    expect(s.holder(PANEL)).toBe("panel");
    s.started(STUDIO, false); // an animation, silent
    expect(s.holder(PANEL)).toBe("other");
    at = HEARD_WITHIN_MS;
    expect(s.holder(PANEL)).toBe("panel");
  });
});
