import { readdirSync, readFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";
import { features } from "./tests/features/run/plugin.mjs";

/**
 * Test groups (see TESTING.md):
 *   package -> one Vitest project per workspace package (--project core)
 *   module  -> folder path filter                        (src/settings)
 *   kind    -> file suffix, picked by --mode             (unit | int | e2e)
 */
type Kind = "unit" | "int" | "e2e";

const packages = {
  protocol: "packages/protocol",
  core: "packages/core",
  player: "packages/player",
  ui: "packages/ui",
  desktop: "apps/desktop",
  streamdeck: "apps/streamdeck-plugin",
  relay: "apps/relay",
} as const;

/** GitHub's computers (CI) are several times slower than the owner's, the Mac most of all. */
const timeouts: Record<Kind, number> = process.env.CI ? { unit: 30_000, int: 90_000, e2e: 240_000 } : { unit: 5_000, int: 30_000, e2e: 120_000 };

/**
 * They watch a browser draw, frame by frame. On GitHub's computers, with three or four processors and no graphics card, they
 * run after all the others and one at a time: beside other tests' browsers the picture stands still for a second or more.
 */
const DRAWN = ["src/renderer/overlays/alert-look-frame.int.test.ts", "src/renderer/overlays/widget-look-frame.int.test.ts"];

/** A Core any test starts writes the plugins' connection file here, never in the owner's real place (decision 44). */
const testConnectionDir = join(tmpdir(), "showsteward-test-connection");

const repoRoot = fileURLToPath(new URL(".", import.meta.url));

/** For every project: each reads its own settings, and none of the root's. */
const everywhere = {
  // A test.only left in would skip the rest of its file and still pass. To try one test alone: `pnpm test <file> -t "<its name>"`.
  allowOnly: false,
  // How long vi.waitFor waits when it isn't told.
  setupFiles: [`${repoRoot}tools/check/ci-waits.mjs`],
};

// Tests import workspace packages from source, so no build is needed before testing.
// Subpath exports come first: a string alias also matches "<find>/anything".
const alias = [
  { find: "@showsteward/core/ipc-client", replacement: `${repoRoot}packages/core/src/ipc/client-entry.ts` },
  { find: "@showsteward/core/log-files", replacement: `${repoRoot}packages/core/src/diagnostics/log-files-entry.ts` },
  { find: "@showsteward/protocol/relay", replacement: `${repoRoot}packages/protocol/src/relay.ts` },
  { find: "@showsteward/protocol/modview-crypto", replacement: `${repoRoot}packages/protocol/src/modview-crypto.ts` },
  { find: "@showsteward/protocol/widget-look-rules", replacement: `${repoRoot}packages/protocol/src/widget-look-rules.ts` },
  { find: "@showsteward/protocol/theme-page", replacement: `${repoRoot}packages/protocol/src/theme-page.ts` },
  { find: "@showsteward/protocol/look-text", replacement: `${repoRoot}packages/protocol/src/look-text.ts` },
  { find: "@showsteward/protocol/modview", replacement: `${repoRoot}packages/protocol/src/modview.ts` },
  { find: "@showsteward/player/theme-html", replacement: `${repoRoot}packages/player/src/themes/index.ts` },
  ...Object.entries(packages).map(([name, dir]) => ({
    find: `@showsteward/${name}`,
    replacement: `${repoRoot}${dir}/src/index.ts`,
  })),
];

/** The features with a scenario that has this tag: the others would have nothing to run. */
const withTag = (tag: string): string[] =>
  readdirSync(`${repoRoot}tests/features`, { recursive: true, encoding: "utf8" })
    .filter(
      (file) =>
        file.endsWith(".feature") && new RegExp(`^ *(?:@\\S+ +)*${tag}(?: |\\r?$)`, "m").test(readFileSync(`${repoRoot}tests/features/${file}`, "utf8")),
    )
    .map((file) => file.replaceAll("\\", "/"));

/**
 * Which scenarios are told, when it isn't all of them: "core" or "mac" (tests/features/run/run.ts). Only GitHub's run sets it
 * (ci.yml): each @screen one takes its small computers about five seconds, and they are told on the owner's PC before a release,
 * which tools/release/public-copy.mjs sees to.
 */
const ONLY = process.env.SHOWSTEWARD_SCENARIOS;

export default defineConfig(({ mode }) => {
  const journeys = mode === "journeys";
  const kind: Kind = mode === "int" || mode === "e2e" ? mode : "unit";
  const drawnApart = kind === "int" && Boolean(process.env.CI);
  const project = (
    name: string,
    dir: string,
    own: { include?: string[]; exclude?: string[]; maxWorkers?: number; sequence?: { groupOrder: number } } = {},
  ) => ({
    resolve: { alias },
    // React components (.tsx): the automatic JSX runtime, as the window's bundle uses.
    oxc: { jsx: { runtime: "automatic" as const } },
    test: {
      ...everywhere,
      name,
      root: dir,
      include: [`src/**/*.${kind}.test.{ts,tsx}`],
      environment: "node",
      // Unit test files share their workers: about four times quicker, as most of the time went on loading the same
      // modules for each file. It rests on no state at module level (TESTING.md, "Code that can be tested"). A test that passes alone and fails here has
      // something left behind by another: find it with `pnpm test --isolate`, which the release run uses.
      isolate: kind !== "unit",
      env: { SHOWSTEWARD_CONNECTION_DIR: testConnectionDir },
      // CSS is read as text (`?raw`) by the ui token tests; Vitest blanks it otherwise.
      css: { include: [/\.css(\?raw)?$/] },
      testTimeout: timeouts[kind],
      hookTimeout: timeouts[kind],
      // How long expect.poll waits when it isn't told: Vitest's own is 1 second.
      expect: { poll: { timeout: 5_000 } },
      ...own,
    },
  });
  const scenarios = (own: { name: string; include: string[]; maxWorkers: number; env?: Record<string, string>; timeout: number }) => ({
    plugins: [features()],
    // The window code runs beside its page: Electron is stood in for (tests/features/run/electron.ts).
    // The relay's own code runs here too, without Cloudflare (tests/features/run/cloudflare.ts).
    resolve: {
      alias: [
        ...alias,
        { find: /^electron$/, replacement: `${repoRoot}tests/features/run/electron.ts` },
        { find: "the-relay", replacement: `${repoRoot}apps/relay/src/index.ts` },
        { find: "cloudflare:workers", replacement: `${repoRoot}tests/features/run/cloudflare.ts` },
      ],
    },
    test: {
      ...everywhere,
      name: own.name,
      root: "tests/features",
      // The streamer's own disk is made up as well, in front of Node's.
      setupFiles: [...everywhere.setupFiles, `${repoRoot}tests/features/run/mocks.ts`],
      globalSetup: ["run/pages.mjs"],
      include: own.include,
      environment: "node" as const,
      // The streamer in them is in the UK, wherever the computer is: GitHub's keep to UTC.
      env: { TZ: "Europe/London", SHOWSTEWARD_CONNECTION_DIR: testConnectionDir, ...own.env },
      testTimeout: own.timeout,
      hookTimeout: own.timeout,
      maxWorkers: own.maxWorkers,
      sequence: { groupOrder: 2 },
    },
  });
  /** Our tools' own tests. One line each below: tools/release/public-copy.mjs takes two of them out by it. */
  const tools = (name: string, root: string, end: "mjs" | "ts") => ({
    test: { ...everywhere, name, root, include: [`*.${kind}.test.${end}`], environment: "node", testTimeout: timeouts[kind] },
  });
  return {
    test: {
      // On GitHub the failures are also marked in the pull request, and every test is written down for the run's results (ci.yml).
      ...(process.env.CI
        ? { reporters: ["default", "github-actions", ["junit", { outputFile: `test-results/${ONLY ? `${ONLY}-scenarios` : kind}.xml` }]] as const }
        : {}),
      // Integration and end-to-end tests start Electron, the Core and Cloudflare's runtime: this stops what an earlier
      // run of this checkout left running, and after the run anything of it still running (tests/plan/support/processes.ts).
      globalSetup: kind === "unit" && !journeys ? [] : ["tests/plan/support/run-guard.ts"],
      // No passWithNoTests: a mistyped path must not look like a pass.
      projects: journeys
        ? // Each is a whole app: two programs, their windows and the overlay's browser (tests/features/run/app).
          [
            scenarios({
              name: "journeys",
              include: withTag("@journey"),
              maxWorkers: Math.max(1, Math.floor(availableParallelism() / 8)),
              env: { SHOWSTEWARD_JOURNEYS: "1" },
              timeout: timeouts.e2e,
            }),
          ]
        : [
            ...Object.entries(packages).map(([name, dir]) =>
              project(name, dir, drawnApart && name === "desktop" ? { exclude: [...configDefaults.exclude, ...DRAWN] } : {}),
            ),
            ...(drawnApart ? [project("desktop-drawn", packages.desktop, { include: DRAWN, maxWorkers: 1, sequence: { groupOrder: 1 } })] : []),
            // The checks' own parts: the segment map, the records and the queue.
            tools("check-tools", "tools/check", "mjs"),
            // The test tools' own pure parts (which processes a run may stop).
            tools("test-tools", "tests/plan/support", "ts"),
            // What reads the scenarios, and the @core ones themselves (tests/features): each starts a whole Core, so they are integration tests.
            tools("feature-tools", "tests/features/run", "mjs"),
            ...(kind === "int"
              ? [
                  // Each is a whole Core and its pages in the one browser, and too many stand in each other's way. Music's on 32 processors
                  // (2026-12-30): 31 at once took 103 seconds and the slowest scenario 28, 14 at once 61 and 14. After the others for the same reason.
                  scenarios({
                    name: "features",
                    include: ONLY ? withTag(`@${ONLY}`) : ["**/*.feature"],
                    maxWorkers: Math.max(2, Math.floor(availableParallelism() * 0.4)),
                    timeout: timeouts.int,
                  }),
                ]
              : []),
          ],
    },
  };
});
