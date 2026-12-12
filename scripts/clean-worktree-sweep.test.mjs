import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cleanWorktreeSweepConfirmation,
  cleanWorktreeSweepOutcome,
  cleanWorktreeSweepTargetName,
  isBulkDeletableWorktree,
  isWorktreeShownClean,
} from '../src/workspace/cleanWorktreeSweep.ts'

function worktree(overrides = {}) {
  return {
    path: '/workspace/repo-feature',
    name: 'repo-feature',
    branch: 'feature',
    head: 'a'.repeat(40),
    aheadOfMainCount: 0,
    lineAdditions: 0,
    lineDeletions: 0,
    lastChangedAt: null,
    isDirtyBranch: false,
    isCurrent: false,
    isMain: false,
    isBare: false,
    isDetached: false,
    isLocked: false,
    isPrunable: false,
    entries: [],
    ...overrides,
  }
}

// @covers git-worktrees-and-quick-push: Effective worktree cleanliness
test('a worktree reads clean only without committed, working-tree, or line changes', () => {
  assert.equal(isWorktreeShownClean(worktree()), true)
  assert.equal(isWorktreeShownClean(worktree({ lineAdditions: null, lineDeletions: null })), true)
  assert.equal(isWorktreeShownClean(worktree({ isDirtyBranch: true })), false)
  assert.equal(isWorktreeShownClean(worktree({ entries: [{ path: '/workspace/repo-feature/a' }] })), false)
  assert.equal(isWorktreeShownClean(worktree({ lineAdditions: 1 })), false)
  assert.equal(isWorktreeShownClean(worktree({ lineDeletions: 1 })), false)
})

// @covers git-worktrees-and-quick-push: Bulk deletion of clean worktrees
test('the bulk delete nominates clean linked worktrees and nothing protected or busy', () => {
  assert.equal(isBulkDeletableWorktree(worktree()), true)
  for (const protectedBy of [
    { isDirtyBranch: true },
    { entries: [{ path: '/workspace/repo-feature/a' }] },
    { lineAdditions: 3 },
    { isMain: true },
    { isBare: true },
    { isCurrent: true },
    { isPrunable: true },
    { head: null },
    { errorMessage: 'Worktree status failed.' },
  ]) {
    assert.equal(isBulkDeletableWorktree(worktree(protectedBy)), false, JSON.stringify(protectedBy))
  }
  assert.equal(isBulkDeletableWorktree(worktree(), new Set(['/workspace/repo-feature'])), false)
  assert.equal(isBulkDeletableWorktree(worktree(), new Set(['/workspace/other'])), true)
})

// @covers git-worktrees-and-quick-push: A lock does not exempt a clean worktree from removal
test('a lock does not keep a clean worktree out of the bulk delete, and is named', () => {
  assert.equal(isBulkDeletableWorktree(worktree({ isLocked: true })), true)
  assert.equal(isBulkDeletableWorktree(worktree({ isLocked: true, entries: [{ path: '/workspace/repo-feature/a' }] })), false)
  assert.equal(cleanWorktreeSweepTargetName(worktree({ isLocked: true })), 'repo-feature (locked)')
  assert.equal(cleanWorktreeSweepTargetName(worktree()), 'repo-feature')
})

test('the confirmation counts and names every target, truncating a long list', () => {
  const three = cleanWorktreeSweepConfirmation(['one', 'two', 'three'])
  assert.equal(three.title, 'Delete 3 clean worktrees?')
  assert.equal(three.verb, 'Delete')
  assert.match(three.body, /^one, two, three\. These worktrees have/)
  assert.match(three.body, /Branches are kept\.$/)
  const only = cleanWorktreeSweepConfirmation(['only'])
  assert.equal(only.title, 'Delete 1 clean worktree?')
  assert.match(only.body, /^only\. This worktree has .* Its folder is permanently removed\./)
  const many = cleanWorktreeSweepConfirmation(Array.from({ length: 23 }, (_, index) => `wt-${index}`))
  assert.equal(many.title, 'Delete 23 clean worktrees?')
  assert.match(many.body, /, wt-19, …and 3 more\. /)
  assert.doesNotMatch(many.body, /wt-20/)
})

// @covers git-worktrees-and-quick-push: Bulk deletion progress and outcome
test('the outcome is silent on full success and names each skipped worktree with its reason', () => {
  assert.equal(cleanWorktreeSweepOutcome(4, []), null)
  const outcome = cleanWorktreeSweepOutcome(2, [{ name: 'late', reason: 'worktree is no longer clean' }])
  assert.match(outcome, /^Deleted 2 clean worktrees\. 1 was not deleted:/)
  assert.match(outcome, /late — worktree is no longer clean/)
  // It is shown in a one-line banner, so nothing depends on a line break.
  assert.doesNotMatch(outcome, /\n/)
  assert.match(
    cleanWorktreeSweepOutcome(0, [{ name: 'a', reason: 'x' }, { name: 'b', reason: 'y' }]),
    /2 were not deleted: a — x; b — y$/,
  )
})
