// The page frame's markup (decision 62): what screen readers and the plan suite rely on.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BackBar, EditorFooter, FoldRow, InsertChips, MenuButton, PageHeader, SettingRow, Switch } from "../index.js";

const html = renderToStaticMarkup;

describe("SettingRow and Switch", () => {
  it("names the switch by the row's title and describes it by its line", () => {
    const out = html(
      <SettingRow title="Show badges" text="Moderator and VIP badges" control={(names) => <Switch {...names} on onChange={() => undefined} />} />,
    );
    const title = /<b id="([^"]+)">Show badges<\/b>/.exec(out)?.[1];
    const text = /<span id="([^"]+)">Moderator and VIP badges<\/span>/.exec(out)?.[1];
    expect(title).toBeTruthy();
    expect(out).toContain(`aria-labelledby="${title}" aria-describedby="${text}"`);
    expect(out).toContain('class="switch" type="checkbox" role="switch"');
    expect(out).toContain('checked=""');
  });

  it("puts what a setting opens under the row, and leaves out an empty line", () => {
    const out = html(<SettingRow title="Fade old lines" control={<span>x</span>} more={<p>after 30 seconds</p>} />);
    expect(out).toContain('class="setting has-more"');
    expect(out).toContain('<div class="setting-more"><p>after 30 seconds</p></div>');
    expect(out).not.toContain("aria-describedby");
  });

  it("makes the row's words a label when they work the switch, but never round what it opens", () => {
    const on = <Switch on onChange={() => undefined} />;
    expect(html(<SettingRow toggles title="Quiet while live" control={on} />)).toMatch(/^<label class="setting">/);
    const out = html(<SettingRow toggles title="Fade old lines" control={on} more={<p>after 30 seconds</p>} />);
    expect(out).toMatch(/^<div class="setting has-more"><label class="setting-main">.*<\/label><div class="setting-more">/);
  });

  it("puts data attributes on the row itself, for the plan suite and the hotkeys", () => {
    expect(html(<SettingRow title="Next" data-hotkey="next" data-testid="row" />)).toMatch(/^<div class="setting" data-hotkey="next" data-testid="row">/);
  });

  it("draws every Click to insert chip the same, saying what each value becomes", () => {
    const out = html(<InsertChips values={[{ token: "{user}", help: "their name" }]} onInsert={() => undefined} />);
    expect(out).toContain('class="var" type="button" title="their name" aria-label="Insert {user}: their name"');
  });

  it("writes a page switch's state beside it, hidden from screen readers (the switch says it)", () => {
    const out = html(<Switch label="Viewer points" on={false} onChange={() => undefined} words />);
    expect(out).toContain('aria-label="Viewer points"');
    expect(out).toContain('<span class="switch-words" aria-hidden="true">Off</span>');
  });
});

describe("PageHeader", () => {
  it("draws the title, its line and the actions, and leaves the crumbs to the window's frame", () => {
    const out = html(
      <PageHeader
        title="Ko-fi"
        lead="Donations from your page."
        crumbs={[{ label: "Integrations", href: "#integrations" }, { label: "Ko-fi" }]}
        actions={<button type="button">Test</button>}
      />,
    );
    expect(out).not.toContain("crumbs");
    expect(out).toContain('<h1 tabindex="-1">Ko-fi</h1><p>Donations from your page.</p>');
    expect(out).toContain('<div class="page-actions"><button type="button">Test</button></div>');
  });
});

describe("FoldRow", () => {
  it("is a button with the part's name and how it is set, that says whether the part it names is open", () => {
    const row = (open: boolean) =>
      html(<FoldRow id="wn-ads" title="Ad breaks" text="Tells you 1 minute before." open={open} onOpen={() => undefined} controls="ads" />);
    expect(row(false)).toMatch(/^<button id="wn-ads" type="button" class="fold-row" aria-expanded="false">/);
    expect(row(false)).toContain("<b>Ad breaks</b><span>Tells you 1 minute before.</span>");
    // Folded, there is nothing with that id to point at.
    expect(row(false)).not.toContain("aria-controls");
    expect(row(true)).toContain('aria-expanded="true" aria-controls="ads"');
  });
});

describe("BackBar", () => {
  it("is Back, then the path as links with one separator between, the last part this page", () => {
    const out = html(
      <BackBar
        trail={[
          { label: "Wheels", href: "#wheels" },
          { label: "Colour wheel", asWritten: true },
        ]}
        label="Back to Home"
        onBack={() => undefined}
      />,
    );
    expect(out.indexOf("Back to Home")).toBeGreaterThan(-1);
    expect(out.indexOf("Back to Home")).toBeLessThan(out.indexOf('<nav class="crumbs" aria-label="You are here">'));
    expect(out.match(/›/g)).toHaveLength(1);
    expect(out).toContain('<a href="#wheels">Wheels</a>');
    expect(out).toContain('<b aria-current="page">Colour wheel</b>');
  });
});

describe("EditorFooter", () => {
  it("puts the item's actions left, then the status, the second and the main button", () => {
    const out = html(
      <EditorFooter
        start={<button type="button">Delete</button>}
        status="Not saved to Twitch yet"
        tone="warn"
        secondary={<button type="button">Undo changes</button>}
        primary={<button type="button">Save to Twitch</button>}
      />,
    );
    const order = ["Delete", "spacer", "Not saved to Twitch yet", "Undo changes", "Save to Twitch"].map((word) => out.indexOf(word));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(out).toContain('class="editor-status small warn" role="status"');
    expect(out).toContain('class="foot editor-foot"');
  });
});

describe("MenuButton", () => {
  it("is a button that says it opens a menu, closed until pressed", () => {
    const out = html(<MenuButton trigger={<button type="button">More</button>} label="More" items={() => [{ label: "Delete" }]} />);
    expect(out).toContain('aria-haspopup="menu"');
    expect(out).toContain('aria-expanded="false"');
    expect(out).not.toContain('role="menu"');
  });
});
