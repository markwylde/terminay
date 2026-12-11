## RENAMED Requirements

- FROM: `### Requirement: TypeScript language extension serves the project's TypeScript`
- TO: `### Requirement: TypeScript language extension serves the bundled TypeScript by default`

## MODIFIED Requirements

### Requirement: TypeScript language extension serves the bundled TypeScript by default

`terminay-language-typescript` SHALL contribute a language server for
TypeScript and JavaScript files (`.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`,
`.mjs`, `.cjs`). It SHALL run `typescript-language-server` against its bundled
TypeScript unless the project is opted in to its own, and SHALL report which it
used. Opening a file SHALL never by itself run code from the project. The real
`typescript-language-server` SHALL prove this in conformance tests.

#### Scenario: Project with its own TypeScript

- **WHEN** a language session starts for a project that has
  `node_modules/typescript/lib/tsserver.js` but is not opted in
- **THEN** `typescript-language-server` runs against the bundled TypeScript, the
  project's `tsserver.js` never runs, and the session reports that it used the
  bundled TypeScript

#### Scenario: Project without TypeScript

- **WHEN** a language session starts for a project with no TypeScript installed
- **THEN** the extension's bundled TypeScript is used and the session reports that
  it used the bundled TypeScript

#### Scenario: Conformance against the real language server

- **WHEN** the package's conformance tests run
- **THEN** they exercise the real `typescript-language-server` and assert
  diagnostics, completion, hover, and definition for `.ts`, `.tsx`, `.js`, and
  `.jsx` files, and assert that a project's own `tsserver.js` does not run unless
  the project is opted in

## ADDED Requirements

### Requirement: A project is opted in to its own TypeScript only from outside it

A project SHALL be opted in to its own TypeScript only by an entry for its root
in `project-typescript.json` in the TypeScript extension's configuration
directory on the Terminay Server account. The file SHALL be a JSON object of at
most 64 KiB, with one hard link, inside that directory, whose `projects` array
holds at most 256 absolute paths, each matching a project that resolves to the
same real directory. Any other file SHALL opt in no project. It SHALL be read
whenever a session starts.

#### Scenario: Listed project

- **WHEN** a session starts for a project whose root, or a symlink to it, is
  listed in `project-typescript.json`
- **THEN** the project is opted in

#### Scenario: Grant written by the project itself

- **WHEN** the configuration directory is inside the project, or
  `project-typescript.json` resolves to a file outside the configuration
  directory or has more than one hard link, or a file inside the project lists
  the project's root
- **THEN** the project is not opted in

#### Scenario: Malformed opt-in file

- **WHEN** `project-typescript.json` is not JSON, is not an object with a
  `projects` array, exceeds 64 KiB or 256 entries, or has any entry that is not an
  absolute path string
- **THEN** no project is opted in and every session uses the bundled TypeScript

#### Scenario: Opt-in revoked

- **WHEN** a project's entry is removed and a new session starts for it
- **THEN** that session uses the bundled TypeScript; a session already running
  keeps its TypeScript until it ends

### Requirement: An opted-in project's TypeScript is valid and inside the project

For an opted-in project the extension SHALL use
`node_modules/typescript/lib/tsserver.js` only when its real path is a regular
file named `tsserver.js` inside the project's real root and the `package.json`
two directories above it is a regular file inside that root with a valid version
of at most 64 characters. Otherwise it SHALL use the bundled TypeScript. It SHALL
pass the checked real path to `typescript-language-server`.

#### Scenario: Opted-in project with its own TypeScript

- **WHEN** a session starts for an opted-in project whose TypeScript passes these
  checks
- **THEN** `typescript-language-server` runs against the project's TypeScript and
  the session reports that it used the project's TypeScript

#### Scenario: Opted-in project whose TypeScript leaves the project root

- **WHEN** an opted-in project's `node_modules/typescript` or `tsserver.js`
  resolves through a symlink to a path outside the project's real root
- **THEN** the bundled TypeScript is used and the session reports it

#### Scenario: Opted-in project with an unusable TypeScript

- **WHEN** an opted-in project has no TypeScript, a `tsserver.js` that is a
  directory or resolves to a file with another name, or a missing or invalid
  `package.json` version
- **THEN** the bundled TypeScript is used and the session reports it

### Requirement: The TypeScript language server never looks for a TypeScript itself

The extension SHALL hand `typescript-language-server` only a `tsserver.js` path
it has already checked to be valid, so the language server never falls back to
searching the project for a TypeScript. If the bundled TypeScript is missing or
invalid the launch SHALL fail instead. The extension SHALL disable automatic
type acquisition, so opening a file never runs `npm` for the project, and SHALL
start no language server for a project whose real root contains its install.

#### Scenario: Bundled TypeScript is broken

- **WHEN** the bundled `tsserver.js` or its `package.json` version is missing
- **THEN** the launch fails and no TypeScript from the project is used

#### Scenario: Project that contains the extension's install

- **WHEN** a session is requested for a project whose real root is, or contains,
  the TypeScript extension's installed package
- **THEN** no language server starts for that project, because the bundled
  `tsserver` would resolve `tsconfig` plugins from the project's `node_modules`

#### Scenario: Opening a JavaScript file

- **WHEN** a session starts for any project
- **THEN** the launch asks `typescript-language-server` to disable automatic type
  acquisition
