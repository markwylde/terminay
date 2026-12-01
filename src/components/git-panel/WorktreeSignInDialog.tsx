import { Banner, Button, Dark, Field } from '@terminay/design-system';
import { KeyRound } from 'lucide-react';
import { type JSX, useState } from 'react';
import { createPortal } from 'react-dom';
import { openExternalUrl } from '../../host/nativeActions';
import { InPageWindow } from '../../shared/inPageWindow/InPageWindow';
import type { WorktreeSignInPrompt } from '../../types/terminay';

export type WorktreeSignInChoice = 'accept' | 'later' | 'never';

export type WorktreeSignInDialogProps = {
	prompt: WorktreeSignInPrompt;
	onRespond: (choice: WorktreeSignInChoice, token?: string) => Promise<void>;
};

/**
 * Terminay's prompt for a forge credential an extension asked for. The
 * extension supplies only the provider, origin, and token page; the token goes
 * to the server vault and never to the extension's own storage.
 */
export function WorktreeSignInDialog({
	prompt,
	onRespond,
}: WorktreeSignInDialogProps): JSX.Element {
	const [step, setStep] = useState<'ask' | 'token'>('ask');
	const [token, setToken] = useState('');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	// Save token was pressed with nothing typed (rule 34).
	const [asked, setAsked] = useState(false);
	const host = new URL(prompt.origin).host;

	const respond = async (choice: WorktreeSignInChoice, value?: string) => {
		setBusy(true);
		setError(null);
		try {
			await onRespond(choice, value);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
			setBusy(false);
		}
	};

	const save = () => {
		if (token.trim().length === 0) {
			setAsked(true);
			return;
		}
		void respond('accept', token.trim());
	};

	return createPortal(
		<InPageWindow
			busy={busy}
			icon={<KeyRound size={14} />}
			kind={{ resizable: false, width: 420 }}
			name="worktree-sign-in"
			title={`${prompt.provider} detected`}
			onClose={() => void respond('later')}
		>
			<Dark>
			<div
				className="worktree-sign-in-dialog tds-alone"
				data-terminay-worktree-sign-in="true"
			>
				{step === 'ask' ? (
					<p className="worktree-sign-in-dialog__text">
						We have detected this project is a {prompt.provider} project ({host}
						) that we support showing more detailed information in the sidebar.
						We need to authenticate you.
					</p>
				) : (
					<Field
						label={`${prompt.provider} access token for ${host}`}
						name="token"
						type="password"
						autoComplete="off"
						spellCheck={false}
						autoFocus
						value={token}
						onChange={(value) => {
							setToken(value);
							setAsked(false);
						}}
						onKeyDown={(event) => {
							if (event.key === 'Enter') save();
						}}
						error={
							asked && token.trim().length === 0
								? 'Paste an access token.'
								: undefined
						}
						help={
							<>
								A token with read access to repositories is enough. It is
								stored in this server's vault.
								{prompt.tokenPageUrl === undefined ? null : (
									<>
										{' '}
										<Button
											kind="quiet"
											onClick={() =>
												void openExternalUrl(prompt.tokenPageUrl as string)
											}
										>
											Create a token
										</Button>
									</>
								)}
							</>
						}
					/>
				)}
				{error ? (
					<Banner
						role="alert"
						title="The token was not saved"
						detail={error}
					/>
				) : null}
				<div className="worktree-sign-in-dialog__actions">
					{step === 'ask' ? (
						<>
							<Button kind="primary" busy={busy} onClick={() => setStep('token')}>
								Yes
							</Button>
							<Button off={busy} onClick={() => void respond('later')}>
								No, maybe later
							</Button>
							<Button off={busy} onClick={() => void respond('never')}>
								Don't ask me about {prompt.provider} again
							</Button>
						</>
					) : (
						<>
							<Button kind="primary" busy={busy} onClick={save}>
								Save token
							</Button>
							<Button off={busy} onClick={() => setStep('ask')}>
								Back
							</Button>
						</>
					)}
				</div>
			</div>
			</Dark>
		</InPageWindow>,
		document.body,
	);
}
