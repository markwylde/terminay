import assert from 'node:assert/strict';
import test from 'node:test';
import { directiveFromMarkdown } from 'mdast-util-directive';
import { directive } from 'micromark-extension-directive';
import {
	createDocumentationEditorChanges,
	type GestureTarget,
	isEditingKey,
	isEditingPointerTarget,
	isInEditingRegion,
	sameMarkdownDocument,
} from './documentationEditorChanges.ts';

const sameDocument = (left: string, right: string) =>
	sameMarkdownDocument(left, right, {
		extensions: [directive()],
		mdastExtensions: [directiveFromMarkdown()],
	});

const opened = '# Hello\n\n:::info\n:::';
// What MDXEditor reports for `opened` when the views change and the empty
// admonition's nested editor writes its blank paragraph back.
const respelled = '# Hello\n\n:::info\n\n:::';

/** A change of views, as the view toggle's click makes one. */
function changeViews(
	changes: ReturnType<typeof createDocumentationEditorChanges>,
	reports: readonly string[],
): (string | undefined)[] {
	changes.viewChangeStarted();
	try {
		return reports.map((report) => changes.reported(report));
	} finally {
		changes.viewChangeEnded();
	}
}

// @covers documentation-sidebar-and-editor: Changing views is not an edit and never swallows one
test('an edit made straight after a change of views is saved', () => {
	const changes = createDocumentationEditorChanges(opened, sameDocument);
	changes.edited();
	assert.deepEqual(changeViews(changes, [respelled]), [undefined]);
	// Nothing else happens between the switch and the keystroke: no time
	// passes, and the edit is still an edit.
	assert.equal(
		changes.reported('# Hello typed\n\n:::info\n\n:::'),
		'# Hello typed\n\n:::info\n\n:::',
	);
});

// @covers documentation-sidebar-and-editor: Changing views is not an edit and never swallows one
test('a change of views that only respells the document is not an edit', () => {
	const changes = createDocumentationEditorChanges(opened, sameDocument);
	// Even after the user has edited, a respelling by a change of views is not.
	changes.edited();
	assert.deepEqual(changeViews(changes, [respelled]), [undefined]);
	// The editor keeps the respelling, so the source view reporting the same
	// text later is quiet too.
	assert.equal(changes.current(), respelled);
	assert.equal(changes.reported(respelled), undefined);
});

test('words a change of views writes back from a nested editor are an edit', () => {
	// An admonition's body reaches the document only when its editor loses
	// focus or the views change, so the change of views can carry typing.
	const changes = createDocumentationEditorChanges(opened, sameDocument);
	changes.edited();
	assert.deepEqual(changeViews(changes, ['# Hello\n\n:::info\nnoted\n:::']), [
		'# Hello\n\n:::info\nnoted\n:::',
	]);
});

test('after an editing gesture, a respelling outside a change of views is an edit', () => {
	const changes = createDocumentationEditorChanges(opened, sameDocument);
	changes.edited();
	assert.equal(changes.reported(respelled), respelled);
});

test('the normalization reported on opening is not an edit', () => {
	const changes = createDocumentationEditorChanges(
		'A wrapped\nparagraph.',
		sameDocument,
	);
	assert.equal(changes.reported('A wrapped paragraph.'), undefined);
	assert.equal(changes.current(), 'A wrapped paragraph.');
});

test('a document loaded into the editor is not reported back as an edit', () => {
	const changes = createDocumentationEditorChanges(opened, sameDocument);
	changes.loaded('# From disk');
	assert.equal(changes.reported('# From disk'), undefined);
});

test('a change of views whose documents cannot be compared is saved', () => {
	const changes = createDocumentationEditorChanges(opened, () => {
		throw new Error('unreadable');
	});
	changes.edited();
	assert.deepEqual(changeViews(changes, [respelled]), [respelled]);
});

test('documents are compared by structure, not by spelling', () => {
	assert.equal(sameDocument(opened, respelled), true);
	assert.equal(sameDocument('* a\n* b', '- a\n- b'), true);
	assert.equal(sameDocument('# Hello', '# Hello there'), false);
	assert.equal(sameDocument(':::info\n:::', ':::note\n:::'), false);
});

// What MDXEditor reported when the repository's own AGENTS.md was opened
// (issue #1188): first the parse it normalized, flagged initial; then, a
// moment later and flagged as an ordinary change, the same document with the
// URL in an inline code span turned into a link by its auto-link transform.
const onDisk =
	'**`github` is a mirror.**\n`https://github.com/example/project.git`\ncarries a ruleset.';
const parsed =
	'**`github` is a mirror.** `https://github.com/example/project.git` carries a ruleset.';
const autoLinked =
	'**`github` is a mirror.** [`https://github.com/example/project.git`](https://github.com/example/project.git) carries a ruleset.';

