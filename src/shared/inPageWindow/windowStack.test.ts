import assert from 'node:assert/strict';
import test from 'node:test';
import { closeTopOnEscape, createWindowStack } from './windowStack.ts';

const escapeKey = () => {
	const event = {
		key: 'Escape',
		defaultPrevented: false,
		preventDefault() {
			event.defaultPrevented = true;
		},
	};
	return event;
};

test('one Escape closes only the topmost window, in reverse order of opening', () => {
	const stack = createWindowStack();
	const closed: string[] = [];
	const removers = new Map<string, () => void>();
	for (const name of ['settings', 'pairing']) {
		const entry = {
			modal: true,
			close: () => {
				closed.push(name);
				removers.get(name)?.();
			},
		};
		removers.set(name, stack.push(entry));
	}
	assert.equal(closeTopOnEscape(stack, escapeKey()), true);
	assert.deepEqual(closed, ['pairing']);
	assert.equal(closeTopOnEscape(stack, escapeKey()), true);
	assert.deepEqual(closed, ['pairing', 'settings']);
	assert.equal(closeTopOnEscape(stack, escapeKey()), false);
});

test('depth follows opening order and closes up when a window leaves', () => {
	const stack = createWindowStack();
	const lower = { close() {} };
	const upper = { close() {} };
	const removeLower = stack.push(lower);
	stack.push(upper);
	assert.equal(stack.depthOf(lower), 0);
	assert.equal(stack.depthOf(upper), 1);
	removeLower();
	assert.equal(stack.depthOf(lower), -1);
	assert.equal(stack.depthOf(upper), 0);
});

test('a key something inside the window already handled does not close it', () => {
	const stack = createWindowStack();
	let closed = 0;
	stack.push({
		modal: true,
		close: () => {
			closed += 1;
		},
	});
	const handled = escapeKey();
	handled.preventDefault();
	assert.equal(closeTopOnEscape(stack, handled), false);
	assert.equal(closeTopOnEscape(stack, { ...escapeKey(), key: 'Enter' }), false);
	assert.equal(closed, 0);
});

test('subscribers hear every change', () => {
	const stack = createWindowStack();
	let calls = 0;
	const unsubscribe = stack.subscribe(() => {
		calls += 1;
	});
	const remove = stack.push({ close() {} });
	remove();
	unsubscribe();
	stack.push({ close() {} });
	assert.equal(calls, 2);
});

test('Escape never closes a window that is not a dialog', () => {
	const stack = createWindowStack();
	let closed = 0;
	stack.push({
		close: () => {
			closed += 1;
		},
	});
	assert.equal(closeTopOnEscape(stack, escapeKey()), false);
	assert.equal(closed, 0);
});

// @covers in-page-windows: One management window of each kind
test('a raised window comes above the other windows and stays under a dialog', () => {
	const stack = createWindowStack();
	const settings = { close() {} };
	const log = { close() {} };
	const dialog = { modal: true, close() {} };
	stack.push(settings);
	stack.push(log);
	stack.raise(settings);
	assert.deepEqual([stack.depthOf(log), stack.depthOf(settings)], [0, 1]);
	stack.push(dialog);
	stack.raise(log);
	assert.deepEqual(
		[stack.depthOf(settings), stack.depthOf(log), stack.depthOf(dialog)],
		[0, 1, 2],
	);
	assert.equal(stack.top(), dialog);
});

test('raising the window already on top tells nobody', () => {
	const stack = createWindowStack();
	const settings = { close() {} };
	stack.push(settings);
	let calls = 0;
	stack.subscribe(() => {
		calls += 1;
	});
	stack.raise(settings);
	stack.raise({ close() {} });
	assert.equal(calls, 0);
});
