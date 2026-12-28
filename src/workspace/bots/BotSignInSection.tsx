/**
 * Agent › Sign-in: every bot signs in with its own credential. That is the
 * agent's device sign-in (run inside the bot's container), or one of the
 * agent's declared tokens or API keys. Only the controls of the way chosen
 * are shown.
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
	MenuButton,
	type Option,
	Placeholder,
	Row,
	Section,
	useConfirm,
} from '@terminay/design-system';
import {
	type BotProfile,
	type BotSignIn,
	botCustomProviderUrl,
} from '@terminay/protocol';
import {
	type MutableRefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from 'react';
import { BotShellView } from './BotShellView';
import { type SignInWay, signInChoice } from './botsModel';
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
	copySources: readonly string[];
}>;

export type SignInCustom = Readonly<{
	/** The saved Base URL, or null while no provider is saved. */
	baseUrl: string | null;
	/** The Base URL shown as an example. */
	example: string;
	/** The API the provider must offer. */
	api: string;
	/** Other bots with a provider saved, so it can be copied from them. */
	copySources: readonly string[];
}>;

export type SignInOptions = Readonly<{
	device: SignInDevice | null;
	tokens: readonly SignInToken[];
	/** Absent from a server that offers no Custom Provider. */
	custom?: SignInCustom | null;
}>;

/** The bot's Model setting, which a Custom Provider shows in this card. */
export type SignInModel = Readonly<{
	value: string | null;
	error: string | undefined;
	onChange: (modelId: string) => void;
}>;

/** The way's value in the Sign-in choice; no token variable is lower case. */
const CUSTOM_WAY = 'custom';
const CUSTOM_LABEL = 'Custom Provider';

function parseCustom(value: unknown): SignInCustom | null {
	if (typeof value !== 'object' || value === null) return null;
	const r = value as Record<string, unknown>;
	return {
		baseUrl: typeof r.baseUrl === 'string' ? r.baseUrl : null,
		example: typeof r.example === 'string' ? r.example : '',
		api: typeof r.api === 'string' ? r.api : '',
		copySources: Array.isArray(r.copySources)
			? r.copySources.filter((id): id is string => typeof id === 'string')
			: [],
	};
}

