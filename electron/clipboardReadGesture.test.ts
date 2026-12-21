import assert from 'node:assert/strict';
import test from 'node:test';
import {
	CONTEXT_MENU_PENDING_MS,
	ClipboardReadGate,
	isPasteShortcutInput,
	PASTE_GRANT_MS,
} from './clipboardReadGesture.ts';

type Modifiers = Partial<Record<'control' | 'meta' | 'shift' | 'alt', boolean>>;
const key = (keyName: string, modifiers: Modifiers = {}, code?: string) => ({
	type: 'keyDown',
	key: keyName,
	...(code === undefined ? {} : { code }),
	...modifiers,
});
const linux = (input: ReturnType<typeof key>) =>
	isPasteShortcutInput(input, false);
const mac = (input: ReturnType<typeof key>) =>
	isPasteShortcutInput(input, true);

function gate(isMac = false) {
	let now = 1_000;
	return {
		gate: new ClipboardReadGate(isMac, () => now),
		advance: (ms: number) => {
			now += ms;
		},
	};
}

// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
test('paste chords outside macOS', () => {
	assert.equal(linux(key('v', { control: true })), true);
	assert.equal(linux(key('V', { control: true, shift: true })), true);
	assert.equal(linux(key('v', { meta: true })), true);
	assert.equal(linux(key('Insert', { shift: true }, 'Insert')), true);
	// A non-Latin layout still reports the physical V key.
	assert.equal(linux(key('м', { control: true }, 'KeyV')), true);
});

// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
test('paste chords on macOS are Cmd+V, with or without Shift, and Ctrl+Shift+V', () => {
	assert.equal(mac(key('v', { meta: true })), true);
	assert.equal(mac(key('V', { meta: true, shift: true })), true);
	assert.equal(mac(key('V', { control: true, shift: true })), true);
	assert.equal(mac(key('v', { control: true })), false);
	assert.equal(mac(key('Insert', { shift: true }, 'Insert')), false);
});

// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
test('other keys are not a paste', () => {
	for (const check of [linux, mac]) {
		assert.equal(check(key('v')), false);
		assert.equal(check(key('v', { shift: true })), false);
		assert.equal(check(key('v', { control: true, alt: true })), false);
		assert.equal(check(key('v', { meta: true, alt: true })), false);
		assert.equal(check(key('v', { control: true, meta: true })), false);
		assert.equal(check(key('c', { control: true })), false);
		assert.equal(
			check({ ...key('v', { control: true, meta: true }), type: 'keyUp' }),
			false,
		);
	}
	assert.equal(linux({ ...key('v', { control: true }), type: 'keyUp' }), false);
	assert.equal(linux(key('Insert', { control: true }, 'Insert')), false);
});

// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
test('no gesture, no read', () => {
	const { gate: g } = gate();
	assert.equal(g.consume(), false);
	g.observeKey(key('a'));
	g.observeKey(key('Enter'));
	g.observeMouse({ type: 'mouseUp', button: 'left' });
	assert.equal(g.consume(), false);
});

// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
test('a paste shortcut permits exactly one read', () => {
	const { gate: g } = gate();
	g.observeKey(key('v', { control: true, shift: true }));
	assert.equal(g.consume(), true);
	assert.equal(g.consume(), false);
});

// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
test('Ctrl+V on macOS grants nothing', () => {
	const { gate: g } = gate(true);
	g.observeKey(key('v', { control: true }));
	assert.equal(g.consume(), false);
	g.observeKey(key('v', { meta: true }));
	assert.equal(g.consume(), true);
});

// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
test('a grant lapses after its window', () => {
	const { gate: g, advance } = gate();
	g.observeKey(key('v', { control: true }));
	advance(PASTE_GRANT_MS);
	assert.equal(g.consume(), true);
	g.observeKey(key('v', { control: true }));
	advance(PASTE_GRANT_MS + 1);
	assert.equal(g.consume(), false);
});

// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
test('an explicit grant, as Edit › Paste gives, permits one read', () => {
	const { gate: g } = gate();
	g.grant();
	assert.equal(g.consume(), true);
	assert.equal(g.consume(), false);
});

// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
test('the click after a right click permits one read', () => {
	const { gate: g } = gate();
	g.observeMouse({ type: 'mouseDown', button: 'right' });
	g.observeMouse({ type: 'mouseUp', button: 'right' });
	assert.equal(g.consume(), false);
	g.observeMouse({ type: 'mouseDown', button: 'left' });
	g.observeMouse({ type: 'mouseUp', button: 'left' });
	assert.equal(g.consume(), true);
	// The menu is spent: the next ordinary click grants nothing.
	g.observeMouse({ type: 'mouseDown', button: 'left' });
	g.observeMouse({ type: 'mouseUp', button: 'left' });
	assert.equal(g.consume(), false);
});

test('a contextMenu event opens the menu too', () => {
	const { gate: g } = gate();
	g.observeMouse({ type: 'contextMenu' });
	g.observeMouse({ type: 'mouseDown', button: 'left' });
	g.observeMouse({ type: 'mouseUp', button: 'left' });
	assert.equal(g.consume(), true);
});

// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
test('Control-click opens the menu on macOS only', () => {
	const { gate: onMac } = gate(true);
	onMac.observeMouse({
		type: 'mouseDown',
		button: 'left',
		modifiers: ['control'],
	});
	onMac.observeMouse({
		type: 'mouseUp',
		button: 'left',
		modifiers: ['control'],
	});
	// Releasing the Control-click that opened the menu chooses nothing.
	assert.equal(onMac.consume(), false);
	onMac.observeMouse({ type: 'mouseDown', button: 'left' });
	onMac.observeMouse({ type: 'mouseUp', button: 'left' });
	assert.equal(onMac.consume(), true);

	const { gate: elsewhere } = gate(false);
	elsewhere.observeMouse({
		type: 'mouseDown',
		button: 'left',
		modifiers: ['control'],
	});
	elsewhere.observeMouse({
		type: 'mouseUp',
		button: 'left',
		modifiers: ['control'],
	});
	elsewhere.observeMouse({ type: 'mouseDown', button: 'left' });
	elsewhere.observeMouse({ type: 'mouseUp', button: 'left' });
	assert.equal(elsewhere.consume(), false);
});

test('a release without a press on the open menu chooses nothing', () => {
	const { gate: g } = gate();
	g.observeMouse({ type: 'mouseDown', button: 'right' });
	g.observeMouse({ type: 'mouseUp', button: 'left' });
	assert.equal(g.consume(), false);
});

test('the keyboard never chooses from a context menu', () => {
	const { gate: g } = gate();
	g.observeKey(key('ContextMenu', {}, 'ContextMenu'));
	g.observeKey(key('Enter'));
	g.observeKey(key('F10', { shift: true }, 'F10'));
	g.observeKey(key(' ', {}, 'Space'));
	assert.equal(g.consume(), false);
});

test('Escape or a stale menu grants nothing', () => {
	const { gate: g, advance } = gate();
	g.observeMouse({ type: 'mouseDown', button: 'right' });
	g.observeKey(key('Escape'));
	g.observeMouse({ type: 'mouseDown', button: 'left' });
	g.observeMouse({ type: 'mouseUp', button: 'left' });
	assert.equal(g.consume(), false);
	g.observeMouse({ type: 'mouseDown', button: 'right' });
	advance(CONTEXT_MENU_PENDING_MS + 1);
	g.observeMouse({ type: 'mouseDown', button: 'left' });
	g.observeMouse({ type: 'mouseUp', button: 'left' });
	assert.equal(g.consume(), false);
});

test('clear forgets a pending grant and an open menu', () => {
	const { gate: g } = gate();
	g.observeKey(key('v', { control: true }));
	g.observeMouse({ type: 'mouseDown', button: 'right' });
	g.clear();
	assert.equal(g.consume(), false);
	g.observeMouse({ type: 'mouseDown', button: 'left' });
	g.observeMouse({ type: 'mouseUp', button: 'left' });
	assert.equal(g.consume(), false);
});

// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
test('grants are per document', () => {
	const { gate: first } = gate();
	const { gate: second } = gate();
	first.observeKey(key('v', { control: true }));
	assert.equal(second.consume(), false);
	assert.equal(first.consume(), true);
});

// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
test('a click after a menu Desktop drew grants nothing, and keeps an earlier paste', () => {
	const { gate: g } = gate();
	g.observeMouse({ type: 'mouseDown', button: 'right' });
	g.forgetContextMenu();
	g.observeMouse({ type: 'mouseDown', button: 'left' });
	g.observeMouse({ type: 'mouseUp', button: 'left' });
	assert.equal(g.consume(), false);
	g.observeKey(key('v', { control: true }));
	g.forgetContextMenu();
	assert.equal(g.consume(), true);
});
