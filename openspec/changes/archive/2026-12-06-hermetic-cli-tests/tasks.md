## 1. Reproduce

- [x] 1.1 On a host that has a real system install (`/opt/terminay/install.json`), build the workspace dependencies and the CLI (`npx turbo run build --filter=terminay...`), then run the CLI suite unchanged with `npm run test:ci` in `apps/terminay-cli` and record the output. Verified: it reported `# tests 373, pass 362, fail 10`, and the failing tests failed because they read the host's real install.

## 2. Fix resolution

- [x] 2.1 Add an exported resolver in `src/context.ts` that returns the system root: the explicit `systemRoot` when given, else `TERMINAY_SYSTEM_ROOT` when it is an absolute path and the user the command runs as is not root by real or effective uid (passed as a parameter), else `undefined` (which leaves `installLayout`'s `/` default). Verified: a unit test drives it with an injected root flag and covers explicit-over-environment, absolute-over-empty-and-relative, and root-ignores-the-environment.
- [x] 2.2 In `resolveContext`, compute the root with the resolver from the effective env (`options.env ?? process.env`) and pass it to `installLayout`. Verified: `npm run typecheck` passes and the existing resolve tests are unchanged.
- [x] 2.3 In `resolveForeground`, use the same resolver, so the `systemRoot` option it advertises is honoured, asserted with an explicit root rather than only through the environment. Verified: a resolve with an explicit populated temp root finds that system install and a resolve with an explicit empty root leaves a foreground server.
- [x] 2.4 Add `assertSystemRootNotRelocated` and call it from `src/cli.ts` with the parsed options, so `start`, `stop`, `upgrade`, `uninstall`, and `reset-identity` refuse a root relocated by the environment and name the variable, while `upgrade --check` is let through because it only describes the installation. Verified: a unit test and a spawned-binary test cover both the refusal and the allowed check.

## 3. Isolate the tests

- [x] 3.1 In `foreground.test.mjs`, set `TERMINAY_SYSTEM_ROOT` to a temporary root in the harness `env` and keep it in the one call that narrows the environment to `PATH`. Verified: the nine foreground failures pass, including the two that spawn `dist/cli.js` (`the binary reaches a foreground server with no systemd, no install, and no sudo` and `the binary says no server is running when the data root has no listener`), which rely on the harness `env` reaching the child.
- [x] 3.2 In `commands.test.mjs`, pass the root to the standalone `resolveContext` call that expects nothing installed. Verified: `commands run against a machine with nothing installed say so` passes.

## 4. Regression test

- [x] 4.1 Add a test for the resolver: explicit beats environment; an absolute environment value is honoured for a non-root uid; an empty or relative value and a root uid are treated as unset. Verified: it fails if any rule is dropped.
- [x] 4.2 Add a resolve test that records a system install under a temp root and asserts the explicit root reads it, and that an explicit empty root leaves the system scope uninstalled. Verified: it touches no path under `/`, so it passes on a host with or without a real install.
- [x] 4.3 Add an environment-based resolve test — skipped when the suite runs as root — that sets `TERMINAY_SYSTEM_ROOT` and asserts `resolveContext` reads the relocated install and `resolveForeground` finds a foreground server when the relocated root is empty. Verified: on a host with a real install it fails if a resolve stops honouring the variable.
- [x] 4.4 Add tests for the refusal: a unit test over the state-changing and read-only commands and `upgrade --check`, and a spawned-binary test — skipped when the suite runs as root — that asserts `upgrade --check` is not refused while `upgrade` and `uninstall` are. Verified: both fail if the guard is removed or stops letting `--check` through.

## 5. Documentation

- [x] 5.1 Correct the `src/layout.ts` comment that says the binary never supplies a system root. Verified: the comment matches how the root is now resolved.
- [x] 5.2 Document `TERMINAY_SYSTEM_ROOT` in `apps/terminay-cli/README.md`. Verified: the README names the variable, its default, that root ignores it, and that state-changing commands refuse a relocated root.

## 6. Verify

- [x] 6.1 Rebuild (`npx turbo run build --filter=terminay...`) and run the full CLI suite with `npm run test:ci` in `apps/terminay-cli` on the installed host. Verified: `tests 376, pass 375, fail 0` (one pre-existing skip), including the two spawned-binary tests and the environment-based regression test.
- [x] 6.2 Run `openspec validate --all` (and `--archived`). Verified: `hermetic-cli-tests` validates; the remaining failures are in other, pre-existing changes.
- [x] 6.3 Run the CLI typecheck (`npm run typecheck` in `apps/terminay-cli`). Verified: it exits zero.

## 7. Pull request and CI

- [x] 7.1 Commit, push branch `issue-787-hermetic-cli-tests` to `origin`, and open a pull request with `tea` linking the change and closing #787. Verified: PR #952 exists on Gitea with the reproduction before/after in its body.
- [ ] 7.2 Wait for every status on the PR head SHA with `~/work/terminay-bin/pr-wait-ci.sh`. Verified: every status is `success` or `skipped` (an empty list is not success), and the branch has no merge conflict with `origin/main`.
