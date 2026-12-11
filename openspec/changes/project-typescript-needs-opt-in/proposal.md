## Why

Opening a TypeScript or JavaScript file just to read it can run code the project
ships, on the Terminay Server account, with no prompt (#1020). A cloned or
unpacked repository can therefore take over the server account by being looked
at. The cause is that the TypeScript language extension serves a project with
the `tsserver.js` in its `node_modules/typescript` whenever one exists, as
ADR-0019 and the built-in-extensions spec require. That default has to change.

## What Changes

- **BREAKING (behaviour):** every project is served by the extension's bundled
  TypeScript by default. A project's `node_modules/typescript` is no longer used
  just because it exists.
- A project's own TypeScript is used only after a per-project opt-in in
  `project-typescript.json` in the extension's own configuration directory on the
  server, which no project can write. The file has a fixed, bounded shape;
  anything else opts in nothing.
- An opted-in TypeScript must be a valid `tsserver.js` and `package.json` whose
  real paths are inside the project's real root; otherwise the bundled one is
  used.
- The extension only ever hands `typescript-language-server` a path that passes
  the server's own validity test, so the server never searches the project for a
  TypeScript; a broken bundled TypeScript fails the launch.
- Automatic type acquisition is disabled, so opening a file never runs `npm`.
- Manifest `runtimeNotes`, README and tests are updated; ADR-0198 supersedes
  ADR-0019 decision 6.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `built-in-extensions`: the TypeScript language extension serves its bundled
  TypeScript by default; new requirements for the out-of-project opt-in, the
  validity and containment of an opted-in TypeScript, and never leaving the
  language server to find a TypeScript itself.

## Impact

- `extensions/language-typescript/src/resolve.ts`, `src/index.ts`, `package.json`
  (`runtimeNotes`), `README.md`, `test/*.test.mjs`.
- No change to `@terminay/extension-api`, server-core, the protocol or the UI.
- Projects that relied on their own TypeScript version, or on automatically
  acquired `@types` for JavaScript, get the bundled behaviour until an operator
  opts them in (type acquisition stays off).