export function parseSignInOptions(value: unknown): SignInOptions | undefined {
	if (typeof value !== 'object' || value === null) return undefined;
	const r = value as Record<string, unknown>;
	const d = r.device as Record<string, unknown> | null | undefined;
	return {
		custom: parseCustom(r.custom),
		device:
			d && typeof d === 'object' && typeof d.label === 'string'
				? {
						label: d.label,
						help: typeof d.help === 'string' ? d.help : '',
						signedIn: d.signedIn === true,
						copySources: Array.isArray(d.copySources)
							? d.copySources.filter(
									(id): id is string => typeof id === 'string',
								)
							: [],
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
	if (signIn.kind === 'custom') return CUSTOM_LABEL;
	if (signIn.kind === 'token')
		return (
			options?.tokens.find((t) => t.variable === signIn.environmentVariable)
				?.label ?? signIn.environmentVariable
		);
	return 'Not signed in';
}

/** The way a bot signs in, as the Sign-in choice names it. */
export function savedWay(signIn: BotSignIn): string | null {
	if (signIn.kind === 'device') return 'device';
	if (signIn.kind === 'token') return signIn.environmentVariable;
	if (signIn.kind === 'custom') return CUSTOM_WAY;
	return null;
}

export function BotSignInSection({
	server,
	bot,
	agent,
	credentials,
	onSignInChange,
	model,
}: Readonly<{
	server: ServerBots;
	bot: BotProfile;
	agent: BotAgentOption | undefined;
	credentials: BotCredentialClient;
	onSignInChange: (signIn: BotSignIn) => Promise<void>;
	model: SignInModel;
}>) {
	const [options, setOptions] = useState<SignInOptions>();
	const [error, setError] = useState<string>();
	const [busy, setBusy] = useState(false);
	const [signingIn, setSigningIn] = useState(false);
	const saved = savedWay(bot.signIn);
	// The way whose controls are shown. It follows the saved sign-in's kind
	// and variable only, so other saves never close an open sign-in; a way
	// that is not ready yet can be shown without changing it.
	const [shown, setShown] = useState<string | null>(saved);
	// Signing out leaves the way that was signed out shown, to sign in again.
	useEffect(() => {
		if (saved !== null) setShown(saved);
	}, [saved]);
	// A token saved for the way shown makes that way the bot's sign-in.
	const submit = useRef<() => string | undefined>(undefined);
	// Counts the providers saved here, so their models are read again.
	const [providerSaves, setProviderSaves] = useState(0);

	const load = useCallback(() => {
		credentials
			.options(bot.id)
			.then((value) => {
				setOptions(parseSignInOptions(value));
				setError(undefined);
			})
			.catch((cause: unknown) => setError(refusalText(cause)));
	}, [credentials, bot.id]);

	const otherBots = server.bots.filter(
		(b) => b.id !== bot.id && b.agentId === bot.agentId,
	);
	const signedInPeers = otherBots
		.filter((b) => b.signIn.kind === 'device')
		.map((b) => b.id)
		.join(',');
	useEffect(load, [load, bot.agentId, bot.updatedAt, signedInPeers]);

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

	const device = options?.device ?? null;
	const tokens = options?.tokens ?? [];
	const name = agent?.displayName ?? bot.agentId;
	const ways: Option[] = [
		...(device
			? [
					{
						value: 'device',
						label: device.label,
						detail: device.signedIn ? 'Signed in on this bot' : 'Not signed in',
					},
				]
			: []),
		...tokens.map((token) => ({
			value: token.variable,
			label: token.label,
			detail: token.configured ? 'Saved' : 'Not set',
		})),
	];
	const custom = options?.custom ?? null;
	if (custom)
		ways.push({
			value: CUSTOM_WAY,
			label: CUSTOM_LABEL,
			detail: custom.baseUrl === null ? 'Not set' : 'Saved',
		});
	/** A save or copy of a provider signs the bot in with it, on the server. */
	const adopt = (work: () => Promise<unknown>) =>
		act(async () => {
			await work();
			setProviderSaves((count) => count + 1);
			server.refreshBot(bot.id);
		});
	const token = tokens.find((t) => t.variable === shown);
	const showingDevice = shown === 'device' && device !== null;
	const listed: SignInWay[] = [
		...(device
			? [{ value: 'device', label: device.label, ready: saved === 'device' }]
			: []),
		...tokens.map((t) => ({
			value: t.variable,
			label: t.label,
			ready: t.configured,
		})),
		...(custom
			? [
					{
						value: CUSTOM_WAY,
						label: CUSTOM_LABEL,
						ready: custom.baseUrl !== null,
					},
				]
			: []),
	];
	const { hint } = signInChoice(listed, saved, shown, name);

	const choose = (way: string) => {
		setShown(way);
		if (way !== 'device') setSigningIn(false);
		// A saved token becomes the sign-in at once. Anything else waits
		// until its value is saved or its sign-in completes.
		if (signInChoice(listed, saved, way, name).save)
			act(() =>
				onSignInChange(
					way === CUSTOM_WAY
						? { kind: 'custom', baseUrl: custom?.baseUrl ?? '' }
						: { kind: 'token', environmentVariable: way },
				).catch((cause: unknown) => {
					// The choice goes back to the way still in use.
					setShown(saved);
					throw cause;
				}),
			);
	};

	return (
		<div
			className="bots-signin"
			data-terminay-bot-signin={bot.signIn.kind}
			data-terminay-bot-signin-saved={saved ?? ''}
			data-terminay-bot-signin-shown={shown ?? ''}
		>
			<Section title="Sign-in">
				<Form card label="Sign-in" onSubmit={() => submit.current?.()}>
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
							label="Signs in with"
							value={shown}
							placeholder="Not signed in"
							options={ways}
							off={busy}
							onChange={choose}
							help={hint}
							data={{ 'data-terminay-bot-signin-choice': 'true' }}
						/>
					)}
					{showingDevice ? (
						<DeviceControls
							server={server}
							bot={bot}
							device={device}
							inUse={saved === 'device'}
							busy={busy}
							signingIn={signingIn}
							onStart={() => setSigningIn(true)}
							onClose={() => {
								setSigningIn(false);
								load();
							}}
							onEnded={load}
							copySources={otherBots.filter((other) =>
								device.copySources.includes(other.id),
							)}
							onCopy={(sourceId) =>
								act(async () => {
									await credentials.deviceCopy(sourceId, bot.id);
									server.refreshBot(bot.id);
								})
							}
							onSignOut={() => act(() => credentials.deviceSignOut(bot.id))}
						/>
					) : null}
					{token ? (
						<TokenControls
							key={token.variable}
							bot={bot}
							token={token}
							busy={busy}
							submit={submit}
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
									// The way shown is the one the user is setting up.
									if (saved !== token.variable)
										await onSignInChange({
											kind: 'token',
											environmentVariable: token.variable,
										});
								})
							}
							onCopy={(sourceBotId) =>
								act(async () => {
									await credentials.copy(sourceBotId, bot.id, token.variable);
									if (saved !== token.variable)
										await onSignInChange({
											kind: 'token',
											environmentVariable: token.variable,
										});
								})
							}
							onRemove={() =>
								act(() => credentials.remove(bot.id, token.variable))
							}
						/>
					) : null}
					{custom && shown === CUSTOM_WAY ? (
						<CustomControls
							key={`${bot.id} ${custom.api}`}
							bot={bot}
							custom={custom}
							busy={busy}
							submit={submit}
							copySources={otherBots.filter((other) =>
								custom.copySources.includes(other.id),
							)}
							onSave={(baseUrl, key) =>
								adopt(() =>
									credentials.customSave(
										bot.id,
										baseUrl,
										new TextEncoder().encode(key),
									),
								)
							}
							onCopy={(sourceBotId) =>
								adopt(() => credentials.customCopy(sourceBotId, bot.id))
							}
							onRemove={() =>
								act(async () => {
									await credentials.customRemove(bot.id);
									server.refreshBot(bot.id);
								})
							}
						/>
					) : null}
					{shown === CUSTOM_WAY && bot.signIn.kind === 'custom' ? (
						<CustomModel
							key={`${bot.id} ${bot.signIn.baseUrl} ${providerSaves}`}
							bot={bot}
							credentials={credentials}
							model={model}
						/>
					) : null}
				</Form>
			</Section>
		</div>
	);
}

