// The components' markup: the classes the CSS styles and the ARIA the keyboard and screen
// readers rely on. Rendered to a string (no DOM here); behaviour in a page is checked with
// tools/screen-compare.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Banner, Button, Chip, Field, HealthPill, Icon, RailItem, Segmented, Tabs, Tooltip } from "../index.js";

const html = renderToStaticMarkup;

describe("Button and Icon", () => {
  it("draws the variant, size and icon classes, and names icon-only buttons", () => {
    expect(html(<Button label="Save" variant="primary" size="sm" icon="check" />)).toBe(
      '<button type="button" class="btn primary sm"><svg viewBox="0 0 24 24" class="i sm" data-icon="check" aria-hidden="true" focusable="false"><path d="m5 12.5 4.5 4.5L19 7.5"></path></svg><span>Save</span></button>',
    );
    const iconOnly = html(<Button label="Refresh" icon="refresh" iconOnly variant="ghost" />);
    expect(iconOnly).toContain('class="btn ghost icon"');
    expect(iconOnly).toContain('aria-label="Refresh"');
    expect(iconOnly).not.toContain("<span>Refresh</span>");
  });

  it("shows busy and pressed states in ARIA", () => {
    const busy = html(<Button label="Save" busy />);
    expect(busy).toContain('aria-busy="true"');
    expect(busy).toContain('aria-disabled="true"');
    expect(busy).toContain('<span class="spinner" aria-hidden="true"></span>');
    expect(html(<Button label="Test mode" pressed={false} />)).toContain('aria-pressed="false"');
  });

  it("labels a meaningful icon instead of hiding it", () => {
    expect(html(<Icon name="external" label="opens another window" />)).toContain('role="img" aria-label="opens another window"');
  });
});

describe("Segmented and Tabs", () => {
  it("is a radio group with one Tab stop on the chosen option", () => {
    const seg = html(
      <Segmented label="Layout" options={[{ label: "Landscape" }, { label: "Portrait" }, { label: "Compact", disabled: true }]} defaultValue={1} />,
    );
    expect(seg).toContain('class="seg" aria-label="Layout" role="radiogroup"');
    expect(seg.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(seg).toMatch(/aria-checked="true" class="on" tabindex="0">Portrait/);
    expect(seg.match(/tabindex="0"/g)).toHaveLength(1);
    expect(seg).toContain("disabled");
  });

  it("with nothing chosen, the first option holds the Tab stop", () => {
    const seg = html(<Segmented label="Who" options={[{ label: "Everyone" }, { label: "Mods" }]} value={-1} />);
    expect(seg).not.toContain('aria-checked="true"');
    expect(seg).toMatch(/tabindex="0">Everyone/);
  });

  it("ties each tab to its panel and hides the others", () => {
    const tabs = html(
      <Tabs
        label="Example"
        tabs={[
          { label: "General", panel: <p>one</p> },
          { label: "Alerts", panel: <p>two</p> },
        ]}
      />,
    );
    expect(tabs).toContain('role="tablist"');
    const ids = [...tabs.matchAll(/aria-controls="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(tabs).toContain(`id="${id}"`);
    expect(tabs).toMatch(/role="tabpanel"[^>]*hidden=""[^>]*><p>two<\/p>/);
  });
});

describe("Field, status and navigation", () => {
  it("links the label, and the help or the error in its place, to the control", () => {
    const field = html(
      <Field label="Overlay port" help="As your overlay address shows it." error="Use a port from 1024 to 65535.">
        <input className="input" />
      </Field>,
    );
    const id = /<input[^>]* id="([^"]+)"/.exec(field)?.[1];
    expect(id).toBeTruthy();
    expect(field).toContain(`for="${id}"`);
    expect(field).toContain('aria-invalid="true"');
    const described = /aria-describedby="([^"]+)"/.exec(field)?.[1];
    expect(field).toMatch(new RegExp(`<span class="error" id="${described}"><svg.*</svg>Use a port`));
    expect(field).not.toContain("As your overlay address shows it.");
  });

  it("never shows status by colour alone", () => {
    expect(html(<HealthPill state="degraded" />)).toMatch(/^<span class="health warn" data-state="degraded"><svg .*<\/svg>[A-Z][^<]+<\/span>$/);
    expect(
      html(
        <Chip tone="bad" icon="alert">
          Problem
        </Chip>,
      ),
    ).toMatch(/^<span class="chip bad"><svg .*<\/svg>Problem<\/span>$/);
    const strip = html(<Banner tone="warn" icon="wifi" title="Not answering" text="Trying again." className="strip" />);
    expect(strip).toContain("banner warn strip");
    expect(strip).toContain("Not answering");
  });

  it("keeps unbuilt rail items focusable, marked and explained", () => {
    const later = html(<RailItem label="Alerts" icon="bell" disabledReason="comes in a later version" />);
    expect(later).toMatch(/^<button type="button" aria-label="Alerts" aria-describedby="[^"]+" class="rail-item" aria-disabled="true">/);
    const current = html(<RailItem label="Status" icon="cpu" href="#status" current />);
    expect(current).toMatch(/^<a href="#status" aria-label="Status" class="rail-item" aria-current="page">/);
    // The tooltip only repeats the name, so it describes nothing.
    expect(current).not.toContain("aria-describedby");
    const named = html(
      <Tooltip text="Refresh">
        <Button label="Refresh" icon="refresh" iconOnly />
      </Tooltip>,
    );
    expect(named).not.toContain("aria-describedby");
  });
});
