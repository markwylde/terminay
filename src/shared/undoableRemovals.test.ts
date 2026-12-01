import assert from 'node:assert/strict';
import test from 'node:test';
import { createUndoableRemovals, removeWithUndo } from './undoableRemovals.ts';

function removal(key: string, commit: () => Promise<unknown>) {
	return {
		scope: 'automations:s1',
		key,
		text: `${key} deleted.`,
		commit,
		failedTitle: `${key} was not deleted`,
	};
}

test('with no list on screen a removal is refused, so the caller asks first', () => {
	const removals = createUndoableRemovals();
	let sent = 0;
	assert.equal(removals.hold(removal('a', async () => {
		sent += 1;
	})), false);
	assert.equal(removals.held().length, 0);
	assert.equal(sent, 0);
});

test('a held removal leaves the list at once and sends nothing until it is finished', async () => {
	const removals = createUndoableRemovals();
	const leave = removals.host('automations:s1');
	let sent = 0;
	assert.equal(removals.hold(removal('a', async () => {
		sent += 1;
	})), true);
	assert.deepEqual(removals.held().map((entry) => entry.key), ['a']);
	assert.deepEqual(removals.unclaimed('automations:s1').map((entry) => entry.key), ['a']);
	removals.claim('automations:s1', 'a');
	assert.equal(removals.unclaimed('automations:s1').length, 0);
	assert.equal(sent, 0);
	await removals.finish('automations:s1', 'a');
	assert.equal(sent, 1);
	assert.equal(removals.held().length, 0);
	leave();
});

test('Undo lets go of the hold and the server is never told', async () => {
	const removals = createUndoableRemovals();
	removals.host('automations:s1');
	let sent = 0;
	removals.hold(removal('a', async () => {
		sent += 1;
	}));
	removals.undo('automations:s1', 'a');
	assert.equal(removals.held().length, 0);
	await removals.finish('automations:s1', 'a');
	assert.equal(sent, 0);
});

test('a refused removal puts the thing back and says why', async () => {
	const removals = createUndoableRemovals();
	removals.host('automations:s1');
	removals.hold(
		removal('a', async () => {
			throw new Error('The server is offline.');
		}),
	);
	await removals.finish('automations:s1', 'a');
	assert.equal(removals.held().length, 0);
	assert.deepEqual(removals.failures().get('automations:s1'), {
		title: 'a was not deleted',
		detail: 'The server is offline.',
	});
	removals.clearFailure('automations:s1');
	assert.equal(removals.failures().size, 0);
});

test('a list that leaves finishes what never reached a toast, and the window closing finishes everything', async () => {
	const removals = createUndoableRemovals();
	const leave = removals.host('automations:s1');
	const sent: string[] = [];
	removals.hold(removal('a', async () => void sent.push('a')));
	leave();
	await Promise.resolve();
	assert.deepEqual(sent, ['a']);

	// In a toast, the toast decides: it may outlive the list on its page.
	const leaveAgain = removals.host('automations:s1');
	removals.hold(removal('b', async () => void sent.push('b')));
	removals.claim('automations:s1', 'b');
	leaveAgain();
	await Promise.resolve();
	assert.deepEqual(sent, ['a']);
	removals.finishAll();
	await Promise.resolve();
	assert.deepEqual(sent, ['a', 'b']);
});

test('a second host keeps the removal held when the first leaves', async () => {
	const removals = createUndoableRemovals();
	const first = removals.host('automations:s1');
	removals.host('automations:s1');
	let sent = 0;
	removals.hold(removal('a', async () => {
		sent += 1;
	}));
	first();
	await Promise.resolve();
	assert.equal(sent, 0);
	assert.equal(removals.held().length, 1);
});

test('where no list can offer Undo the removal asks, and only a yes sends it', async () => {
	const removals = createUndoableRemovals();
	const sent: string[] = [];
	const no = await removeWithUndo(removal('a', async () => void sent.push('a')), async () => false, removals);
	assert.equal(no, 'cancelled');
	const yes = await removeWithUndo(removal('b', async () => void sent.push('b')), async () => true, removals);
	assert.equal(yes, 'removed');
	assert.deepEqual(sent, ['b']);

	removals.host('automations:s1');
	let asked = 0;
	const held = await removeWithUndo(
		removal('c', async () => void sent.push('c')),
		async () => {
			asked += 1;
			return true;
		},
		removals,
	);
	assert.equal(held, 'held');
	assert.equal(asked, 0);
	assert.deepEqual(sent, ['b']);
});

test('a removal waits a moment for the list it just asked for', async () => {
	const removals = createUndoableRemovals();
	const waiting = removals.whenHosted('automations:s1', 200);
	removals.host('automations:s1');
	assert.equal(await waiting, true);
	assert.equal(await removals.whenHosted('automations:s2', 10), false);
});

test('a list hears an accepted removal before the hold is let go', async () => {
	const removals = createUndoableRemovals();
	removals.host('automations:s1');
	const heard: string[] = [];
	removals.onRemoved((scope, key) => heard.push(`${scope}/${key}/${removals.held().length}`));
	removals.hold(removal('a', async () => {}));
	await removals.finish('automations:s1', 'a');
	assert.deepEqual(heard, ['automations:s1/a/1']);
	removals.hold(
		removal('b', async () => {
			throw new Error('no');
		}),
	);
	await removals.finish('automations:s1', 'b');
	assert.equal(heard.length, 1);
});
