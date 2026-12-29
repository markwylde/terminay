/**
 * A bot's Agent tab: which agent and model it runs, how it asks permission,
 * how it signs in, and what it may reach beyond its container. Each setting
 * saves as it changes.
 */

import { BotCredentialClient } from '@terminay/client-core';
import {
	Body,
	Button,
	CardPart,
	Choice,
	Form,
	type Option,
	Section,
	SwitchRow,
} from '@terminay/design-system';
import {
	BOT_OTHER_BOTS,
	type BotApprovalMode,
	type BotDraft,
	type BotOtherBots,
	type BotProfile,
	type BotReasoningEffort,
	type BotSignIn,
	botSignInIdentity,
	botReasoningContext,
	isBotReasoningEffort,
} from '@terminay/protocol';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOptionalTerminalSettings } from '../../hooks/useTerminalSettings';
import {
	AUTONOMOUS_ONLY_REASON,
	agentStateLabel,
	groupAgents,
} from './BotProfilePanel';
import { BotSignInSection } from './BotSignInSection';
import { newestSaved, saveBotSetting } from './botSettingsSave';
import {
	hasTerminayMcpAccess,
	OTHER_BOTS_EXPLANATIONS,
	OTHER_BOTS_LABELS,
	OTHER_BOTS_MENTION_NOTE,
	otherBotsLevel,
} from './botsModel';
import { useLiveReads } from './liveReads';
import {
	type BotAgentOption,
	refusalText,
	type ServerBots,
} from './useServerBots';

/** The settings this tab saves, each on its own. */
type AgentSettings = Readonly<{
	agentId: string;
	modelId: string | null;
	reasoningEffort: BotReasoningEffort | null;
	approvalMode: BotApprovalMode;
	terminayMcpAccess: boolean;
	otherBots: BotOtherBots;
}>;

function settingsOf(bot: BotProfile): AgentSettings {
	return {
		agentId: bot.agentId,
		modelId: bot.modelId,
		reasoningEffort: bot.reasoningEffort ?? null,
		approvalMode: bot.approvalMode,
		terminayMcpAccess: hasTerminayMcpAccess(bot),
		otherBots: otherBotsLevel(bot),
	};
}

/** A refused save: which setting, and why it did not change. */
type Refusal = Readonly<{ setting: keyof AgentSettings; reason: string }>;

