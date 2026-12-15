import { Button, Dark, DialogActions, Field, isImeComposing } from '@terminay/design-system';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * Names a new bookmark or renames one (bot-bookmarks). Shared by Chat and the
 * Bookmarks place. Escape closes only this dialog: it never reaches the
 * thread panel or the tab behind it.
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
	const [busy, setBusy] = useState(false);
	const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
	useEffect(() => {
		input.current?.focus();
		input.current?.select();
	}, []);
	// Escape closes only this dialog, wherever focus is, and never mid-save.
	const cancel = useRef(onCancel);
	cancel.current = onCancel;
	const saving = useRef(busy);
	saving.current = busy;
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			// An input method's Escape cancels its conversion, not the dialog.
			if (event.key !== 'Escape' || isImeComposing(event)) return;
			event.stopPropagation();
			event.preventDefault();
			if (!saving.current) cancel.current();
		};
		window.addEventListener('keydown', onKey, true);
		return () => window.removeEventListener('keydown', onKey, true);
	}, []);
	const title = rename ? 'Rename bookmark' : 'Bookmark message';
	const save = () => {
		if (busy) return;
		setBusy(true);
		setError(undefined);
		onSave(name).catch((cause: unknown) => {
			setBusy(false);
			setError(cause instanceof Error ? cause.message : String(cause));
		});
	};
	// Portalled out of the workspace but into the design root, so it keeps
	// its sizes, and takes the workspace's dark colours with it.
	return createPortal(
		<Dark>
			<div className="bots-ui bots-chat-overlays">
				<div className="bots-modal bots-chat-modal">
					<div
						className="bots-dialog bots-bookmark-dialog"
						role="dialog"
						aria-modal="true"
						aria-label={title}
						data-terminay-bot-bookmark-dialog={rename ? 'rename' : 'create'}
					>
						<h2>{title}</h2>
						<form
							onSubmit={(event) => {
								event.preventDefault();
								save();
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
							/>
							<DialogActions>
								<Button off={busy} onClick={onCancel}>
									Cancel
								</Button>
								<Button kind="primary" off={busy} type="submit">
									{rename ? 'Save' : 'Bookmark'}
								</Button>
							</DialogActions>
						</form>
					</div>
				</div>
			</div>
		</Dark>,
		document.querySelector('.tds-root') ?? document.body,
	);
}
