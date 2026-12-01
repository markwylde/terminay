/**
 * A bot's Profile: who it is, which agent and model it runs, how it asks
 * permission, how it signs in, and deleting it.
 */

import { BotCredentialClient } from '@terminay/client-core';
import {
	Actions,
	Banner,
	Body,
	Button,
	CardPart,
	Choice,
	Field,
	Form,
	type Option,
	Row,
	Section,
	Status,
	SwitchRow,
	useConfirm,
} from '@terminay/design-system';
import type {
	BotApprovalMode,
	BotAvatarStyle,
	BotProfile,
	BotSignIn,
} from '@terminay/protocol';
import { useEffect, useMemo, useState } from 'react';
import { useOptionalTerminalSettings } from '../../hooks/useTerminalSettings';
import { BotAvatar } from './BotAvatar';
import { BotSignInSection } from './BotSignInSection';
import {
	botAvatarStyle,
	canInspectOtherBots,
	ENVIRONMENT_STATUS,
	hasTerminayMcpAccess,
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

type ProfileForm = Readonly<{
	name: string;
	avatar: string;
	avatarStyle: BotAvatarStyle;
	colour: string;
	description: string;
	instructions: string;
	agentId: string;
	modelId: string | null;
	approvalMode: BotApprovalMode;
	investigateFailures: boolean;
	terminayMcpAccess: boolean;
	inspectOtherBots: boolean;
	rememberRules: boolean;
}>;

function formFromBot(bot: BotProfile): ProfileForm {
	return {
		name: bot.name,
		avatar: bot.avatar,
		avatarStyle: botAvatarStyle(bot),
		colour: bot.colour,
		description: bot.description,
		instructions: bot.instructions,
		agentId: bot.agentId,
		modelId: bot.modelId,
		approvalMode: bot.approvalMode,
		investigateFailures: investigatesFailures(bot),
		terminayMcpAccess: hasTerminayMcpAccess(bot),
		inspectOtherBots: canInspectOtherBots(bot),
		rememberRules: remembersRules(bot),
	};
}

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

/** Why the form cannot be saved, if it cannot. */
export function profileProblem(form: ProfileForm): string | undefined {
	if (form.name.trim().length === 0) return 'Give the bot a name.';
	if ([...form.name.trim()].length > MAX_NAME)
		return `A name is at most ${MAX_NAME} characters.`;
	if (
		form.avatarStyle === 'character' &&
		[...form.avatar].length > 2 &&
		!/^\p{Extended_Pictographic}/u.test(form.avatar)
	)
		return 'The avatar is one emoji or one character.';
	if ([...form.description].length > MAX_DESCRIPTION)
		return `A description is at most ${MAX_DESCRIPTION} characters.`;
	if (
		new TextEncoder().encode(form.instructions).length > MAX_INSTRUCTIONS_BYTES
	)
		return 'Instructions are at most 32 KiB.';
	return undefined;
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
	const [form, setForm] = useState<ProfileForm>(() => formFromBot(bot));
	const { settings } = useOptionalTerminalSettings();
	const mcpEnabled = settings?.terminayMcp?.enabled !== false;
	const [base, setBase] = useState(bot);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const [saved, setSaved] = useState(false);
	const credentials = useMemo(
		() => new BotCredentialClient(server.transport as never),
		[server.transport],
	);
	const update = (patch: Partial<ProfileForm>) => {
		setSaved(false);
		setForm((current) => ({ ...current, ...patch }));
	};

	// Another device saved: take its values for fields this one has not
	// touched.
	useEffect(() => {
		if (bot.updatedAt === base.updatedAt) return;
		const before = formFromBot(base);
		const after = formFromBot(bot);
		setForm((current) => {
			const next: Record<string, unknown> = { ...current };
			for (const key of Object.keys(after) as (keyof ProfileForm)[])
				if (current[key] === before[key]) next[key] = after[key];
			return next as ProfileForm;
		});
		setBase(bot);
	}, [bot, base]);

	const agent = server.agents.find((a) => a.id === form.agentId);
	const autonomousOnly = agent?.autonomousOnly === true;
	// An agent that cannot turn every tool off never runs a remember pass,
	// whatever the saved value says.
	const rememberUnavailable =
		agent?.remember?.available === false ? agent.remember.reason : undefined;
	const approvalMode: BotApprovalMode = autonomousOnly
		? 'autonomous'
		: form.approvalMode;
	const problem = profileProblem(form);
	const original = formFromBot(base);
	const dirty = (Object.keys(form) as (keyof ProfileForm)[]).some((key) => {
		if (
			form.avatarStyle === 'critter' &&
			original.avatarStyle === 'critter' &&
			(key === 'avatar' || key === 'colour')
		)
			return false;
		return form[key] !== original[key];
	});

	const save = () => {
		if (problem !== undefined || busy) return;
		setBusy(true);
		setError(undefined);
		const trimmedName = form.name.trim();
		const fallbackInitial = [...trimmedName][0]?.toUpperCase() ?? '?';
		server.client
			.save({
				id: bot.id,
				name: trimmedName,
				avatarStyle: form.avatarStyle,
				avatar:
					form.avatarStyle === 'character'
						? form.avatar.trim() || fallbackInitial
						: base.avatar.trim() || fallbackInitial,
				colour: form.colour,
				description: form.description,
				instructions: form.instructions,
				agentId: form.agentId,
				modelId: form.modelId,
				approvalMode,
				investigateFailures: form.investigateFailures,
				terminayMcpAccess: form.terminayMcpAccess,
				inspectOtherBots: form.inspectOtherBots,
				rememberRules: form.rememberRules,
			})
			.then((next) => {
				setBase(next);
				setForm(formFromBot(next));
				setSaved(true);
				server.refreshBot(bot.id);
			})
			.catch((cause: unknown) => setError(refusalText(cause)))
			.finally(() => setBusy(false));
	};

	const saveSignIn = (signIn: BotSignIn) =>
		server.client
			.save({ id: bot.id, name: bot.name, agentId: bot.agentId, signIn })
			.then(() => server.refreshBot(bot.id));

	const sessions = server.sessions.get(bot.id) ?? [];
	const environment = server.environments.get(bot.id) ?? 'unknown';

	const bytes = new TextEncoder().encode(form.instructions).length;
	const status = error ? (
		<span role="alert" data-terminay-bot-profile-status="error">
			{error}
		</span>
	) : problem && dirty ? (
		<span data-terminay-bot-profile-status="problem">{problem}</span>
	) : saved ? (
		<span data-terminay-bot-profile-status="saved">
			Saved. Applies to sessions that start from now.
		</span>
	) : dirty ? (
		<span data-terminay-bot-profile-status="unsaved">Unsaved changes</span>
	) : null;

	return (
		<Body>
			<div className="bots-profile" data-terminay-bot-panel="profile">
				<div data-terminay-bot-avatar-picker="true">
					<Section title="Identity">
						<Form card label="Identity">
							<CardPart className="bots-profile__preview">
								<BotAvatar
									bot={{
										name: form.name.trim() || bot.name,
										avatar: form.avatar,
										avatarStyle: form.avatarStyle,
										colour: form.colour,
									}}
									size="xl"
								/>
								<span className="bots-profile__who">
									<b className="tds-cut">{form.name.trim() || bot.name}</b>
									<span>{form.description.trim() || 'No description yet'}</span>
								</span>
							</CardPart>
							<Field
								label="Name"
								value={form.name}
								maxLength={MAX_NAME}
								onChange={(name) => update({ name })}
								data={{ 'data-terminay-bot-profile': 'name' }}
							/>
							<Choice
								label="Avatar"
								value={form.avatarStyle}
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
								onChange={(avatarStyle) =>
									update({ avatarStyle: avatarStyle as BotAvatarStyle })
								}
								help={
									form.avatarStyle === 'critter'
										? 'Generated from the bot’s name using Chara’s Critter theme.'
										: undefined
								}
								data={{ 'data-terminay-bot-avatar-style-choice': 'true' }}
							/>
							{form.avatarStyle === 'character' ? (
								<>
									<Field
										label="Character"
										value={form.avatar}
										placeholder={[...form.name.trim()][0]?.toUpperCase() ?? 'B'}
										maxLength={8}
										onChange={(avatar) => update({ avatar })}
										data={{ 'data-terminay-bot-profile': 'avatar' }}
									/>
									<Choice
										label="Colour"
										value={form.colour}
										options={COLOURS.map((colour) => ({
											value: colour.value,
											label: colour.label,
											mark: <Swatch colour={colour.value} />,
										}))}
										onChange={(colour) => update({ colour })}
										data={{ 'data-terminay-bot-profile': 'colour' }}
									/>
								</>
							) : null}
							<Field
								label="Description"
								value={form.description}
								maxLength={MAX_DESCRIPTION}
								placeholder="What this bot is for"
								onChange={(description) => update({ description })}
								data={{ 'data-terminay-bot-profile': 'description' }}
							/>
							<Field
								label="Instructions"
								rows={6}
								value={form.instructions}
								placeholder="How this bot should work. Given to the agent at the start of every session."
								onChange={(instructions) => update({ instructions })}
								help={`${bytes.toLocaleString()} of 32,768 bytes. Pinned memories follow them in each session’s context.`}
								data={{ 'data-terminay-bot-profile': 'instructions' }}
							/>
						</Form>
					</Section>
				</div>
				<Section title="Agent">
					<Form card label="Agent">
						<AgentPicker
							agents={server.agents}
							value={form.agentId}
							savedAgentId={base.agentId}
							onChange={(agentId) =>
								// Models follow the agent: a new agent starts on Default.
								update({ agentId, modelId: null })
							}
							onBuildImage={() =>
								void server.transport
									.command('bots.image.build', {})
									.catch((cause: unknown) => setError(refusalText(cause)))
									// Show the build at once; the list refreshes until it ends.
									.finally(() => server.refreshAgents())
							}
						/>
						<Choice
							label="Model"
							value={form.modelId ?? ''}
							off={agent === undefined}
							onChange={(modelId) => update({ modelId: modelId || null })}
							data={{ 'data-terminay-bot-profile': 'model' }}
							options={[
								{
									value: '',
									label: 'Default',
									detail: 'Let the agent choose',
								},
								...(form.modelId !== null &&
								!agent?.models.some((m) => m.id === form.modelId)
									? [{ value: form.modelId, label: form.modelId }]
									: []),
								...(agent?.models.map((model) => ({
									value: model.id,
									label: model.displayName,
								})) ?? []),
							]}
							help={
								agent !== undefined && !agent.modelsAvailable
									? 'This agent did not list its models. Default lets it choose.'
									: 'Default lets the agent choose.'
							}
						/>
						<Choice
							label="Approval"
							value={approvalMode}
							onChange={(mode) =>
								update({ approvalMode: mode as BotApprovalMode })
							}
							data={{ 'data-terminay-bot-approval': approvalMode }}
							options={[
								{ value: 'autonomous', label: 'Autonomous' },
								{
									value: 'ask',
									label: 'Ask me',
									off: autonomousOnly ? AUTONOMOUS_ONLY_REASON : undefined,
								},
							]}
							help={
								<span data-terminay-bot-approval-note="true">
									{autonomousOnly
										? AUTONOMOUS_ONLY_REASON
										: approvalMode === 'autonomous'
											? 'The agent’s requests are allowed once each. It acts only inside the bot’s container.'
											: 'Each request waits for you, here and in Needs you.'}
								</span>
							}
						/>
					</Form>
				</Section>
				<Section title="Behaviour">
					<Form card label="Behaviour">
						<SwitchRow
							label="Investigate failures"
							detail="When a session, trigger run or trigger check fails, the bot starts a session to find out why. At most six an hour."
							checked={form.investigateFailures}
							onChange={(investigateFailures) =>
								update({ investigateFailures })
							}
							data={{ 'data-terminay-bot-investigate-failures': 'true' }}
						/>
						<SwitchRow
							label="Remember rules"
							detail="After each message you send, a small separate session on the bot’s own sign-in checks it for a rule to keep, and adds any rule it finds to the bot’s memory index."
							checked={rememberUnavailable === undefined && form.rememberRules}
							onChange={(rememberRules) => update({ rememberRules })}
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
						<SwitchRow
							label="Terminay MCP access"
							detail={
								<>
									Like Pixel, the bot can see and control every project,
									terminal and app setting that Terminay MCP reaches, without
									asking. Only permissions set to Never allow still stop it.
									Turning this off takes the access away at once.
									{mcpEnabled ? null : (
										<span
											className="bots-profile__warn"
											data-terminay-bot-terminay-mcp-disabled="true"
										>
											{' '}
											Terminay MCP is turned off in Settings › AI › Terminay
											MCP. This applies once it is turned on.
										</span>
									)}
								</>
							}
							checked={form.terminayMcpAccess}
							onChange={(terminayMcpAccess) => update({ terminayMcpAccess })}
							data={{ 'data-terminay-bot-terminay-mcp': 'true' }}
						/>
						<SwitchRow
							label="Inspect other bots"
							detail="The bot can read the config, sessions, output, chats and triggers of every other bot on this server, including anything written in them. It cannot change them, and never sees their sign-ins, instructions or trigger commands. Changes apply at once, to running sessions too."
							checked={form.inspectOtherBots}
							onChange={(inspectOtherBots) => update({ inspectOtherBots })}
							data={{ 'data-terminay-bot-inspect-other': 'true' }}
						/>
					</Form>
				</Section>
				<Section title="Changes">
					<Form card label="Changes">
						<Actions>
							<Button
								kind="primary"
								busy={busy}
								off={!dirty || problem !== undefined}
								onClick={save}
								data-terminay-bot-profile-save="true"
							>
								Save
							</Button>
							{dirty ? (
								<Button
									off={busy}
									onClick={() => {
										setForm(formFromBot(base));
										setError(undefined);
									}}
								>
									Revert
								</Button>
							) : null}
							<span
								className="bots-profile__status"
								data-kind={
									error || (problem && dirty)
										? 'problem'
										: saved
											? 'saved'
											: undefined
								}
							>
								{status ?? 'No unsaved changes'}
							</span>
						</Actions>
					</Form>
				</Section>
				<BotSignInSection
					server={server}
					bot={bot}
					agent={server.agents.find((a) => a.id === bot.agentId)}
					credentials={credentials}
					onSignInChange={saveSignIn}
				/>
				<div data-terminay-bot-summary="true">
					<Section title="Summary">
						<Form card label="Summary">
							<Row title="Sessions" value={sessions.length} />
							<Row title="Agent" value={agent?.displayName ?? form.agentId} />
							<Row
								title="Machine"
								value={<Status {...ENVIRONMENT_STATUS[environment]} />}
							/>
						</Form>
					</Section>
				</div>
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

function AgentPicker({
	agents,
	value,
	savedAgentId,
	onChange,
	onBuildImage,
}: Readonly<{
	agents: readonly BotAgentOption[];
	value: string;
	savedAgentId: string;
	onChange: (agentId: string) => void;
	onBuildImage: () => void;
}>) {
	const current = agents.find((a) => a.id === value);
	const options = useMemo(() => {
		const listed: Option[] = groupAgents(agents).flatMap((group) =>
			group.agents.map((agent) => ({
				value: agent.id,
				label: agent.displayName,
				group: group.extension,
				detail: `${agentStateLabel(agent.status)}${
					agent.status.action
						? ` · ${agent.status.action.label}`
						: agent.status.detail
							? ` · ${agent.status.detail}`
							: ''
				}${agent.autonomousOnly ? ' · Autonomous only' : ''}`,
			})),
		);
		// A saved agent whose extension is gone still names itself in the box.
		return listed.some((option) => option.value === value)
			? listed
			: [{ value, label: value, detail: 'Unavailable' }, ...listed];
	}, [agents, value]);
	const action = current?.status.action;
	return (
		<>
			<Choice
				label="Agent"
				value={value}
				options={options}
				onChange={onChange}
				placeholder="No installed extension offers bot agents."
				data={{
					'data-terminay-bot-profile': 'agent',
					'data-terminay-bot-agent-state':
						current?.status.state ?? 'unavailable',
				}}
				help={
					current === undefined
						? 'Unavailable'
						: current.status.state === 'ready' || action !== undefined
							? undefined
							: agentStateLabel(current.status)
				}
			/>
			{current === undefined && value === savedAgentId ? (
				<CardPart help="The extension that provided this agent is disabled or removed. The bot starts no session until you choose a ready agent." />
			) : null}
			{current !== undefined &&
			current.status.state !== 'ready' &&
			action !== undefined ? (
				<CardPart
					className="bots-profile__action"
					data={{ 'data-terminay-bot-agent-action': action.kind }}
				>
					<span>
						{agentStateLabel(current.status)}.{' '}
						{action.kind === 'build-image' ? null : action.label}
					</span>
					{action.kind === 'build-image' ? (
						<Button onClick={onBuildImage}>{action.label}</Button>
					) : null}
				</CardPart>
			) : null}
		</>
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
