import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTextFieldMenu } from '../electron/textFieldMenu.ts';

const ALL = {
	canUndo: true,
	canRedo: true,
	canCut: true,
	canCopy: true,
	canPaste: true,
	canSelectAll: true,
};
const EDIT = ['Undo', 'Redo', '-', 'Cut', 'Copy', 'Paste', 'Select all'];

function build(params = {}) {
	const calls = [];
	let destroyed = false;
	const record = (name) => (...args) => calls.push([name, ...args]);
	const menu = buildTextFieldMenu(
		{
			isEditable: true,
			formControlType: 'text-area',
			misspelledWord: '',
			dictionarySuggestions: [],
			editFlags: ALL,
			...params,
		},
		{
			isDestroyed: () => destroyed,
			replaceMisspelling: record('replace'),
			undo: record('undo'),
			redo: record('redo'),
			cut: record('cut'),
			copy: record('copy'),
			paste: record('paste'),
			selectAll: record('selectAll'),
			session: { addWordToSpellCheckerDictionary: record('learn') },
		},
	);
	return {
		menu,
		calls,
		choose: (label) => menu.find((item) => item.label === label).click(),
		destroy: () => {
			destroyed = true;
		},
	};
}

const labels = (menu) =>
	menu.map((item) => (item.type === 'separator' ? '-' : item.label));
const disabled = (menu) =>
	menu.filter((item) => item.enabled === false).map((item) => item.label);

// @covers settings-shortcuts-and-desktop-integration: Desktop spelling corrections
test('a misspelled word starts the menu with its suggestions, and choosing one replaces it', () => {
	const { menu, calls, choose } = build({
		misspelledWord: 'nessisary',
		dictionarySuggestions: ['necessary', 'accessory'],
	});
	assert.deepEqual(labels(menu), [
		'necessary',
		'accessory',
		'-',
		'Add to dictionary',
		'-',
		...EDIT,
	]);
	choose('accessory');
	choose('Add to dictionary');
	assert.deepEqual(calls, [
		['replace', 'accessory'],
		['learn', 'nessisary'],
	]);
});

// @covers settings-shortcuts-and-desktop-integration: Desktop spelling corrections
test('a misspelled word with no suggestion says so and can still be added', () => {
	const { menu } = build({ misspelledWord: 'xqzzt' });
	assert.deepEqual(labels(menu).slice(0, 4), [
		'No suggestions',
		'-',
		'Add to dictionary',
		'-',
	]);
	assert.deepEqual(disabled(menu), ['No suggestions']);
});

test('an ampersand in a suggestion is shown, and replaces as it is spelled', () => {
	const { calls, choose } = build({
		misspelledWord: 'ATT',
		dictionarySuggestions: ['AT&T'],
	});
	choose('AT&&T');
	assert.deepEqual(calls, [['replace', 'AT&T']]);
});

// @covers settings-shortcuts-and-desktop-integration: Desktop text field menu
test('a field with no misspelled word has the edit actions only', () => {
	const { menu, calls, choose } = build();
	assert.deepEqual(labels(menu), EDIT);
	for (const label of EDIT.filter((entry) => entry !== '-')) choose(label);
	assert.deepEqual(calls, [
		['undo'],
		['redo'],
		['cut'],
		['copy'],
		['paste'],
		['selectAll'],
	]);
});

// @covers settings-shortcuts-and-desktop-integration: Desktop text field menu
test('an action that cannot act is disabled', () => {
	const flags = {
		Undo: 'canUndo',
		Redo: 'canRedo',
		Cut: 'canCut',
		Copy: 'canCopy',
		Paste: 'canPaste',
		'Select all': 'canSelectAll',
	};
	for (const [label, flag] of Object.entries(flags))
		assert.deepEqual(
			disabled(build({ editFlags: { ...ALL, [flag]: false } }).menu),
			[label],
		);
});

// @covers settings-shortcuts-and-desktop-integration: Desktop text field menu
test('a password can be neither cut nor copied, whatever Chromium reports', () => {
	assert.deepEqual(disabled(build({ formControlType: 'input-password' }).menu), [
		'Cut',
		'Copy',
	]);
});

// @covers settings-shortcuts-and-desktop-integration: Desktop text field menu
test('a rich text editor, which keeps its own history, always offers Undo and Redo', () => {
	const { menu } = build({
		formControlType: 'none',
		editFlags: { ...ALL, canUndo: false, canRedo: false, canCut: false },
	});
	assert.deepEqual(disabled(menu), ['Cut']);
});

// @covers settings-shortcuts-and-desktop-integration: Desktop text field menu
test('text that is not editable has no menu, even with a misspelled word', () => {
	assert.equal(build({ isEditable: false, misspelledWord: 'nessisary' }).menu, null);
});

test('a choice made after the page is gone does nothing', () => {
	const { calls, choose, destroy } = build({ misspelledWord: 'nessisary' });
	destroy();
	choose('Add to dictionary');
	choose('Paste');
	assert.deepEqual(calls, []);
});