// @covers documentation-sidebar-and-editor: Reading a document never rewrites it
test('a respelling the editor reports on its own after opening is not an edit', () => {
	const changes = createDocumentationEditorChanges(onDisk, sameDocument);
	assert.equal(changes.reported(parsed), undefined);
	assert.equal(changes.reported(autoLinked), undefined);
	// The editor still holds its respelling, so it is not imported over again.
	assert.equal(changes.current(), autoLinked);
});

// @covers documentation-sidebar-and-editor: Saving writes the document as the rich text surface holds it
test('the first edit saves the whole document as the editor holds it', () => {
	const changes = createDocumentationEditorChanges(onDisk, sameDocument);
	assert.equal(changes.reported(parsed), undefined);
	assert.equal(changes.reported(autoLinked), undefined);
	changes.edited();
	const typed = `${autoLinked} Edited`;
	assert.equal(changes.reported(typed), typed);
});

// @covers documentation-sidebar-and-editor: Reading a document never rewrites it
test('the first report after an editing gesture is an edit, even before any other', () => {
	// MDXEditor flags its first update after loading as initial, and on a
	// document no plugin respelled that update is the user's keystroke.
	const changes = createDocumentationEditorChanges('# Plain', sameDocument);
	changes.edited();
	assert.equal(changes.reported('# Plainer'), '# Plainer');
});

// @covers documentation-sidebar-and-editor: Reading a document never rewrites it
test('a document reloaded from disk is unedited until the next gesture', () => {
	const changes = createDocumentationEditorChanges(onDisk, sameDocument);
	changes.edited();
	assert.equal(changes.reported(`${parsed} typed`), `${parsed} typed`);
	changes.loaded(onDisk);
	assert.equal(changes.reported(parsed), undefined);
	assert.equal(changes.reported(autoLinked), undefined);
	changes.edited();
	assert.equal(changes.reported(`${autoLinked}!`), `${autoLinked}!`);
});

/**
 * A stand-in for a DOM element: `selectors` is what `closest` finds among the
 * element and its ancestors, `own` what `matches` finds on the element itself.
 */
function element(
	own: readonly string[],
	ancestors: readonly string[] = [],
	isContentEditable = false,
): GestureTarget {
	const all = [...own, ...ancestors];
	const hits = (selectorList: string, among: readonly string[]) =>
		selectorList
			.split(/,(?![^(]*\))/u)
			.map((selector) => selector.trim())
			.some((selector) => among.includes(selector));
	return {
		isContentEditable,
		matches: (selector) => hits(selector, own),
		closest: (selector) => (hits(selector, all) ? {} : null),
	};
}

const text = element([], [], true);
const input = element(['textarea']);
const toolbarButton = element(['button']);
const option = element(['[role="option"]']);
const resizeHandle = element(['[class*="imageResizer"]']);
const taskItem = element(['li[role="checkbox"]'], [], true);
const taskText = element([], ['li[role="checkbox"]'], true);
const viewToggle = element(['button', '[aria-label="Source mode"]']);
const searchField = element(['textarea'], ['.cm-search']);
const statusButton = element(['button'], ['.documentation-editor__status']);
const previewButton = element(['button'], ['.documentation-editor__preview']);
const field = element(['input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="range"]):not([type="color"]):not([type="file"])']);
const replaceField = element(['textarea', '[name="replace"]'], ['.cm-search']);
const replaceButton = element(['button', 'button[name="replace"]'], ['.cm-search']);
const replaceAll = element(['button', 'button[name="replaceAll"]'], ['.cm-search']);
const findNext = element(['button', 'button[name="next"]'], ['.cm-search']);
const key = (key: string, mod = false) => ({ key, ctrlKey: mod, metaKey: false });

// @covers documentation-sidebar-and-editor: Reading a document never rewrites it
test('keys that edit where they are pressed are editing gestures', () => {
	for (const each of ['a', ' ', 'Enter', 'Backspace', 'Delete', 'Tab'])
		assert.equal(isEditingKey(key(each), text), true, each);
	assert.equal(isEditingKey(key('x'), input), true);
	for (const each of ['b', 'i', 'u', 'z', 'Z', 'y', 'x', 'v', 'k'])
		assert.equal(isEditingKey(key(each, true), text), true, `Mod+${each}`);
	assert.equal(isEditingKey({ key: 'v', ctrlKey: false, metaKey: true }, text), true);
	// Deleting a word or a line, and the code editor's line commands.
	assert.equal(isEditingKey(key('Backspace', true), text), true);
	assert.equal(isEditingKey({ key: 'Backspace', ctrlKey: false, metaKey: true }, text), true);
	assert.equal(isEditingKey(key('Delete', true), text), true);
	assert.equal(isEditingKey(key('h', true), text), true);
	for (const each of ['[', ']', '/', 'Enter', 'd', 'K'])
		assert.equal(isEditingKey(key(each, true), text), true, `Mod+${each}`);
	for (const each of ['ArrowUp', 'ArrowDown'])
		assert.equal(
			isEditingKey({ key: each, ctrlKey: false, metaKey: false, altKey: true }, text),
			true,
			`Alt+${each}`,
		);
	// A shortcut on a non-Latin layout is matched by its physical key.
	assert.equal(
		isEditingKey({ key: 'и', code: 'KeyB', ctrlKey: true, metaKey: false }, text),
		true,
	);
	// Replacing from the code editor's search panel.
	assert.equal(isEditingKey(key('Enter'), replaceField), true);
	assert.equal(isEditingKey(key(' '), replaceButton), true);
	assert.equal(isEditingKey(key('Enter'), replaceButton), true);
	// Typing in a dialog's text field.
	assert.equal(isEditingKey(key('x'), field), true);
	// Mod+Alt+digit sets a heading, also where Option+digit is not ASCII.
	assert.equal(
		isEditingKey({ key: '2', ctrlKey: true, metaKey: false, altKey: true }, text),
		true,
	);
	assert.equal(
		isEditingKey({ key: '™', code: 'Digit2', ctrlKey: false, metaKey: true, altKey: true }, text),
		true,
	);
	// Space or Enter activates the control it is pressed on.
	assert.equal(isEditingKey(key(' '), toolbarButton), true);
	assert.equal(isEditingKey(key('Enter'), option), true);
});

