## 1. Reproduce

- [x] 1.1 Write a test that plans `activityIndicators.__proto__.toString` as the approval prompt does; verified by it failing on unchanged code because `Object.prototype` is modified, with the output kept for the pull request

## 2. Fix

- [x] 2.1 Refuse `__proto__`, `prototype` and `constructor` segments in `mcpSettingPathRefusal`; verified by direct assertions for top, middle, last and excluded-root positions
- [x] 2.2 Follow only own properties in `readPath`, `writePath` and `keeps`; verified by inherited-name paths and a `__proto__` value key being refused
- [x] 2.3 Assert through the dispatcher and permission gate that a refused batch raises no approval prompt under Ask and changes nothing under Ask or Always allow; verified by that test
- [x] 2.4 Mark the tests `// @covers mcp-app-control: Settings tools`; verified by `node scripts/spec-coverage.mjs`

## 3. Finish

- [x] 3.1 Build, run the MCP settings tests, the server and server-core suites, `typecheck:workspaces`, lint, `check:boundaries` and `openspec validate --all`; verified by their exit codes
- [x] 3.2 Sync the delta into the main spec; verified by `openspec validate --all`
- [ ] 3.3 Open a pull request on `origin` and get every status to success or skipped; verified by reading the statuses back
