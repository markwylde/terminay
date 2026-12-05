## ADDED Requirements

### Requirement: Workspace tests wait for the builds they import

A workspace package's `test:ci` task SHALL wait, directly or through other tasks, for the task that produces every build output its tests import: the target's `build` task, or `compile` when it has no `build` script. An import counts when a test file, or a source file a test reaches through its imports, resolves into an output of that task. Imports that resolve to source files, imports of packages with nothing to build, and type-only imports need no wait.

#### Scenario: A test imports a package its task does not wait for

- **WHEN** a test in package A imports package B by name, B's exports resolve into B's `build` outputs, and `A#test:ci` neither depends on `B#build` nor reaches it through another task
- **THEN** the check fails and names the test file, the import, `A#test:ci` and `B#build`

#### Scenario: The wait is declared directly

- **WHEN** a test in package A imports package B's build output and `turbo.json` makes `A#test:ci` depend on `B#build`
- **THEN** the check passes for that import

#### Scenario: The wait is reached through another task

- **WHEN** a test in package A imports package C's build output, `A#test:ci` does not name `C#build`, but a task it waits for depends on `C#build`
- **THEN** the check passes for that import

#### Scenario: A relative import into another package's output

- **WHEN** a test in package A imports `../../b/dist/index.js` and `A#test:ci` does not wait for `B#build`
- **THEN** the check fails for that import

#### Scenario: A package built by compile

- **WHEN** a test imports the build output of a package that has a `compile` script and no `build` script, and the test task does not wait for its `compile` task
- **THEN** the check fails and names that `compile` task

#### Scenario: A test imports its own package's output

- **WHEN** a test in package A imports `../dist/index.js` and `A#test:ci` does not wait for A's producing task
- **THEN** the check fails for that import

#### Scenario: A source file of another package

- **WHEN** a test imports another workspace package's `package.json`, or a package-name subpath whose export resolves to a source file
- **THEN** the check does not require a wait for that package

#### Scenario: A package with nothing to build

- **WHEN** a test imports a workspace package that has neither a `build` nor a `compile` script
- **THEN** the check does not require a wait for that package

#### Scenario: An import the check cannot resolve

- **WHEN** a test imports a subpath of a workspace package that its exports map does not resolve
- **THEN** the check treats the import as needing the package's producing task

#### Scenario: A helper imports the package

- **WHEN** a test imports a helper source file, in its own package, another package or the repository root, and the helper imports a build output the test task does not wait for
- **THEN** the check fails and names the helper file and its import

#### Scenario: A type-only import

- **WHEN** a TypeScript test has `import type` from a package whose build its task does not wait for
- **THEN** the check does not require a wait for that import

#### Scenario: Inline type specifiers

- **WHEN** a TypeScript test has `import { type X } from` a package whose build its task does not wait for
- **THEN** the check fails, because the module is still loaded

### Requirement: Workspace tests check their build order first

`npm run test:workspaces` SHALL run the build-order check before any workspace test task starts, so the "Workspace tests" pull-request job and `npm run test:ci` fail on a missing wait without running tests. The check SHALL need no build output and no remote cache, SHALL be bounded in time, and SHALL fail when it cannot read turbo's task graph. Each failure SHALL name the file that contains the import, the import, the test task and the missing task.

#### Scenario: A missing wait fails the job before tests run

- **WHEN** a pull request adds a test import its test task does not wait for
- **THEN** "Workspace tests" fails before any `test:ci` task runs, with a line naming the file, the import, the test task and the missing task

#### Scenario: A clean checkout

- **WHEN** the check runs on a checkout where no workspace package has been built
- **THEN** it reports the same result as on a built checkout

#### Scenario: Turbo's graph cannot be read

- **WHEN** turbo's dry run fails, reports tasks without ids or dependencies, or has no `test:ci` task for a package with a `test:ci` script
- **THEN** the check fails instead of passing
