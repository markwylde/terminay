## 1. Fix

- [x] 1.1 Reproduce on unchanged code; verified by failing tests in `extensions/builtin-agents/test/mcp-install-toml-entry.test.mjs`
- [x] 1.2 Find tables by parsed key path and remove sub-tables; verified by the uninstall and header tests
- [x] 1.3 Refuse a result that does not parse; verified by the refusal tests
- [x] 1.4 Report unreadable and inline registrations as unavailable; verified by the inspect tests

## 2. Dependency

- [x] 2.1 Allow `smol-toml` in the adapter boundary and packed tests and install it in `Dockerfile.mcp-cli-compat`; verified by those tests and the `mcp-cli-compatibility` job

## 3. Checks

- [x] 3.1 Sync the delta into `openspec/specs/`, tag tests with `@covers`; verified by `node scripts/spec-coverage.mjs`
- [x] 3.2 `npm test --workspace terminay-builtin-agents`, `npm run test:mcp-install`, typecheck, lint and `openspec validate --all` pass
