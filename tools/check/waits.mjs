// Every test that still leans on real time: `node tools/check/waits.mjs [file or folder ...]`.
// First what the lint rule refuses (test-rules.mjs), then what was let through on purpose, each with the reason written beside it.
// It reads no types, so it takes seconds where the whole lint takes minutes.
import process from "node:process";
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import testRules from "./test-rules.mjs";

/** The tests and what only tests use: also what eslint.config.js holds the rule for. */
export const TESTS = [
  "**/*.test.{ts,tsx,mjs}",
  "{packages,apps}/**/{fake,fakes,fake-*,testing,harness,*-harness,*.harness}.ts",
  "{packages,apps}/**/{testing,*-fake}/**/*.ts",
  "tests/plan/**/*.ts",
  "tests/features/**/*.ts",
];

if (process.argv[1]?.endsWith("waits.mjs")) {
  const places = process.argv.slice(2);
  const eslint = new ESLint({
    overrideConfigFile: true,
    errorOnUnmatchedPattern: false,
    overrideConfig: [
      { ignores: ["**/node_modules/**", "**/dist/**", "**/out/**", "**/target/**", "tests/plan/output/**", "**/.wrangler/**"] },
      {
        files: TESTS,
        languageOptions: { parser: tseslint.parser },
        linterOptions: { reportUnusedDisableDirectives: "off" },
        plugins: { showsteward: testRules },
        rules: { "showsteward/no-real-waiting": "error" },
      },
    ],
  });
  const results = await eslint.lintFiles(places.length > 0 ? places : ["packages", "apps", "tests", "tools"]);
  const at = (file, line) => `${file.replaceAll("\\", "/").replace(`${process.cwd().replaceAll("\\", "/")}/`, "")}:${line}`;
  const ours = (m) => m.ruleId === "showsteward/no-real-waiting";
  const left = results.flatMap((r) => r.messages.filter(ours).map((m) => `${at(r.filePath, m.line)}  ${m.messageId}`));
  const allowed = results.flatMap((r) =>
    r.suppressedMessages
      .filter(ours)
      .map((m) => `${at(r.filePath, m.line)}  ${m.messageId}: ${m.suppressions.map((s) => s.justification || "NO REASON GIVEN").join("; ")}`),
  );
  process.stdout.write(
    `${[...left, "", `${left.length} to change.`, "", ...allowed, "", `${allowed.length} let through, each with its reason.`].join("\n")}\n`,
  );
  process.exitCode = left.length > 0 ? 1 : 0;
}
