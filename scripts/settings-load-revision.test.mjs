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
// revision seen, and a failed read must not replace a newer change with an
// error.
const require = createRequire(import.meta.url);
const directory = await mkdtemp(join(process.cwd(), '.settings-load-revision-test-'));
test.after(() => rm(directory, { recursive: true, force: true }));

/** A promise whose resolve and reject are handed out for the test to drive. */
function deferred() {
	let resolve;
	let reject;
	const promise = new Promise((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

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

const library = (revision) => ({ macros: [], categories: [], revision, supportsCategories: true });

/** A macro definitions client whose read the test resolves by hand. */
function macroClient() {
	const read = deferred();
	const changes = new Set();
	return {
		read,
		emit: (next) => { for (const listener of changes) listener(next); },
		client: {
			getMacroLibrary: () => read.promise,
			saveMacroLibrary: async () => { throw new Error('unused in this test'); },
			resetMacros: async () => { throw new Error('unused in this test'); },
			onMacrosChanged: (listener) => {
				changes.add(listener);
				return () => changes.delete(listener);
			},
		},
	};
}

/** Mount the macro hook and return a reader for its latest result. */
function mountMacroHook(clientRef) {
	const harness = createHookHarness();
	macroBundle.__setController(harness.controller);
	const state = { latest: undefined };
	harness.render(() => {
		state.latest = macroBundle.useMacroSettings(clientRef.current);
		return null;
	});
	return { harness, state };
}

// @covers macros: The selected server's macro library keeps the newest revision
test('a macro change event is not overwritten by the initial library load', async () => {
	const a = macroClient();
	const { harness, state } = mountMacroHook({ current: a.client });
	assert.equal(state.latest.isLoading, true);

	a.emit(library(5));
	await harness.flush();
	assert.equal(state.latest.library.revision, 5);

	a.read.resolve(library(1));
	await harness.flush();
	assert.equal(
		state.latest.library.revision,
		5,
		'the older initial library load must not replace the newer change',
	);
});

// @covers macros: The selected server's macro library keeps the newest revision
test('a different macro client starts a fresh revision series', async () => {
	const a = macroClient();
	const b = macroClient();
	const clientRef = { current: a.client };
	const { harness, state } = mountMacroHook(clientRef);

	a.emit(library(5));
	await harness.flush();
	assert.equal(state.latest.library.revision, 5);

	clientRef.current = b.client;
	harness.render(() => {
		state.latest = macroBundle.useMacroSettings(clientRef.current);
		return null;
	});
	b.read.resolve(library(1));
	await harness.flush();
	assert.equal(
		state.latest.library.revision,
		1,
		'a new client must not be held back by the previous server revision',
	);
});

// @covers macros: The selected server's macro library keeps the newest revision
test('a failed macro read does not replace a newer change with an error', async () => {
	const a = macroClient();
	const { harness, state } = mountMacroHook({ current: a.client });

	a.emit(library(5));
	await harness.flush();

	a.read.reject(new Error('read failed'));
	await harness.flush();
	assert.equal(state.latest.error, null, 'a failed read must not surface over current state');
	assert.equal(state.latest.library.revision, 5);
});

/** A terminal settings client whose raw operations the test drives. */
function terminalClient({ get, update, reset } = {}) {
	const listeners = new Set();
	const calls = { get: 0, update: 0, reset: 0 };
	const raw = {
		get() {
			calls.get += 1;
			return get ? get() : Promise.resolve({ revision: 1, settings: {} });
		},
		update(value) {
			calls.update += 1;
			return update ? update(value) : Promise.resolve({ revision: 9, settings: value });
		},
		reset() {
			calls.reset += 1;
			return reset ? reset() : Promise.resolve({ revision: 10, settings: {} });
		},
		onChanged(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
	return {
		calls,
		emit: (state) => { for (const listener of listeners) listener(state); },
		client: createServerTerminalSettingsClient(raw),
	};
}

// @covers settings-shortcuts-and-desktop-integration: A settings state older than the newest seen is ignored
test('a terminal-settings change event is not overwritten by the initial read', async () => {
	const read = deferred();
	const { client, emit } = terminalClient({ get: () => read.promise });

	// The hook starts the read, then subscribes before it resolves.
	const initial = client.get();
	let observed;
	const stop = client.onChanged((value) => { observed = value; });

	emit({ revision: 5, settings: { cursorStyle: 'block' } });
	assert.equal(observed.cursorStyle, 'block');

	read.resolve({ revision: 1, settings: { cursorStyle: 'bar' } });
	const resolved = await initial;
	stop();
	assert.equal(
		resolved.cursorStyle,
		'block',
		'the older initial settings read must not replace the newer change',
	);
});

test('a terminal-settings change with no revision is applied', async () => {
	const { client, emit } = terminalClient();
	let observed;
	const stop = client.onChanged((value) => { observed = value; });
	emit({ settings: { cursorStyle: 'block' } });
	stop();
	assert.equal(observed.cursorStyle, 'block', 'a state without a revision is applied unchanged');
});

test('a state without a revision does not lower the newest revision seen', async () => {
	const read = deferred();
	const { client, emit } = terminalClient({ get: () => read.promise });
	const initial = client.get();
	const stop = client.onChanged(() => {});
	emit({ revision: 5, settings: { cursorStyle: 'block' } });
	// The no-revision state is applied but must not clear the guard.
	emit({ settings: { cursorStyle: 'underline' } });
	read.resolve({ revision: 1, settings: { cursorStyle: 'bar' } });
	const resolved = await initial;
	stop();
	assert.equal(resolved.cursorStyle, 'underline');
});

test('an update older than a newer change is ignored', async () => {
	const { client, emit } = terminalClient({
		update: (value) => Promise.resolve({ revision: 4, settings: value }),
	});
	let observed;
	const stop = client.onChanged((value) => { observed = value; });
	emit({ revision: 5, settings: { scrollback: 5000 } });

	const updated = await client.update({ scrollback: 1000 });
	stop();
	assert.equal(observed.scrollback, 5000);
	assert.equal(updated.scrollback, 5000, 'the older update result must not roll state back');
});

// @covers settings-shortcuts-and-desktop-integration: A settings state older than the newest seen is ignored
test('a reset older than a newer change is ignored', async () => {
	const { client, emit } = terminalClient({
		reset: () => Promise.resolve({ revision: 4, settings: {} }),
	});
	let observed;
	const stop = client.onChanged((value) => { observed = value; });
	emit({ revision: 5, settings: { scrollback: 5000 } });

	const reset = await client.reset();
	stop();
	assert.equal(observed.scrollback, 5000);
	assert.equal(reset.scrollback, 5000, 'the older reset result must not roll state back');
});

// @covers settings-shortcuts-and-desktop-integration: A settings state older than the newest seen is ignored
test('a failed terminal-settings read does not replace a newer change with an error', async () => {
	const { client, emit } = terminalClient({
		get: () => Promise.reject(new Error('server offline')),
	});
	let observed;
	const stop = client.onChanged((value) => { observed = value; });
	emit({ revision: 5, settings: { cursorStyle: 'block' } });

	const resolved = await client.get();
	stop();
	assert.equal(observed.cursorStyle, 'block');
	assert.equal(resolved.cursorStyle, 'block', 'a failed read must not surface over current state');
});
