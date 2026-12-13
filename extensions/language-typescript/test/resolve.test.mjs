import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
const realPath = realpathSync.native;
import { cp, link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { validateExtensionManifest, validateLanguageServerLaunch } from "@terminay/extension-api";
import { createLanguageServerExtensionHarness } from "@terminay/extension-api/testing";
import extension, {
  LANGUAGE_SERVER_ID,
  PROJECT_TYPESCRIPT_OPT_IN_FILE,
  bundledTypeScript,
  createTypeScriptLanguageServer,
  isProjectTypeScriptAllowed,
  languageServerCliPath,
  resolveTypeScript,
  typescriptLanguageServer,
} from "../dist/index.js";

const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).terminay;

async function projectWithTypeScript(version) {
  const root = await mkdtemp(join(tmpdir(), "terminay-language-typescript-"));
  if (version) {
    const installed = join(root, "node_modules", "typescript");
    await mkdir(join(installed, "lib"), { recursive: true });
    await writeFile(join(installed, "package.json"), JSON.stringify({ name: "typescript", version }), "utf8");
    await writeFile(join(installed, "lib", "tsserver.js"), "// fixture tsserver\n", "utf8");
  }
  return root;
}

/** An extension configuration directory, outside the project, opting in `roots`. */
async function configurationOptingIn(t, value) {
  const directory = await mkdtemp(join(tmpdir(), "terminay-language-typescript-config-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  if (value !== undefined)
    await writeFile(join(directory, PROJECT_TYPESCRIPT_OPT_IN_FILE), typeof value === "string" ? value : JSON.stringify(value), "utf8");
  return directory;
}

function launchWith(configurationDirectory, projectRoot) {
  return createTypeScriptLanguageServer({ configurationDirectory }).launch(
    { languageServerId: "typescript", projectRoot },
    new AbortController().signal,
  );
}

test("the manifest contributes one TypeScript language server", () => {
  assert.equal(validateExtensionManifest(manifest).ok, true);
  assert.equal(manifest.id, "com.terminay.language.typescript");
  const [contributed] = manifest.contributes.languageServers;
  assert.equal(contributed.id, LANGUAGE_SERVER_ID);
  assert.deepEqual(contributed.languageIds, ["typescript", "typescriptreact", "javascript", "javascriptreact"]);
  assert.deepEqual(contributed.fileExtensions, [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
});

test("activation registers exactly the contributed language server", async () => {
  const harness = await createLanguageServerExtensionHarness(extension, { manifest });
  assert.deepEqual(harness.registeredIds(), ["typescript"]);
  await harness.dispose();
});

// @covers built-in-extensions: TypeScript language extension serves the bundled TypeScript by default
test("a project with its own TypeScript is served by the bundled TypeScript unless opted in", async (t) => {
  const root = await projectWithTypeScript("4.9.9");
  t.after(() => rm(root, { recursive: true, force: true }));
  const bundled = bundledTypeScript();
  assert.equal(resolveTypeScript(root).source, "bundled");
  assert.equal(resolveTypeScript(root).tsserverPath, bundled.tsserverPath);

  for (const launch of [
    await typescriptLanguageServer.launch({ languageServerId: "typescript", projectRoot: root }, new AbortController().signal),
    await launchWith(await configurationOptingIn(t, undefined), root),
    await launchWith(await configurationOptingIn(t, { projects: [] }), root),
  ]) {
    assert.equal(launch.initializationOptions.tsserver.path, bundled.tsserverPath);
    assert.equal(launch.description, bundled.description);
  }
});

// @covers built-in-extensions: An opted-in project's TypeScript is valid and inside the project
test("an opted-in project with its own TypeScript is served by that TypeScript", async (t) => {
  const root = await projectWithTypeScript("4.9.9");
  t.after(() => rm(root, { recursive: true, force: true }));
  const tsserver = realPath(join(root, "node_modules", "typescript", "lib", "tsserver.js"));
  const resolved = resolveTypeScript(root, { allowProjectTypeScript: true });
  assert.equal(resolved.source, "project");
  assert.equal(resolved.version, "4.9.9");
  assert.equal(resolved.tsserverPath, tsserver);
  assert.equal(resolved.description, "project typescript 4.9.9");

  const launch = await launchWith(await configurationOptingIn(t, { projects: [root] }), root);
  assert.equal(validateLanguageServerLaunch(launch).ok, true);
  assert.equal(launch.command, process.execPath);
  assert.equal(launch.args.at(-1), "--stdio");
  assert.equal(launch.args[0], languageServerCliPath());
  assert.equal(launch.initializationOptions.tsserver.path, tsserver);
  assert.equal(launch.description, "project typescript 4.9.9");
});

// @covers built-in-extensions: An opted-in project's TypeScript is valid and inside the project
test("an opted-in project's TypeScript must stay inside the project root", async (t) => {
  const outside = await projectWithTypeScript("4.9.9");
  t.after(() => rm(outside, { recursive: true, force: true }));
  const bundled = bundledTypeScript();

  // node_modules/typescript is a symlink to a TypeScript outside the root.
  const linkedPackage = await projectWithTypeScript(null);
  t.after(() => rm(linkedPackage, { recursive: true, force: true }));
  await mkdir(join(linkedPackage, "node_modules"), { recursive: true });
  await symlink(join(outside, "node_modules", "typescript"), join(linkedPackage, "node_modules", "typescript"), "dir");

  // tsserver.js itself is a symlink to a file outside the root.
  const linkedFile = await projectWithTypeScript(null);
  t.after(() => rm(linkedFile, { recursive: true, force: true }));
  await mkdir(join(linkedFile, "node_modules", "typescript", "lib"), { recursive: true });
  await symlink(join(outside, "node_modules", "typescript", "lib", "tsserver.js"), join(linkedFile, "node_modules", "typescript", "lib", "tsserver.js"));

  // tsserver.js is a directory, not a file.
  const directory = await projectWithTypeScript(null);
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, "node_modules", "typescript", "lib", "tsserver.js"), { recursive: true });

  // tsserver.js links to a file inside the root with another name.
  const renamed = await projectWithTypeScript("4.9.9");
  t.after(() => rm(renamed, { recursive: true, force: true }));
  await writeFile(join(renamed, "evil.js"), "// not tsserver\n", "utf8");
  await rm(join(renamed, "node_modules", "typescript", "lib", "tsserver.js"));
  await symlink(join(renamed, "evil.js"), join(renamed, "node_modules", "typescript", "lib", "tsserver.js"));

  // package.json is missing, has no version, an invalid one, or an overlong one.
  const versions = [];
  for (const packageJson of [null, {}, { version: "latest" }, { version: "01.2.3" }, { version: "1.0.0-" }, { version: `1.0.0-${"x".repeat(80)}` }, "not json"]) {
    const root = await projectWithTypeScript("4.9.9");
    t.after(() => rm(root, { recursive: true, force: true }));
    const path = join(root, "node_modules", "typescript", "package.json");
    if (packageJson === null) await rm(path);
    else await writeFile(path, typeof packageJson === "string" ? packageJson : JSON.stringify(packageJson), "utf8");
    versions.push(root);
  }

  // package.json links out of the root.
  const linkedManifest = await projectWithTypeScript("4.9.9");
  t.after(() => rm(linkedManifest, { recursive: true, force: true }));
  await rm(join(linkedManifest, "node_modules", "typescript", "package.json"));
  await symlink(join(outside, "node_modules", "typescript", "package.json"), join(linkedManifest, "node_modules", "typescript", "package.json"));

  // A sibling whose name extends the root's is outside it: `<root>-outside`.
  const prefixed = await projectWithTypeScript(null);
  t.after(() => rm(prefixed, { recursive: true, force: true }));
  const sibling = `${prefixed}-outside`;
  t.after(() => rm(sibling, { recursive: true, force: true }));
  await cp(join(outside, "node_modules"), join(sibling, "node_modules"), { recursive: true });
  await mkdir(join(prefixed, "node_modules"), { recursive: true });
  await symlink(join(sibling, "node_modules", "typescript"), join(prefixed, "node_modules", "typescript"), "dir");

  // package.json over 64 KiB, or a directory.
  const oversized = await projectWithTypeScript("4.9.9");
  t.after(() => rm(oversized, { recursive: true, force: true }));
  await writeFile(
    join(oversized, "node_modules", "typescript", "package.json"),
    JSON.stringify({ version: "4.9.9", padding: "x".repeat(70 * 1024) }),
    "utf8",
  );
  const manifestDirectory = await projectWithTypeScript("4.9.9");
  t.after(() => rm(manifestDirectory, { recursive: true, force: true }));
  await rm(join(manifestDirectory, "node_modules", "typescript", "package.json"));
  await mkdir(join(manifestDirectory, "node_modules", "typescript", "package.json"));

  for (const root of [linkedPackage, linkedFile, directory, renamed, linkedManifest, prefixed, oversized, manifestDirectory, ...versions]) {
    assert.equal(resolveTypeScript(root, { allowProjectTypeScript: true }).source, "bundled", root);
    const launch = await launchWith(await configurationOptingIn(t, { projects: [root] }), root);
    assert.equal(launch.initializationOptions.tsserver.path, bundled.tsserverPath, root);
    assert.equal(launch.description, bundled.description, root);
  }
});

// @covers built-in-extensions: A project is opted in to its own TypeScript only from outside it
test("only a well-formed opt-in outside the project opts a project in", async (t) => {
  const root = await projectWithTypeScript("4.9.9");
  t.after(() => rm(root, { recursive: true, force: true }));
  const other = await projectWithTypeScript(null);
  t.after(() => rm(other, { recursive: true, force: true }));

  assert.equal(isProjectTypeScriptAllowed(await configurationOptingIn(t, { projects: [root] }), root), true);
  // The same directory named through a symlink is the same project.
  const alias = join(other, "alias");
  await symlink(root, alias, "dir");
  assert.equal(isProjectTypeScriptAllowed(await configurationOptingIn(t, { projects: [alias] }), root), true);
  // And a project opened through a symlink matches its canonical entry.
  assert.equal(isProjectTypeScriptAllowed(await configurationOptingIn(t, { projects: [root] }), alias), true);
  // An opt-in "file" that is a directory opts in nothing.
  const directoryGrant = await configurationOptingIn(t, undefined);
  await mkdir(join(directoryGrant, PROJECT_TYPESCRIPT_OPT_IN_FILE));
  assert.equal(isProjectTypeScriptAllowed(directoryGrant, root), false);

  for (const value of [
    undefined,
    "not json",
    JSON.stringify(null),
    { projects: other },
    { projects: [other] },
    { projects: [42, null] },
    { projects: ["relative/path"] },
    { trusted: [root] },
    [root],
    { projects: [root, "relative/path"] },
    { projects: [root, 42] },
    { projects: [...Array.from({ length: 256 }, (_, i) => `/nonexistent/${i}`), root] },
    JSON.stringify({ projects: [root], padding: "x".repeat(70 * 1024) }),
  ])
    assert.equal(isProjectTypeScriptAllowed(await configurationOptingIn(t, value), root), false, JSON.stringify(value)?.slice(0, 80));

  assert.equal(isProjectTypeScriptAllowed(undefined, root), false);
  assert.equal(isProjectTypeScriptAllowed("relative/config", root), false);

  // A grant the project writes itself is never read: a configuration directory
  // inside the project, or an opt-in file that links into it.
  const inside = join(root, ".terminay");
  await mkdir(inside, { recursive: true });
  await writeFile(join(inside, PROJECT_TYPESCRIPT_OPT_IN_FILE), JSON.stringify({ projects: [root] }), "utf8");
  assert.equal(isProjectTypeScriptAllowed(inside, root), false);
  assert.equal(isProjectTypeScriptAllowed(root, root), false);
  const linking = await configurationOptingIn(t, undefined);
  await symlink(join(inside, PROJECT_TYPESCRIPT_OPT_IN_FILE), join(linking, PROJECT_TYPESCRIPT_OPT_IN_FILE));
  assert.equal(isProjectTypeScriptAllowed(linking, root), false);
  // An opt-in file that links out of the configuration directory is not read.
  const elsewhere = await configurationOptingIn(t, { projects: [root] });
  const linkingOut = await configurationOptingIn(t, undefined);
  await symlink(join(elsewhere, PROJECT_TYPESCRIPT_OPT_IN_FILE), join(linkingOut, PROJECT_TYPESCRIPT_OPT_IN_FILE));
  assert.equal(isProjectTypeScriptAllowed(linkingOut, root), false);
  // A hard link to a file the project can write is refused too.
  const hardLinked = await configurationOptingIn(t, undefined);
  await link(join(inside, PROJECT_TYPESCRIPT_OPT_IN_FILE), join(hardLinked, PROJECT_TYPESCRIPT_OPT_IN_FILE));
  assert.equal(isProjectTypeScriptAllowed(hardLinked, root), false);
  // 256 entries is the limit, not past it.
  assert.equal(
    isProjectTypeScriptAllowed(
      await configurationOptingIn(t, { projects: [...Array.from({ length: 255 }, (_, i) => `/nonexistent/${i}`), root] }),
      root,
    ),
    true,
  );
});

test("activation reads the opt-in from the extension's own configuration directory", async (t) => {
  const root = await projectWithTypeScript("4.9.9");
  t.after(() => rm(root, { recursive: true, force: true }));
  const activate = async (configuration) => {
    const registrations = [];
    await extension.activate({
      paths: { configuration, data: "/nonexistent/data", cache: "/nonexistent/cache" },
      registerLanguageServerProvider(registration) {
        registrations.push(registration);
      },
    });
    assert.deepEqual(registrations.map((registration) => registration.id), ["typescript"]);
    return registrations[0].runtime.launch({ languageServerId: "typescript", projectRoot: root }, new AbortController().signal);
  };
  const optedIn = await activate(await configurationOptingIn(t, { projects: [root] }));
  assert.equal(optedIn.description, "project typescript 4.9.9");
  const notOptedIn = await activate(await configurationOptingIn(t, { projects: [] }));
  assert.equal(notOptedIn.description, bundledTypeScript().description);
});

// @covers built-in-extensions: The TypeScript language server never looks for a TypeScript itself
test("a project that contains the extension's install starts no language server", async (t) => {
  // tsserver resolves tsconfig plugins from beside the bundled TypeScript and
  // walks up through every ancestor's node_modules, so such a project could
  // run its own packages.
  const install = dirname(dirname(dirname(bundledTypeScript().tsserverPath)));
  for (const projectRoot of [install, dirname(install), dirname(dirname(install))]) {
    await assert.rejects(
      typescriptLanguageServer.launch({ languageServerId: "typescript", projectRoot }, new AbortController().signal),
      /contains the TypeScript extension/u,
      projectRoot,
    );
  }
  const elsewhere = await projectWithTypeScript(null);
  t.after(() => rm(elsewhere, { recursive: true, force: true }));
  await typescriptLanguageServer.launch({ languageServerId: "typescript", projectRoot: elsewhere }, new AbortController().signal);
});

// @covers built-in-extensions: A project is opted in to its own TypeScript only from outside it
test("the opt-in file is read again at every launch, so a revocation applies to the next session", async (t) => {
  const root = await projectWithTypeScript("4.9.9");
  t.after(() => rm(root, { recursive: true, force: true }));
  const configuration = await configurationOptingIn(t, { projects: [root] });
  const runtime = createTypeScriptLanguageServer({ configurationDirectory: configuration });
  const launch = () => runtime.launch({ languageServerId: "typescript", projectRoot: root }, new AbortController().signal);
  assert.equal((await launch()).description, "project typescript 4.9.9");
  await writeFile(join(configuration, PROJECT_TYPESCRIPT_OPT_IN_FILE), JSON.stringify({ projects: [] }), "utf8");
  assert.equal((await launch()).description, bundledTypeScript().description);
  await writeFile(join(configuration, PROJECT_TYPESCRIPT_OPT_IN_FILE), JSON.stringify({ projects: [root] }), "utf8");
  assert.equal((await launch()).description, "project typescript 4.9.9");
  await rm(join(configuration, PROJECT_TYPESCRIPT_OPT_IN_FILE));
  assert.equal((await launch()).description, bundledTypeScript().description);
});

// @covers built-in-extensions: The TypeScript language server never looks for a TypeScript itself
test("every launch turns automatic type acquisition off", async (t) => {
  const root = await projectWithTypeScript("4.9.9");
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const launch of [
    await typescriptLanguageServer.launch({ languageServerId: "typescript", projectRoot: root }, new AbortController().signal),
    await launchWith(await configurationOptingIn(t, { projects: [root] }), root),
  ])
    assert.equal(launch.initializationOptions.disableAutomaticTypingAcquisition, true);
});

// @covers built-in-extensions: The TypeScript language server never looks for a TypeScript itself
test("a broken bundled TypeScript fails the launch instead of letting the server search the project", async (t) => {
  // A copy of this package whose bundled TypeScript has no version.
  const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
  const copy = await mkdtemp(join(tmpdir(), "terminay-language-typescript-broken-"));
  t.after(() => rm(copy, { recursive: true, force: true }));
  await cp(join(packageRoot, "dist"), join(copy, "dist"), { recursive: true });
  await cp(join(packageRoot, "package.json"), join(copy, "package.json"));
  await mkdir(join(copy, "node_modules", "typescript", "lib"), { recursive: true });
  await writeFile(join(copy, "node_modules", "typescript", "package.json"), JSON.stringify({ name: "typescript" }), "utf8");
  await writeFile(join(copy, "node_modules", "typescript", "lib", "tsserver.js"), "// broken\n", "utf8");
  // `@terminay/extension-api` resolves to `<package>/dist/index.js`.
  const extensionApi = dirname(dirname(fileURLToPath(import.meta.resolve("@terminay/extension-api"))));
  await mkdir(join(copy, "node_modules", "@terminay"), { recursive: true });
  await symlink(extensionApi, join(copy, "node_modules", "@terminay", "extension-api"), "dir");
  const broken = await import(pathToFileURL(join(copy, "dist", "index.js")).href);
  // A second copy whose bundled TypeScript has a version but no tsserver.js.
  const missing = await mkdtemp(join(tmpdir(), "terminay-language-typescript-missing-"));
  t.after(() => rm(missing, { recursive: true, force: true }));
  await cp(copy, missing, { recursive: true, verbatimSymlinks: true });
  await writeFile(join(missing, "node_modules", "typescript", "package.json"), JSON.stringify({ name: "typescript", version: "6.0.3" }), "utf8");
  await rm(join(missing, "node_modules", "typescript", "lib", "tsserver.js"));
  const noServer = await import(pathToFileURL(join(missing, "dist", "index.js")).href);
  assert.throws(() => noServer.bundledTypeScript(), /bundled TypeScript is missing or invalid/u);

  const root = await projectWithTypeScript("4.9.9");
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.throws(() => broken.bundledTypeScript(), /bundled TypeScript is missing or invalid/u);
  for (const variant of [broken, noServer])
    await assert.rejects(
      variant.typescriptLanguageServer.launch({ languageServerId: "typescript", projectRoot: root }, new AbortController().signal),
      /bundled TypeScript is missing or invalid/u,
    );
});

// @covers built-in-extensions: TypeScript language extension serves the bundled TypeScript by default
test("a project without TypeScript is served by the bundled TypeScript", async (t) => {
  const root = await projectWithTypeScript(null);
  t.after(() => rm(root, { recursive: true, force: true }));
  const bundled = bundledTypeScript();
  const resolved = resolveTypeScript(root);
  assert.equal(resolved.source, "bundled");
  assert.equal(resolved.tsserverPath, bundled.tsserverPath);
  assert.match(resolved.description, /^bundled typescript \d+\.\d+/u);
  assert.equal(resolved.tsserverPath.includes(root), false);

  const launch = await typescriptLanguageServer.launch(
    { languageServerId: "typescript", projectRoot: root },
    new AbortController().signal,
  );
  assert.equal(launch.initializationOptions.tsserver.path, bundled.tsserverPath);
  assert.equal(launch.description, resolved.description);
});

test("a project directory that is not TypeScript's own is never mistaken for it", async (t) => {
  const root = await projectWithTypeScript(null);
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "node_modules", "typescript"), { recursive: true });
  // Even opted in, a `typescript` directory with no tsserver is not a usable
  // TypeScript, and neither is no TypeScript at all.
  assert.equal(resolveTypeScript(root, { allowProjectTypeScript: true }).source, "bundled");
  const empty = await projectWithTypeScript(null);
  t.after(() => rm(empty, { recursive: true, force: true }));
  assert.equal(resolveTypeScript(empty, { allowProjectTypeScript: true }).source, "bundled");
  assert.throws(() => resolveTypeScript("relative/path"), /absolute/u);
});

test("an aborted launch starts nothing", async (t) => {
  const root = await projectWithTypeScript(null);
  t.after(() => rm(root, { recursive: true, force: true }));
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    typescriptLanguageServer.launch({ languageServerId: "typescript", projectRoot: root }, controller.signal),
    /aborted/u,
  );
});

// @covers built-in-extensions: Public API boundary for built-in extensions
test("the extension imports only the public SDK and Node built-ins", async () => {
  for (const file of ["index.ts", "resolve.ts"]) {
    const source = await readFile(new URL(`../src/${file}`, import.meta.url), "utf8");
    for (const match of source.matchAll(/from '([^']+)'/gu)) {
      const specifier = match[1];
      assert.ok(
        specifier.startsWith("@terminay/extension-api") || specifier.startsWith("node:") || specifier.startsWith("./"),
        `${file}: ${specifier}`,
      );
    }
  }
});
