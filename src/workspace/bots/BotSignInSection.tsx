/**
 * Profile › Sign-in: every bot signs in with its own credential. That is the
 * agent's device sign-in (run inside the bot's container), or one of the
 * agent's declared tokens or API keys.
 *
 * No secret ever comes back from the server; a saved token shows only as
 * saved. The typed value lives in a password field until it is sent, and the
 * client zeroes the bytes after sending.
 */

import type { BotCredentialClient } from '@terminay/client-core';
import {
	Actions,
	Banner,
	Button,
	CardPart,
	Choice,
	Field,
	Form,
	type Option,
	Placeholder,
	Row,
	Section,
	useConfirm,
} from '@terminay/design-system';
import type { BotProfile, BotSignIn } from '@terminay/protocol';
import { useCallback, useEffect, useState } from 'react';
import { BotShellView } from './BotShellView';
import {
	type BotAgentOption,
	refusalText,
	type ServerBots,
} from './useServerBots';

export type SignInToken = Readonly<{
	variable: string;
	kind: string;
	label: string;
	help: string;
	configured: boolean;
	/** Other bots with this token saved, so it can be copied from them. */
	copySources: readonly string[];
}>;

export type SignInDevice = Readonly<{
	label: string;
	help: string;
	signedIn: boolean;
}>;

export type SignInOptions = Readonly<{
	device: SignInDevice | null;
	tokens: readonly SignInToken[];
}>;

export function parseSignInOptions(value: unknown): SignInOptions | undefined {
	if (typeof value !== 'object' || value === null) return undefined;
	const r = value as Record<string, unknown>;
	const d = r.device as Record<string, unknown> | null | undefined;
	return {
		device:
			d && typeof d === 'object' && typeof d.label === 'string'
				? {
						label: d.label,
						help: typeof d.help === 'string' ? d.help : '',
						signedIn: d.signedIn === true,
					}
				: null,
		tokens: Array.isArray(r.tokens)
			? r.tokens.flatMap((t) => {
					if (typeof t !== 'object' || t === null) return [];
					const o = t as Record<string, unknown>;
					if (typeof o.variable !== 'string') return [];
					return [
						{
							variable: o.variable,
							kind: String(o.kind ?? ''),
							label: typeof o.label === 'string' ? o.label : o.variable,
							help: typeof o.help === 'string' ? o.help : '',
							configured: o.configured === true,
							copySources: Array.isArray(o.copySources)
								? o.copySources.filter(
										(id): id is string => typeof id === 'string',
									)
								: [],
						},
					];
				})
			: [],
	};
}

/** Tells every open Sign-in section that a bot's saved tokens changed. */
const credentialChanges = new EventTarget();

export const TOKEN_READABLE_NOTE =
	'The agent and the tools it runs can read this token.';
export const REDACTION_NOTE =
	'Terminay hides saved token values in transcripts and runner output, but cannot hide a token the agent rotates or a value the agent transforms.';

export function signInLabel(
	signIn: BotSignIn,
	options: SignInOptions | undefined,
): string {
	if (signIn.kind === 'device')
		return options?.device?.label ?? 'Device sign-in';
	if (signIn.kind === 'token')
		return (
			options?.tokens.find((t) => t.variable === signIn.environmentVariable)
				?.label ?? signIn.environmentVariable
		);
	return 'Not signed in';
}