function DeviceControls({
	server,
	bot,
	device,
	inUse,
	busy,
	signingIn,
	onStart,
	onClose,
	onEnded,
	copySources,
	onCopy,
	onSignOut,
}: Readonly<{
	server: ServerBots;
	bot: BotProfile;
	device: SignInDevice;
	/** The bot signs in with it. Only then can it be signed out. */
	inUse: boolean;
	busy: boolean;
	signingIn: boolean;
	onStart: () => void;
	onClose: () => void;
	onEnded: () => void;
	copySources: readonly BotProfile[];
	onCopy: (sourceId: string) => void;
	onSignOut: () => void;
}>) {
	const confirm = useConfirm();
	const signedIn = inUse && device.signedIn;
	const canCopy = copySources.length > 0;
	const actions = signingIn ? undefined : (
		<>
			<Button
				off={busy}
				onClick={onStart}
				data-terminay-bot-device-start="true"
			>
				{signedIn ? 'Sign in again' : 'Sign in'}
			</Button>
			{canCopy && !busy ? (
				<MenuButton
					label="Copy from another bot"
					items={copySources.map((other) => ({
						id: other.id,
						label: other.name,
						onSelect: () =>
							void confirm({
								title: `Copy the ChatGPT login from ${other.name} to ${bot.name}?`,
								body: `This replaces any ChatGPT login on ${bot.name}. Both bots and their tools can use this account. If Codex refreshes or revokes the login, you may need to sign in again on either bot.`,
								verb: 'Copy login',
							}).then((yes) => {
								if (yes) onCopy(other.id);
							}),
					}))}
					data={{ 'data-terminay-bot-device-copy': 'true' }}
				/>
			) : null}
			{signedIn ? (
				<Button
					kind="danger"
					off={busy}
					onClick={onSignOut}
					data-terminay-bot-device-signout="true"
				>
					Sign out
				</Button>
			) : null}
		</>
	);
	return (
		<div
			className="bots-signin__way"
			data-terminay-bot-device={signedIn ? 'signed-in' : 'signed-out'}
		>
			<Row
				title={signedIn ? 'Signed in on this bot' : 'Not signed in'}
				detail={device.help || undefined}
				wrap
				action={canCopy ? undefined : actions}
			/>
			{canCopy && actions ? <Actions>{actions}</Actions> : null}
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
						onEnded={onEnded}
					/>
					<Button onClick={onClose}>Close</Button>
				</CardPart>
			) : null}
		</div>
	);
}

