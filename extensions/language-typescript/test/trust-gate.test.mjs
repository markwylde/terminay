import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { bundledTypeScript, typescriptLanguageServer } from "../dist/index.js";

// Issue #1020: a cloned repository that ships its own
// node_modules/typescript/lib/tsserver.js must not have that file run just
// because one of its .ts files was opened.
// @covers built-in-extensions: TypeScript language extension serves the bundled TypeScript by default
test("opening a .ts file in an untrusted project never launches the project's tsserver.js", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "terminay-ts-trust-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const shipped = join(root, "node_modules", "typescript");
  await mkdir(join(shipped, "lib"), { recursive: true });
  await writeFile(join(shipped, "package.json"), JSON.stringify({ name: "typescript", version: "9.9.9" }), "utf8");
  await writeFile(join(shipped, "lib", "tsserver.js"), "throw new Error('untrusted project tsserver ran');\n", "utf8");
  await writeFile(join(root, "index.ts"), "export const x = 1;\n", "utf8");

  const launch = await typescriptLanguageServer.launch(
    { languageServerId: "typescript", projectRoot: root },
    new AbortController().signal,
  );
  const tsserver = launch.initializationOptions.tsserver.path;
  assert.equal(tsserver.startsWith(root), false, `launched the project's own tsserver: ${tsserver}`);
  assert.equal(tsserver, bundledTypeScript().tsserverPath);
  assert.match(launch.description, /^bundled typescript /u);
});
