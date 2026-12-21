// The context menu of an editable text field. Chromium spell checks the page's
// fields but, unlike a browser, Electron draws no menu for them, so Desktop
// opens this one. The page never sees the suggestions. A menu the page draws
// itself cancels the event, so it never reaches here.

import type {
	ContextMenuParams,
	MenuItemConstructorOptions,
	WebContents,
} from 'electron';

export type TextFieldMenuParams = Pick<
	ContextMenuParams,
	'isEditable' | 'misspelledWord' | 'dictionarySuggestions' | 'formControlType'
> & {
	editFlags: Pick<
		ContextMenuParams['editFlags'],
		'canUndo' | 'canRedo' | 'canCut' | 'canCopy' | 'canPaste' | 'canSelectAll'
	>;
};

export type TextFieldMenuTarget = Pick<
	WebContents,
	| 'isDestroyed'
	| 'replaceMisspelling'
	| 'undo'
	| 'redo'
	| 'cut'
	| 'copy'
	| 'paste'
	| 'selectAll'
> & {
	session: Pick<WebContents['session'], 'addWordToSpellCheckerDictionary'>;
};

/** A label is read for `&` mnemonics; a suggestion is shown as it is. */
const literalLabel = (text: string) => text.replaceAll('&', '&&');

/** The menu for a right-click, or null where Desktop opens none. */
export function buildTextFieldMenu(
	params: TextFieldMenuParams,
	target: TextFieldMenuTarget,
): MenuItemConstructorOptions[] | null {
	if (!params.isEditable) return null;
	// The page may be gone by the time an item is chosen.
	const act = (action: () => void) => () => {
		if (!target.isDestroyed()) action();
	};
	const { editFlags, misspelledWord } = params;
	// Chromium reports a selected password as something it can copy.
	const readable = params.formControlType !== 'input-password';
	// A rich text editor keeps its own history, which Chromium knows nothing
	// of, so there Undo and Redo are always offered.
	const ownHistory = params.formControlType === 'none';

	const spelling: MenuItemConstructorOptions[] = [];
	if (misspelledWord) {
		for (const suggestion of params.dictionarySuggestions)
			spelling.push({
				label: literalLabel(suggestion),
				click: act(() => target.replaceMisspelling(suggestion)),
			});
		if (spelling.length === 0)
			spelling.push({ label: 'No suggestions', enabled: false });
		spelling.push(
			{ type: 'separator' },
			{
				label: 'Add to dictionary',
				click: act(() =>
					target.session.addWordToSpellCheckerDictionary(misspelledWord),
				),
			},
			{ type: 'separator' },
		);
	}

	return [
		...spelling,
		{ label: 'Undo', enabled: ownHistory || editFlags.canUndo, click: act(() => target.undo()) },
		{ label: 'Redo', enabled: ownHistory || editFlags.canRedo, click: act(() => target.redo()) },
		{ type: 'separator' },
		{ label: 'Cut', enabled: readable && editFlags.canCut, click: act(() => target.cut()) },
		{ label: 'Copy', enabled: readable && editFlags.canCopy, click: act(() => target.copy()) },
		// A field takes its text from the native paste event, so this arms no
		// clipboard read for the page (ADR-0162).
		{ label: 'Paste', enabled: editFlags.canPaste, click: act(() => target.paste()) },
		{
			label: 'Select all',
			enabled: editFlags.canSelectAll,
			click: act(() => target.selectAll()),
		},
	];
}
