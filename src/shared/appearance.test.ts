import assert from 'node:assert/strict';
import test from 'node:test';
import {
	APPEARANCE_ATTRIBUTE,
	followAppearance,
	getResolvedAppearance,
	popoutAppearance,
	resetAppearanceForTests,
	resolveAppearance,
	subscribeAppearance,
	syncAppearance,
} from './appearance.ts';

/** A window whose system colour setting can be flipped. */
function fakeWindow(prefersLight: boolean) {
	const listeners = new Set<() => void>();
	const query = {
		matches: prefersLight,
		addEventListener: (_type: 'change', listener: () => void) => listeners.add(listener),
		removeEventListener: (_type: 'change', listener: () => void) => listeners.delete(listener),
	};
	const attributes = new Map<string, string>();
	return {
		environment: {
			matchMedia: () => query,
			root: { setAttribute: (name: string, value: string) => attributes.set(name, value) },
		},
		theme: () => attributes.get(APPEARANCE_ATTRIBUTE),
		setSystem(light: boolean) {
			query.matches = light;
			for (const listener of listeners) listener();
		},
	};
}

// @covers appearance: Appearance setting
test('Dark and Light are what they say, whatever the system', () => {
	assert.equal(resolveAppearance('dark', true), 'dark');
	assert.equal(resolveAppearance('light', false), 'light');
	assert.equal(resolveAppearance(undefined, true), 'dark');
});

// @covers appearance: Appearance setting
test('the chosen appearance is written to the document root at once', () => {
	const window = fakeWindow(false);
	resetAppearanceForTests(window.environment);
	syncAppearance('light');
	assert.equal(window.theme(), 'light');
	assert.equal(getResolvedAppearance(), 'light');
	syncAppearance('dark');
	assert.equal(window.theme(), 'dark');
});

// @covers appearance: System follows the operating system live
test('System follows the operating system and changes with it', () => {
	const window = fakeWindow(true);
	resetAppearanceForTests(window.environment);
	const seen: string[] = [];
	subscribeAppearance(() => seen.push(getResolvedAppearance()));
	syncAppearance('system');
	assert.equal(window.theme(), 'light');
	window.setSystem(false);
	assert.equal(window.theme(), 'dark');
	window.setSystem(true);
	assert.equal(window.theme(), 'light');
	assert.deepEqual(seen, ['light', 'dark', 'light']);
});

// @covers appearance: System follows the operating system live
test('a system change does not move a chosen appearance', () => {
	const window = fakeWindow(true);
	resetAppearanceForTests(window.environment);
	syncAppearance('dark');
	window.setSystem(false);
	window.setSystem(true);
	assert.equal(window.theme(), 'dark');
});

// @covers appearance: Every screen follows the appearance
test('a popped-out document follows the window it came from', () => {
	const window = fakeWindow(false);
	resetAppearanceForTests(window.environment);
	syncAppearance('dark');
	const popout = new Map<string, string>();
	const stop = followAppearance({ setAttribute: (name, value) => popout.set(name, value) });
	assert.equal(popout.get(APPEARANCE_ATTRIBUTE), 'dark');
	syncAppearance('light');
	assert.equal(popout.get(APPEARANCE_ATTRIBUTE), 'light');
	stop();
	syncAppearance('dark');
	assert.equal(popout.get(APPEARANCE_ATTRIBUTE), 'light');
});

// @covers appearance: Every screen follows the appearance
test('a popped-out window follows the appearance until it closes', () => {
	const window = fakeWindow(false);
	resetAppearanceForTests(window.environment);
	syncAppearance('dark');
	const attributes = new Map<string, string>();
	const popout = {
		id: 'popout-1',
		window: {
			document: {
				documentElement: { setAttribute: (name: string, value: string) => attributes.set(name, value) },
			},
		} as unknown as Window,
	};
	popoutAppearance.onDidOpen(popout);
	assert.equal(attributes.get(APPEARANCE_ATTRIBUTE), 'dark');
	syncAppearance('light');
	assert.equal(attributes.get(APPEARANCE_ATTRIBUTE), 'light');
	popoutAppearance.onWillClose(popout);
	syncAppearance('dark');
	assert.equal(attributes.get(APPEARANCE_ATTRIBUTE), 'light');
});
