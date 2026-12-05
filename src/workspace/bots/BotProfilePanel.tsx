/**
 * A bot's Profile: who it is, how it behaves, and deleting it. Its agent,
 * sign-in and access are on the Agent tab.
 */

import {
	Banner,
	Body,
	Button,
	CardPart,
	Choice,
	Field,
	Form,
	Row,
	Section,
	SwitchRow,
	useConfirm,
} from '@terminay/design-system';
import type { BotAvatarStyle, BotDraft, BotProfile } from '@terminay/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BotAvatar } from './BotAvatar';
import { newestSaved, saveBotSetting, unsavedText } from './botSettingsSave';
import {
	botAvatarStyle,
	investigatesFailures,
	remembersRules,
} from './botsModel';
import {
	type BotAgentOption,
	type BotAgentState,
	refusalText,
	type ServerBots,
} from './useServerBots';

export const MAX_NAME = 40;
export const MAX_DESCRIPTION = 200;
export const MAX_INSTRUCTIONS_BYTES = 32 * 1024;
export const AUTONOMOUS_ONLY_REASON =
	'This agent cannot ask permission inside a container, so it always runs Autonomous.';

/** The status's own detail (e.g. an image update) reads better than the bare state. */
export function agentStateLabel(status: {
	state: BotAgentState;
	detail?: string;
}): string {
	return status.detail ?? AGENT_STATE_LABELS[status.state];
}

export const AGENT_STATE_LABELS: Readonly<Record<BotAgentState, string>> = {
	ready: 'Ready',
	'not-signed-in': 'Not signed in',
	'not-installed': 'Not in the bot image',
	unavailable: 'Unavailable',
};

const COLOURS = [
	{ value: '#7cc4f5', label: 'Blue' },
	{ value: '#b48cf5', label: 'Purple' },
	{ value: '#f5a97c', label: 'Orange' },
	{ value: '#7cf5b4', label: 'Green' },
	{ value: '#f57ca8', label: 'Pink' },
	{ value: '#f5d97c', label: 'Yellow' },
] as const;

/** Agents grouped under their extension's name, in the order listed. */
export function groupAgents(
	agents: readonly BotAgentOption[],
): readonly Readonly<{
	extension: string;
	agents: readonly BotAgentOption[];
}>[] {
	const groups = new Map<string, BotAgentOption[]>();
	for (const agent of agents) {
		const list = groups.get(agent.extensionName) ?? [];
		list.push(agent);
		groups.set(agent.extensionName, list);
	}
	return [...groups].map(([extension, list]) => ({ extension, agents: list }));
}

/** Why a name cannot be saved, if it cannot. */
export function nameProblem(name: string): string | undefined {
	if (name.trim().length === 0) return 'Give the bot a name.';
	if ([...name.trim()].length > MAX_NAME)
		return `A name is at most ${MAX_NAME} characters.`;
	return undefined;
}

/** Why a character avatar cannot be saved, if it cannot. */
export function avatarProblem(avatar: string): string | undefined {
	if ([...avatar].length > 2 && !/^\p{Extended_Pictographic}/u.test(avatar))
		return 'The avatar is one emoji or one character.';
	return undefined;
}

/** Why a description cannot be saved, if it cannot. */
export function descriptionProblem(description: string): string | undefined {
	if ([...description].length > MAX_DESCRIPTION)
		return `A description is at most ${MAX_DESCRIPTION} characters.`;
	return undefined;
}

/** Why instructions cannot be saved, if they cannot. */
export function instructionsProblem(instructions: string): string | undefined {
	if (new TextEncoder().encode(instructions).length > MAX_INSTRUCTIONS_BYTES)
		return 'Instructions are at most 32 KiB.';
	return undefined;
}

/** The first letter of a name, the avatar a cleared character falls back to. */
function initialOf(name: string): string {
	return [...name.trim()][0]?.toUpperCase() ?? '?';
}

