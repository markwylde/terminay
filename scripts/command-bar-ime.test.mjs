import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';

// The command bar's keyboard handling is registered from an effect, so this
// runs the hook with React's client dispatcher replaced by one that records
// effects instead of scheduling them. That exercises the real handler on the
// real source without needing a browser DOM.
const testDirectory = await mkdtemp(join(process.cwd(), '.command-bar-ime-test-'));
const outputPath = join(testDirectory, 'CommandBar.mjs');

await build({
	bundle: true,
	entryPoints: ['src/workspace/CommandBar.tsx'],
	external: ['react'],
	format: 'esm',
	jsx: 'automatic',
	outfile: outputPath,
	platform: 'node',
	target: 'node24',
	logLevel: 'silent',
});

const { useCommandBarNavigation } = await import(outputPath);

test.after(() => rm(testDirectory, { force: true, recursive: true }));

const internals =
	React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

function openCommandBar() {
	const effects = [];
	const listeners = new Map();
	const selected = [];
	const closed = [];
	const prevented = [];
	const stopped = [];

	const window = {
		addEventListener(type, listener) {
			listeners.set(type, listener);
		},
		cancelAnimationFrame() {},
		removeEventListener(type) {
			listeners.delete(type);
		},
		requestAnimationFrame(callback) {
			callback();
			return 1;
		},
	};

	const input = {
		focus() {},
		getBoundingClientRect: () => ({
			bottom: 0,
			top: 0,
		}),
		select() {},
	};

	const previousDispatcher = internals.H;
	internals.H = {
		useEffect(create) {
			effects.push(create);
		},
	};
	const previousWindow = globalThis.window;
	globalThis.window = window;
	try {
		useCommandBarNavigation({
			inputRef: { current: input },
			isOpen: true,
			itemRefs: { current: new Map() },
			items: [
				{
					id: 'new-terminal',
					group: 'Terminal',
					title: 'New terminal',
					description: '',
					searchText: 'new terminal',
					icon: null,
					onSelect: () => selected.push('new-terminal'),
				},
			],
			listRef: { current: null },
			onClose: () => closed.push('closed'),
			selectedIndex: 0,
			setSelectedIndex() {},
		});

		for (const create of effects) {
			create();
		}
	} finally {
		internals.H = previousDispatcher;
	}

	const keydown = listeners.get('keydown');
	assert.equal(typeof keydown, 'function');

	return {
		dispatch(key, init) {
			keydown({
				key,
				preventDefault: () => prevented.push(key),
				stopImmediatePropagation: () => stopped.push(key),
				...init,
			});
		},
		selected,
		closed,
		prevented,
		stopped,
		close() {
			globalThis.window = previousWindow;
		},
	};
}

function duringComposition(bar) {
	// A real composition key event: the browser marks it, and older engines
	// report keyCode 229.
	bar.dispatch('Enter', {
		isComposing: true,
		keyCode: 229,
		nativeEvent: { isComposing: true },
	});
}

test('Enter during IME composition does not run the highlighted command', () => {
	const bar = openCommandBar();
	try {
		duringComposition(bar);
		assert.deepEqual(bar.selected, []);
		// The input keeps the key so the composition commits instead.
		assert.deepEqual(bar.prevented, []);
		assert.deepEqual(bar.stopped, []);
	} finally {
		bar.close();
	}
});

test('Escape during IME composition does not close the command bar', () => {
	const bar = openCommandBar();
	try {
		bar.dispatch('Escape', {
			isComposing: true,
			keyCode: 229,
			nativeEvent: { isComposing: true },
		});
		assert.deepEqual(bar.closed, []);
		assert.deepEqual(bar.prevented, []);
		assert.deepEqual(bar.stopped, []);
	} finally {
		bar.close();
	}
});

test('composed Enter is ignored even when only keyCode 229 reports it', () => {
	const bar = openCommandBar();
	try {
		bar.dispatch('Enter', { keyCode: 229 });
		assert.deepEqual(bar.selected, []);
	} finally {
		bar.close();
	}
});

test('Enter and Escape still act when the input is not composing', () => {
	const bar = openCommandBar();
	try {
		bar.dispatch('Enter', { isComposing: false, keyCode: 13 });
		assert.deepEqual(bar.selected, ['new-terminal']);
		assert.deepEqual(bar.prevented, ['Enter']);
		bar.dispatch('Escape', { isComposing: false, keyCode: 27 });
		assert.deepEqual(bar.closed, ['closed']);
		assert.deepEqual(bar.stopped, ['Escape']);
	} finally {
		bar.close();
	}
});