# Terminay TypeScript Language extension

`terminay-language-typescript` is the official TypeScript and JavaScript
language server extension for Terminay. It is an ordinary ESM Node.js
extension: it imports only `@terminay/extension-api` and public Node APIs. It
does not import Terminay Server Core, Electron, renderer code, or a private
host bridge.

It contributes one language server, `typescript`, serving `.ts`, `.tsx`,
`.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, and `.cjs`, for the `typescript`,
`typescriptreact`, `javascript`, and `javascriptreact` language ids.

## What it decides, and what it does not

The extension decides exactly one thing: which TypeScript a project should be
served by. By default every project is served by the TypeScript bundled with
this extension. That copy is part of the extension's production dependency
closure, so a server never depends on a machine-wide install and never reaches
npm at runtime.

A project's own `node_modules/typescript` is code the project ships, and
`typescript-language-server` runs its `tsserver.js` on the Terminay Server
account. Opening a file to read it must not run that code, so a project is
served by its own TypeScript only after it has been opted in. The opt-in lives
in this extension's configuration directory on the server,
`<server data root>/extensions/config/com.terminay.language.typescript/`, which
no project can write, as `project-typescript.json`:

```json
{ "projects": ["/absolute/path/to/project"] }
```

The file must be a single-link regular file of at most 64 KiB, with at most 256
entries, each an absolute
path; an entry matches the project root after symlinks are resolved. A missing
or malformed file, or one with any invalid entry, opts in nothing. The file is
read whenever a session starts: adding or removing an entry applies to the next
session for that project, not to one already running.

Even for an opted-in project, its TypeScript is used only when the real paths of
`node_modules/typescript/lib/tsserver.js` (a regular file with that name) and of
its `package.json` (with a valid version) are inside the project's real root.
Otherwise the bundled TypeScript serves it.

The extension only ever hands the language server a `tsserver.js` that passes
the server's own validity test, because the server otherwise searches the
project for a TypeScript by itself; a broken bundled TypeScript fails the launch
instead. Automatic type acquisition is turned off, so opening a JavaScript file
never runs `npm`. No language server starts for a project whose root contains
this extension's install (a project opened at the home directory, say), because
`tsserver` resolves `tsconfig` plugins by walking up from beside the bundled
TypeScript through every ancestor's `node_modules`.

Either way the session description says which TypeScript it used, as `project
typescript 6.0.3` or `bundled typescript 6.0.3`.

Everything else belongs to the host: it spawns the language server with the
project root as the working directory, frames stdio, runs LSP initialise,
owns lifecycle, deadlines and crash accounting, and translates results into
Terminay's bounded language DTOs. No LSP JSON-RPC crosses the application
protocol, and this extension contributes no UI and registers no protocol
operations.

The launch runs `typescript-language-server --stdio` through this extension's
own Node executable rather than through the CLI's executable bit, so the
server runs on the runtime the host already vouches for and the launch does
not depend on how the package was extracted.

## Tests

`npm test` runs the unit tests for TypeScript resolution — the bundled
default, the opt-in file's rules, and the checks on an opted-in TypeScript — and
two conformance tests against the **real** `typescript-language-server`. The
first builds a fixture project with a `tsconfig`, a dependency in
`node_modules`, a hostile TypeScript of its own that is not opted in, and one
genuine type error. It asserts over stdio that the import resolves to a
definition in the dependency's declaration file, that hover and completion
answer, that a real diagnostic is published for a `.ts`, `.tsx`, `.js`, and
`.jsx` file, and that the project's `tsserver.js` never ran. The second opts in
a project holding a genuine copy of TypeScript and checks that copy serves it.
Both skip themselves, rather than failing, when the language server binary is
not installed.
