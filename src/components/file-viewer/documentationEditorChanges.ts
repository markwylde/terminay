import { fromMarkdown, type Options } from 'mdast-util-from-markdown';

/**
 * Tells the Documentation editor's own reports of the document apart from the
 * user's edits, by what caused them rather than by when they arrive.
 *
 * MDXEditor reports the document whenever it re-exports it, and it re-exports
 * it on its own. Opening a document reports the form the editor normalized it
 * into, and the editor keeps respelling it after that: its auto-link transform
 * links a URL it finds in the text, inline code included, a moment after the
 * document is parsed; a code block's editor writes its code back as it mounts.
 * Only the first of those reports is flagged as initial. None of them is an
 * edit, so nothing the editor reports is one until the user has made an
 * editing gesture in it (see `isEditingKey` and `isEditingPointerTarget`).
 * After that, every report that changes the document is theirs: the editor
 * holds one document, and the first save writes it whole, respelling and all.
 *
 * Changing views — rich text, source, diff — makes every nested editor (an
 * admonition's body, a JSX child) write itself back into the document first,
 * and the document is re-exported in a slightly different spelling, such as an
 * empty admonition gaining a blank line. MDXEditor makes that report while the
 * view change is being published, synchronously, so a change of views is a
 * scope with a beginning and an end, not a moment of time: nothing the user
 * does can land inside it, and everything they do after it is theirs.
 *
 * A nested editor only writes its text back when it loses focus or when the
 * views change, so a report made by a change of views can carry words the user
 * typed into an admonition just before switching. That report is an edit, and
 * it is told apart from a respelling by comparing the documents it describes,
 * not the characters that spell them.
 */
export type DocumentationEditorChanges = Readonly<{
	/** The document as the editor last held it. */
	current: () => string;
	/**
	 * Records a document the editor was given rather than one it reported. A
	 * document loaded from disk is unedited until the next editing gesture.
	 */
	loaded: (markdown: string) => void;
	/** The user has made an editing gesture in the editor. */
	edited: () => void;
	/** A change of views has begun; reports from here on are its own. */
	viewChangeStarted: () => void;
	/** The change of views is over; reports from here on are the user's. */
	viewChangeEnded: () => void;
	/**
	 * Takes in a report of the document and answers the edit to save, or
	 * undefined when the report is not one.
	 */
	reported: (next: string) => string | undefined;
}>;

export function createDocumentationEditorChanges(
	initial: string,
	sameDocument: (left: string, right: string) => boolean,
): DocumentationEditorChanges {
	let current = initial;
	let edited = false;
	let changingViews = false;
	return Object.freeze({
		current: () => current,
		loaded(markdown: string) {
			current = markdown;
			edited = false;
		},
		edited() {
			edited = true;
		},
		viewChangeStarted() {
			changingViews = true;
		},
		viewChangeEnded() {
			changingViews = false;
		},
		reported(next: string) {
			if (next === current) return undefined;
			const previous = current;
			// Keep what the editor holds either way, so the document is not
			// re-imported over it and a later report of the same text is quiet.
			current = next;
			// MDXEditor's own "initial" flag is not consulted: it stays set until
			// the editor's first update after loading, which may be the user's
			// first keystroke.
			if (!edited) return undefined;
			if (changingViews && isSameDocument(sameDocument, previous, next))
				return undefined;
			return next;
		},
	});
}

/**
 * The parts of a DOM element the gesture classifiers read, so they can be
 * tested without a DOM.
 */
export type GestureTarget = Readonly<{
	closest: (selector: string) => unknown;
	matches: (selector: string) => boolean;
	isContentEditable?: boolean;
}>;

/**
 * Regions of the Documentation panel whose gestures never edit the document:
 * the view toggles (their respelling is the view-change rule's), the panel's
 * status bar, and the live preview, whose gestures are the preview's own.
 */
const NOT_EDITING_REGION = [
	'[aria-label="Rich text"]',
	'[aria-label="Source mode"]',
	'[aria-label="Diff mode"]',
	'.documentation-editor__status',
	'.documentation-editor__preview',
].join(', ');

/**
 * CodeMirror's find-and-replace panel: finding is not editing, replacing is.
 * Enter in the replace field replaces the next match.
 */
const SEARCH_PANEL = '.cm-search';
const SEARCH_REPLACE_CONTROL = 'button[name="replace"], button[name="replaceAll"]';
const SEARCH_REPLACE_FIELD = '[name="replace"]';

const TEXT_INPUT =
	'textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="range"]):not([type="color"]):not([type="file"])';

const EDITING_CONTROL = [
	'button',
	'[role="button"]',
	'[role="menuitem"]',
	'[role="menuitemcheckbox"]',
	'[role="menuitemradio"]',
	'[role="option"]',
	'[role="switch"]',
	'input[type="checkbox"]',
	'input[type="radio"]',
	'select',
	// MDXEditor's image resize handles are bare elements.
	'[class*="imageResizer"]',
].join(', ');

/** Keys that never change text by themselves, with or without modifiers. */
const NON_EDITING_KEY = new Set([
	'Alt',
	'AltGraph',
	'CapsLock',
	'Control',
	'ContextMenu',
	'Escape',
	'Fn',
	'Help',
	'Hyper',
	'Insert',
	'Meta',
	'NumLock',
	'OS',
	'Pause',
	'PrintScreen',
	'ScrollLock',
	'Shift',
	'Super',
	'Unidentified',
]);
const NAVIGATION_KEY = new Set([
	'ArrowLeft',
	'ArrowRight',
	'ArrowUp',
	'ArrowDown',
	'Home',
	'End',
	'PageUp',
	'PageDown',
]);
/**
 * Ctrl/Cmd shortcuts that only copy, select, find, save, close, print, zoom,
 * or move between tabs and windows. Every other shortcut pressed where text is
 * edited may change it: bold, undo, deleting a word, moving a line.
 */
