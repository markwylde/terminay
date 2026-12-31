## 1. Reproduce

- [x] 1.1 Extend the executor fault-injection test and tag it with `// @covers automations: Run log`. Run it against the unchanged implementation and capture the rejected entry in memory and in the next saved log.

## 2. Restore history on rejection

- [x] 2.1 Restore the prior history for a new running entry if its commit fails. Add a tagged run-log test that rejects an insert at capacity, asserts the prior entry is restored without a change notification, and checks that a write queued during the failed commit preserves it.
- [x] 2.2 Run the executor, scheduler, and run-log suites and validate OpenSpec. The executor regression must pass with a successful retry, and the existing completion-write tests must pass with the completed run still finished in memory.
