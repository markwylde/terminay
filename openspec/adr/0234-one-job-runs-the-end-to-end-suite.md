# ADR-0234: One job runs the end-to-end suite

Status: accepted
Date: 2026-12-24

## Context

A pull request's jobs came to about 100 minutes of work for eight runners on one 24-CPU host. The suite's fifteen shards waited three minutes behind other jobs, and each pulled the image, started its servers and guessed its share from recorded durations.

## Decision

1. **One job runs the suite for a pull request and for `main`**, with twelve workers: the host runs the other jobs beside it, and past that point more workers spend more CPU a test without finishing sooner. Playwright gives the next test to the first free worker.
2. **It is first of the jobs the image build releases.** Runners take the job that has waited longest, then file order. There are more jobs than runners, so five that do not need the image wait for it too; otherwise they would all run before the suite.
3. **Tests that rebuild shared native modules run beside it in their own container.** An exact check keeps every test in one of the two.
4. **The flake hunt stays sharded.** It repeats every test three times and nobody waits on it.

This supersedes the shard-count policy of ADR-0036 for pull requests and `main`.

## Rejected alternatives

- **More shards.** They add setup and cannot start sooner than a free runner.

## Consequences

- Re-running one failure re-runs the suite.
- The job needs a host with the CPU and about 15 GB of memory for twelve workers.