function TokenControls({
	bot,
	token,
	busy,
	submit,
	copySources,
	onSave,
	onCopy,
	onRemove,
}: Readonly<{
	bot: BotProfile;
	token: SignInToken;
	busy: boolean;
	/** Where the card's form finds this token's Save. */
	submit: MutableRefObject<(() => string | undefined) | undefined>;
	copySources: readonly BotProfile[];
	onSave: (value: string) => void;
	onCopy: (sourceBotId: string) => void;
	onRemove: () => void;
}>) {
	const confirm = useConfirm();
	const [value, setValue] = useState('');
	const [replacing, setReplacing] = useState(false);
	const editing = !token.configured || replacing;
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
	// Set after the commit, so a token's form unmounting never clears the
	// Save of the token shown in its place.
	useLayoutEffect(() => {
		submit.current = editing ? save : undefined;
	});
	useLayoutEffect(
		() => () => {
			submit.current = undefined;
		},
		[submit],
	);
	const copy =
		copySources.length > 0 ? (
			<MenuButton
				label="Copy from another bot"
				items={copySources.map((other) => ({
					id: other.id,
					label: other.name,
					onSelect: () => onCopy(other.id),
					data: { 'data-terminay-bot-token-copy-source': other.id },
				}))}
				data={{ 'data-terminay-bot-token-copy': token.variable }}
			/>
		) : null;
	return (
		<div
			className="bots-signin__way"
			data-terminay-bot-token={token.variable}
			data-terminay-bot-token-configured={token.configured}
		>
			<Row
				title={token.configured ? 'Saved, value hidden' : 'Not set'}
				detail={token.help || undefined}
				wrap
				action={
					editing ? undefined : (
						<>
							<Button onClick={() => setReplacing(true)}>Replace</Button>
							{copy}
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
						label={token.configured ? `New ${token.label}` : token.label}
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
						) : (
							copy
						)}
					</Actions>
				</>
			) : null}
			<CardPart help={`${TOKEN_READABLE_NOTE} ${REDACTION_NOTE}`} />
		</div>
	);
}