const NON_EDITING_SHORTCUT = new Set([
	'a',
	'c',
	'f',
	'g',
	'n',
	'p',
	'q',
	'r',
	's',
	't',
	'w',
	'=',
	'+',
	'-',
	'0',
	'1',
	'2',
	'3',
	'4',
	'5',
	'6',
	'7',
	'8',
	'9',
	',',
	'Tab',
]);

/** True when a gesture on `target` may edit the document. */
export function isInEditingRegion(target: GestureTarget | null): boolean {
	return (
		target !== null &&
		target.closest(NOT_EDITING_REGION) === null &&
		target.closest(SEARCH_PANEL) === null
	);
}

function isEditable(target: GestureTarget): boolean {
	return target.isContentEditable === true || target.matches(TEXT_INPUT);
}

function isEditingControl(target: GestureTarget): boolean {
	return target.closest(EDITING_CONTROL) !== null;
}

/**
 * The key a shortcut names, whatever the keyboard layout: the editors match a
 * shortcut by its physical key when the layout's character is not ASCII.
 */
function shortcutKey(
	event: Readonly<{ key: string; code?: string }>,
): string {
	if (/^[\x20-\x7e]$/u.test(event.key)) return event.key.toLowerCase();
	const code = event.code ?? '';
	if (/^Key[A-Z]$/u.test(code)) return code.slice(3).toLowerCase();
	if (/^Digit[0-9]$/u.test(code)) return code.slice(5);
	return event.key;
}

/**
 * True when a key pressed on `target` edits the document. Where text is
 * edited, every key does except a modifier or lock key, Escape, a function
 * key, moving the caret (Alt+Up/Down moves a line in a code editor, so it
 * edits), and the Ctrl/Cmd shortcuts that only copy, find, save, close, zoom,
 * or switch tabs (Mod+Alt+digit sets a heading, so it edits). On an editing
 * control, Space and Enter press it. In the code editor's search panel only
 * Enter in the replace field and pressing a replace button edit.
 */
export function isEditingKey(
	event: Readonly<{
		key: string;
		code?: string;
		ctrlKey: boolean;
		metaKey: boolean;
		altKey?: boolean;
	}>,
	target: GestureTarget | null,
): boolean {
	if (target === null || target.closest(NOT_EDITING_REGION) !== null)
		return false;
	const mod = event.ctrlKey || event.metaKey;
	if (target.closest(SEARCH_PANEL) !== null)
		return (
			!mod &&
			((event.key === 'Enter' && target.matches(SEARCH_REPLACE_FIELD)) ||
				((event.key === ' ' || event.key === 'Enter') &&
					target.closest(SEARCH_REPLACE_CONTROL) !== null))
		);
	if (isEditable(target)) {
		if (
			NON_EDITING_KEY.has(event.key) ||
			/^F\d{1,2}$/u.test(event.key) ||
			/^(?:Audio|Browser|Launch|Media|Copy$)/u.test(event.key)
		)
			return false;
		if (NAVIGATION_KEY.has(event.key))
			return (
				event.altKey === true &&
				!mod &&
				(event.key === 'ArrowUp' || event.key === 'ArrowDown')
			);
		if (mod) {
			const shortcut = shortcutKey(event);
			// Mod+Alt+0..6 sets a heading.
			if (event.altKey === true && /^\d$/u.test(shortcut)) return true;
			return !NON_EDITING_SHORTCUT.has(shortcut);
		}
		return true;
	}
	if (mod) return false;
	return (
		(event.key === ' ' || event.key === 'Enter') && isEditingControl(target)
	);
}

/**
 * True when a pointer pressed on `target` edits the document: on an editing
 * control (a toolbar button, a menu option, a dialog's button, an image resize
 * handle, the search panel's replace buttons) or on a task list item's marker.
 * Lexical toggles a task only when the item itself, not its text, is hit;
 * pressing text places the caret.
 */
export function isEditingPointerTarget(target: GestureTarget | null): boolean {
	if (target === null || target.closest(NOT_EDITING_REGION) !== null)
		return false;
	if (target.closest(SEARCH_PANEL) !== null)
		return target.closest(SEARCH_REPLACE_CONTROL) !== null;
	return target.matches('li[role="checkbox"]') || isEditingControl(target);
}

function isSameDocument(
	sameDocument: (left: string, right: string) => boolean,
	left: string,
	right: string,
): boolean {
	try {
		return sameDocument(left, right);
	} catch {
		// A document that cannot be compared is saved rather than dropped.
		return false;
	}
}

/**
 * True when two Markdown texts parse to the same document, whatever their
 * spelling. `options` carries the editor's syntax and mdast extensions, so
 * frontmatter, directives, and JSX are read as the editor reads them.
 */
export function sameMarkdownDocument(
	left: string,
	right: string,
	options: Options,
): boolean {
	return (
		documentShape(fromMarkdown(left, options)) ===
		documentShape(fromMarkdown(right, options))
	);
}

function documentShape(tree: unknown): string {
	return JSON.stringify(tree, (key, value: unknown) =>
		key === 'position' ? undefined : value,
	);
}
