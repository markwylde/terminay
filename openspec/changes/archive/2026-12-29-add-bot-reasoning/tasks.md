## 1. Catalog and storage

- [x] 1.1 Project known effort IDs from the pinned Codex and Claude model catalogs through the bot model response. Test missing, malformed and unknown values, account-scoped results, existing model ordering and the absence of raw CLI metadata.
- [x] 1.2 Add optional effort to bot profiles, drafts and work snapshots. Test persistence, Default on missing data, preservation on unrelated saves from older clients, server rejection of an unsupported level, and atomic reset on agent, model or sign-in catalog changes.
- [x] 1.3 Use the verified setting in the work snapshot and build the fixed native setting arguments. Test both drivers, queued work, Default, unsupported identifiers, Custom Provider, and background runs with separate models.
- [x] 1.4 Filter structured private thinking and reasoning frames at the native-output boundary for both Default and configured work. Test that text emitted by both drivers reaches neither stored nor live diagnostics and that ordinary messages still do. Tag native output and launch coverage with `// @covers bot-cli-runtime: Communication and coordination remain independent of CLI output` and `// @covers bot-cli-runtime: Native work launches apply supported reasoning levels`.

## 2. Agent settings

- [x] 2.1 Implement Reasoning in the Agent card using the shared Choice and queued save. Test catalog ordering, selection and reload, Default, incompatible model change, rapid Agent edits, failed save recovery and unavailable explanations. Tag behavior with `// @covers terminay-bots: A bot's reasoning level follows its model`.
- [x] 2.2 Check the Agent and Profile split and Custom Provider placement. Exercise the amended requirement with `// @covers terminay-bots: Profile and Agent tabs divide a bot's settings` coverage.
- [x] 2.3 Run relevant Docker E2E coverage through `npm run test:e2e`. Inspect mouse and touch layouts at 1440px, 960px and 390px, confirm the choice opens as the shared menu or sheet, and capture light and dark screenshots for the Gitea PR.

## 3. Verification

- [x] 3.1 Run focused server tests with `node --test --test-force-exit --test-timeout=120000` after building the affected workspace dependencies and run lint, typecheck, and spec coverage. Use the host-wide heavy lock for builds and broad test commands.
- [x] 3.2 Run the required agy code review and OpenSpec verification. Run `openspec validate --all` and record results. Leave archive for the post-merge workflow.
