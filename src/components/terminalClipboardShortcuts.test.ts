import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	isTerminalCopyShortcut,
	terminalClipboardShortcutLabels,
} from './terminalClipboardShortcuts.ts';
import { shouldHandleTerminalPasteShortcut } from './terminalPasteInteraction.ts';

/** The key press a label names. */
function pressed(label: string) {
	return {
		altKey: false,
		ctrlKey: label.includes('Ctrl'),
		key: label.slice(-1),
		metaKey: label.includes('⌘'),
		shiftKey: label.includes('Shift'),
	};
}

// @covers terminal-workspace: Terminal context menu
test('the terminal menu names the shortcuts of the platform', () => {
	assert.deepEqual(terminalClipboardShortcutLabels(false), {
		copy: 'Ctrl+Shift+C',
		paste: 'Ctrl+Shift+V',
	});
	assert.deepEqual(terminalClipboardShortcutLabels(true), {
		copy: '⌘C',
		paste: '⌘V',
	});
});

// @covers terminal-workspace: Terminal context menu
test('pressing what the menu names copies and pastes in a terminal', () => {
	for (const isMac of [false, true]) {
		const { copy, paste } = terminalClipboardShortcutLabels(isMac);
		assert.equal(isTerminalCopyShortcut(pressed(copy)), true, copy);
		// Desktop: a macOS browser pastes ⌘V through its own paste event.
		assert.equal(
			shouldHandleTerminalPasteShortcut(pressed(paste), isMac, true),
			true,
			paste,
		);
	}
});

test('an interrupt and other chords are not a copy', () => {
	const none = { altKey: false, ctrlKey: false, key: 'c', metaKey: false, shiftKey: false };
	for (const extra of [
		{},
		{ ctrlKey: true },
		{ metaKey: true, shiftKey: true },
		{ ctrlKey: true, metaKey: true },
		{ ctrlKey: true, shiftKey: true, metaKey: true },
		{ ctrlKey: true, shiftKey: true, altKey: true },
		{ ctrlKey: true, shiftKey: true, key: 'v' },
	])
		assert.equal(isTerminalCopyShortcut({ ...none, ...extra }), false, JSON.stringify(extra));
});
