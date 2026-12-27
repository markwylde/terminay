## 1. Reproduce

- [x] 1.1 Add a `node --test` case writing a symlinked config; verify it fails on unchanged code

## 2. Fix

- [x] 2.1 Resolve the path in `atomicWriteConfig` before writing; verify 1.1 passes
- [x] 2.2 Count a linked OpenCode candidate as existing; verify with a dangling `opencode.jsonc` install test
- [x] 2.3 Test a link chain with relative link text, a dangling link, a missing file, a link loop, a link to a folder and a provider uninstall through a link, tagged `// @covers mcp-server: Installation through a symbolic link keeps the link`; verify they pass
- [x] 2.4 Sync the requirement into `openspec/specs/mcp-server/spec.md`; verify `node scripts/spec-coverage.mjs` passes

## 3. Check

- [x] 3.1 Run the builtin-agents suite, typecheck, lint and `openspec validate --all`; verify all pass
