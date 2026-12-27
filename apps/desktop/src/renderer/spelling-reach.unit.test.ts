// S-02's Language reaches every word of ShowSteward's own in its windows. The shared parts spell a plain
// string themselves; toasts, questions, menus and a page's own markup draw what they are given, so the
// page spells its words with spell or spelt (packages/ui/src/spelling.ts). This reads every page's source
// and names the ones that don't. Words held in a constant and drawn elsewhere are beyond it.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import { setSpelling, spell } from "@showsteward/ui";
import { lookWords } from "./animations/sets-format.js";
import { lastResultLine } from "./giveaways-panel/giveaway-panel-format.js";
import { eventWords } from "./rules/rule-words.js";
import { cancelQuestion } from "./schedule/schedule-format.js";

const root = fileURLToPath(new URL(".", import.meta.url));

/** Developers' pages, and the web deck's page: it opens on another device and doesn't follow the setting. */
const LEFT = ["gallery", "testing", "deck"];

/** Shared parts that spell a plain string given as their children. */
const SPELL_CHILDREN = new Set(["Chip", "HealthChip"]);
/** Attributes the browser draws or reads out as they are given. */
const DRAWN_ATTRIBUTES = new Set(["aria-label", "aria-description", "title", "placeholder", "alt"]);
/** Calls and properties that hold a toast's, a question's or a menu's words. */
const DRAWS_AS_GIVEN = /(^|\.)(show|confirm|ask|announce)$/;
const WORDS = new Set(["title", "text", "body", "message"]);

const isBritish = (text: string): boolean => spell(text, "en-US") !== text;