/** The settings that save the moment they change. */
type Choices = Readonly<{
	investigateFailures: boolean;
	rememberRules: boolean;
	avatarStyle: BotAvatarStyle;
	colour: string;
}>;

function choicesOf(bot: BotProfile): Choices {
	return {
		investigateFailures: investigatesFailures(bot),
		rememberRules: remembersRules(bot),
		avatarStyle: botAvatarStyle(bot),
		colour: bot.colour,
	};
}

/** A refused save: which setting, and why it did not change. */
type Refusal = Readonly<{ setting: keyof Choices; reason: string }>;

/**
 * One text setting that saves on its own (rule 33): when its field is left,
 * and, unless it is a prompt, a second after the last key. Typed text is kept
 * until it saves; a refused value is kept, marked not saved, with Try again,
 * and is not sent again until it changes or Try again is pressed. A wrong
 * value saves nothing and says why. Text still waiting when the field goes
 * away is sent then.
 */
function useTextSetting({
	field,
	saved,
	problem,
	save,
	normalize = (value: string) => value,
	onBlurOnly = false,
}: Readonly<{
	/** Where text not saved yet is kept while Profile is closed. */
	field: string;
	saved: string;
	problem: (value: string) => string | undefined;
	save: (value: string) => Promise<unknown>;
	/** What the server stores for a value, e.g. without outer spaces. */
	normalize?: (value: string) => string;
	onBlurOnly?: boolean;
}>) {
	const kept = unsavedText.get(field);
	const [draft, setDraft] = useState<string | undefined>(kept?.draft);
	const [refused, setRefused] = useState<string | undefined>(kept?.refused);
	// A refused value is not sent again until it changes or Try again.
	const tried = useRef<string | undefined>(
		kept?.refused === undefined ? undefined : kept.draft,
	);
	const draftRef = useRef(draft);
	draftRef.current = draft;
	const value = draft ?? saved;
	const wrong = draft === undefined ? undefined : problem(draft);

	// Typed text is never thrown away: what is not saved outlives Profile.
	useEffect(() => {
		if (draft === undefined) unsavedText.delete(field);
		else unsavedText.set(field, { draft, refused });
	}, [field, draft, refused]);

	/** Saves the draft; `leaving` also tidies a draft the server already has. */
	const commit = (leaving: boolean) => {
		if (draft === undefined || wrong !== undefined) return;
		if (normalize(draft) === saved) {
			// Mid-typing, "Code " stays as typed; on leaving it shows as saved.
			if (leaving || draft === saved) {
				setDraft(undefined);
				setRefused(undefined);
			}
			return;
		}
		if (draft === tried.current) return;
		const sent = draft;
		tried.current = sent;
		save(sent)
			.then(() => {
				tried.current = undefined;
				setRefused(undefined);
				// Keys typed while it saved stay to be saved next, and so does
				// text the server stores differently while it is being typed.
				const done = draftRef.current === sent && normalize(sent) === sent;
				if (done) {
					unsavedText.delete(field);
					setDraft(undefined);
				}
			})
			.catch((cause: unknown) => {
				// Only the text that was sent is marked not saved.
				if (draftRef.current !== sent) return;
				const reason = refusalText(cause);
				unsavedText.set(field, { draft: sent, refused: reason });
				setRefused(reason);
			});
	};
	const commitRef = useRef(commit);
	commitRef.current = commit;

	useEffect(() => {
		if (onBlurOnly || draft === undefined || draft === tried.current) return;
		const timer = setTimeout(() => commitRef.current(false), 1_000);
		return () => clearTimeout(timer);
	}, [draft, onBlurOnly]);
	// Leaving Profile saves what is still waiting.
	useEffect(() => () => commitRef.current(false), []);

	return {
		value,
		onChange: (next: string) => setDraft(next),
		onBlur: () => commit(true),
		error:
			wrong ?? (refused === undefined ? undefined : `Not saved. ${refused}`),
		retry:
			refused === undefined || wrong !== undefined
				? undefined
				: () => {
						tried.current = undefined;
						commit(true);
					},
	};
}

