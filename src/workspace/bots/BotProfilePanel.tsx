/**
 * A bot's Profile: who it is, which agent and model it runs, how it asks
 * permission, how it signs in, and deleting it.
 */

import { BotCredentialClient } from '@terminay/client-core';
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
	botActivity,
	botAvatarStyle,
	canInspectOtherBots,
	ENVIRONMENT_LABELS,
	hasTerminayMcpAccess,
	investigatesFailures,
	remembersRules,
} from './botsModel';
import { GroupedSelect } from './GroupedSelect';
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
	'#7cc4f5',
	'#b48cf5',
	'#f5a97c',
	'#7cf5b4',
	'#f57ca8',
	'#f5d97c',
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
	const activity = botActivity(sessions, environment);

	return (
		<div className="bots-scroll bots-cpad" data-terminay-bot-panel="profile">
			<div className="bots-form">
				<div className="bots-form__col">
					<div className="bots-form__row bots-form__row--name">
						<label className="bots-field bots-grow">
							<span>Name</span>
							<input
								value={form.name}
								maxLength={MAX_NAME}
								onChange={(event) => update({ name: event.target.value })}
								data-terminay-bot-profile="name"
							/>
						</label>
					</div>
					<div
						className="bots-avatar-picker"
						data-terminay-bot-avatar-picker="true"
					>
						<div className="bots-avatar-picker__preview">
							<BotAvatar
								bot={{
									name: form.name.trim() || bot.name,
									avatar: form.avatar,
									avatarStyle: form.avatarStyle,
									colour: form.colour,
								}}
								size="lg"
							/>
						</div>
						<div className="bots-avatar-picker__controls">
							<div className="bots-field">
								<span>Avatar</span>
								<fieldset className="bots-seg" aria-label="Avatar style">
									<button
										type="button"
										className={
											form.avatarStyle === 'critter' ? 'bots-seg--on' : ''
										}
										aria-pressed={form.avatarStyle === 'critter'}
										onClick={() => update({ avatarStyle: 'critter' })}
										data-terminay-bot-avatar-style-option="critter"
									>
										Critter
									</button>
									<button
										type="button"
										className={
											form.avatarStyle === 'character' ? 'bots-seg--on' : ''
										}
										aria-pressed={form.avatarStyle === 'character'}
										onClick={() => update({ avatarStyle: 'character' })}
										data-terminay-bot-avatar-style-option="character"
									>
										Character
									</button>
								</fieldset>
								{form.avatarStyle === 'critter' ? (
									<small className="bots-faint">
										Generated from the bot’s name using Chara’s Critter theme.
									</small>
								) : null}
							</div>
							{form.avatarStyle === 'character' ? (
								<div className="bots-avatar-picker__character">
									<label className="bots-field bots-avatar-field">
										<span>Character</span>
										<input
											value={form.avatar}
											placeholder={
												[...form.name.trim()][0]?.toUpperCase() ?? 'B'
											}
											maxLength={8}
											onChange={(event) =>
												update({ avatar: event.target.value })
											}
											data-terminay-bot-profile="avatar"
										/>
									</label>
									<fieldset className="bots-field">
										<legend>Colour</legend>
										<div className="bots-swatches">
											{COLOURS.map((colour) => (
												<button
													key={colour}
													type="button"
													className={`bots-swatch${colour === form.colour ? ' bots-swatch--on' : ''}`}
													style={{ background: colour }}
													aria-label={`Colour ${colour}`}
													aria-pressed={colour === form.colour}
													onClick={() => update({ colour })}
												/>
											))}
										</div>
									</fieldset>
								</div>
							) : null}
						</div>
					</div>
					<label className="bots-field">
						<span>Description</span>
						<input
							value={form.description}
							maxLength={MAX_DESCRIPTION}
							placeholder="What this bot is for"
							onChange={(event) => update({ description: event.target.value })}
							data-terminay-bot-profile="description"
						/>
					</label>
					<label className="bots-field">
						<span>Bio / instructions</span>
						<textarea
							value={form.instructions}
							placeholder="How this bot should work. Given to the agent at the start of every session."
							onChange={(event) => update({ instructions: event.target.value })}
							data-terminay-bot-profile="instructions"
						/>
						<small className="bots-faint">
							{new TextEncoder()
								.encode(form.instructions)
								.length.toLocaleString()}{' '}
							of 32,768 bytes. Pinned memories follow them in each session’s
							context.
						</small>
					</label>
					<div className="bots-form__row">
						<div className="bots-field">
							<span>Agent</span>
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
						</div>
						<div className="bots-field">
							<span>Model</span>
							<GroupedSelect
								label="Model"
								value={form.modelId ?? ''}
								disabled={agent === undefined}
								onChange={(modelId) => update({ modelId: modelId || null })}
								data={{ 'data-terminay-bot-profile': 'model' }}
								groups={[
									{
										options: [
											{
												value: '',
												label: 'Default',
												description: 'Let the agent choose',
											},
											...(form.modelId !== null &&
											!agent?.models.some((m) => m.id === form.modelId)
												? [{ value: form.modelId, label: form.modelId }]
												: []),
											...(agent?.models.map((model) => ({
												value: model.id,
												label: model.displayName,
											})) ?? []),
										],
									},
								]}
							/>
							<small className="bots-faint">
								{agent !== undefined && !agent.modelsAvailable
									? 'This agent did not list its models. Default lets it choose.'
									: 'Default lets the agent choose.'}
							</small>
						</div>
					</div>
					<div className="bots-form__row">
						<div className="bots-field">
							<span>Approval</span>
							<fieldset className="bots-seg" aria-label="Approval mode">
								<button
									type="button"
									className={
										approvalMode === 'autonomous' ? 'bots-seg--on' : ''
									}
									aria-pressed={approvalMode === 'autonomous'}
									onClick={() => update({ approvalMode: 'autonomous' })}
									data-terminay-bot-approval="autonomous"
								>
									Autonomous
								</button>
								<button
									type="button"
									className={approvalMode === 'ask' ? 'bots-seg--on' : ''}
									aria-pressed={approvalMode === 'ask'}
									disabled={autonomousOnly}
									onClick={() => update({ approvalMode: 'ask' })}
									data-terminay-bot-approval="ask"
								>
									Ask me
								</button>
							</fieldset>
							<small
								className="bots-faint"
								data-terminay-bot-approval-note="true"
							>
								{autonomousOnly
									? AUTONOMOUS_ONLY_REASON
									: approvalMode === 'autonomous'
										? 'The agent’s requests are allowed once each. It acts only inside the bot’s container.'
										: 'Each request waits for you, here and in Needs you.'}
							</small>
						</div>
					</div>
					<div className="bots-form__row">
						<div className="bots-field">
							<span id="bots-investigate-label">Investigate failures</span>
							<div className="bots-check">
								<button
									type="button"
									role="switch"
									aria-checked={form.investigateFailures}
									aria-labelledby="bots-investigate-label"
									className="bots-toggle"
									onClick={() =>
										update({ investigateFailures: !form.investigateFailures })
									}
									data-terminay-bot-investigate-failures="true"
								/>
							</div>
							<small className="bots-faint">
								When a session, trigger run or trigger check fails, the bot
								starts a session to find out why. At most six an hour.
							</small>
						</div>
					</div>
					<div className="bots-form__row">
						<div className="bots-field">
							<span id="bots-remember-rules-label">Remember rules</span>
							<div className="bots-check">
								<button
									type="button"
									role="switch"
									aria-checked={
										rememberUnavailable === undefined && form.rememberRules
									}
									aria-labelledby="bots-remember-rules-label"
									aria-describedby="bots-remember-rules-help"
									className="bots-toggle"
									disabled={rememberUnavailable !== undefined}
									onClick={() => update({ rememberRules: !form.rememberRules })}
									data-terminay-bot-remember-rules={
										rememberUnavailable === undefined ? 'true' : 'unavailable'
									}
								/>
							</div>
							<small id="bots-remember-rules-help" className="bots-faint">
								After each message you send, a small separate session on the
								bot’s own sign-in checks it for a rule to keep, and adds any
								rule it finds to the bot’s memory index.
							</small>
							{rememberUnavailable !== undefined ? (
								<small
									className="bots-need"
									data-terminay-bot-remember-rules-unavailable="true"
								>
									Unavailable: {rememberUnavailable}
								</small>
							) : null}
						</div>
					</div>
					<div className="bots-form__row">
						<div className="bots-field">
							<span id="bots-terminay-mcp-label">Terminay MCP access</span>
							<div className="bots-check">
								<button
									type="button"
									role="switch"
									aria-checked={form.terminayMcpAccess}
									aria-labelledby="bots-terminay-mcp-label"
									aria-describedby="bots-terminay-mcp-help"
									className="bots-toggle"
									onClick={() =>
										update({ terminayMcpAccess: !form.terminayMcpAccess })
									}
									data-terminay-bot-terminay-mcp="true"
								/>
							</div>
							<small id="bots-terminay-mcp-help" className="bots-faint">
								Like Pixel, the bot can see and control every project, terminal
								and app setting that Terminay MCP reaches, without asking. Only
								permissions set to Never Allow still stop it. Turning this off
								takes the access away at once.
							</small>
							{!mcpEnabled ? (
								<small
									className="bots-need"
									data-terminay-bot-terminay-mcp-disabled="true"
								>
									Terminay MCP is turned off in Settings › AI › Terminay MCP.
									This applies once it is turned on.
								</small>
							) : null}
						</div>
					</div>
					<div className="bots-form__row">
						<div className="bots-field">
							<span id="bots-inspect-other-label">Inspect other bots</span>
							<div className="bots-check">
								<button
									type="button"
									role="switch"
									aria-checked={form.inspectOtherBots}
									aria-labelledby="bots-inspect-other-label"
									aria-describedby="bots-inspect-other-help"
									className="bots-toggle"
									onClick={() =>
										update({ inspectOtherBots: !form.inspectOtherBots })
									}
									data-terminay-bot-inspect-other="true"
								/>
							</div>
							<small id="bots-inspect-other-help" className="bots-faint">
								The bot can read the config, sessions, output, chats and
								triggers of every other bot on this server, including anything
								written in them. It cannot change them, and never sees their
								sign-ins, instructions or trigger commands. Changes apply at
								once, to running sessions too.
							</small>
						</div>
					</div>
					<div className="bots-actionrow">
						<span className="bots-actionrow__msg">
							{error ? (
								<span className="bots-need" role="alert">
									{error}
								</span>
							) : problem && dirty ? (
								<span className="bots-need">{problem}</span>
							) : saved ? (
								<span className="bots-done">
									Saved. Applies to sessions that start from now.
								</span>
							) : dirty ? (
								<span className="bots-faint">Unsaved changes</span>
							) : null}
						</span>
						{dirty ? (
							<button
								type="button"
								className="bots-btn"
								disabled={busy}
								onClick={() => {
									setForm(formFromBot(base));
									setError(undefined);
								}}
							>
								Revert
							</button>
						) : null}
						<button
							type="button"
							className="bots-btn bots-btn--primary"
							disabled={!dirty || busy || problem !== undefined}
							onClick={save}
							data-terminay-bot-profile-save="true"
						>
							{busy ? 'Saving…' : 'Save'}
						</button>
						<DeleteBot server={server} bot={bot} onDeleted={onDeleted} />
					</div>
				</div>
				<aside className="bots-form__side">
					<section
						className="bots-card bots-side-card"
						data-terminay-bot-summary="true"
					>
						<h3 className="bots-lab">Summary</h3>
						<div className="bots-kv">
							<span>Sessions</span>
							<span>{sessions.length}</span>
						</div>
						<div className="bots-kv">
							<span>Agent</span>
							<span>{agent?.displayName ?? form.agentId}</span>
						</div>
						<div className="bots-kv">
							<span>Machine</span>
							<span
								className={`bots-chip bots-chip--small bots-chip--${activity}`}
							>
								{ENVIRONMENT_LABELS[environment]}
							</span>
						</div>
					</section>
					<section className="bots-card bots-side-card">
						<BotSignInSection
							server={server}
							bot={bot}
							agent={server.agents.find((a) => a.id === bot.agentId)}
							credentials={credentials}
							onSignInChange={saveSignIn}
						/>
					</section>
				</aside>
			</div>
		</div>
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
	const groups = useMemo(
		() =>
			groupAgents(agents).map((group) => ({
				label: group.extension,
				options: group.agents.map((agent) => ({
					value: agent.id,
					label: agent.displayName,
					description: `${agentStateLabel(agent.status)}${
						agent.status.action
							? ` · ${agent.status.action.label}`
							: agent.status.detail
								? ` · ${agent.status.detail}`
								: ''
					}${agent.autonomousOnly ? ' · Autonomous only' : ''}`,
					data: {
						'data-terminay-bot-agent-option': agent.id,
						'data-terminay-bot-agent-state': agent.status.state,
					},
				})),
			})),
		[agents],
	);
	return (
		<div className="bots-dd-wrap">
			<GroupedSelect
				label="Agent"
				value={value}
				groups={groups}
				onChange={onChange}
				empty="No installed extension offers bot agents."
				data={{ 'data-terminay-bot-profile': 'agent' }}
				display={
					<>
						{current?.displayName ?? value}
						{current === undefined ? (
							<span className="bots-need"> · Unavailable</span>
						) : current.status.state === 'ready' ? null : (
							<span className="bots-need">
								{' '}
								· {agentStateLabel(current.status)}
							</span>
						)}
					</>
				}
			/>
			{current === undefined && value === savedAgentId ? (
				<small className="bots-need">
					The extension that provided this agent is disabled or removed. The bot
					starts no session until you choose a ready agent.
				</small>
			) : null}
			{current?.status.state !== 'ready' && current?.status.action ? (
				<AgentAction agent={current} onBuildImage={onBuildImage} />
			) : null}
		</div>
	);
}

