import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { extname, join, relative, resolve } from "node:path";
import test from "node:test";

const root = resolve(new URL("..", import.meta.url).pathname);
const sourceExtensions = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx"]);

async function sourceFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (["dist", "node_modules", "fixtures", "test"].includes(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(path));
    else if (sourceExtensions.has(extname(entry.name))) files.push(path);
  }
  return files;
}

// @covers built-in-extensions: Public API boundary for built-in extensions
// @covers extension-platform: Author SDK and import boundary
test("extension implementations use public SDK imports, never private Terminay modules", async () => {
  const roots = [join(root, "extensions"), join(root, "packages/extension-api/fixtures/session-source")];
  const violations = [];
  for (const directory of roots) {
    for (const file of await sourceFiles(directory)) {
      const source = await readFile(file, "utf8");
      for (const match of source.matchAll(/(?:from\s+|import\s*\()\s*["']([^"']+)["']/gu)) {
        const specifier = match[1];
        if (/^@terminay\/(?!extension-api(?:\/|$))/u.test(specifier) || /(?:^|\/)packages\/(?:server-core|client-core|ui-bundle|responsive-ui)(?:\/|$)|(?:^|\/)electron(?:\/|$)|(?:^|\/)src(?:\/|$)/u.test(specifier)) {
          violations.push(`${relative(root, file)} imports ${specifier}`);
        }
      }
    }
  }
  assert.deepEqual(violations, []);
});

test("generic agent core and renderer contain no provider implementation details", async () => {
  const targets = [
    join(root, "packages/server-core/src/activity"),
    join(root, "packages/server-core/src/terminalService/types.ts"),
    join(root, "packages/server-core/src/terminalService/service.ts"),
    join(root, "packages/client-core/src/agentStatus.ts"),
    join(root, "src/agentStatusStore.ts"),
  ];
  const forbidden = /\b(?:codex|claude-code|cursor-agent|oh-my-pi|omp|grok|antigravity|agy)\b|\.(?:codex|claude|cursor|omp|grok|gemini)(?:\/|["'])|\bsession_meta\b|\brollout-[^\s"']*|\boriginator\b\s*===?\s*["']codex-tui["']/iu;
  const violations = [];
  for (const target of targets) {
    const files = extname(target) ? [target] : await sourceFiles(target);
    for (const file of files) {
      const source = await readFile(file, "utf8");
      if (forbidden.test(source)) violations.push(relative(root, file));
    }
  }
  assert.deepEqual(violations, [], "provider CLI names, journal schemas, roots, and mappings belong in extensions only");
});

test("production source has no leftover hard-coded agent drivers", async () => {
  const productionRoots = [
    join(root, "packages/server-core/src"),
    join(root, "packages/client-core/src"),
    join(root, "electron"),
    join(root, "src"),
    join(root, "apps/terminay-server/src"),
    join(root, "apps/terminay-desktop/src"),
  ];
  const forbiddenNames = new Set(["agentDrivers.ts", "agentJournal.ts", "ptyAgentBridge.ts", "ptyAgent.ts"]);
  const forbidden = /findProcessBoundCodexRollout|agentDriverRegistry|legacyPtyAgent/u;
  const violations = [];
  for (const directory of productionRoots) {
    for (const file of await sourceFiles(directory)) {
      if (forbiddenNames.has(file.split(/[\\/]/u).pop())) violations.push(relative(root, file));
      const source = await readFile(file, "utf8");
      if (forbidden.test(source)) violations.push(relative(root, file));
    }
  }
  assert.deepEqual(violations, [], "hard-coded agent drivers and journal sources must not remain in production source");
});

/** The relative source files `entry` imports, followed transitively. */
async function importClosure(entry) {
  const seen = new Set();
  const external = new Set();
  const pending = [entry];
  while (pending.length > 0) {
    const file = pending.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = await readFile(file, "utf8");
    for (const match of source.matchAll(/(?:from\s+|import\s*\(\s*|^import\s+)["']([^"']+)["']/gmu)) {
      const specifier = match[1];
      if (!specifier.startsWith(".")) {
        external.add(specifier);
        continue;
      }
      pending.push(resolve(file, "..", specifier).replace(/\.js$/u, ".ts"));
    }
  }
  return { files: seen, external };
}

// @covers mcp-server: Versioned provider registration adapters
test("MCP registration adapters live in their extension and share no code with session detection", async () => {
  const extension = join(root, "extensions/builtin-agents/src");
  const mcp = join(extension, "mcp");
  const registration = await importClosure(join(mcp, "targets.ts"));
  const detection = await importClosure(join(extension, "source.ts"));
  // Every registration adapter is one of the extension's own MCP modules, and
  // the only packages it uses are the public extension API and a TOML parser.
  for (const file of registration.files)
    assert.ok(file.startsWith(`${mcp}/`), `${relative(root, file)} is outside the MCP adapters`);
  for (const specifier of registration.external)
    assert.ok(specifier.startsWith("node:") || specifier === "@terminay/extension-api" || specifier === "smol-toml", `MCP adapters import ${specifier}`);
  for (const provider of ["claudeCode", "codex", "cursor", "antigravity", "grok", "openCode"])
    assert.ok(registration.files.has(join(mcp, `${provider}.ts`)), `${provider} has its own adapter`);
  // Session detection reaches none of them, so changing one leaves detection alone.
  const shared = [...registration.files].filter((file) => detection.files.has(file));
  assert.deepEqual(shared.map((file) => relative(root, file)), []);
});

// @covers extension-platform: Extension dependencies are declared, not imported
test("no extension imports another extension's package or internals", async () => {
  const extensionsRoot = join(root, "extensions");
  const extensions = [];
  for (const entry of await readdir(extensionsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifest = JSON.parse(await readFile(join(extensionsRoot, entry.name, "package.json"), "utf8"));
    extensions.push({ directory: join(extensionsRoot, entry.name), name: manifest.name });
  }
  assert.ok(extensions.length > 1);
  const violations = [];
  for (const extension of extensions) {
    const others = extensions.filter((other) => other !== extension);
    for (const file of await sourceFiles(extension.directory)) {
      const source = await readFile(file, "utf8");
      for (const match of source.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*)["']([^"']+)["']/gu)) {
        const specifier = match[1];
        const target = specifier.startsWith(".") ? resolve(file, "..", specifier) : undefined;
        for (const other of others)
          if (specifier === other.name || specifier.startsWith(`${other.name}/`) || target?.startsWith(`${other.directory}/`) || target === other.directory)
            violations.push(`${relative(root, file)} imports ${specifier}`);
      }
    }
  }
  assert.deepEqual(violations, [], "an extension needing another declares an extension dependency instead");
});

// @covers extension-platform: Extensions execute only on the selected server
test("client code never imports an extension or the extension host", async () => {
  const extensionsRoot = join(root, "extensions");
  const extensionNames = [];
  for (const entry of await readdir(extensionsRoot, { withFileTypes: true }))
    if (entry.isDirectory())
      extensionNames.push(JSON.parse(await readFile(join(extensionsRoot, entry.name, "package.json"), "utf8")).name);
  const clientRoots = [join(root, "src"), join(root, "packages/client-core/src"), join(root, "apps/terminay-web/src")];
  const violations = [];
  for (const directory of clientRoots) {
    for (const file of await sourceFiles(directory)) {
      if (/\.test\.[cm]?[jt]sx?$/u.test(file)) continue;
      const source = await readFile(file, "utf8");
      for (const match of source.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*)["']([^"']+)["']/gu)) {
        const specifier = match[1];
        const target = specifier.startsWith(".") ? resolve(file, "..", specifier) : "";
        if (
          extensionNames.some((name) => specifier === name || specifier.startsWith(`${name}/`)) ||
          target.startsWith(`${extensionsRoot}/`) ||
          /^@terminay\/server-core(?:\/|$)/u.test(specifier) ||
          /^@terminay\/extension-api\/testing$/u.test(specifier)
        )
          violations.push(`${relative(root, file)} imports ${specifier}`);
      }
    }
  }
  assert.deepEqual(violations, [], "clients render the server's declarative extension data and load no extension code");
});
