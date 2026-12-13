import assert from 'node:assert/strict';
import test from 'node:test';
import {
	diffAvailability,
	shouldRefreshDiffAfterChange,
} from './diffAvailability.ts';

// @covers file-viewer: Failed diff queries are reported as errors
test('a failed Git query keeps Diff selectable and never says the file is untracked', () => {
	const result = diffAvailability({ status: 'error' });
	assert.equal(result.canDiff, true);
	assert.equal(result.unavailableReason, undefined);
});

test('a tracked file or a query in flight can be diffed', () => {
	assert.equal(
		diffAvailability({ status: 'ready', isTracked: true }).canDiff,
		true,
	);
	assert.equal(
		diffAvailability({ status: 'ready', repoCanDiff: true }).canDiff,
		true,
	);
	assert.equal(diffAvailability({ status: 'loading' }).canDiff, true);
});

// @covers file-viewer: Failed diff queries are reported as errors
test('only a successful answer says a file is not tracked', () => {
	assert.deepEqual(
		diffAvailability({ status: 'ready', isTracked: false, repoCanDiff: false }),
		{
			canDiff: false,
			unavailableReason: 'Nothing to compare: this file is not tracked by Git.',
		},
	);
	assert.deepEqual(diffAvailability({ status: 'ready', gitAvailable: false }), {
		canDiff: false,
		unavailableReason: 'Diff needs Git, which is not available here.',
	});
});

test('a change to the file asks Git again after a failure, in any view', () => {
	assert.equal(shouldRefreshDiffAfterChange('text', 'error'), true);
	assert.equal(shouldRefreshDiffAfterChange('preview', 'error'), true);
	assert.equal(shouldRefreshDiffAfterChange('text', 'ready'), false);
	assert.equal(shouldRefreshDiffAfterChange('diff', 'ready'), true);
	assert.equal(shouldRefreshDiffAfterChange('tasks', 'idle'), true);
});

test('FilePanel retries a failed query from its watch, its save and Try again', async () => {
	const { readFile } = await import('node:fs/promises');
	const panel = await readFile(
		new URL('./FilePanel.tsx', import.meta.url),
		'utf8',
	);
	assert.equal(
		panel.match(
			/shouldRefreshDiffAfterChange\(modeRef\.current, diffStatusRef\.current\)/g,
		)?.length,
		2,
	);
	assert.match(panel, /onRetry=\{\(\) => void refreshDiff\(fileInfo\.path\)\}/);
	assert.match(panel, /diffAvailability\(\{/);
});
