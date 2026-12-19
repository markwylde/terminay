# AGENTS — Terminay

Terminay is a local-first Electron terminal workspace. Product behaviour is
specified with [OpenSpec](https://github.com/Fission-AI/OpenSpec) in `openspec/`;
read the relevant capability spec before changing code.

## Where things live

- `openspec/specs/<capability>/spec.md` — the canonical product contract, one
  capability per directory. Present tense, `### Requirement:` with at least one
  `#### Scenario:` each.
- `openspec/changes/<name>/` — work in progress or awaiting verification and
  archive. Each holds
  `proposal.md`, `design.md`, `adr.md`, `tasks.md`, and `specs/<capability>/spec.md`
  deltas.
- `openspec/changes/archive/<date>-<name>/` — completed changes, kept as history.
- `openspec/adr/` — durable architecture decision records, plus `evidence/` for
  the spikes and measurements behind them. See `openspec/adr/README.md`.
- `packages/design-system/` — shared UI components, tokens and the 65 UI rules
  (`rules/`). Read the `terminay-ui` skill before changing any screen;
  `npm run design-system` opens the kitchen sink.
  A menu, dropdown or popover opened from a button must bleed into that
  button (rule 27): joined flush to it as one shape, built on `MenuButton`,
  `Choice` or `Popup` with `anchor`. It never draws a caret, border arrow or
  gap pointing back at the button.
- `docs/product-overview.md` — product purpose, core model, architecture
  boundaries.
- `docs/operations/` — operator runbooks for standalone and embedded servers.

`openspec/config.yaml` carries the project context and the per-artifact rules
that apply to everything above. It selects the `spec-driven-with-adr` workflow,
whose schema is vendored at `openspec/schemas/spec-driven-with-adr/`.

## Working agreement

- Work capability-first. Propose a change (`/opsx:propose`, or the
  `openspec-propose` skill) before changing product behaviour; implement it with
  the apply workflow; archive it when done so its deltas fold into the main specs.
- Keep planning artifacts, implementation, verification, and spec sync in the
  same worktree and pull request. A proposal does not need a separate commit,
  pull request, or merge to `main` before implementation. Use a separate
  proposal review only when requested.
- A main spec states the required contract as though it had always been that way.
  Never write legacy, deprecated, transitional, migration, or cleanup framing into
  `openspec/specs/` — that belongs in a change.
- Never edit an accepted ADR. Record a new one that supersedes it.
- Every requirement names the tests that verify it with a
  `// @covers <capability>: <Requirement title>` comment above the test.
  `node scripts/spec-coverage.mjs` checks this in CI. It fails on an untested
  requirement that is not in `openspec/coverage-gaps.json`, on a listed one
  that now has a test, and on a tag naming no requirement. Renaming a
  requirement means renaming its tags. `--uncovered <capability>` lists the gaps.
- Validate with `openspec validate --all` (add `--archived` to cover the archive,
  which `--all` does not walk).

## Remotes and CI

- **`origin` is the canonical repository**: a self-hosted Gitea at
  `ssh://git@git.i.wylde.net:4222/markwylde/terminay.git`. Branches, pull
  requests, reviews, and CI all live there. Drive it with the `tea` CLI.
- **`github` is a mirror, not a destination.** `https://github.com/markwylde/terminay.git`
  carries a repository ruleset that forbids creating refs, so pushing a new
  branch to it is rejected with `Cannot create ref due to creations being
  restricted`. Never open a pull request there, and never read CI status from
  it. `gh` is the wrong tool for this repository.
- **Pull-request CI is `.gitea/workflows/`**, not `.github/workflows/`.
  `ci.yml` triggers on `pull_request` and publishes
  around twenty commit statuses on the head SHA, including ten sharded E2E jobs
  and a packaged macOS startup smoke. `.github/workflows/` holds mirror-side
  release plumbing that fires only on push to `main`, on tags, or on dispatch —
  the absence of a `pull_request` trigger there says nothing about whether a
  pull request is gated.
- A pull request is not finished until those statuses are read back and every
  one is `success` or `skipped`. Opening a pull request and reporting its number
  is not evidence that anything passed.

## Engineering boundaries

- Keep Electron privileged. Renderer code uses the preload API; filesystem,
  PTY, secrets, Git, and network services stay in `electron/`.
- Preserve the project/window and terminal-session boundaries. They are security
  boundaries for remote access, MCP, and agent status.
- Agents must run Electron end-to-end tests through `npm run test:e2e`, which
  isolates Electron, Chromium, and Xvfb in Docker. Never run Playwright's
  Electron suite directly on the host unless the user explicitly requests it;
  `npm run test:e2e:host` is reserved for isolated CI runners.

## Running Node tests locally

A broken local install used to make some suites hang forever instead of
failing, and agents sat on those hangs for hours.

- **Every `node --test` invocation is bounded.** Scripts and CI run
  `node --test --test-force-exit --test-timeout=120000`. `--test-timeout` fails
  a test that stalls. `--test-force-exit` ends a file's process once its tests
  finish, even if a failed test leaked a child process, socket or timer.
  Without it, the run never exits. Keep both flags on any new invocation,
  including ad-hoc runs and runners that spawn `node --test` themselves.
- **Install with `npm ci`, never `npm ci --ignore-scripts`.** The root
  `postinstall` (`scripts/ensure-node-pty-helper-mode.mjs`) makes node-pty's
  `spawn-helper` executable. Without it, every PTY spawn fails with
  `posix_spawnp failed`. It then runs `scripts/apply-dependency-patches.mjs`,
  which adapts dependencies to tar@8 and glob@14 (ADR-0185). If a worktree was
  installed without scripts, run both before testing.
- **On Linux, give node-pty's source build local Node headers.** It runs before
  the postinstall patches node-gyp, and an unpatched node-gyp cannot download
  headers (`extract needs input or file`). Install with
  `npm_config_nodedir="$(node scripts/node-build-header-prefix.mjs)" npm ci`,
  as CI and the Dockerfiles do.
- **Build workspace dependencies first.** A package's tests import other
  packages' `dist/`. Run `npx turbo run build --filter=<package>...` before its
  tests. `ERR_MODULE_NOT_FOUND ... /dist/index.js` means a dependency wasn't
  built, not that the change is broken.

## Long-running and background processes

Starting a test suite, build, server, poller or any other long-running process
and then waiting on it without checking is unacceptable. A notification that
never arrives looks exactly like a process that is still working. Agents have
lost hours this way, and the user only found out by asking.

- **Bound it.** Run it under `timeout <seconds>`, with a limit a little above
  how long it should take. Exit status 124 means it hung, and that is a finding
  to report, not something to retry silently.
- **Check on it.** Before starting it, decide how long it should take. Check
  its output and process at least every few minutes, and immediately once that
  expected time has passed. Use `Monitor` with a periodic check, or poll its
  log yourself, never a single open-ended wait. A run with no new output for several minutes
  is presumed stuck.
- **Act on a stall.** Find the stuck file or step (`pgrep -fl "node --test"`,
  the tail of its log), kill only the processes you started, say what hung and
  why, then fix or bound it. Never end your turn on "still running" without a
  wake-up already scheduled.
- **Keep the user informed.** Tell them what you started, how long it should
  take, and what you found. Don't go quiet.