export function BotAgentPanel({
	server,
	bot,
}: Readonly<{ server: ServerBots; bot: BotProfile }>) {
	const { settings } = useOptionalTerminalSettings();
	const mcpEnabled = settings?.terminayMcp?.enabled !== false;
	// The newest saved profile: the projection's, or the one a save returned.
	const [saved, setSaved] = useState(() => newestSaved(bot));
	const latest = useRef(saved);
	const accept = useCallback((next: BotProfile) => {
		if (next.updatedAt < latest.current.updatedAt) return;
		latest.current = next;
		setSaved(next);
	}, []);
	useEffect(() => accept(newestSaved(bot)), [bot, accept]);
	// Saves go one at a time, shared with Profile, each built when it is
	// sent from the newest saved profile, so a later save never carries an
	// agent an earlier one is changing, and answers cannot land out of order.
	// How many changes of each setting were made, so an answer clears its
	// pending value only when no newer change of that setting is waiting.
	const changes = useRef(new Map<string, number>());
	const send = useCallback(
		(
			patch: Partial<BotDraft> | ((base: BotProfile) => Partial<BotDraft>),
		): Promise<BotProfile> =>
			saveBotSetting(server, () => latest.current, patch).then((next) => {
				accept(next);
				return next;
			}),
		[server, accept],
	);
	// Values on their way to the server, shown until it answers.
	const [pending, setPending] = useState<Partial<AgentSettings>>({});
	const [refusal, setRefusal] = useState<Refusal>();
	const [buildError, setBuildError] = useState<string>();
	const [signInSaving, setSignInSaving] = useState(false);
	const credentials = useMemo(
		() => new BotCredentialClient(server.transport as never),
		[server.transport],
	);

	const shown: AgentSettings = { ...settingsOf(saved), ...pending };
	const selected = server.agents.find((a) => a.id === shown.agentId);
	const { agent, retry, loading } = useModelChoices(server, saved, selected);
	const selectedModel =
		agent?.nativeModels && shown.modelId === 'default' ? null : shown.modelId;
	const autonomousOnly = agent?.autonomousOnly === true;
	const approvalMode: BotApprovalMode = autonomousOnly
		? 'autonomous'
		: shown.approvalMode;

	/** At the setting: its saved value, then why it did not change. */
	const refused = (setting: keyof AgentSettings, value: string) =>
		refusal?.setting === setting
			? `Still ${value}. ${refusal.reason}`
			: undefined;

	const change = (
		setting: keyof AgentSettings,
		patch: Partial<AgentSettings>,
		prepare?: (base: BotProfile) => Partial<BotDraft>,
	) => {
		setBuildError(undefined);
		setPending((current) => ({ ...current, ...patch }));
		const keys = Object.keys(patch);
		const mine = keys.map((key) => {
			const count = (changes.current.get(key) ?? 0) + 1;
			changes.current.set(key, count);
			return count;
		});
		const settle = () =>
			setPending((current) => {
				const next: Record<string, unknown> = { ...current };
				keys.forEach((key, i) => {
					if (changes.current.get(key) === mine[i]) delete next[key];
				});
				return next as Partial<AgentSettings>;
			});
		send(prepare ?? patch)
			.then(() => {
				settle();
				// A refusal stays until a later save works.
				setRefusal(undefined);
			})
			.catch((cause: unknown) => {
				// The control falls back to its saved value and says why.
				settle();
				setRefusal({ setting, reason: refusalText(cause) });
			});
	};

	const saveSignIn = (signIn: BotSignIn) => {
		setSignInSaving(true);
		return send({ signIn })
			.then(() => undefined)
			.finally(() => setSignInSaving(false));
	};

	const selectEffort = (value: string) => {
		const reasoningEffort = isBotReasoningEffort(value) ? value : null;
		const expectedReasoningContext = botReasoningContext(saved);
		change('reasoningEffort', { reasoningEffort }, (base) => {
			if (botReasoningContext(base) !== expectedReasoningContext)
				throw new Error(
					'The model or sign-in changed. Choose the reasoning level again.',
				);
			return { reasoningEffort, expectedReasoningContext };
		});
	};

	return (
		<Body>
			<div className="bots-profile" data-terminay-bot-panel="agent">
				<Section title="Agent">
					<Form card label="Agent">
						<AgentPicker
							agents={server.agents}
							value={shown.agentId}
							savedAgentId={saved.agentId}
							error={
								buildError ??
								refused('agentId', agentName(server.agents, saved.agentId))
							}
							onChange={(agentId) =>
								// Models follow the agent: a new agent starts on Default.
								change('agentId', { agentId, modelId: null })
							}
							onBuildImage={() =>
								void server.transport
									.command('bots.image.build', {})
									.catch((cause: unknown) =>
										setBuildError(
											`The bot image did not build. ${refusalText(cause)}`,
										),
									)
									// Show the build at once; the list refreshes until it ends.
									.finally(() => server.refreshAgents())
							}
						/>
						{/* A Custom Provider's models are in the Sign-in card. */}
						{saved.signIn.kind === 'custom' ? null : (
							<Choice
								label="Model"
								value={selectedModel ?? ''}
								off={agent === undefined}
								onChange={(modelId) =>
									change('modelId', { modelId: modelId || null })
								}
								error={refused('modelId', modelName(agent, saved.modelId))}
								data={{ 'data-terminay-bot-profile': 'model' }}
								options={[
									{
										value: '',
										label: 'Default',
										detail: 'Let the agent choose',
									},
									...(selectedModel !== null &&
									!agent?.models.some((m) => m.id === selectedModel)
										? [{ value: selectedModel, label: selectedModel }]
										: []),
									...(agent?.models.map((model) => ({
										value: model.id,
										label: model.displayName,
									})) ?? []),
								]}
								action={
									!loading && agent?.nativeModels && !agent.modelsAvailable
										? { label: 'Try again', onClick: retry }
										: undefined
								}
								help={
									loading
										? 'Loading models…'
										: agent !== undefined && !agent.modelsAvailable
											? 'This agent did not list its models. Default lets it choose.'
											: undefined
								}
							/>
						)}
						{saved.signIn.kind !== 'custom' && agent?.nativeModels ? (
							<ReasoningChoice
								levels={agent.models.find((model) => model.id === selectedModel)?.reasoningEfforts ?? []}
								value={shown.reasoningEffort}
								model={selectedModel}
								loading={loading}
								moving={
									pending.agentId !== undefined ||
									pending.modelId !== undefined ||
									signInSaving
								}
								failed={!agent.modelsAvailable}
								error={refused(
									'reasoningEffort',
									effortLabel(saved.reasoningEffort ?? null),
								)}
								onChange={selectEffort}
							/>
						) : null}
						<Choice
							label="Approval"
							value={approvalMode}
							onChange={(mode) =>
								change('approvalMode', {
									approvalMode: mode as BotApprovalMode,
								})
							}
							error={refused(
								'approvalMode',
								saved.approvalMode === 'ask' ? 'Ask me' : 'Autonomous',
							)}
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
											? 'Requests are allowed once each, inside the bot’s container.'
											: 'Each request waits for you, here and in Needs you.'}
								</span>
							}
						/>
					</Form>
				</Section>
				<BotSignInSection
					key={saved.agentId}
					server={server}
					bot={saved}
					agent={server.agents.find((a) => a.id === saved.agentId)}
					credentials={credentials}
					onSignInChange={saveSignIn}
					model={{
						value: shown.modelId,
						error: refused('modelId', saved.modelId ?? 'without a model'),
						onChange: (modelId) => change('modelId', { modelId }),
					}}
				/>
				<Section title="Access">
					<Form card label="Access">
						<SwitchRow
							label="Terminay MCP access"
							detail={
								<>
									Like Pixel, the bot can see and control every project,
									terminal and app setting that Terminay MCP reaches, without
									asking. Only permissions set to Never allow still stop it.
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
							checked={shown.terminayMcpAccess}
							onChange={(terminayMcpAccess) =>
								change('terminayMcpAccess', { terminayMcpAccess })
							}
							error={refused(
								'terminayMcpAccess',
								hasTerminayMcpAccess(saved) ? 'on' : 'off',
							)}
							data={{ 'data-terminay-bot-terminay-mcp': 'true' }}
						/>
						<Choice
							label="Other bots"
							value={shown.otherBots}
							onChange={(level) =>
								change('otherBots', { otherBots: level as BotOtherBots })
							}
							options={BOT_OTHER_BOTS.map((level) => ({
								value: level,
								label: OTHER_BOTS_LABELS[level],
							}))}
							help={`${OTHER_BOTS_EXPLANATIONS[shown.otherBots]} It never sees their sign-ins, instructions or trigger commands. ${OTHER_BOTS_MENTION_NOTE}`}
							error={refused(
								'otherBots',
								OTHER_BOTS_LABELS[otherBotsLevel(saved)],
							)}
							data={{ 'data-terminay-bot-other-bots': shown.otherBots }}
						/>
						<CardPart help="Turning Terminay MCP access off, or changing Other bots, applies at once, to running sessions too." />
					</Form>
				</Section>
			</div>
		</Body>
	);
}