export function BotSignInSection({
	server,
	bot,
	agent,
	credentials,
	onSignInChange,
}: Readonly<{
	server: ServerBots;
	bot: BotProfile;
	agent: BotAgentOption | undefined;
	credentials: BotCredentialClient;
	onSignInChange: (signIn: BotSignIn) => Promise<void>;
}>) {
	const [options, setOptions] = useState<SignInOptions>();
	const [error, setError] = useState<string>();
	const [busy, setBusy] = useState(false);
	const [signingIn, setSigningIn] = useState(false);

	const load = useCallback(() => {
		credentials
			.options(bot.id)
			.then((value) => {
				setOptions(parseSignInOptions(value));
				setError(undefined);
			})
			.catch((cause: unknown) => setError(refusalText(cause)));
	}, [credentials, bot.id]);

	useEffect(load, [load, bot.agentId, bot.updatedAt]);

	useEffect(() => {
		const refresh = () => {
			credentials
				.options(bot.id)
				.then((value) => setOptions(parseSignInOptions(value)))
				.catch(() => undefined);
		};
		credentialChanges.addEventListener('change', refresh);
		return () => credentialChanges.removeEventListener('change', refresh);
	}, [credentials, bot.id]);

	const act = (work: () => Promise<unknown>) => {
		setBusy(true);
		setError(undefined);
		work()
			.then(() => {
				load();
				credentialChanges.dispatchEvent(new Event('change'));
			})
			.catch((cause: unknown) => setError(refusalText(cause)))
			.finally(() => setBusy(false));
	};

	const otherBots = server.bots.filter(
		(b) => b.id !== bot.id && b.agentId === bot.agentId,
	);
	const device = options?.device ?? null;
	const name = agent?.displayName ?? bot.agentId;
	const chosen =
		bot.signIn.kind === 'device'
			? 'device'
			: bot.signIn.kind === 'token'
				? bot.signIn.environmentVariable
				: null;
	const ways: Option[] = [
		...(device
			? [
					{
						value: 'device',
						label: device.label,
						detail: device.signedIn ? 'Signed in on this bot' : undefined,
						off: device.signedIn ? undefined : 'Not signed in on this bot yet',
					},
				]
			: []),
		...(options?.tokens ?? []).map((token) => ({
			value: token.variable,
			label: token.label,
			detail: token.configured ? 'Saved' : 'Not set',
		})),
	];

	return (
		<div className="bots-signin" data-terminay-bot-signin={bot.signIn.kind}>
			<Section title="Sign-in">
				<Form card label="Sign-in">
					{error ? (
						<Banner
							role="alert"
							title="The sign-in did not change"
							detail={error}
						/>
					) : null}
					{options === undefined ? (
						<Placeholder rows={2} two waitingFor="Loading sign-in options" />
					) : ways.length === 0 ? (
						<CardPart
							help={`${name} is not signed in. This agent declares no way to sign in.`}
						/>
					) : (
						<Choice
							label={`${name} signs in with`}
							value={chosen}
							placeholder="Not signed in"
							options={ways}
							off={busy}
							onChange={(way) =>
								act(() =>
									onSignInChange(
										way === 'device'
											? { kind: 'device' }
											: { kind: 'token', environmentVariable: way },
									),
								)
							}
							help={
								bot.signIn.kind === 'none'
									? `${name} is not signed in. Choose one way below.`
									: 'Changes apply to sessions that start after them.'
							}
							data={{ 'data-terminay-bot-signin-choice': 'true' }}
						/>
					)}
				</Form>
			</Section>
			{device ? (
				<div
					data-terminay-bot-device={
						device.signedIn ? 'signed-in' : 'signed-out'
					}
				>
					<Section title={device.label}>
						<Form card label={device.label}>
							<Row
								title={
									device.signedIn ? 'Signed in on this bot' : 'Not signed in'
								}
								detail={device.help || undefined}
								wrap
								action={
									signingIn ? undefined : (
										<>
											<Button
												off={busy}
												onClick={() => setSigningIn(true)}
												data-terminay-bot-device-start="true"
											>
												{device.signedIn ? 'Sign in again' : 'Sign in'}
											</Button>
											{device.signedIn ? (
												<Button
													kind="danger"
													off={busy}
													onClick={() =>
														act(() => credentials.deviceSignOut(bot.id))
													}
													data-terminay-bot-device-signout="true"
												>
													Sign out
												</Button>
											) : null}
										</>
									)
								}
							/>
							{signingIn ? (
								<CardPart
									className="bots-signin__term"
									data={{ 'data-terminay-bot-device-terminal': 'true' }}
								>
									<BotShellView
										server={server}
										bot={bot}
										visible
										purpose="sign-in"
										onEnded={load}
									/>
									<Button
										onClick={() => {
											setSigningIn(false);
											load();
										}}
									>
										Close
									</Button>
								</CardPart>
							) : null}
						</Form>
					</Section>
				</div>
			) : null}
			{(options?.tokens ?? []).map((token, index, all) => (
				<TokenOption
					key={token.variable}
					bot={bot}
					token={token}
					busy={busy}
					note={index === all.length - 1 ? REDACTION_NOTE : undefined}
					copySources={otherBots.filter((other) =>
						token.copySources.includes(other.id),
					)}
					onSave={(value) =>
						act(async () => {
							await credentials.save(
								bot.id,
								token.variable,
								new TextEncoder().encode(value),
							);
							// A bot with no sign-in uses the token it was just given.
							if (bot.signIn.kind === 'none')
								await onSignInChange({
									kind: 'token',
									environmentVariable: token.variable,
								});
						})
					}
					onCopy={(sourceBotId) =>
						act(() => credentials.copy(sourceBotId, bot.id, token.variable))
					}
					onRemove={() => act(() => credentials.remove(bot.id, token.variable))}
				/>
			))}
		</div>
	);
}

