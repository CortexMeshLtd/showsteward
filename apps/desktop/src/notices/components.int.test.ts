import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { collectComponents, homepageOf, licenceOf, writeBuildInfo, type ComponentsFile } from "./components.js";

let root: string | null = null;
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
  root = null;
});

async function pkg(dir: string, json: object, files: Record<string, string> = {}): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "package.json"), JSON.stringify(json));
  for (const [name, text] of Object.entries(files)) await writeFile(path.join(dir, name), text);
}

/** apps/desktop -> react, @showsteward/core (workspace) -> ws; electron (development) -> @electron/get, which never ships. */
async function fixture(): Promise<string> {
  root = await mkdtemp(path.join(tmpdir(), "ss-components-"));
  const app = path.join(root, "apps", "desktop");
  const nm = path.join(root, "node_modules");
  await pkg(app, { name: "@showsteward/desktop", dependencies: { react: "1", "@showsteward/core": "workspace:*" }, devDependencies: { electron: "1" } });
  await pkg(
    path.join(nm, "react"),
    { name: "react", version: "19.3.1", license: "MIT", homepage: "https://react.dev/" },
    { LICENSE: "MIT License\n\nCopyright (c) Meta" },
  );
  await pkg(path.join(nm, "@showsteward", "core"), { name: "@showsteward/core", dependencies: { ws: "8" }, optionalDependencies: { "not-here": "1" } });
  await pkg(
    path.join(nm, "ws"),
    { name: "ws", version: "8.23.3", licenses: [{ type: "MIT" }], repository: "git+https://github.com/websockets/ws.git" },
    { LICENSE: "ws licence", NOTICE: "ws notice" },
  );
  await pkg(
    path.join(nm, "electron"),
    { name: "electron", version: "45.8.1", license: "MIT", dependencies: { "@electron/get": "1" } },
    { LICENSE: "Electron" },
  );
  await pkg(path.join(nm, "@electron", "get"), { name: "@electron/get", version: "1.0.0", license: "MIT" });
  return app;
}

describe("X-15's component list, written at build time", () => {
  it("lists what ships: production dependencies through the workspace packages, and Electron alone", async () => {
    const app = await fixture();
    const list = await collectComponents(app);
    expect(list.map((c) => `${c.name} ${c.version} ${c.licence}`)).toEqual(["electron 45.8.1 MIT", "react 19.3.1 MIT", "ws 8.23.3 MIT"]);
    const ws = list.find((c) => c.name === "ws")!;
    expect(ws.text).toContain("ws licence");
    expect(ws.text).toContain("ws notice");
    expect(ws.homepage).toBe("https://github.com/websockets/ws");
    expect(list.find((c) => c.name === "react")!.what).toBe("The interface");
  });

  it("a package that ships no licence file gets its text from packaging/licences, and the build fails without it", async () => {
    const app = await fixture();
    const speech = path.join(root!, "node_modules", "sherpa-onnx-win-x64");
    await pkg(path.join(root!, "node_modules", "@showsteward", "core"), { name: "@showsteward/core", dependencies: { "sherpa-onnx-win-x64": "2" } });
    await pkg(speech, { name: "sherpa-onnx-win-x64", version: "2.0.4", license: "Apache-2.0" });
    await expect(collectComponents(app)).rejects.toThrow(/Apache-2\.0/);
    await pkg(path.join(app, "packaging", "licences"), {}, { "Apache-2.0.txt": "Apache words\n", "ONNX-Runtime-MIT.txt": "MIT words\n" });
    const listed = (await collectComponents(app)).find((c) => c.name === "sherpa-onnx-win-x64")!;
    expect(listed.text).toMatch(/^Apache words\n[\s\S]*ONNX Runtime, which is built into it:\n\nMIT words$/);
  });

  it("has a licence and its text for everything this copy ships", async () => {
    const list = await collectComponents(fileURLToPath(new URL("../..", import.meta.url)));
    expect(list.length).toBeGreaterThan(20);
    expect(list.filter((c) => c.text.trim() === "" || c.licence === "Not stated").map((c) => c.name)).toEqual([]);
    expect(list.filter((c) => /\bA?GPL/.test(c.licence)).map((c) => c.name)).toEqual([]);
  });

  it("writes the list and the build date into dist", async () => {
    const app = await fixture();
    await writeBuildInfo(app, new Date("2026-12-09T12:00:00Z"));
    const file = JSON.parse(await readFile(path.join(app, "dist", "third-party-components.json"), "utf8")) as ComponentsFile;
    expect(file.components).toHaveLength(3);
    expect(JSON.parse(await readFile(path.join(app, "dist", "build-info.json"), "utf8"))).toEqual({ builtAt: "2026-12-09T12:00:00.000Z" });
  });

  it("reads a licence and a web address however the package states them", () => {
    expect([licenceOf({ license: "ISC" }), licenceOf({ license: { type: "BSD" } }), licenceOf({ licenses: ["MIT", "Apache-2.0"] }), licenceOf({})]).toEqual([
      "ISC",
      "BSD",
      "(MIT OR Apache-2.0)",
      "Not stated",
    ]);
    expect(homepageOf({ repository: "nodeca/argparse" })).toBe("https://github.com/nodeca/argparse");
    expect(homepageOf({ homepage: "javascript:alert(1)" })).toBeNull();
  });
});