export function BotProfilePanel({
	server,
	bot,
	onDeleted,
}: Readonly<{
	server: ServerBots;
	bot: BotProfile;
	onDeleted: (warning?: string) => void;
}>) {
	// The newest saved profile: the projection's, or the one a save returned.
	const [saved, setSaved] = useState(() => newestSaved(bot));
	const latest = useRef(saved);
	const accept = useCallback((next: BotProfile) => {
		if (next.updatedAt < latest.current.updatedAt) return;
		latest.current = next;
		setSaved(next);
	}, []);
	useEffect(() => accept(newestSaved(bot)), [bot, accept]);
	const send = useCallback(
		(patch: Partial<BotDraft>): Promise<BotProfile> =>
			saveBotSetting(server, () => latest.current, patch).then((next) => {
				accept(next);
				return next;
			}),
		[server, accept],
	);

	// Choices on their way to the server, shown until it answers.
	const [pending, setPending] = useState<Partial<Choices>>({});
	const [refusal, setRefusal] = useState<Refusal>();
	const changes = useRef(new Map<keyof Choices, number>());
	const choose = (patch: Partial<Choices> & Partial<BotDraft>) => {
		const keys = (Object.keys(patch) as (keyof Choices)[]).filter(
			(key) => key in choicesOf(saved),
		);
		const setting = keys[0];
		if (setting === undefined) return;
		setPending((current) => ({ ...current, [setting]: patch[setting] }));
		const mine = (changes.current.get(setting) ?? 0) + 1;
		changes.current.set(setting, mine);
		const settle = () =>
			setPending((current) => {
				if (changes.current.get(setting) !== mine) return current;
				const { [setting]: _settled, ...rest } = current;
				return rest;
			});
		send(patch)
			.then(() => {
				settle();
				setRefusal((current) =>
					current?.setting === setting ? undefined : current,
				);
			})
			.catch((cause: unknown) => {
				// The control falls back to its saved value and says why.
				settle();
				setRefusal({ setting, reason: refusalText(cause) });
			});
	};
	/** At the setting: its saved value, then why it did not change. */
	const refused = (setting: keyof Choices, value: string) =>
		refusal?.setting === setting
			? `Still ${value}. ${refusal.reason}`
			: undefined;
	const shown: Choices = { ...choicesOf(saved), ...pending };

	const trim = (value: string) => value.trim();
	const name = useTextSetting({
		field: `${bot.id}:name`,
		saved: saved.name,
		normalize: trim,
		problem: nameProblem,
		save: (value) => send({ name: value.trim() }),
	});
	const avatar = useTextSetting({
		field: `${bot.id}:avatar`,
		saved: saved.avatar,
		normalize: (value) => value.trim() || initialOf(latest.current.name),
		problem: avatarProblem,
		save: (value) =>
			send({ avatar: value.trim() || initialOf(latest.current.name) }),
	});
	const description = useTextSetting({
		field: `${bot.id}:description`,
		saved: saved.description,
		problem: descriptionProblem,
		save: (value) => send({ description: value }),
	});
	// A prompt applies only when its field is left (rule 33).
	const instructions = useTextSetting({
		field: `${bot.id}:instructions`,
		saved: saved.instructions,
		problem: instructionsProblem,
		save: (value) => send({ instructions: value }),
		onBlurOnly: true,
	});

	const agent = server.agents.find((a) => a.id === saved.agentId);
	// An agent that cannot turn every tool off never runs a remember pass,
	// whatever the saved value says.
	const rememberUnavailable =
		agent?.remember?.available === false ? agent.remember.reason : undefined;
	const savedChoices = choicesOf(saved);
	const onOff = (on: boolean) => (on ? 'on' : 'off');
	const colourLabel = (value: string) =>
		COLOURS.find((colour) => colour.value === value)?.label ?? value;
	const previewName = name.value.trim() || saved.name;
	const bytes = new TextEncoder().encode(instructions.value).length;

	return (
		<Body>
			<div className="bots-profile" data-terminay-bot-panel="profile">
				<div data-terminay-bot-avatar-picker="true">
					<Section title="Identity">
						<Form card label="Identity">
							<CardPart className="bots-profile__preview">
								<BotAvatar
									bot={{
										name: previewName,
										avatar: avatar.value,
										avatarStyle: shown.avatarStyle,
										colour: shown.colour,
									}}
									size="xl"
								/>
								<span className="bots-profile__who">
									<b className="tds-cut">{previewName}</b>
									<span>
										{description.value.trim() || 'No description yet'}
									</span>
								</span>
							</CardPart>
							<Field
								label="Name"
								value={name.value}
								maxLength={MAX_NAME}
								onChange={name.onChange}
								onBlur={name.onBlur}
								error={name.error}
								retry={name.retry}
								data={{ 'data-terminay-bot-profile': 'name' }}
							/>
							<Choice
								label="Avatar"
								value={shown.avatarStyle}
								options={[
									{
										value: 'critter',
										label: 'Critter',
										detail: 'Drawn from the bot’s name',
									},
									{
										value: 'character',
										label: 'Character',
										detail: 'One emoji or character on a colour',
									},
								]}
								onChange={(style) =>
									choose(
										style === 'character'
											? {
													avatarStyle: 'character',
													// A character needs one to show.
													...(saved.avatar.trim() === ''
														? { avatar: initialOf(saved.name) }
														: {}),
												}
											: { avatarStyle: style as BotAvatarStyle },
									)
								}
								error={refused(
									'avatarStyle',
									savedChoices.avatarStyle === 'critter'
										? 'Critter'
										: 'Character',
								)}
								help={
									shown.avatarStyle === 'critter'
										? 'Generated from the bot’s name using Chara’s Critter theme.'
										: undefined
								}
								data={{ 'data-terminay-bot-avatar-style-choice': 'true' }}
							/>
							{shown.avatarStyle === 'character' ? (
								<>
									<Field
										label="Character"
										value={avatar.value}
										placeholder={initialOf(name.value || saved.name)}
										maxLength={8}
										onChange={avatar.onChange}
										onBlur={avatar.onBlur}
										error={avatar.error}
										retry={avatar.retry}
										data={{ 'data-terminay-bot-profile': 'avatar' }}
									/>
									<Choice
										label="Colour"
										value={shown.colour}
										options={COLOURS.map((colour) => ({
											value: colour.value,
											label: colour.label,
											mark: <Swatch colour={colour.value} />,
										}))}
										onChange={(colour) => choose({ colour })}
										error={refused('colour', colourLabel(savedChoices.colour))}
										data={{ 'data-terminay-bot-profile': 'colour' }}
									/>
								</>
							) : null}
							<Field
								label="Description"
								value={description.value}
								maxLength={MAX_DESCRIPTION}
								placeholder="What this bot is for"
								onChange={description.onChange}
								onBlur={description.onBlur}
								error={description.error}
								retry={description.retry}
								data={{ 'data-terminay-bot-profile': 'description' }}
							/>
							<Field
								label="Instructions"
								rows={6}
								value={instructions.value}
								placeholder="How this bot should work. Given to the agent at the start of every session."
								onChange={instructions.onChange}
								onBlur={instructions.onBlur}
								error={instructions.error}
								retry={instructions.retry}
								help={`${bytes.toLocaleString()} of 32,768 bytes. Saved when you leave the field. Pinned memories follow them in each session’s context.`}
								data={{ 'data-terminay-bot-profile': 'instructions' }}
							/>
						</Form>
					</Section>
				</div>
				<Section title="Behaviour">
					<Form card label="Behaviour">
						<SwitchRow
							label="Investigate failures"
							detail="When a session, trigger run or trigger check fails, the bot starts a session to find out why. At most six an hour."
							checked={shown.investigateFailures}
							onChange={(investigateFailures) =>
								choose({ investigateFailures })
							}
							error={refused(
								'investigateFailures',
								onOff(savedChoices.investigateFailures),
							)}
							data={{ 'data-terminay-bot-investigate-failures': 'true' }}
						/>
						<SwitchRow
							label="Remember rules"
							detail="After each message you send, a small separate session on the bot’s own sign-in checks it for a rule to keep, and adds any rule it finds to the bot’s memory index."
							checked={rememberUnavailable === undefined && shown.rememberRules}
							onChange={(rememberRules) => choose({ rememberRules })}
							error={refused(
								'rememberRules',
								onOff(savedChoices.rememberRules),
							)}
							off={
								rememberUnavailable === undefined
									? undefined
									: `Unavailable: ${rememberUnavailable}`
							}
							data={{
								'data-terminay-bot-remember-rules':
									rememberUnavailable === undefined ? 'true' : 'unavailable',
							}}
						/>
						<CardPart
							help="Profile saves as you change it. Changes apply to sessions that start after them."
							data={{ 'data-terminay-bot-profile-applies': 'true' }}
						/>
					</Form>
				</Section>
				<DeleteBot server={server} bot={bot} onDeleted={onDeleted} />
			</div>
		</Body>
	);
}