function unspelt(name: string, source: string): string[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, name.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];

  /** Whether the words at `node` are drawn as given, looking up to the nearest place that decides. */
  const drawnAsGiven = (node: ts.Node): boolean => {
    let property: string | null = null;
    for (let at = node, up = node.parent; up; at = up, up = up.parent) {
      if (ts.isTaggedTemplateExpression(up) && up.tag.getText() === "spelt") return false;
      // A comparison, a key looked up, or the question before a "?" is never drawn.
      if (
        ts.isBinaryExpression(up) &&
        up.operatorToken.kind !== ts.SyntaxKind.PlusToken &&
        up.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken &&
        up.right !== at
      )
        return false;
      if (ts.isBinaryExpression(up) && /^[!=]==?$/.test(up.operatorToken.getText())) return false;
      if (ts.isElementAccessExpression(up)) return false;
      if (ts.isConditionalExpression(up) && up.condition === at) return false;
      if (ts.isPropertyAssignment(up)) property ??= up.name.getText();
      if (ts.isCallExpression(up)) {
        const called = up.expression.getText();
        if (called === "spell" || called === "spellNode") return false;
        return DRAWS_AS_GIVEN.test(called) && property !== null && WORDS.has(property);
      }
      if (ts.isJsxAttribute(up)) return /^[a-z]/.test(up.parent.parent.tagName.getText()) && DRAWN_ATTRIBUTES.has(up.name.getText());
      if (ts.isJsxElement(up)) return !SPELL_CHILDREN.has(up.openingElement.tagName.getText());
      if (ts.isJsxFragment(up)) return true;
      if (ts.isFunctionLike(up) || ts.isVariableDeclaration(up)) return false;
    }
    return false;
  };

  const visit = (node: ts.Node): void => {
    const isWords =
      ts.isStringLiteralLike(node) ||
      ts.isJsxText(node) ||
      node.kind === ts.SyntaxKind.TemplateHead ||
      node.kind === ts.SyntaxKind.TemplateMiddle ||
      node.kind === ts.SyntaxKind.TemplateTail;
    if (isWords) {
      const { text } = node as ts.LiteralLikeNode;
      if (isBritish(text) && drawnAsGiven(node)) {
        found.push(`${name}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${text.replace(/\s+/g, " ").trim()}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** The shared parts that spell a plain string, and which of their words. */
const SPELLS: Readonly<Record<string, readonly string[]>> = {
  Banner: ["title", "text"],
  Button: ["label"],
  EmptyState: ["title", "text"],
  Tooltip: ["text"],
  SettingRow: ["title", "text"],
  PageHeader: ["title", "lead"],
  EditorFooter: ["status"],
  Field: ["label", "help"],
};
/** What a value put into words is when it is somebody's own: a thing's name or title, what was typed, who sent it. */
const NAMES = /(\.(name|title|donorName|login|displayName|sceneName|word|message|by|lastBy)|\b(name|query|search|find)(\.trim\(\))?)!?$/;

/** Format functions whose words hold a name, or the Core's sentence, for want of anything in the words themselves to say so. */
const NAMING =
  /^(postsTo|bridgeTitle|namesLine|groupsLine|obsConnectedLine|connectedLine|adBreaksWords|bigHeistLine|alertPlays|redeemedLine|recapSubtitle|rewardText|replyNow|whereWords|widgetLayoutNote|sharedGoalWords|refusalWords|troubleWords|kofiLast|supporterLast|seListening)\(/;

/** ShowSteward's own tables, and its own words that are only called a name or a title: services, filters, a page's rows. */
const OWN_TABLE = /^[A-Z][A-Z_]+[[.]/;
const OWN_WORDS = new Set([
  "app-pages/general-view.tsx label.title",
  "chat-filters/filter-settings.tsx name",
  "dashboard/music-panel.tsx repeat.title",
  "donations/integrations-view.tsx name",
  "donations/service-parts.tsx name",
  "donations/supporter-page.tsx name",
  "hotkeys/hotkey-parts.tsx name",
  "widget-looks/look-suggestion.tsx unseen.title",
]);

/**
 * Names put straight into a string that a shared part spells: each needs `asWritten`, or to go in as an element. It
 * reads only what is written in the attribute: words a format function makes are tried below, with names in them.
 */
function respelt(name: string, source: string): string[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const values = (at: ts.Expression): ts.Expression[] => {
    if (ts.isParenthesizedExpression(at) || ts.isNonNullExpression(at)) return values(at.expression);
    if (ts.isConditionalExpression(at)) return [...values(at.whenTrue), ...values(at.whenFalse)];
    if (ts.isTemplateExpression(at)) return at.templateSpans.flatMap((span) => values(span.expression));
    if (ts.isTaggedTemplateExpression(at)) return ts.isTemplateExpression(at.template) ? values(at.template) : [];
    if (ts.isBinaryExpression(at))
      return at.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? values(at.right) : [...values(at.left), ...values(at.right)];
    return [at];
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const spelt = SPELLS[node.tagName.getText()] ?? [];
      const given = node.attributes.properties.filter(ts.isJsxAttribute);
      if (spelt.length > 0 && !given.some((a) => a.name.getText() === "asWritten")) {
        // A title and text made elsewhere and spread in: nothing here says what they hold.
        for (const a of node.attributes.properties) {
          if (spelt.includes("text") && ts.isJsxSpreadAttribute(a) && ts.isCallExpression(a.expression)) {
            found.push(`${name}:${file.getLineAndCharacterOfPosition(a.getStart()).line + 1} ${a.expression.getText()}`);
          }
        }
        for (const a of given) {
          if (!spelt.includes(a.name.getText()) || !a.initializer || !ts.isJsxExpression(a.initializer) || !a.initializer.expression) continue;
          for (const value of values(a.initializer.expression)) {
            const words = value.getText();
            if (!(NAMES.test(words) || NAMING.test(words)) || OWN_TABLE.test(words) || OWN_WORDS.has(`${name} ${words}`)) continue;
            found.push(`${name}:${file.getLineAndCharacterOfPosition(a.getStart()).line + 1} ${words}`);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

const pages = (): string[] =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name))
    .map((e) => relative(root, join(e.parentPath, e.name)).replaceAll("\\", "/"))
    .filter((path) => !LEFT.includes(path.split("/")[0]!));

afterEach(() => setSpelling("en-GB"));

// Every page is read and parsed here: some seconds on a busy PC.
describe("ShowSteward's own words in the windows", { timeout: 30_000 }, () => {
  it("are spelt wherever a page draws them itself", () => {
    const all = pages();
    expect(all.length).toBeGreaterThan(300);
    expect(all.flatMap((path) => unspelt(path, readFileSync(root + path, "utf8")))).toEqual([]);
  });

  it("leave a name put straight into a shared part's words", () => {
    const all = pages().filter((path) => path.endsWith(".tsx"));
    expect(all.flatMap((path) => respelt(path, readFileSync(root + path, "utf8")))).toEqual([]);
    expect(respelt("page.tsx", "const a = <Button label={`Add #${none.name}`} />;")).toHaveLength(1);
    expect(respelt("page.tsx", 'const a = <EmptyState title={on ? `Nothing for ${search.trim()}` : "None"} />;')).toHaveLength(1);
    expect(respelt("page.tsx", "const a = <Button asWritten label={`Add #${none.name}`} />;")).toEqual([]);
    expect(respelt("page.tsx", 'const a = <Banner tone="good" {...kofiLast(service, now)} />;')).toHaveLength(1);
    expect(respelt("page.tsx", 'const a = <SettingRow title="Posts to" text={postsTo(state)} />;')).toHaveLength(1);
    expect(respelt("page.tsx", "const a = <SettingRow title={<>{reward.title}</>} text={`${n} colours`} />;")).toEqual([]);
  });

  it("are found in markup, attributes, toasts and questions when they are not", () => {
    const missed = (code: string): number => unspelt("page.tsx", code).length;
    expect(missed("const a = <label>Colour</label>;")).toBe(1);
    expect(missed('const a = <button aria-label="Colour" />;')).toBe(1);
    expect(missed("const a = <button title={`${name}: colour`} />;")).toBe(1);
    expect(missed('toaster.show({ kind: "done", title: on ? "Raid cancelled" : "Raid sent" });')).toBe(1);
    expect(missed("void confirm({ title: `Delete ${name}?`, body: `Its colour goes too.` });")).toBe(1);
    // Spelt, drawn by a shared part that spells, or not drawn at all.
    expect(missed('const a = <label>{spell("Colour")}</label>;')).toBe(0);
    expect(missed("toaster.show({ title: spelt`${name} is a favourite` });")).toBe(0);
    expect(missed('const a = <SettingRow title="Accent colour" />;')).toBe(0);
    expect(missed("const a = <Chip>Cancelled</Chip>;")).toBe(0);
    expect(missed('const a = <p className="centre">{fill === "colour" ? "Yes" : "No"}</p>;')).toBe(0);
  });
});

