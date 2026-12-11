## Context

`resolveTypeScript(projectRoot)` in `extensions/language-typescript/src/resolve.ts`
returned `<root>/node_modules/typescript/lib/tsserver.js` whenever that path was a
file, and `typescriptLanguageServer.launch` passed it to
`typescript-language-server` as `initializationOptions.tsserver.path`. The server
runs it in a Node process on the Terminay Server account, and
`LanguageSessionManager` starts a session on the first language request for a
file, so opening a file is enough (#1020). The path was neither validated nor
kept inside the root.

`typescript-language-server` (`findTypescriptVersion`) uses `tsserver.path` only
if it is valid: it exists, and the `package.json` two directories above it
parses with a `version`. Otherwise it logs a warning and searches the workspace
root (`node_modules/typescript/lib`, `.vscode/pnpify`, `.yarn/sdks`,
`.pnpm/sdks`) and runs what it finds. Unless `disableAutomaticTypingAcquisition`
is set, it also lets `tsserver` start `typingsInstaller.js`, which runs
`npm install` driven by the project's `package.json`.

The extension host gives every extension `context.paths.configuration`,
`<server data root>/extensions/config/<extension id>/` on the server account
(extension-platform spec: "Reading extension preferences"). Projects cannot
write there.

## Goals / Non-Goals

**Goals:**
- Opening a file never runs code or `npm` for a project by default.
- A per-project opt-in a project cannot grant itself.
- An opted-in `tsserver.js` must be valid and inside the project's real root.
- `typescript-language-server` is never left to search for a TypeScript.
- No change to `@terminay/extension-api`, server-core, the protocol or the UI.

**Non-Goals:**
- An in-app trust control: it needs a host-owned grant on the launch request.
- Sandboxing the language server process.
- `tsconfig` `compilerOptions.plugins` beyond decision 7: with the bundled
  TypeScript, `tsserver` is not given `--allowLocalPluginLoads` and
  `typescript-language-server` is given no plugin probe locations, so plugins
  resolve from `node_modules` beside the bundled TypeScript and its ancestors.
  An opted-in project is trusted, plugins included.

## Decisions

1. **Bundled by default.** `resolveTypeScript(root, { allowProjectTypeScript })`
   returns the bundled TypeScript unless `allowProjectTypeScript` is `true`.
   *Boundary:* project content vs. code executing as the server account
   (ADR-0011). *Alternative:* prompt on first open — needs UI and a client
   round-trip inside `launch`.

2. **Opt-in file in the extension's configuration directory.**
   `<paths.configuration>/project-typescript.json` is
   `{ "projects": ["/abs/project/root", ...] }`. `isProjectTypeScriptAllowed`
   refuses unless: the configuration directory is absolute and its real path is
   neither the project root nor inside it; the file's real path is inside the
   configuration directory and not inside the project; it is a regular file with
   a single hard link, of at most 64 KiB; it parses as an object whose `projects` is an array of at
   most 256 entries, every one an absolute path string (one bad entry voids the
   file). The project matches if any entry's real path equals the project's real
   path. Read at every launch, so an edit applies to the next session; a running
   session keeps its TypeScript until it ends. Real paths use
   `realpathSync.native`, which returns the canonical case on Windows and macOS.
   *Boundary:* the grant lives on the server account, outside every project.
   *Alternatives:* a file in the project (self-granted trust); a host-set field
   on `LanguageServerLaunchRequest` (needs API, storage and UI).

3. **Validity and containment of an opted-in TypeScript.** The real path of
   `<root>/node_modules/typescript/lib/tsserver.js` must be a regular file with
   basename `tsserver.js` inside the project's real root; the `package.json` two
   directories above it must be a regular file inside the same root, at most
   64 KiB, with a string `version` of at most 64 characters that is strict
   semver (no leading zeros, non-empty pre-release and build identifiers). The returned `tsserverPath` is the
   checked real path. Any failure falls back to bundled. *Boundary:* the project
   root (ADR-0020 canonical-root containment).

4. **Never leave the language server to choose.** `bundledTypeScript()` applies
   the same file and version checks to the bundled copy and throws if they fail,
   so the launch fails rather than handing over an invalid path that the server
   would replace with a workspace search. Every launch sets
   `initializationOptions.disableAutomaticTypingAcquisition: true`.
   *Boundary:* extension → third-party language server.

5. **Exports.** `typescriptLanguageServer` stays exported as the runtime with no
   opt-ins. `createTypeScriptLanguageServer({ configurationDirectory })` is what
   `activate` registers with `context.paths.configuration`. *Boundary:* package
   export surface; no `@terminay/extension-api` change.

6. **Description unchanged in shape:** `project typescript <v>` or
   `bundled typescript <v>`, with `<v>` bounded to 64 characters by decision 3.
   *Boundary:* extension → host launch validation (`maxLaunchDescriptionLength`).

7. **No session for a project that contains the extension's install.** Node's
   resolution of a plugin from beside the bundled TypeScript walks up every
   ancestor `node_modules`; if the project's real root is, or contains, the
   extension's installed `node_modules`, that walk reaches the project's
   packages. `assertProjectOutsideExtension` makes such a launch fail (for
   example a project opened at the home directory with the data root under
   it). *Boundary:* project root vs. the extension's install.

## Risks / Trade-offs

- [Projects pinned to another TypeScript version see bundled diagnostics; JS
  files lose acquired `@types`] → documented in README and `runtimeNotes`; an
  operator can opt the project in.
- [TOCTOU: an opted-in project swaps `tsserver.js` after the check] → that
  project is already trusted; the check stops escapes from the root, not a
  trusted project changing itself.
- [Monorepos with hoisted TypeScript can't use it even when opted in] →
  accepted; noted in ADR-0198.
- [A project opened at a directory that contains the server's data root gets no
  TypeScript language features] → accepted; it is rare and the alternative runs
  project code.
- [A large opt-in list costs one `realpath` per entry per launch] → capped at
  256 entries.

## Migration Plan

Ships with the extension. No data migration. Rollback is reverting the
extension; the optional opt-in file is the only state.

## Open Questions

None. An in-app control for the opt-in is a later decision (ADR-0198).
