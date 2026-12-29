## 1. Reproduce the issue

- [x] 1.1 Run the restricted Bash regression against unchanged server-core. The bounded Node test exits 1 at `9a1545610` with actual `unrestricted` and expected `restricted`.

## 2. Preserve POSIX shell paths

- [x] 2.1 Preserve the selected absolute path for System default, discovered profiles and absolute executable launches. Update fixture expectations and verify the winning alias, display name, stable ID and revalidation in the shell discovery tests. Re-run the same Bash regression.
- [x] 2.2 Preserve login-mode arguments for macOS System default symlinks. Verify the symlink path and login arguments at the PTY boundary with a real discovery service.
- [x] 2.3 Verify the existing Windows discovery, WSL and shell integration cases.

## 3. Verify the change

- [x] 3.1 Build via `npx turbo run build --filter=@terminay/server-core...` through the host heavy-command wrapper. Run the affected shell discovery, shell profile launch, terminal resolver and shell integration suites with `node --test --test-force-exit --test-timeout=120000`.
- [x] 3.2 Run lint, typecheck, `openspec validate --all` and `node scripts/spec-coverage.mjs`.
