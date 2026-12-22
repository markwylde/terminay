import { askChoice } from '@terminay/design-system';

/** A file panel holding edits that only an explicit save puts on disk. */
export type UnsavedFile = Readonly<{
	name: string;
	save: () => Promise<boolean>;
	isDirty: () => boolean;
	/** Bring the panel in front, so a save that failed can be seen. */
	show: () => void;
	/** Say why a save failed, where the file's panel is. */
	reportError: (message: string) => void;
}>;

export function unsavedFilesQuestion(names: readonly string[]) {
	const loss = 'Closing discards the edits you have not saved.';
	const one = names.length === 1;
	return {
		title: one
			? `Save changes to ${names[0]}?`
			: `Save changes to ${names.length} files?`,
		body: one ? loss : `${names.join(', ')}. ${loss}`,
		verb: one ? 'Save' : 'Save all',
		other: 'Discard',
		danger: false,
	};
}

/**
 * Asks what happens to unsaved edits before whatever holds them closes.
 * Resolves true when it may close: nothing was unsaved, everything was saved,
 * or the person chose Discard.
 */
export async function settleUnsavedFiles(
	files: readonly UnsavedFile[],
	ask: typeof askChoice = askChoice,
): Promise<boolean> {
	if (files.length === 0) return true;
	const answer = await ask(unsavedFilesQuestion(files.map((file) => file.name)));
	if (answer !== 'verb') return answer === 'other';
	for (const file of files) {
		try {
			// Text typed while the save was in flight is still unsaved.
			if ((await file.save()) && !file.isDirty()) continue;
		} catch (error) {
			file.reportError(error instanceof Error ? error.message : String(error));
		}
		file.show();
		return false;
	}
	return true;
}