function TokenOption({
	bot,
	token,
	busy,
	note,
	copySources,
	onSave,
	onCopy,
	onRemove,
}: Readonly<{
	bot: BotProfile;
	token: SignInToken;
	busy: boolean;
	/** Said once, under the last token. */
	note: string | undefined;
	copySources: readonly BotProfile[];
	onSave: (value: string) => void;
	onCopy: (sourceBotId: string) => void;
	onRemove: () => void;
}>) {
	const confirm = useConfirm();
	const [value, setValue] = useState('');
	const [replacing, setReplacing] = useState(false);
	const [source, setSource] = useState('');
	const editing = !token.configured || replacing;
	// A bot that lost its token since it was picked is no longer a choice.
	const selected = copySources.some((b) => b.id === source) ? source : '';
	const [asked, setAsked] = useState(false);
	const save = () => {
		if (value.length === 0) {
			setAsked(true);
			return 'value';
		}
		if (busy) return undefined;
		setAsked(false);
		onSave(value);
		setValue('');
		setReplacing(false);
		return undefined;
	};
	return (
		<div
			data-terminay-bot-token={token.variable}
			data-terminay-bot-token-configured={token.configured}
		>
			<Section title={token.label}>
				<Form card label={token.label} onSubmit={save}>
					<Row
						title={token.configured ? 'Saved, value hidden' : 'Not set'}
						detail={
							<>
								{token.help ? `${token.help} ` : null}
								{TOKEN_READABLE_NOTE}
							</>
						}
						wrap
						action={
							editing ? undefined : (
								<>
									<Button onClick={() => setReplacing(true)}>Replace</Button>
									<Button
										kind="danger"
										off={busy}
										onClick={() =>
											void confirm({
												title: `Delete the saved ${token.label} of ${bot.name}?`,
												body: 'The saved value is deleted from this bot. Sessions that start after this cannot sign in with it until a new value is saved.',
												verb: 'Delete',
											}).then((yes) => {
												if (yes) onRemove();
											})
										}
									>
										Delete
									</Button>
								</>
							)
						}
					/>
					{editing ? (
						<>
							<Field
								label={token.configured ? 'New value' : 'Value'}
								name="value"
								error={
									asked && value.length === 0
										? `Paste the ${token.label} first.`
										: undefined
								}
								type="password"
								autoComplete="off"
								spellCheck={false}
								value={value}
								placeholder="Paste the value"
								onChange={setValue}
								data={{ 'data-terminay-bot-token-input': token.variable }}
							/>
							<Actions>
								<Button type="submit" busy={busy}>
									Save
								</Button>
								{replacing ? (
									<Button
										onClick={() => {
											setValue('');
											setReplacing(false);
										}}
									>
										Cancel
									</Button>
								) : null}
							</Actions>
						</>
					) : null}
					{copySources.length > 0 ? (
						<>
							<Choice
								label="Copy from another bot"
								value={selected || null}
								placeholder="Choose a bot"
								options={copySources.map((other) => ({
									value: other.id,
									label: other.name,
								}))}
								onChange={setSource}
							/>
							<Actions>
								<Button
									off={busy || selected === ''}
									onClick={() => {
										onCopy(selected);
										setSource('');
									}}
								>
									Copy
								</Button>
							</Actions>
						</>
					) : null}
					{note ? <CardPart help={note} /> : null}
				</Form>
			</Section>
		</div>
	);
}
