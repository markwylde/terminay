## 1. Reproduce and fix workspace state

- [x] 1.1 Run the framed regression on unchanged code. The bounded test for `recording state follows` exited 1 with three failing scenarios. The new and reloaded views read `{ status: 'idle', id: null }` while the recording query reported active capture. The before-stop snapshot likewise showed idle.
- [x] 1.2 Project start, stop and failure through scoped, durable workspace revisions. Verify the unchanged framed regression, a live change record, client write restrictions, project isolation, early automatic capture, progress de-duplication and restart recovery.
- [x] 1.3 Reconcile recording parameters in new, existing, and transferred terminal tabs. Use Docker E2E to verify the indicator, Stop recording, Start recording after stop, and Reveal last recording.
- [x] 1.4 Add and tag the two-view E2E, then run it through `npm run test:e2e` and capture screenshots of active and stopped states.

## 2. Verify and deliver

- [x] 2.1 Build workspace dependencies, run recording tests with `--test-force-exit --test-timeout=120000`, and run type checking, lint, and spec coverage.
- [x] 2.2 Verify the implementation against the spec, sync and archive the change, and run `openspec validate --all --archived`.
