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
	const listeners = [];
	const selected = [];
	const closed = [];
	const prevented = [];
	const stopped = [];
	const moves = [];
	const behind = [];

	const window = {
		addEventListener(type, listener, options) {
			listeners.push({
				capture: options === true || options?.capture === true,
				listener,
				type,
			});
		},
		cancelAnimationFrame() {},
		removeEventListener(type, listener, options) {
			const capture = options === true || options?.capture === true;
			const index = listeners.findIndex(
				(entry) =>
					entry.type === type &&
					entry.listener === listener &&
					entry.capture === capture,
			);
			if (index !== -1) listeners.splice(index, 1);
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
			setSelectedIndex(next) {
				moves.push(next);
			},
		});

		for (const create of effects) {
			create();
		}
		// The mount effect clamps the initial selection; only movement after
		// opening is what the key tests are looking at.
		moves.length = 0;
	} finally {
		internals.H = previousDispatcher;
	}

	// A dialog behind the bar listens for Escape in the bubble phase.
	window.addEventListener('keydown', () => behind.push('keydown'));

	const keydowns = listeners.filter((entry) => entry.type === 'keydown');
	assert.ok(keydowns.some((entry) => entry.capture));

	return {
		dispatch(key, init) {
			let immediate = false;
			const event = {
				key,
				preventDefault: () => prevented.push(key),
				stopImmediatePropagation: () => {
					immediate = true;
					stopped.push(key);
				},
				...init,
			};
			// Capture listeners run before the bubble listeners behind the bar.
			const ordered = [
				...keydowns.filter((entry) => entry.capture),
				...keydowns.filter((entry) => !entry.capture),
			];
			for (const entry of ordered) {
				if (immediate) break;
				entry.listener(event);
			}
		},
		selected,
		closed,
		prevented,
		stopped,
		moves,
		behind,
		close() {
			globalThis.window = previousWindow;
		},
	};
}

// @covers settings-shortcuts-and-desktop-integration: Command Bar keyboard handling respects IME composition
test('Enter during IME composition runs no command and leaves its default action alone', () => {
	const bar = openCommandBar();
	try {
		// The standard Chromium signal alone, with an ordinary Enter keyCode.
		bar.dispatch('Enter', { isComposing: true, keyCode: 13 });
		assert.deepEqual(bar.selected, []);
		assert.deepEqual(bar.prevented, []);
		// The key must not reach an Escape or Enter handler behind the bar.
		assert.deepEqual(bar.stopped, ['Enter']);
		assert.deepEqual(bar.behind, []);
	} finally {
		bar.close();
	}
});

// @covers settings-shortcuts-and-desktop-integration: Command Bar keyboard handling respects IME composition
test('Escape during IME composition keeps the bar open and does not reach layers behind it', () => {
	const bar = openCommandBar();
	try {
		bar.dispatch('Escape', { isComposing: true, keyCode: 27 });
		assert.deepEqual(bar.closed, []);
		assert.deepEqual(bar.prevented, []);
		assert.deepEqual(bar.stopped, ['Escape']);
		assert.deepEqual(bar.behind, []);
	} finally {
		bar.close();
	}
});

// @covers settings-shortcuts-and-desktop-integration: Command Bar keyboard handling respects IME composition
test('arrow keys during composition do not move the highlight', () => {
	const bar = openCommandBar();
	try {
		bar.dispatch('ArrowDown', { isComposing: true, keyCode: 40 });
		bar.dispatch('ArrowUp', { isComposing: true, keyCode: 38 });
		assert.deepEqual(bar.moves, []);
		assert.deepEqual(bar.prevented, []);
		assert.deepEqual(bar.stopped, ['ArrowDown', 'ArrowUp']);
		assert.deepEqual(bar.behind, []);
	} finally {
		bar.close();
	}
});

test('composed Enter is ignored even when only keyCode 229 reports it', () => {
	const bar = openCommandBar();
	try {
		bar.dispatch('Enter', { keyCode: 229 });
		assert.deepEqual(bar.selected, []);
		assert.deepEqual(bar.stopped, ['Enter']);
		assert.deepEqual(bar.behind, []);
	} finally {
		bar.close();
	}
});

test('Enter, Escape, and the arrows still act when the input is not composing', () => {
	const bar = openCommandBar();
	try {
		bar.dispatch('Enter', { isComposing: false, keyCode: 13 });
		assert.deepEqual(bar.selected, ['new-terminal']);
		assert.deepEqual(bar.prevented, ['Enter']);
		assert.deepEqual(bar.stopped, []);
		// A key outside composition still reaches the handlers behind the bar.
		assert.deepEqual(bar.behind, ['keydown']);

		bar.dispatch('ArrowDown', { isComposing: false, keyCode: 40 });
		assert.equal(bar.moves.length, 1);
		assert.deepEqual(bar.prevented, ['Enter', 'ArrowDown']);
		// An arrow outside composition is not consumed either.
		assert.deepEqual(bar.behind, ['keydown', 'keydown']);

		bar.dispatch('Escape', { isComposing: false, keyCode: 27 });
		assert.deepEqual(bar.closed, ['closed']);
		assert.deepEqual(bar.prevented, ['Enter', 'ArrowDown', 'Escape']);
		assert.deepEqual(bar.stopped, ['Escape']);
		// Escape closes the bar and does not also close what is behind it.
		assert.deepEqual(bar.behind, ['keydown', 'keydown']);
	} finally {
		bar.close();
	}
});