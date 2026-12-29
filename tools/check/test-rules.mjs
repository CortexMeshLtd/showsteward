// The lint rule for every test (eslint.config.js): a test waits for the thing it means, never for a time to pass.
// What to do instead is in TESTING.md, "Waiting". A wait that is itself what is being made (a stand-in that answers late
// on purpose) says so beside an eslint-disable, as every rule turned off here does.

const MESSAGES = {
  wait: "A test never sits through a fixed time. Wait for what it means (TESTING.md, Waiting).",
  elapsed: "A test never measures real time: a busy computer fails it. Give the code a pretend clock (TESTING.md, Waiting).",
  force: "force: true presses what a person could not press. Wait for it to be ready, or press what a person would.",
};

/** What Playwright does to a control, as a person would. */
const PRESSES = new Set(["click", "dblclick", "check", "uncheck", "setChecked", "fill", "clear", "hover", "tap", "dragTo", "selectOption", "selectText"]);

const isTimer = (node) =>
  (node.type === "Identifier" && node.name === "setTimeout") ||
  (node.type === "MemberExpression" && node.property.name === "setTimeout" && ["window", "globalThis", "timers"].includes(node.object.name));

const isNow = (node) =>
  node?.type === "CallExpression" &&
  node.callee.type === "MemberExpression" &&
  node.callee.property.name === "now" &&
  ["Date", "performance"].includes(node.callee.object.name);

/** A time noted earlier, by its name: a constant's is in capitals. */
const isMark = (node) =>
  node.type === "Identifier" ? node.name !== node.name.toUpperCase() : node.type === "MemberExpression" || node.type === "TSNonNullExpression";

/** What a promise is kept with, by the first parameter of the `new Promise` a node is in. One that is broken by a timer gives up: a limit. */
function settlers(node) {
  for (let at = node.parent; at; at = at.parent)
    if (at.type === "NewExpression" && at.callee.name === "Promise") return (at.arguments[0]?.params ?? []).slice(0, 1).map((p) => p.name);
  return null;
}

/** Whether a callback only settles the promise: `done`, `() => done()`, `() => { done(x); }`. */
function onlySettles(run, names) {
  if (run?.type === "Identifier") return names.includes(run.name);
  if (!run || !/Function/.test(run.type)) return false;
  const body = run.body.type === "BlockStatement" ? (run.body.body.length === 1 ? run.body.body[0].expression : null) : run.body;
  return body?.type === "CallExpression" && names.includes(body.callee.name);
}

/** @type {import("eslint").ESLint.Plugin} */
export default {
  rules: {
    "no-real-waiting": {
      meta: { type: "problem", messages: MESSAGES, schema: [] },
      create(context) {
        const pretend = /useFakeTimers/.test(context.sourceCode.text);
        return {
          CallExpression(node) {
            if (node.callee.type === "MemberExpression" && node.callee.property.name === "waitForTimeout") context.report({ node, messageId: "wait" });
            const names = isTimer(node.callee) ? settlers(node) : null;
            if (names && onlySettles(node.arguments[0], names)) context.report({ node, messageId: "wait" });
          },
          ImportDeclaration(node) {
            if (!/^(node:)?timers\/promises$/.test(node.source.value)) return;
            for (const one of node.specifiers)
              if (one.type !== "ImportSpecifier" || one.imported.name === "setTimeout") context.report({ node: one, messageId: "wait" });
          },
          // `Date.now() - started`, `Date.now() < end`: with fake timers those are pretend.
          BinaryExpression(node) {
            if (pretend) return;
            // `Date.now() - 60_000` and `- DAY` make a time in the past; `- started` measures one.
            const measured =
              node.operator === "-" ? isNow(node.left) && isMark(node.right) : /^[<>]=?$/.test(node.operator) && (isNow(node.left) || isNow(node.right));
            if (measured) context.report({ node, messageId: "elapsed" });
          },
          Property(node) {
            if (node.key.name !== "force" || node.value.value !== true) return;
            const call = node.parent.parent;
            if (call.type === "CallExpression" && PRESSES.has(call.callee.property?.name)) context.report({ node, messageId: "force" });
          },
        };
      },
    },
  },
};
