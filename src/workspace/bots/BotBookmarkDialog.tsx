import { Confirm, Field } from '@terminay/design-system';
import { useEffect, useRef, useState } from 'react';

/**
 * Names a new bookmark or renames one (bot-bookmarks). Shared by Chat and the
 * Bookmarks place. Built on the design system's dialog, so it opens in the
 * colours of the place that asked and Escape closes only this dialog.
 */
export function BotBookmarkDialog({
	rename,
	initialName,
	placeholder,
	onCancel,
	onSave,
}: Readonly<{
	/** Renaming an existing bookmark rather than making one. */
	rename: boolean;
	initialName: string;
	/** The message's excerpt, shown while the name is empty. */
	placeholder: string;
	onCancel: () => void;
	/** Resolves once saved; rejects with the reason to show. */
	onSave: (name: string) => Promise<void>;
}>) {
	const [name, setName] = useState(initialName);
	const [error, setError] = useState<string>();
	const busy = useRef(false);
	const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
	// The Name field starts focused, its text selected, after the dialog's
	// own focus has settled.
	useEffect(() => {
		input.current?.focus();
		input.current?.select();
	}, []);
	const save = () => {
		if (busy.current) return;
		busy.current = true;
		setError(undefined);
		onSave(name).catch((cause: unknown) => {
			busy.current = false;
			setError(cause instanceof Error ? cause.message : String(cause));
		});
	};
	return (
		<Confirm
			open
			title={rename ? 'Rename bookmark' : 'Bookmark message'}
			verb={rename ? 'Save' : 'Bookmark'}
			danger={false}
			data={{ 'data-terminay-bot-bookmark-dialog': rename ? 'rename' : 'create' }}
			onAnswer={(yes) => {
				if (yes) save();
				// Never mid-save: the answer is still on its way.
				else if (!busy.current) onCancel();
			}}
		>
			<Field
				label="Name"
				value={name}
				onChange={setName}
				placeholder={placeholder}
				help="Optional. Without a name, the message's text is shown."
				error={error}
				inputRef={input}
				data={{ 'data-terminay-bot-bookmark-name': 'true' }}
				onKeyDown={(event) => {
					// Enter does what the last button does.
					if (event.key === 'Enter') {
						event.preventDefault();
						save();
					}
				}}
			/>
		</Confirm>
	);
}
