// @ts-check
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import testRules from "./tools/check/test-rules.mjs";
import { TESTS } from "./tools/check/waits.mjs";

/** Deep imports into another workspace package (only its main entry is public). */
const noDeepPackageImports = {
  // Sub-entries: windows load the IPC client and the log files without the rest of Core, and the relay (apps/relay) and the
  // mod view's page load their parts of the protocol without the rest, as do the page a theme is exported as and the frame a
  // widget's own look is drawn in.
  group: [
    "@showsteward/*/*",
    "!@showsteward/core/ipc-client",
    "!@showsteward/core/log-files",
    "!@showsteward/protocol/relay",
    "!@showsteward/protocol/modview",
    "!@showsteward/protocol/modview-crypto",
    "!@showsteward/protocol/widget-look-rules",
    "!@showsteward/protocol/look-text",
    "!@showsteward/protocol/theme-page",
    // The themes' HTML by itself: the Core and the windows read it without the player.
    "!@showsteward/player/theme-html",
  ],
  message: "Import a workspace package only through its main entry, e.g. '@showsteward/protocol'.",
};

/** `electron` is only allowed in apps/desktop. Core and protocol must run under plain Node. */
const noElectron = {
  paths: [{ name: "electron", message: "No electron imports in core or protocol: they run under plain Node (decision record 1)." }],
  patterns: [{ group: ["electron/*"], message: "No electron imports in core or protocol." }],
};

/**
 * A Core module is a top-level folder in packages/core/src. Another module may be
 * reached only through its index.ts. For a file `depth` folders below src/, a
 * relative path that climbs `depth` levels lands in src/, so the next segment is
 * a module name and anything but `index.js` after it is a deep import.
 * (src/index.ts is depth 0: there './settings/x.js' is the deep import.)
 * A test, or a stand-in for one, may also take what a module's testing.ts has: it is never in the shipped app.
 * @param {number} depth
 * @param {boolean} [testing]
 */
const moduleBoundary = (depth, testing = false) => ({
  regex: `^${depth === 0 ? "\\./" : "\\.\\./".repeat(depth)}[^./][^/]*/(?!${testing ? "(index|testing)" : "index"}\\.js$)`,
  message: "Import another Core module only through its index.ts ('../<module>/index.js'), and its stand-ins only in tests, from its testing.ts.",
});
/** What isn't shipped, at a folder depth: tests, stand-ins and what only they use. */
const testFiles = ["*.test.ts", "{fake,fakes,fake-*,testing,harness,*-harness,*.harness}.ts"];

const coreSrc = "packages/core/src";
const coreDepths = [0, 1, 2, 3, 4];

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "apps/desktop/out/**",
      "**/target/**",
      "spikes/**",
      "docs/**",
      ".github/modernize/**",
      ".claude/**",
      "tools/screen-compare/**",
      "tests/plan/output/**",
      "tests/features/output/**",
      "**/.wrangler/**",
      // The mod view page's bundled script, made by apps/relay/scripts/modview-page.mjs.
      "apps/relay/src/modview-page/client.generated.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  // React: a hook called out of order, or an effect that reads something it does not list (review finding SHIP-9).
  // An effect that leaves something out on purpose says why beside the rule it turns off.
  {
    files: ["packages/ui/src/**/*.{ts,tsx}", "apps/desktop/src/renderer/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: { "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "error" },
  },
  // The relay logs nothing: an address can hold a key, and a body holds people's names.
  { files: ["apps/relay/src/**/*.ts"], rules: { "no-console": "error" } },
  // Root config files are not part of any package tsconfig.
  {
    files: [
      "*.js",
      "*.ts",
      "apps/*/*.mjs",
      "apps/*/scripts/**/*.mjs",
      "apps/*/scripts/**/*.mts",
      "packages/*/scripts/**/*.mjs",
      "packages/*/page/**/*.js",
      "apps/mixer-engine/src/page/*.js",
      "tools/**/*.mjs",
      "tools/**/*.mts",
      "tools/theme-sheet/*.ts",
      "tests/plan/support/*.cjs",
      "tests/features/run/*.mjs",
      "tests/features/run/app/*.mjs",
      "tests/features/run/app/*.cjs",
      "assets/**/*.mjs",
      "site/**/*.js",
    ],
    ...tseslint.configs.disableTypeChecked,
  },

  // Read by Node before the Core (`--require`), so it has to be CommonJS.
  { files: ["tests/plan/support/*.cjs", "tests/features/run/app/*.{cjs,mjs}"], rules: { "no-undef": "off", "@typescript-eslint/no-require-imports": "off" } },

  // The on-demand test-plan suite (tests/plan): Playwright's fixtures take an object pattern even when none are used.
  { files: ["tests/plan/**/*.ts"], rules: { "no-empty-pattern": "off" } },

  // Every test and what only tests use: no fixed waits and no measuring of real time (TESTING.md, Waiting).
  {
    files: TESTS,
    plugins: { showsteward: testRules },
    rules: { "showsteward/no-real-waiting": "error" },
  },

  // Everywhere: no deep imports into workspace packages.
  {
    files: ["packages/**/*.{ts,tsx}", "apps/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": ["error", { patterns: [noDeepPackageImports] }] },
  },
  // Protocol: no electron.
  {
    files: ["packages/protocol/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { paths: noElectron.paths, patterns: [noDeepPackageImports, ...noElectron.patterns] }],
    },
  },
  // Core: no electron, and module boundaries. One block per folder depth, because
  // flat config replaces (not merges) a rule's options for files matched later.
  ...coreDepths.map((depth) => ({
    files: [`${coreSrc}/${"*/".repeat(depth)}*.ts`],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: noElectron.paths,
          patterns: [noDeepPackageImports, ...noElectron.patterns, moduleBoundary(depth)],
        },
      ],
    },
  })),
  ...coreDepths.map((depth) => ({
    files: [
      ...testFiles.map((name) => `${coreSrc}/${"*/".repeat(depth)}${name}`),
      ...(depth > 0 ? [`${coreSrc}/*-fake/${"*/".repeat(depth - 1)}*.ts`] : []),
      ...(depth > 1 ? [`${coreSrc}/*/testing/${"*/".repeat(depth - 2)}*.ts`] : []),
    ],
    rules: {
      "no-restricted-imports": ["error", { paths: noElectron.paths, patterns: [noDeepPackageImports, ...noElectron.patterns, moduleBoundary(depth, true)] }],
    },
  })),
  // Dynamic import('electron') in core or protocol.
  {
    files: ["packages/core/**/*.ts", "packages/protocol/**/*.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "ImportExpression[source.value=/^electron(\\/|$)/]",
          message: "No electron imports in core or protocol.",
        },
      ],
    },
  },
);
