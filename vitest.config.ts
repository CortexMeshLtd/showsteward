import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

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
  ...Object.entries(packages).map(([name, dir]) => ({
    find: `@showsteward/${name}`,
    replacement: `${repoRoot}${dir}/src/index.ts`,
  })),
];

export default defineConfig(({ mode }) => {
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
      name,
      root: dir,
      include: [`src/**/*.${kind}.test.{ts,tsx}`],
      environment: "node",
      // Unit test files share their workers: about four times quicker, as most of the time went on loading the same
      // modules for each file. It rests on rule 5 (no module-level state). A test that passes alone and fails here has
      // something left behind by another: find it with `pnpm test --isolate`, which the release run uses.
      isolate: kind !== "unit",
      env: { SHOWSTEWARD_CONNECTION_DIR: testConnectionDir },
      // CSS is read as text (`?raw`) by the ui token tests; Vitest blanks it otherwise.
      css: { include: [/\.css(\?raw)?$/] },
      testTimeout: timeouts[kind],
      hookTimeout: timeouts[kind],
      // How long expect.poll waits when it isn't told: Vitest's own is 1 second.
      ...(process.env.CI ? { expect: { poll: { timeout: 5_000 } } } : {}),
      ...own,
    },
  });
  return {
    test: {
      // Integration and end-to-end tests start Electron, the Core and Cloudflare's runtime: this stops what an earlier
      // run of this checkout left running, and after the run anything of it still running (tests/plan/support/processes.ts).
      globalSetup: kind === "unit" ? [] : ["tests/plan/support/run-guard.ts"],
      // No passWithNoTests: a mistyped path must not look like a pass.
      projects: [
        ...Object.entries(packages).map(([name, dir]) =>
          project(name, dir, drawnApart && name === "desktop" ? { exclude: [...configDefaults.exclude, ...DRAWN] } : {}),
        ),
        ...(drawnApart ? [project("desktop-drawn", packages.desktop, { include: DRAWN, maxWorkers: 1, sequence: { groupOrder: 1 } })] : []),
        // The checks' own parts: the segment map, the records and the queue.
        { test: { name: "check-tools", root: "tools/check", include: [`*.${kind}.test.mjs`], environment: "node", testTimeout: timeouts[kind] } },
        // The test tools' own pure parts (which processes a run may stop).
        { test: { name: "test-tools", root: "tests/plan/support", include: [`*.${kind}.test.ts`], environment: "node", testTimeout: timeouts[kind] } },
      ],
    },
  };
});
