## Context

Git lists the primary entry first. In a bare repository that entry contains repository metadata, and each checkout has its own linked worktree registration. The Git service currently looks for the first non-bare entry and uses it as main during summary measurement, identity resolution, and locked-worktree pruning.

## Goals

Classify the entries consistently so the listing, observation data, and mutation preflight agree. Preserve the project-to-repository boundary and the protections for the primary non-bare checkout and bare entry.

## Decisions

Assign main-checkout status once when the Git service reads its porcelain worktree records. A record is main when it is first and Git describes it as non-bare. Carry that flag through summaries, diagnostics, and fresh identity resolution. Selecting by branch name would confuse the default branch with the primary checkout, since a bare repository can have a linked checkout of its default branch.

Check whether a locked linked record has lost its `.git` file. The check applies to entries that are neither main nor bare. Keep the existing bounded Git listing, server-resolved paths, mutation guards, and post-removal identity checks.

In a bare repository, observation resolves each checkout's Git registry name from its `.git` file. A change in the top-level Git metadata uses the existing whole-repository refresh when there is no main checkout. The service resolves the default branch from Git refs for cleanliness comparisons. Worktree creation uses the bound checkout as its base directory when the listing has no main checkout, and the workspace's actions use the flags on each row.

## Risks / Trade-offs

The first-row rule depends on Git's porcelain ordering. Exercise it with a real bare clone and multiple linked checkouts and run the existing ordinary-repository protection tests.