function AgentAction({
	agent,
	onBuildImage,
}: Readonly<{ agent: BotAgentOption; onBuildImage: () => void }>) {
	const action = agent.status.action;
	if (action === undefined) return null;
	return (
		<div
			className="bots-note bots-note--warn"
			data-terminay-bot-agent-action={action.kind}
		>
			{agentStateLabel(agent.status)}.{' '}
			{action.kind === 'build-image' ? (
				<button type="button" className="bots-link" onClick={onBuildImage}>
					{action.label}
				</button>
			) : (
				action.label
			)}
		</div>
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
	const [confirming, setConfirming] = useState(false);
	const [deleteHome, setDeleteHome] = useState(false);
	const [siblings, setSiblings] = useState<number>();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();

	useEffect(() => {
		if (!confirming) return;
		let live = true;
		server.environment
			.containers(bot.id)
			.then((list) => {
				if (live) setSiblings(list.length);
			})
			.catch(() => {
				if (live) setSiblings(0);
			});
		return () => {
			live = false;
		};
	}, [confirming, server.environment, bot.id]);

	return (
		<>
			<button
				type="button"
				className="bots-btn bots-btn--danger"
				onClick={() => setConfirming(true)}
				data-terminay-bot-delete="true"
			>
				Delete…
			</button>
			{confirming ? (
				<div className="bots-modal" role="presentation">
					<div
						className="bots-dialog"
						role="alertdialog"
						aria-label={`Delete ${bot.name}`}
					>
						<div className="bots-dialog__head">
							<h2>Delete {bot.name}?</h2>
						</div>
						<p className="bots-faint">
							This ends its running session, then removes its container,
							network, triggers, and session history.
						</p>
						{siblings === undefined ? null : siblings > 0 ? (
							<p data-terminay-bot-delete-siblings={siblings}>
								{bot.name} started {siblings} container
								{siblings === 1 ? '' : 's'} through the engine socket.{' '}
								{siblings === 1 ? 'It keeps' : 'They keep'} running.
							</p>
						) : null}
						<label className="bots-check">
							<input
								type="checkbox"
								checked={deleteHome}
								onChange={(event) => setDeleteHome(event.target.checked)}
								data-terminay-bot-delete-home="true"
							/>
							Also delete its home volume (files and memories)
						</label>
						{error ? <p className="bots-need">{error}</p> : null}
						<footer className="bots-dialog__foot">
							<button
								type="button"
								className="bots-btn"
								onClick={() => setConfirming(false)}
							>
								Cancel
							</button>
							<button
								type="button"
								className="bots-btn bots-btn--danger"
								disabled={busy}
								onClick={() => {
									setBusy(true);
									server.client
										.remove(bot.id, deleteHome, true)
										.then((result) => {
											if (result?.warning)
												server.reportWarning?.(result.warning);
											onDeleted();
											server.refresh();
										})
										.catch((cause: unknown) => {
											setError(refusalText(cause));
											setBusy(false);
										});
								}}
								data-terminay-bot-delete-confirm="true"
							>
								{deleteHome ? 'Delete bot and home' : 'Delete bot, keep home'}
							</button>
						</footer>
					</div>
				</div>
			) : null}
		</>
	);
}
