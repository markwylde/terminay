import { formatAccelerator } from '../keyboardShortcuts.ts';

/** The chord that copies a terminal's selection: Ctrl+Shift+C, or ⌘C. */
export function isTerminalCopyShortcut(
	event: Pick<
		KeyboardEvent,
		'altKey' | 'ctrlKey' | 'key' | 'metaKey' | 'shiftKey'
	>,
): boolean {
	if (event.key.toLowerCase() !== 'c' || event.altKey) return false;
	return event.ctrlKey
		? event.shiftKey && !event.metaKey
		: event.metaKey && !event.shiftKey;
}

/** The copy and paste chords a terminal's menu shows on this platform. */
export function terminalClipboardShortcutLabels(isMac: boolean): {
	copy: string;
	paste: string;
} {
	const modifiers = isMac ? 'CmdOrCtrl' : 'Ctrl+Shift';
	return {
		copy: formatAccelerator(`${modifiers}+C`, isMac),
		paste: formatAccelerator(`${modifiers}+V`, isMac),
	};
}
