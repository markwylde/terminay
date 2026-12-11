# ADR-0198: A project's own TypeScript runs only after an opt-in outside the project

Status: accepted, supersedes ADR-0019 in part
Date: 2026-12-11
Supersedes: ADR-0019 (decision 6: "runs `typescript-language-server` against the project's own TypeScript when present and a bundled one otherwise")

## Context

ADR-0019 had the TypeScript language extension prefer the project's own
`node_modules/typescript`, because that is the TypeScript the project's build and
editors agree on. `typescript-language-server` loads that `tsserver.js` into a
Node process on the Terminay Server account, and a language session starts as
soon as a matching file is opened. So a cloned or unpacked repository that ships
a crafted `node_modules/typescript/lib/tsserver.js` runs its code on the server
the moment someone opens one of its `.ts` files to read it (#1020).

`typescript-language-server` also searches the workspace for a TypeScript
(`node_modules/typescript`, `.yarn/sdks`, `.pnpm/sdks`, `.vscode/pnpify`) whenever
the `tsserver.path` it was given is invalid, and by default lets `tsserver` run
`npm install` for automatic type acquisition. Either would undo a gate that only
chose a different path.

Project content is untrusted input to server-side code (ADR-0011); opening a file
to read it is not a decision to execute the project.

## Decision

1. **The bundled TypeScript is the default for every project.**
2. **The opt-in lives outside every project**: an entry for the project's root
   in `project-typescript.json` in the extension's own configuration directory
   (`<server data root>/extensions/config/com.terminay.language.typescript/`).
   The file must be a JSON object of at most 64 KiB with a `projects` array of at
   most 256 absolute paths, and must resolve inside that directory, which must
   not be inside the project, with a single hard link. Anything else opts in
   nothing. It is read at each
   session start.
3. **An opted-in TypeScript must be valid and inside the project**: the real path
   of `node_modules/typescript/lib/tsserver.js` is a regular file named
   `tsserver.js` inside the project's real root, and its package's
   `package.json` is a regular file inside the root with a valid version.
   Otherwise the bundled TypeScript serves the project.
4. **The language server is never left to choose.** The extension hands it only a
   path that already passes `typescript-language-server`'s own validity test; if
   the bundled TypeScript fails it, the launch fails. Automatic type acquisition
   is disabled.
5. **No language server starts for a project that contains the extension's
   install**, because the bundled `tsserver` resolves `tsconfig` plugins by
   walking up from beside the bundled TypeScript through every ancestor
   `node_modules`.
6. The session description still reports which TypeScript was used.

## Rejected alternatives

- **A marker file or `package.json` field in the project.** The project would be
  granting trust to itself.
- **Prompting on first open.** Needs UI and a client round-trip inside a launch;
  a separate change can add a control that writes a host-owned grant.
- **A trust flag on `LanguageServerLaunchRequest`, set by the host.** The right
  shape for an in-app control later, but it needs an API version, host storage
  and UI; the extension-owned file closes the hole without them.
- **Checking only the path's location.** Leaves `typescript-language-server`'s
  own workspace search reachable through any invalid path.

## Consequences

- Opening a TypeScript or JavaScript file never by itself runs code or `npm` for
  the project.
- A project pinned to a different TypeScript version gets the bundled version's
  diagnostics until an operator opts it in, and JavaScript files get no
  automatically acquired `@types`.
- Opting in is a server-side file edit; there is no in-app control yet. Revoking
  an entry affects the next session, not one already running.
- A project opened at a directory that contains the server's data root (such as
  the home directory) gets no TypeScript language features.
- A project whose TypeScript is hoisted above its root, or reached through a
  symlink that leaves the root (some monorepo layouts), cannot use its own
  TypeScript even when opted in.
