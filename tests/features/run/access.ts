/**
 * Whether a page can be used without a mouse, without good eyes or without steady hands (access-in-page.mjs): one line for each thing that
 * is wrong. What viewers see isn't measured: its colours are the streamer's.
 */
import type { CDPSession, Page } from "@playwright/test";
import { startsTabbing, stopsTabbing, tabbed, wrongOnThePage, type Wrong } from "./access-in-page.mjs";

/** Pictures of what viewers see, and the streamer's own artwork: not the app's text. */
const VIEWERS =
  ".ss-stage, .stage, .thumb, .ovp, canvas, svg, iframe, video, [data-viewers-see], .player-stage, .ap-stage, .lib-stage, .chat-named, .cm-name, .swatch";
/** What must have a name, by the role the browser gives it. */
const NAMED = new Set([
  ...["button", "link", "checkbox", "radio", "switch", "slider", "spinbutton", "textbox", "searchbox", "combobox", "listbox", "tab", "menuitem"],
  ...["menuitemcheckbox", "menuitemradio", "option", "treeitem", "dialog", "alertdialog", "radiogroup", "tablist", "progressbar", "meter", "image", "img"],
  ...["DisclosureTriangle", "ColorWell"],
]);
/** More than any page has. */
const MOST_TABS = 600;

const sessions = new WeakMap<Page, CDPSession>();
async function sessionOf(page: Page): Promise<CDPSession> {
  const known = sessions.get(page);
  if (known) return known;
  const session = await page.context().newCDPSession(page);
  sessions.set(page, session);
  return session;
}
/** Controls, pictures and dialogs with no name for a screen reader, from the browser's own tree of them. */
async function unnamed(page: Page): Promise<Wrong[]> {
  const cdp = await sessionOf(page);
  await cdp.send("Accessibility.enable");
  const { nodes } = await cdp.send("Accessibility.getFullAXTree");
  await cdp.send("Accessibility.disable");
  const wrong: Wrong[] = [];
  for (const { ignored, role: { value: role } = {}, name, backendDOMNodeId } of nodes) {
    if (ignored || !NAMED.has(String(role)) || String(name?.value ?? "").trim() !== "" || backendDOMNodeId === undefined) continue;
    const { object } = await cdp.send("DOM.resolveNode", { backendNodeId: backendDOMNodeId });
    const { result } = await cdp.send("Runtime.callFunctionOn", {
      objectId: object.objectId!,
      returnByValue: true,
      functionDeclaration: "function () { return (this instanceof Element ? this : this.parentElement).cloneNode(false).outerHTML.slice(0, 160); }",
    });
    wrong.push({ rule: "name", what: String(result.value), why: `a ${String(role)} with no name` });
  }
  return wrong;
}
/** Goes round with Tab: what it never comes to, what it can't leave, and what looks no different while it is there. */
async function roundWithTab(page: Page, within: string | null): Promise<Wrong[]> {
  await page.evaluate(startsTabbing, within);
  for (let i = 0; i < MOST_TABS; i++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate(tabbed)) break;
  }
  return page.evaluate(stopsTabbing);
}

/** What was found on a page once, for as many sentences as ask. */
export class Access {
  private read: Promise<Wrong[]> | null = null;
  private tab: Promise<Wrong[]> | null = null;
  /** `within`: only this part of it is gone round with Tab. */
  constructor(
    private readonly page: Page,
    private readonly within: string | null = null,
  ) {}
  async wrong(...rules: string[]): Promise<string[]> {
    this.read ??= Promise.all([unnamed(this.page), this.page.evaluate(wrongOnThePage, VIEWERS)]).then((all) => all.flat());
    return told(await this.read, rules);
  }
  async withTab(...rules: string[]): Promise<string[]> {
    this.tab ??= roundWithTab(this.page, this.within);
    return told(await this.tab, rules);
  }
}
const told = (all: readonly Wrong[], rules: readonly string[]): string[] =>
  all.filter(({ rule }) => rules.includes(rule)).map(({ what, why }) => `${what}: ${why}`);
