import type { TerminayAiClient } from '@terminay/client-core';
import { Actions, Button, Field, useConfirm } from '@terminay/design-system';
import { useEffect, useState } from 'react';

/** The provider is explicit so a Settings switch cannot retarget a secret. */
export function DictationCredentialControl({
	client,
	label,
	description,
	serverName,
}: {
	client: TerminayAiClient | undefined;
	/** The setting's name and help, as the rest of its card shows them. */
	label: string;
	description: string;
	/** Whose vault holds the key, named when it is deleted. */
	serverName: string;
}) {
	const confirm = useConfirm();
	const [configured, setConfigured] = useState(false);
	const [draft, setDraft] = useState('');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		let current = true;
		setDraft('');
		setConfigured(false);
		setError(null);
		void client
			?.dictationCredentialStatus({ provider: 'openai-compatible' })
			.then((status) => {
				if (current) setConfigured(status.configured);
			})
			.catch(() => {
				if (current) setError('Unable to read API key status.');
			});
		return () => {
			current = false;
		};
	}, [client]);
	const mutate = async (clear: boolean) => {
		if (client === undefined) {
			setError('Dictation credentials are unavailable on this server.');
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const status = clear
				? await client.clearDictationCredential({
						provider: 'openai-compatible',
					})
				: await client.setDictationCredential(draft, {
						provider: 'openai-compatible',
					});
			setConfigured(status.configured);
			setDraft('');
		} catch {
			setError('Unable to save the custom API key. Check the server vault.');
		} finally {
			setBusy(false);
		}
	};
	const hasDraft = draft.trim().length > 0;
	return (
		<>
			<Field
				label={label}
				type="password"
				autoComplete="off"
				spellCheck={false}
				value={draft}
				placeholder={configured ? 'API key saved' : 'Optional Bearer API key'}
				readOnly={busy}
				onChange={setDraft}
				help={`${description} ${configured ? 'A key is saved.' : 'No key is saved.'}`}
				{...(error ? { error } : {})}
			/>
			<Actions>
				<Button
					busy={busy}
					off={!hasDraft || client === undefined}
					onClick={() => void mutate(false)}
				>
					Save key
				</Button>
				<Button
					kind="danger"
					off={busy || !configured || client === undefined}
					onClick={() =>
						void confirm({
							title: 'Delete the transcription API key?',
							body: `The key saved on ${serverName} is deleted, and requests to the transcription URL are sent without one until a key is saved again. This cannot be undone.`,
							verb: 'Delete',
						}).then((yes) => {
							if (yes) void mutate(true);
						})
					}
				>
					Delete key…
				</Button>
			</Actions>
		</>
	);
}

/** Invalid or secret-bearing URLs remain local drafts, never server settings. */
export function TranscriptionEndpointControl({
	value,
	save,
	label,
	description,
}: {
	value: string;
	save: (value: string) => Promise<void>;
	label: string;
	description: string;
}) {
	const [draft, setDraft] = useState(value);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		setDraft(value);
	}, [value]);
	const commit = async () => {
		const trimmed = draft.trim();
		if (trimmed) {
			try {
				const url = new URL(trimmed);
				if (
					trimmed.length > 2048 ||
					!['http:', 'https:'].includes(url.protocol) ||
					url.username ||
					url.password ||
					url.search ||
					url.hash
				)
					throw new Error();
			} catch {
				setError(
					'Use a full HTTP(S) URL without credentials, query parameters or a fragment.',
				);
				return;
			}
		}
		setError(null);
		if (trimmed !== value) await save(trimmed);
	};
	return (
		<Field
			label={label}
			value={draft}
			placeholder="https://pop-os:2345/sherpaonnx/v1/audio/transcriptions"
			spellCheck={false}
			onChange={(next) => {
				setDraft(next);
				setError(null);
			}}
			onBlur={() => void commit()}
			onKeyDown={(event) => {
				if (event.key === 'Enter') void commit();
			}}
			help={description}
			{...(error ? { error } : {})}
		/>
	);
}
