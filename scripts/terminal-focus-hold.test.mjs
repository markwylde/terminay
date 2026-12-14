import assert from 'node:assert/strict';
import test from 'node:test';
import {
	holdTerminalFocus,
	isTerminalFocusHeld,
	keysAreFree,
} from '../src/workspace/terminalFocusHold.ts';

// @covers project-folders: The terminal in front follows its deleted folder
test('a held terminal does not take focus until the hold passes', () => {
	assert.equal(isTerminalFocusHeld('s-a', 0), false);
	holdTerminalFocus('s-a', 1_000, 500);
	assert.equal(isTerminalFocusHeld('s-a', 1_200), true);
	assert.equal(isTerminalFocusHeld('s-b', 1_200), false);
	assert.equal(isTerminalFocusHeld('s-a', 1_500), false);
	assert.equal(isTerminalFocusHeld('s-a', 1_200), false);
});

// @covers project-folders: The terminal in front follows its deleted folder
test('the keys are free unless something the user types into has them', () => {
	const element = (tagName, { classes = [], editable = false } = {}) => ({
		tagName,
		classList: { contains: (name) => classes.includes(name) },
		isContentEditable: editable,
	});
	assert.equal(keysAreFree(null), true);
	assert.equal(keysAreFree(element('BUTTON')), true);
	assert.equal(keysAreFree(element('DIV')), true);
	assert.equal(
		keysAreFree(element('TEXTAREA', { classes: ['xterm-helper-textarea'] })),
		true,
	);
	assert.equal(keysAreFree(element('INPUT')), false);
	assert.equal(keysAreFree(element('TEXTAREA')), false);
	assert.equal(keysAreFree(element('SELECT')), false);
	assert.equal(keysAreFree(element('DIV', { editable: true })), false);
});
