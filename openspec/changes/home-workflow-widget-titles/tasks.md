## 1. Widgets

- [x] 1.1 Lead a Workflows widget row with its label, with the current step beneath; verified by `workflows-home-ui` tests for running, needs you, failed, next, finished, stepless, untitled, and unrestorable workflows
- [x] 1.2 Lead a Needs you workflow row with its label, then what it needs and its project; verified by a `workflows-home-ui` test
- [x] 1.3 Show the overview's widgets end to end with a titled workflow, with a screenshot; verified by `npm run test:e2e`

## 2. Specs

- [x] 2.1 Sync the delta to the main spec and carry it into `add-workflow-titles`, which is awaiting archive; verified by `openspec validate --all` with no failure that main does not already have