const EFFORT_LABELS: Record<BotReasoningEffort, string> = {
	none: 'None',
	minimal: 'Minimal',
	low: 'Low',
	medium: 'Medium',
	high: 'High',
	xhigh: 'Extra high',
	max: 'Max',
	ultra: 'Ultra',
	persistent: 'Persistent',
};

function effortLabel(level: BotReasoningEffort | null) {
	return level === null ? 'Default' : EFFORT_LABELS[level];
}

function ReasoningChoice({
	levels,
	value,
	model,
	loading,
	moving,
	failed,
	error,
	onChange,
}: Readonly<{
	levels: readonly BotReasoningEffort[];
	value: BotReasoningEffort | null;
	model: string | null;
	loading: boolean;
	moving: boolean;
	failed: boolean;
	error: string | undefined;
	onChange: (value: string) => void;
}>) {
	const savedLevelIsListed = value === null || levels.includes(value);
	const hasModel = model !== null && model !== 'default';
	const stale = hasModel && !moving && !loading && !failed && !savedLevelIsListed;
	const unavailable = moving
		? 'Waiting for the Agent settings to save…'
		: !hasModel
			? 'Choose a model to set its reasoning level.'
			: loading
				? 'Loading reasoning levels…'
				: failed
					? 'Model details could not load. Try again under Model.'
					: !levels.length && !stale
						? 'This model does not list supported reasoning levels.'
						: undefined;
	const resetHelp = levels.length ? 'Choose another level or Default.' : 'Choose Default to clear it.';
	return (
		<Choice
			label="Reasoning"
			value={!savedLevelIsListed || (unavailable && value === null) ? null : (value ?? '')}
			placeholder={value === null ? 'Unavailable' : effortLabel(value)}
			off={unavailable ?? false}
			help={
				stale
					? `${effortLabel(value)} is no longer listed. ${resetHelp}`
					: 'Applies to new sessions.'
			}
			error={error}
			onChange={onChange}
			options={[
				{ value: '', label: 'Default', detail: 'Use the agent’s default' },
				...levels.map((level) => ({ value: level, label: effortLabel(level) })),
			]}
			data={{ 'data-terminay-bot-profile': 'reasoning' }}
		/>
	);
}

