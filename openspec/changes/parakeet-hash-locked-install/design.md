## Context

`ParakeetRuntime.installInternal` (server-core) creates a private uv-managed Python 3.12 venv and runs `uv pip install --python <venv> parakeet-mlx==0.5.2`. The resolver picks every transitive dependency fresh from PyPI, with no hash verification and with source builds allowed. The worker runs on the Terminay Server host with the user's privileges. This is the supply-chain boundary between PyPI and the privileged server process (ADR-0011's trust-boundary model).

Parakeet runs only on Apple Silicon macOS. Desktop's floor is macOS 13 (ADR-0079), and the venv is always Python 3.12, so a single target needs locking.

## Goals / Non-Goals

**Goals:**
- Every package installed into the Parakeet venv is pinned, hash-verified and a prebuilt wheel.
- uv's behaviour during setup is determined by Terminay, not by the user's uv config files.
- An environment from an older or different lock is not trusted as installed.
- The lock is reviewable, visible to dependency scanners, and reproducible with one command.

**Non-Goals:**
- Pinning the uv binary or the Python interpreter uv provides (user-installed tooling).
- Verifying model weights, which are already pinned by Hugging Face revision.
- Changing setup UI, progress phases, error wording or protocol.

## Decisions

1. **Canonical lock as a plain requirements file, embedded by generation.** `packages/server-core/python/parakeet-requirements.txt` is the canonical lock, which dependency scanners and reviewers read. `parakeetRequirementsLock.generated.ts` exports the same text as a JSON-escaped string. The runtime cannot read a package asset at run time: `scripts/parakeet-runtime.test.mjs` and the real-macOS smoke bundle `parakeetRuntime.ts` with esbuild, and the server bundle does the same. JSON escaping also avoids the template-literal corruption of `\`-newline continuations. A server-core test asserts that the generated module equals the `.txt` byte for byte, so the two cannot drift.
2. **A repository generator script.** `scripts/lock-parakeet-requirements.mjs` runs a digest-pinned `ghcr.io/astral-sh/uv:0.9.17-python3.12-bookworm-slim` container: `uv pip compile parakeet-requirements.in --no-config --no-build --generate-hashes --python-version 3.12 --python-platform aarch64-apple-darwin --exclude-newer <cutoff>` with `MACOSX_DEPLOYMENT_TARGET=13.0`. It then writes the generated module. The fixed uv version and `--exclude-newer` cutoff make it reproducible. `--no-build` with the macOS 13 target proves at lock time that every dependency has a compatible wheel.
3. **Install with `uv pip install --no-config --no-build --require-hashes --python <venv> -r <lock>`.** In hash-checking mode uv requires every requirement pinned and hashed and refuses dependencies missing from the file. `--no-build` blocks sdists, whose PEP 517 build environments would fetch unhashed build backends and run build hooks. `--no-config` (also on `uv venv`) stops `uv.toml` files from adding indexes or options. `--no-deps` is deliberately not passed: it would let a dependency missing from the lock be skipped silently and fail only at run time.
4. **Bind the installed marker to the lock.** The marker is `parakeet-mlx-<version>-<first 16 hex chars of sha256(lock text as UTF-8)>.installed`. Setup deletes every `parakeet-mlx-*.installed` marker before recreating the venv, so a failed reinstall never leaves a stale marker behind. `getStatus` requires the current marker, so a pre-change or different-lock venv reports `not-installed`, and `transcribe` refuses to start the worker. The marker is written only after the worker has loaded the model, so a setup that fails at any step is never reported as installed after a restart. The lock is recreated as `parakeet-requirements.txt` (mode 0600) in the runtime root on every setup.
5. **Bounded, path-free install errors.** uv's hash-mismatch output lists every expected hash and names local paths, which would exceed the 512-character status bound (the message would be dropped) or expose paths. A failed engine install reports a fixed explanation plus uv's first `error:` line, with the runtime root and home directory elided, capped at 300 characters.

## Risks / Trade-offs

- [The lock goes stale as PyPI publishes fixes] → Regenerate deliberately with the script (move the cutoff). The `.txt` stays visible to dependency scanners, so advisories still surface.
- [Existing users must rerun setup once, which needs network access; offline dictation is unavailable until they do] → Status already reports `not-installed` with the setup prompt. Model weights stay cached under `HF_HOME`. This is the intended cost of not trusting unhashed environments.
- [The lock is about 1,100 lines, around 70 KB, inside the server bundle] → Acceptable for text.
- [The unit test fakes uv] → The lock itself is verified once with real uv by a `--require-hashes --no-build` target install for `aarch64-apple-darwin` in the uv container, recorded in the PR.

## Migration Plan

No data migration. After the upgrade, existing installs report not installed, and rerunning setup reinstalls from the lock. To roll back, revert the commit. The old marker name is not recreated, so a rollback also needs setup to run again.

## Open Questions

- None.
