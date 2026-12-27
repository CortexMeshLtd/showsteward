import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { channelTone } from "./dash-format.js";
import { WindowTop, windowChannel } from "./window-top.js";

describe("MV-18: the top of a mod view window", () => {
  it("says whose channel it is, in the channel's colour, with My dashboard", () => {
    const html = renderToStaticMarkup(
      <WindowTop
        channel="comedymonkey"
        name="comedymonkey"
        words="You're Trusted here. You're live yourself: your own stream carries on in your dashboard."
        onDashboard={() => undefined}
      />,
    );
    expect(html).toContain('<span class="title" id="view-title">Modding comedymonkey</span>');
    expect(html).toContain(`class="mvw-top" data-tone="${channelTone("comedymonkey")}"`);
    expect(html).toContain('<b role="heading" aria-level="1">comedymonkey&#x27;s channel</b>');
    expect(html).toContain("You&#x27;re Trusted here. You&#x27;re live yourself: your own stream carries on in your dashboard.");
    expect(html).toContain("<span>My dashboard</span>");
    expect(html).toMatch(/aria-hidden="true">C<\/span>/);
  });

  it("takes the channel from the window's address, and nothing that isn't one", () => {
    expect(windowChannel("#comedymonkey")).toBe("comedymonkey");
    expect(windowChannel("#Comedy%20Monkey")).toBeNull();
    expect(windowChannel("")).toBeNull();
    expect(windowChannel("#../studio")).toBeNull();
  });
});