// @covers documentation-sidebar-and-editor: Reading a document never rewrites it
test('keys that move, copy, search, save, close, zoom, or leave are not editing gestures', () => {
	for (const each of ['ArrowLeft', 'ArrowDown', 'Home', 'End', 'PageDown', 'Escape', 'Shift', 'Control', 'F5'])
		assert.equal(isEditingKey(key(each), text), false, each);
	for (const each of ['c', 'a', 'f', 's', 'w', 'p', '=', '-', '0', '1'])
		assert.equal(isEditingKey(key(each, true), text), false, `Mod+${each}`);
	// Tabbing between toolbar controls, and keys pressed on them.
	assert.equal(isEditingKey(key('Tab'), toolbarButton), false);
	assert.equal(isEditingKey(key('a'), toolbarButton), false);
	assert.equal(isEditingKey(key('b', true), toolbarButton), false);
	// The view toggles, CodeMirror's search, the status bar, and the preview.
	assert.equal(isEditingKey(key(' '), viewToggle), false);
	assert.equal(isEditingKey(key('a'), searchField), false);
	assert.equal(isEditingKey(key('Enter'), statusButton), false);
	assert.equal(isEditingKey(key('Enter'), previewButton), false);
	assert.equal(isEditingKey(key('a'), null), false);
	// Selecting, and moving by word or line.
	assert.equal(isEditingKey({ key: 'ArrowRight', ctrlKey: false, metaKey: false, altKey: true }, text), false);
	assert.equal(isEditingKey({ key: 'ArrowLeft', ctrlKey: false, metaKey: true }, text), false);
	assert.equal(isEditingKey(key('ArrowDown', true), text), false);
	// Copying on a non-Latin layout.
	assert.equal(
		isEditingKey({ key: 'с', code: 'KeyC', ctrlKey: true, metaKey: false }, text),
		false,
	);
	// Typing a replacement is not replacing, nor is finding the next match.
	assert.equal(isEditingKey(key('a'), replaceField), false);
	assert.equal(isEditingKey(key('Enter'), findNext), false);
	// System and media keys.
	for (const each of ['PrintScreen', 'Pause', 'Insert', 'AudioVolumeUp', 'MediaPlayPause', 'BrowserBack', 'Copy'])
		assert.equal(isEditingKey(key(each), text), false, each);
});

// @covers documentation-sidebar-and-editor: Reading a document never rewrites it
test('pressing an editing control or a task marker is an editing gesture', () => {
	assert.equal(isEditingPointerTarget(toolbarButton), true);
	assert.equal(isEditingPointerTarget(option), true);
	assert.equal(isEditingPointerTarget(resizeHandle), true);
	assert.equal(isEditingPointerTarget(taskItem), true);
	assert.equal(isEditingPointerTarget(replaceAll), true);
});

// @covers documentation-sidebar-and-editor: Reading a document never rewrites it
test('pressing text, a task item\'s text, or a non-editing region is not an editing gesture', () => {
	assert.equal(isEditingPointerTarget(text), false);
	assert.equal(isEditingPointerTarget(taskText), false);
	assert.equal(isEditingPointerTarget(viewToggle), false);
	assert.equal(isEditingPointerTarget(statusButton), false);
	assert.equal(isEditingPointerTarget(previewButton), false);
	assert.equal(isEditingPointerTarget(findNext), false);
	assert.equal(isEditingPointerTarget(null), false);
});

test('input events count everywhere but the regions that never edit', () => {
	assert.equal(isInEditingRegion(text), true);
	assert.equal(isInEditingRegion(input), true);
	assert.equal(isInEditingRegion(searchField), false);
	assert.equal(isInEditingRegion(replaceField), false);
	assert.equal(isInEditingRegion(previewButton), false);
	assert.equal(isInEditingRegion(null), false);
});