describe("English (United States) in the pages' own words", () => {
  const stream = { id: "1", startsAt: Date.UTC(2026, 11, 23, 19), weekly: false } as Parameters<typeof cancelQuestion>[0];
  const now = Date.UTC(2026, 11, 22, 12);
  const row = { at: now, prize: "Colour print", pretend: false, outcome: "cancelled", winners: [] } as unknown as NonNullable<
    Parameters<typeof lastResultLine>[0]
  >;

  it("spells a question and the toast after it", () => {
    expect(cancelQuestion(stream, now, "Europe/London").body).toContain("Viewers see it as cancelled on Twitch.");
    setSpelling("en-US");
    const question = cancelQuestion(stream, now, "Europe/London");
    expect(question.body).toContain("Viewers see it as canceled on Twitch.");
    expect(question.done).toBe("Wednesday's stream is canceled on Twitch");
  });

  it("leaves what the streamer named alone", () => {
    expect(lastResultLine(row, now)).toMatch(/Colour print\. Cancelled\.$/);
    setSpelling("en-US");
    expect(lastResultLine(row, now)).toMatch(/Colour print\. Canceled\.$/);
  });

  it("spells a trigger's words and a set's look, and leaves an event it doesn't know", () => {
    setSpelling("en-US");
    expect(eventWords("giveaway.cancelled", { events: new Map() })).toBe("A giveaway is canceled");
    expect(eventWords("plugin.colour", { events: new Map() })).toBe("plugin.colour");
    expect(lookWords({ colours: null, headingFont: "Nunito", textFont: "Nunito" } as unknown as Parameters<typeof lookWords>[0])).toBe(
      "Your overlay theme's colors, Nunito.",
    );
  });
});
