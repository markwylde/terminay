import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';

// A change event can arrive before the initial read resolves. If the read's
// older revision is applied after it, the client rolls back to state the
// server has already replaced (issue #780). Both the macro library and the
// terminal settings client must ignore a result older than the latest
// revision seen.
const require = createRequire(import.meta.url);
const directory = await mkdtemp(join(process.cwd(), '.settings-load-revision-test-'));
test.after(() => rm(directory, { recursive: true, force: true }));

/** A minimal React that runs effects so the macro hook can be exercised. */
function createHookHarness() {
	const states = [];
	const deps = [];
	const refs = [];
	const cleanups = new Map();
	let effectQueue = [];
	let index = 0;
	let dirty = false;
	let pumping = false;
	let renderFn = () => null;
	let lastValue;

	function renderOnce() {
		index = 0;
		effectQueue = [];
		lastValue = renderFn();
		for (const { i, fn } of effectQueue) {
			const previous = cleanups.get(i);
			if (typeof previous === 'function') previous();
			const result = fn();
			if (typeof result === 'function') cleanups.set(i, result);
			else cleanups.delete(i);
		}
		return lastValue;
	}

	function pump() {
		pumping = true;
		try {
			let guard = 0;
			while (dirty && guard++ < 1000) {
				dirty = false;
				renderOnce();
			}
		} finally {
			pumping = false;
		}
		return lastValue;
	}

	function schedule() {
		dirty = true;
		if (!pumping) queueMicrotask(pump);
	}

	const controller = {
		useState(initial) {
			const i = index++;
			if (i >= states.length) states[i] = typeof initial === 'function' ? initial() : initial;
			const set = (value) => {
				const next = typeof value === 'function' ? value(states[i]) : value;
				if (Object.is(next, states[i])) return;
				states[i] = next;
				schedule();
			};
			return [states[i], set];
		},
		useEffect(effect, nextDeps) {
			const i = index++;
			const previous = deps[i];
			const changed =
				previous === undefined ||
				nextDeps === undefined ||
				nextDeps.length !== previous.length ||
				nextDeps.some((value, j) => !Object.is(value, previous[j]));
			deps[i] = nextDeps;
			if (changed) effectQueue.push({ i, fn: effect });
		},
		useRef(initial) {
			const i = index++;
			if (i >= refs.length) refs[i] = { current: initial };
			return refs[i];
		},
	};

	return {
		controller,
		render(fn) {
			renderFn = fn;
			dirty = true;
			return pump();
		},
		async flush() {
			for (let i = 0; i < 50; i += 1) {
				await new Promise((resolve) => setImmediate(resolve));
			}
		},
	};
}

const reactShim = {
	name: 'react-hook-shim',
	setup(build) {
		build.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'react-shim' }));
		build.onLoad({ filter: /.*/, namespace: 'react-shim' }, () => ({
			contents: [
				'let controller = null;',
				'export function __setController(next) { controller = next; }',
				'export function useState(initial) { return controller.useState(initial); }',
				'export function useEffect(effect, deps) { return controller.useEffect(effect, deps); }',
				'export function useRef(initial) { return controller.useRef(initial); }',
			].join('\n'),
			loader: 'js',
		}));
	},
};

const macroBundlePath = join(directory, 'macro-settings.cjs');
await build({
	stdin: {
		contents: [
			"export * from 'react';",
			"export { useMacroSettings, createServerMacroSettingsClient } from './src/hooks/useMacroSettings';",
		].join('\n'),
		resolveDir: process.cwd(),
		loader: 'ts',
	},
	outfile: macroBundlePath,
	bundle: true,
	format: 'cjs',
	platform: 'node',
	plugins: [
		reactShim,
		{
			name: 'client-core-stub',
			setup(build) {
				build.onResolve({ filter: /^@terminay\/client-core$/ }, () => ({
					path: 'client-core',
					namespace: 'client-core-stub',
				}));
				build.onLoad({ filter: /.*/, namespace: 'client-core-stub' }, () => ({
					contents: 'export const MACRO_CATEGORIES_SCHEMA_VERSION = 2;',
					loader: 'js',
				}));
			},
		},
	],
	loader: { '.css': 'empty' },
	logLevel: 'silent',
});
const macroBundle = require(macroBundlePath);

const terminalBundlePath = join(directory, 'terminal-settings.cjs');
await build({
	stdin: {
		contents: "export { createServerTerminalSettingsClient } from './src/hooks/useTerminalSettings';",
		resolveDir: process.cwd(),
		loader: 'ts',
	},
	outfile: terminalBundlePath,
	bundle: true,
	format: 'cjs',
	platform: 'node',
	external: ['react', 'react-dom'],
	loader: { '.css': 'empty' },
	logLevel: 'silent',
});
const { createServerTerminalSettingsClient } = require(terminalBundlePath);

test('a macro change event is not overwritten by the initial library load', async () => {
	const harness = createHookHarness();
	macroBundle.__setController(harness.controller);
	let resolveLoad;
	let emitChange;
	const client = {
		getMacroLibrary: () => new Promise((resolve) => { resolveLoad = resolve; }),
		saveMacroLibrary: async () => { throw new Error('unused in this test'); },
		resetMacros: async () => { throw new Error('unused in this test'); },
		onMacrosChanged: (listener) => {
			emitChange = listener;
			return () => { emitChange = undefined; };
		},
	};
	let latest;
	harness.render(() => {
		latest = macroBundle.useMacroSettings(client);
		return null;
	});
	assert.equal(latest.isLoading, true);

	// The change event arrives first, while the initial read is still in flight.
	emitChange({ macros: [], categories: [], revision: 5, supportsCategories: true });
	await harness.flush();
	assert.equal(latest.library.revision, 5);

	// The initial read then resolves with an older revision.
	resolveLoad({ macros: [], categories: [], revision: 1, supportsCategories: true });
	await harness.flush();
	assert.equal(
		latest.library.revision,
		5,
		'the older initial library load must not replace the newer change',
	);
});

test('a terminal-settings change event is not overwritten by the initial read', async () => {
	const listeners = new Set();
	let resolveRead;
	const rawClient = {
		get() { return new Promise((resolve) => { resolveRead = resolve; }); },
		update(value) { return Promise.resolve({ revision: 9, settings: value }); },
		reset() { return Promise.resolve({ revision: 10, settings: {} }); },
		onChanged(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
	const client = createServerTerminalSettingsClient(rawClient);

	// The hook starts the read, then subscribes before it resolves.
	const initial = client.get();
	let observed;
	const stop = client.onChanged((value) => { observed = value; });

	// The change event arrives first, while the initial read is still in flight.
	for (const listener of listeners) listener({ revision: 5, settings: { cursorStyle: 'block' } });
	assert.equal(observed.cursorStyle, 'block');

	// The initial read then resolves with an older revision.
	resolveRead({ revision: 1, settings: { cursorStyle: 'bar' } });
	const resolved = await initial;
	stop();
	assert.equal(
		resolved.cursorStyle,
		'block',
		'the older initial settings read must not replace the newer change',
	);
});