function CustomControls({
	bot,
	custom,
	busy,
	submit,
	copySources,
	onSave,
	onCopy,
	onRemove,
}: Readonly<{
	bot: BotProfile;
	custom: SignInCustom;
	busy: boolean;
	/** Where the card's form finds this provider's Save. */
	submit: MutableRefObject<(() => string | undefined) | undefined>;
	copySources: readonly BotProfile[];
	onSave: (baseUrl: string, key: string) => void;
	onCopy: (sourceBotId: string) => void;
	onRemove: () => void;
}>) {
	const confirm = useConfirm();
	const configured = custom.baseUrl !== null;
	const [replacing, setReplacing] = useState(false);
	const editing = !configured || replacing;
	const [baseUrl, setBaseUrl] = useState('');
	const [key, setKey] = useState('');
	const [asked, setAsked] = useState(false);
	const address = botCustomProviderUrl(baseUrl);
	const save = () => {
		setAsked(true);
		if (address === null) return 'baseUrl';
		if (key.length === 0) return 'key';
		if (busy) return undefined;
		setAsked(false);
		onSave(address, key);
		setKey('');
		setReplacing(false);
		return undefined;
	};
	useLayoutEffect(() => {
		if (!editing) return;
		submit.current = save;
		return () => {
			submit.current = undefined;
		};
	});
	const copy =
		copySources.length > 0 ? (
			<MenuButton
				label="Copy from another bot"
				items={copySources.map((other) => ({
					id: other.id,
					label: other.name,
					onSelect: () => onCopy(other.id),
					data: { 'data-terminay-bot-token-copy-source': other.id },
				}))}
				data={{ 'data-terminay-bot-token-copy': CUSTOM_WAY }}
			/>
		) : null;
	return (
		<div
			className="bots-signin__way"
			data-terminay-bot-custom={configured ? 'saved' : 'not-set'}
		>
			<Row
				title={custom.baseUrl ?? 'Not set'}
				detail={
					configured && !editing
						? 'API key saved, value hidden.'
						: `Any provider with the ${custom.api}. The address must be reachable from the bot’s container.`
				}
				wrap
				action={
					editing ? undefined : (
						<>
							<Button
								onClick={() => {
									setBaseUrl(custom.baseUrl ?? '');
									setAsked(false);
									setReplacing(true);
								}}
							>
								Replace
							</Button>
							{copy}
							<Button
								kind="danger"
								off={busy}
								onClick={() =>
									void confirm({
										title: `Delete the Custom Provider of ${bot.name}?`,
										body: 'The Base URL and API key are deleted from this bot. Sessions that start after this cannot sign in with it until they are saved again.',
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
						label="Base URL"
						name="baseUrl"
						error={
							asked && address === null
								? 'Enter an http or https address, with no user name, password, ? or #.'
								: undefined
						}
						type="url"
						inputMode="url"
						autoComplete="off"
						spellCheck={false}
						value={baseUrl}
						placeholder={custom.example}
						onChange={setBaseUrl}
						data={{ 'data-terminay-bot-custom-url': 'true' }}
					/>
					<Field
						label="API key"
						name="key"
						error={
							asked && key.length === 0
								? 'Paste the API key first.'
								: undefined
						}
						type="password"
						autoComplete="off"
						spellCheck={false}
						value={key}
						placeholder="Paste the value"
						onChange={setKey}
						data={{ 'data-terminay-bot-custom-key': 'true' }}
					/>
					<Actions>
						<Button type="submit" busy={busy}>
							Save
						</Button>
						{replacing ? (
							<Button
								onClick={() => {
									setKey('');
									setReplacing(false);
								}}
							>
								Cancel
							</Button>
						) : (
							copy
						)}
					</Actions>
				</>
			) : null}
			<CardPart help={`${TOKEN_READABLE_NOTE} ${REDACTION_NOTE}`} />
		</div>
	);
}

type ProviderModels =
	| Readonly<{ state: 'loading' }>
	| Readonly<{ state: 'listed'; models: readonly Option[] }>
	| Readonly<{ state: 'failed'; reason: string }>;

function parseModels(value: unknown): readonly Option[] {
	const models = (value as { models?: unknown } | null)?.models;
	if (!Array.isArray(models)) return [];
	return models.flatMap((entry) => {
		const m = entry as { id?: unknown; displayName?: unknown } | null;
		if (typeof m?.id !== 'string') return [];
		return [
			{
				value: m.id,
				label: m.id,
				...(typeof m.displayName === 'string' && m.displayName !== m.id
					? { detail: m.displayName }
					: {}),
			},
		];
	});
}

/** The provider's models, searched; a typed ID when it lists none. */
function CustomModel({
	bot,
	credentials,
	model,
}: Readonly<{
	bot: BotProfile;
	credentials: BotCredentialClient;
	model: SignInModel;
}>) {
	const [listed, setListed] = useState<ProviderModels>({ state: 'loading' });
	const [attempt, setAttempt] = useState(0);
	const [typed, setTyped] = useState('');
	useEffect(() => {
		const abort = new AbortController();
		setListed({ state: 'loading' });
		credentials
			.customModels(bot.id, { signal: abort.signal })
			.then((value) => {
				if (abort.signal.aborted) return;
				const models = parseModels(value);
				setListed(
					models.length > 0
						? { state: 'listed', models }
						: { state: 'failed', reason: 'The provider lists no models.' },
				);
			})
			.catch((cause: unknown) => {
				if (!abort.signal.aborted)
					setListed({ state: 'failed', reason: refusalText(cause) });
			});
		return () => abort.abort();
	}, [credentials, bot.id, attempt]);

	const models = listed.state === 'listed' ? listed.models : [];
	return (
		<div data-terminay-bot-custom-models={listed.state}>
			<Choice
				label="Model"
				search
				value={model.value}
				placeholder="No model chosen"
				options={
					model.value !== null && !models.some((m) => m.value === model.value)
						? [{ value: model.value, label: model.value }, ...models]
						: [...models]
				}
				onChange={model.onChange}
				off={
					listed.state === 'loading'
						? 'Reading the provider’s models…'
						: undefined
				}
				error={
					model.error ??
					(listed.state === 'failed' ? listed.reason : undefined)
				}
				retry={
					listed.state === 'failed'
						? () => setAttempt((count) => count + 1)
						: undefined
				}
				help={
					model.value === null
						? 'Choose a model. The bot starts no session until you do.'
						: 'Changes apply to sessions that start after them.'
				}
				data={{ 'data-terminay-bot-profile': 'model' }}
			/>
			{listed.state === 'failed' ? (
				<>
					<Field
						label="Model ID"
						autoComplete="off"
						spellCheck={false}
						value={typed}
						placeholder="vendor/model-name"
						onChange={setTyped}
						onKeyDown={(event) => {
							if (event.key !== 'Enter') return;
							event.preventDefault();
							if (typed.trim()) model.onChange(typed.trim());
						}}
						data={{ 'data-terminay-bot-custom-model-id': 'true' }}
					/>
					<Actions>
						<Button
							off={typed.trim() ? undefined : true}
							onClick={() => model.onChange(typed.trim())}
						>
							Use model
						</Button>
					</Actions>
				</>
			) : null}
		</div>
	);
}