// Only the open Agent tab needs the CLI catalog. Never share a signed-in
// bot's choices with another bot using the same agent.
function useModelChoices(
	server: ServerBots,
	bot: BotProfile,
	agent: BotAgentOption | undefined,
) {
	const { client } = server;
	const botId = bot.id;
	const agentId =
		agent?.nativeModels &&
		bot.agentId === agent.id &&
		bot.signIn.kind !== 'custom'
			? agent.id
			: undefined;
	const signInKey = botSignInIdentity(bot.signIn);
	// A copy or re-login can change the device catalog without changing sign-in kind.
	const deviceRevision =
		bot.signIn.kind === 'device' ? bot.deviceSignInRevision : undefined;
	const [catalog, setCatalog] = useState<{
		botId: string;
		agentId: string;
		signInKey: string;
		deviceRevision: number | undefined;
		modelsAvailable: boolean;
		models: BotAgentOption['models'];
	}>();
	const read = useCallback(async () => {
		if (!agentId) return undefined;
		const result = await client.models(botId, { deadlineMs: 20_000 });
		if (agentId !== result.agentId) return undefined;
		return {
			botId,
			agentId,
			signInKey,
			deviceRevision,
			modelsAvailable: result.available,
			models: result.value,
		};
	}, [client, botId, agentId, signInKey, deviceRevision]);
	const retry = useLiveReads(
		read,
		setCatalog,
		() =>
			setCatalog(
				agentId
					? {
							botId,
							agentId,
							signInKey,
							deviceRevision,
							modelsAvailable: false,
							models: [],
						}
					: undefined,
			),
		[
			server.environments.get(botId),
			agent?.status.state,
			agent?.status.detail,
		].join('/'),
	);
	const current =
		agentId &&
		catalog?.botId === botId &&
		catalog.agentId === agentId &&
		catalog.signInKey === signInKey &&
		catalog.deviceRevision === deviceRevision
			? catalog
			: undefined;
	return {
		agent:
			agent && current
				? {
						...agent,
						modelsAvailable: current.modelsAvailable,
						models: current.models,
					}
				: agent,
		loading: !!agentId && !current,
		retry,
	};
}

function agentName(agents: readonly BotAgentOption[], id: string): string {
	return agents.find((a) => a.id === id)?.displayName ?? id;
}

function modelName(
	agent: BotAgentOption | undefined,
	id: string | null,
): string {
	if (id === null) return 'Default';
	return agent?.models.find((m) => m.id === id)?.displayName ?? id;
}

function AgentPicker({
	agents,
	value,
	savedAgentId,
	error,
	onChange,
	onBuildImage,
}: Readonly<{
	agents: readonly BotAgentOption[];
	value: string;
	savedAgentId: string;
	error: string | undefined;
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
				error={error}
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
							? 'Changes apply to sessions that start after them.'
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