function Swatch({ colour }: Readonly<{ colour: string }>) {
	return (
		<span className="bots-profile__swatch" style={{ background: colour }} />
	);
}

function DeleteBot({
	server,
	bot,
	onDeleted,
}: Readonly<{
	server: ServerBots;
	bot: BotProfile;
	onDeleted: (warning?: string) => void;
}>) {
	const confirm = useConfirm();
	const [deleteHome, setDeleteHome] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();

	const remove = async () => {
		if (busy) return;
		setBusy(true);
		setError(undefined);
		// Containers the bot started through the engine socket outlive it.
		const siblings = await server.environment
			.containers(bot.id)
			.then((list) => list.length)
			.catch(() => 0);
		const kept =
			siblings === 0
				? ''
				: ` ${bot.name} started ${siblings} container${siblings === 1 ? '' : 's'} through the engine socket. ${siblings === 1 ? 'It keeps' : 'They keep'} running.`;
		const yes = await confirm({
			title: `Delete ${bot.name}?`,
			body: `This ends its running session, then removes its container, network, triggers and session history. ${
				deleteHome
					? 'Its home volume, with its files and memories, is deleted too.'
					: 'Its home volume, with its files and memories, is kept.'
			}${kept}`,
			verb: deleteHome ? 'Delete bot and home' : 'Delete bot, keep home',
		});
		if (!yes) {
			setBusy(false);
			return;
		}
		server.client
			.remove(bot.id, deleteHome, true)
			.then((result) => {
				if (result?.warning) server.reportWarning?.(result.warning);
				onDeleted();
				server.refresh();
			})
			.catch((cause: unknown) => {
				setError(refusalText(cause));
				setBusy(false);
			});
	};

	return (
		<Section title="Delete">
			<Form card label="Delete">
				<SwitchRow
					label="Also delete its home volume"
					detail="Its files and memories. Left off, they are kept on the server."
					checked={deleteHome}
					onChange={setDeleteHome}
					data={{ 'data-terminay-bot-delete-home': 'true' }}
				/>
				<Row
					title="Delete this bot"
					detail="Ends its running session, then removes its container, network, triggers and session history."
					wrap
					action={
						<Button
							kind="danger"
							busy={busy}
							onClick={() => void remove()}
							data-terminay-bot-delete="true"
						>
							Delete…
						</Button>
					}
				/>
				{error ? (
					<Banner
						role="alert"
						title={`${bot.name} was not deleted`}
						detail={error}
					/>
				) : null}
			</Form>
		</Section>
	);
}
