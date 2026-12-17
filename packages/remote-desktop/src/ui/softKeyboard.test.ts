import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	characterKeysym,
	editKeys,
	type FieldText,
	FRESH_FIELD,
	fieldIsSpent,
	watchKeyboardGone,
} from './softKeyboard.ts';

const BACKSPACE = 0xff08;
const RETURN = 0xff0d;
const keysyms = (text: string) =>
	Array.from(text, (character) => characterKeysym(character));

/** What a program on the desktop holds after these keys. */
function typed(keys: readonly number[], start = ''): string {
	const text = Array.from(start);
	for (const key of keys) {
		if (key === BACKSPACE) text.pop();
		else if (key === RETURN) text.push('\n');
		else
			text.push(String.fromCodePoint(key >= 0x01000000 ? key - 0x01000000 : key));
	}
	return text.join('');
}

/** Edits of the field, each given as the user's own text after it. */
function edits(...texts: string[]): { keys: number[]; field: FieldText } {
	let field = FRESH_FIELD;
	const keys: number[] = [];
	for (const text of texts) {
		const edit = editKeys(field, FRESH_FIELD.text + text);
		keys.push(...edit.keys);
		field = edit.field;
	}
	return { keys, field };
}

// @covers server-desktop: Typing on the desktop from a touch device
test('characters become X11 keysyms, and control characters become none', () => {
	assert.equal(characterKeysym('a'), 0x61);
	assert.equal(characterKeysym('é'), 0xe9);
	assert.equal(characterKeysym('€'), 0x010020ac);
	assert.equal(characterKeysym('😀'), 0x0101f600);
	assert.equal(characterKeysym('\n'), RETURN);
	assert.equal(characterKeysym('\t'), 0xff09);
	for (const control of ['\u0000', '\u001b', '\u007f', '\u0085'])
		assert.equal(characterKeysym(control), undefined);
	assert.equal(characterKeysym(''), undefined);
});

// @covers server-desktop: Typing on the desktop from a touch device
test('typed text arrives in order, one character at a time or all at once', () => {
	assert.deepEqual(edits('H', 'Hé', 'Hé €😀').keys, keysyms('Hé €😀'));
	assert.deepEqual(edits('a\nb\nc').keys, [0x61, RETURN, 0x62, RETURN, 0x63]);
});

// @covers server-desktop: Typing on the desktop from a touch device
test('a correction is the Backspaces and characters that make it', () => {
	const { keys } = edits('t', 'te', 'teh', 'the');
	assert.deepEqual(keys.slice(3), [BACKSPACE, BACKSPACE, 0x68, 0x65]);
	assert.equal(typed(keys), 'the');
	// iOS turns two spaces after a word into a full stop and a space.
	assert.equal(typed(edits('hi', 'hi ', 'hi. ').keys), 'hi. ');
	// An emoji is one character, changed or removed.
	assert.equal(typed(edits('😀', '😁').keys), '😁');
	for (const emoji of ['😀', '❤️', '👍🏽', '🇬🇧', '👨‍👩‍👧‍👦', '1️⃣']) {
		const { keys } = edits(emoji, '');
		assert.deepEqual(
			keys.filter((key) => key === BACKSPACE),
			[BACKSPACE],
			emoji,
		);
		assert.deepEqual(keys.slice(0, -1), keysyms(emoji));
	}
	assert.deepEqual(edits('👍🏽', '👍🏿').keys.slice(2), [BACKSPACE, ...keysyms('👍🏿')]);
	// A change in the middle keeps what follows it.
	assert.equal(typed(edits('one two', 'one, two').keys), 'one, two');
});

// @covers server-desktop: Typing on the desktop from a touch device
test('composition ends with the composed text', () => {
	assert.equal(typed(edits('n', 'ni', '你', '你好').keys), '你好');
});

// @covers server-desktop: Typing on the desktop from a touch device
test('Enter follows the correction it commits', () => {
	const { keys, field } = edits('teh', 'the\n');
	assert.equal(typed(keys), 'the\n');
	assert.equal(fieldIsSpent(field), true);
});

// @covers server-desktop: Typing on the desktop from a touch device
test('Backspace before any typing is sent each time, until the run needs a refill', () => {
	let field = FRESH_FIELD;
	for (let press = 1; press <= 3; press++) {
		const edit = editKeys(field, field.text.slice(0, -1));
		assert.deepEqual(edit.keys, [BACKSPACE]);
		field = edit.field;
	}
	assert.equal(fieldIsSpent(field), false);
	assert.equal(fieldIsSpent(editKeys(field, '  ').field), true);
});

// @covers server-desktop: Typing on the desktop from a touch device
test('a deletion that reaches the run counts the run once', () => {
	const { field } = edits('hello');
	assert.equal(editKeys(field, '').keys.length, 6);
	assert.equal(editKeys(FRESH_FIELD, '').keys.length, 1);
	// Only the user's own space, not the run, is removed here.
	assert.deepEqual(edits(' ', '').keys, [0x20, BACKSPACE]);
});

// @covers server-desktop: Typing on the desktop from a touch device
test('a device that trims the run while inserting sends no Backspace', () => {
	const edit = editKeys(FRESH_FIELD, `${FRESH_FIELD.text.slice(0, -1)}a`);
	assert.deepEqual(edit.keys, [0x61]);
});

// @covers server-desktop: Typing on the desktop from a touch device
test('a field that has grown long starts again', () => {
	assert.equal(fieldIsSpent(edits('short').field), false);
	assert.equal(fieldIsSpent(edits('x'.repeat(2_000)).field), true);
});

// @covers server-desktop: A Keyboard button on touch devices
test('a keyboard that goes away without a blur is noticed', () => {
	const size = (width: number, height: number, scale = 1) => ({ width, height, scale });
	const later = 5_000;
	const opens = watchKeyboardGone(size(390, 740), 0);
	assert.equal(opens(size(390, 420), 300), false);
	assert.equal(opens(size(390, 470), later), false, 'a suggestion bar is not a keyboard');
	assert.equal(opens(size(390, 740), later), true);

	// Another field already had the keyboard open.
	assert.equal(watchKeyboardGone(size(390, 420), 0)(size(390, 740), later), true);

	// An earlier keyboard is still closing when this one is raised.
	const overlapping = watchKeyboardGone(size(390, 420), 0);
	assert.equal(overlapping(size(390, 740), 200), false);
	assert.equal(overlapping(size(390, 420), 500), false);
	assert.equal(overlapping(size(390, 740), later), true);

	// No keyboard was ever seen, as with a hardware one.
	const never = watchKeyboardGone(size(390, 740), 0);
	assert.equal(never(size(390, 690), later), false);
	assert.equal(never(size(390, 740), later), false);

	// Turning the device measures again, and still notices afterwards.
	const turned = watchKeyboardGone(size(740, 180), 0);
	assert.equal(turned(size(390, 420), later), false);
	assert.equal(turned(size(390, 740), later), true);

	// Pinching in and out changes the viewport, not the keyboard.
	const pinched = watchKeyboardGone(size(390, 420), 0);
	assert.equal(pinched(size(195, 210, 2), later), false);
	assert.equal(pinched(size(390, 420), later), false);
});
