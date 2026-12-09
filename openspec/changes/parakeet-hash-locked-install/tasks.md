## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/parakeet-runtime-install.test.mjs`. It drives `ParakeetRuntime.install()` with a fake uv and checks that `uv pip install` passes `--require-hashes` and reads a requirements file in which every package is pinned with SHA-256 hashes. Verified by running it on unchanged code and seeing it fail because `--require-hashes` is missing.

## 2. Lock

- [x] 2.1 Add `scripts/lock-parakeet-requirements.mjs`, which writes `packages/server-core/python/parakeet-requirements.txt` from `parakeet-requirements.in` (digest-pinned uv 0.9.17 container, `--no-config --no-build --generate-hashes`, Python 3.12, `aarch64-apple-darwin`, `MACOSX_DEPLOYMENT_TARGET=13.0`, fixed `--exclude-newer`) and writes `parakeetRequirementsLock.generated.ts`. Verified by running it and seeing the test parser accept every entry, including `parakeet-mlx==0.5.2`, `mlx`, `huggingface-hub` and `numpy`.
- [x] 2.2 Verify the lock with real uv: `MACOSX_DEPLOYMENT_TARGET=13.0 uv pip install --no-config --no-build --require-hashes --python-platform aarch64-apple-darwin --python-version 3.12 --target <tmp> -r parakeet-requirements.txt` in the same container. Verified by exit 0, with the output recorded for the PR.

## 3. Install

- [x] 3.1 In `parakeetRuntime.ts`, write the lock to `<root>/parakeet-requirements.txt` (mode 0600) and install with `uv pip install --no-config --no-build --require-hashes --python <venv> -r <lock>`. Pass `--no-config` to `uv venv` too. Verified by the install test, which also checks the lock file's mode and contents on disk.
- [x] 3.2 Name the marker `parakeet-mlx-<version>-<sha256 hex[0..16]>.installed` and delete every `parakeet-mlx-*.installed` marker before recreating the venv. Verified by tests showing that (a) an old `parakeet-mlx-0.5.2.installed` marker or another-digest marker yields `not-installed`, and `transcribe` does not spawn the worker; (b) a failing `uv pip install` yields `error`, leaves no marker, and a fresh runtime reports `not-installed`; (c) setup over a stale environment ends `ready` with the current marker.
- [x] 3.3 Add a server-core test that the generated module equals `python/parakeet-requirements.txt` byte for byte. Verified by the test passing, and by it failing when either file is edited alone.

- [x] 3.4 Write the installed marker only after the model loads, and report a failed engine install as one bounded line with local paths elided. Verified by tests showing a failed model load leaves no marker, and a long hash-mismatch output that names the runtime root yields a message of at most 512 characters, without the path, that the provider keeps.

## 4. Check

- [x] 4.1 Run `npx turbo run build --filter=@terminay/server-core...`, the bounded server-core `node --test` suite, `npm run test:parakeet-runtime`, `node --test --test-force-exit --test-timeout=120000 scripts/parakeet-server-composition.test.mjs`, `npm run lint`, `npx turbo run typecheck --filter=@terminay/server-core`, and `openspec validate parakeet-hash-locked-install --strict`. Verified by every command exiting 0 (`scripts/parakeet-server-composition.test.mjs` already fails on main and is not part of CI).
