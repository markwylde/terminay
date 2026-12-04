/**
 * A bot's environment: Overview, Files, Shell, Desktop, and Containers.
 */

import {
	Banner,
	Body,
	Button,
	CardPart,
	Code,
	EmptyState,
	Form,
	formatDuration,
	formatFull,
	formatSize,
	Icon,
	type LucideIcon,
	MenuButton,
	Placeholder,
	Row,
	Section,
	STATUSES,
	Status,
	StatusDot,
	type StatusName,
	useConfirm,
} from '@terminay/design-system';
import type {
	BotEnvironmentOverview,
	BotProfile,
	BotSiblingContainer,
} from '@terminay/protocol';
import { Boxes, FolderOpen, Monitor, SquareTerminal } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BotDesktopView } from './BotDesktopView';
import { EnvironmentSettingsCard } from './BotEnvironmentSettings';
import { BotFilesView } from './BotFilesView';
import { BotMachineGate } from './BotMachineGate';
import { BotShellView } from './BotShellView';
import {
	ENVIRONMENT_STATUS,
	SESSION_STATUS,
	sessionTitle,
	shortAge,
	withPreviousUsage,
} from './botsModel';
import { refusalText, type ServerBots } from './useServerBots';

export const BOT_ENVIRONMENT_TABS = [
	'overview',
	'files',
	'shell',
	'desktop',
	'containers',
] as const;
export type BotEnvironmentSubTab = (typeof BOT_ENVIRONMENT_TABS)[number];
export const BOT_ENVIRONMENT_TAB_LABELS: Readonly<
	Record<BotEnvironmentSubTab, string>
> = {
	overview: 'Overview',
	files: 'Files',
	shell: 'Shell',
	desktop: 'Desktop',
	containers: 'Containers',
};

export function formatBytes(bytes: number | null): string {
	return bytes === null ? '—' : formatSize(bytes);
}

export function formatUptime(ms: number): string {
	return ms <= 0 ? '—' : formatDuration(ms);
}

/** The protocol carries the engine's port bindings as JSON. Never display that wire format. */
function containerPorts(value: string): string[] {
	try {
		const ports: unknown = JSON.parse(value || '{}');
		if (!ports || typeof ports !== 'object' || Array.isArray(ports)) return [];
		const result = new Set<string>();
		for (const [port, bindings] of Object.entries(ports)) {
			const target = port.replace(/\/tcp$/, '');
			if (!Array.isArray(bindings) || bindings.length === 0) {
				result.add(`${port} (internal)`);
				continue;
			}
			for (const binding of bindings) {
				if (!binding || typeof binding.HostPort !== 'string') continue;
				const ip = typeof binding.HostIp === 'string' ? binding.HostIp : '';
				const host = ['', '0.0.0.0', '::'].includes(ip)
					? binding.HostPort
					: `${ip.includes(':') ? `[${ip}]` : ip}:${binding.HostPort}`;
				result.add(`${host} → ${target}`);
			}
		}
		return [...result];
	} catch {
		return ['Unavailable'];
	}
}

function containerAge(createdAt: string): string {
	const date = Date.parse(createdAt);
	if (!Number.isFinite(date)) return 'Unknown';
	return shortAge(date, Date.now());
}

/** The views opened from the Overview's rows, in the order they are listed. */
const USE_ROWS: readonly Readonly<{
	key: Exclude<BotEnvironmentSubTab, 'overview'>;
	icon: LucideIcon;
	detail: string;
	/** Said instead while the machine is not running, where that matters. */
	stopped?: string;
}>[] = [
	{
		key: 'desktop',
		icon: Monitor,
		detail: 'Watch what the bot sees',
		stopped: 'Needs the machine running. Open it to start the machine.',
	},
	{
		key: 'shell',
		icon: SquareTerminal,
		detail: 'A terminal inside the machine',
		stopped: 'Needs the machine running. Open it to start the machine.',
	},
	{ key: 'files', icon: FolderOpen, detail: 'The bot’s home folder' },
	{
		key: 'containers',
		icon: Boxes,
		detail: 'Containers the bot started through its engine proxy',
	},
];

/** A status word with its detail, as one line of text. */
function statusWords(
	status: Readonly<{ status: StatusName; detail?: string }>,
): string {
	return status.detail
		? `${STATUSES[status.status]}, ${status.detail}`
		: STATUSES[status.status];
}

export function BotEnvironmentPanel({
	server,
	bot,
	tab,
	onTabChange,
	visible,
}: Readonly<{
	server: ServerBots;
	bot: BotProfile;
	tab: BotEnvironmentSubTab;
	onTabChange: (tab: BotEnvironmentSubTab) => void;
	visible: boolean;
}>) {
	return (
		<div className="bots-env" data-terminay-bot-panel="environment">
			{tab === 'overview' ? (
				<OverviewView
					server={server}
					bot={bot}
					onTabChange={onTabChange}
					visible={visible}
				/>
			) : tab === 'files' ? (
				<BotFilesView server={server} bot={bot} />
			) : tab === 'shell' ? (
				<BotMachineGate server={server} bot={bot} view="shell">
					<BotShellView server={server} bot={bot} visible={visible} />
				</BotMachineGate>
			) : tab === 'desktop' ? (
				<BotMachineGate server={server} bot={bot} view="desktop">
					<BotDesktopView server={server} bot={bot} visible={visible} />
				</BotMachineGate>
			) : (
				<ContainersView
					server={server}
					bot={bot}
					onOverview={() => onTabChange('overview')}
				/>
			)}
		</div>
	);
}

type Problem = Readonly<{ title: string; detail: string }>;

function OverviewView({
	server,
	bot,
	onTabChange,
	visible,
}: Readonly<{
	server: ServerBots;
	bot: BotProfile;
	onTabChange: (tab: BotEnvironmentSubTab) => void;
	visible: boolean;
}>) {
	const confirm = useConfirm();
	const [overview, setOverview] = useState<BotEnvironmentOverview>();
	const [error, setError] = useState<Problem>();
	const [busy, setBusy] = useState<string>();
	const sessions = server.sessions.get(bot.id) ?? [];
	const running = sessions.some(
		(s) => s.state === 'running' || s.state === 'needs-you',
	);

	const [usageLoading, setUsageLoading] = useState(false);
	const generation = useRef(0);

	// The Overview first reads state only, which is quick, and renders. CPU,
	// memory, home size, and the log follow in a full read, which happens only
	// when the Overview opens and on Refresh, never on a timer or a lifecycle
	// change (bot-engine-recovery). Each load supersedes the ones before it,
	// and within a load the full read wins over a slower state read.
	const load = useCallback(
		(full: boolean) => {
			const current = ++generation.current;
			const stale = () => current !== generation.current;
			let fullLanded = false;
			let fullFailed = false;
			setUsageLoading(full);
			server.environment
				.overview(bot.id, {}, { usage: false })
				.then((next) => {
					if (stale() || fullLanded) return;
					setOverview((previous) => withPreviousUsage(previous, next));
					if (!fullFailed) setError(undefined);
				})
				.catch((cause: unknown) => {
					if (!stale() && !fullLanded)
						setError({
							title: 'The machine’s state could not be read',
							detail: refusalText(cause),
						});
				});
			if (!full) return;
			server.environment
				.overview(bot.id)
				.then((next) => {
					if (stale()) return;
					fullLanded = true;
					setOverview(next);
					setError(undefined);
				})
				.catch((cause: unknown) => {
					if (stale()) return;
					fullFailed = true;
					setOverview((previous) =>
						previous === undefined
							? previous
							: {
									...previous,
									cpuPercent: null,
									memoryBytes: null,
									homeBytes: null,
									log: '',
									usageRead: false,
								},
					);
					setError({
						title: 'The machine’s usage could not be read',
						detail: refusalText(cause),
					});
				})
				.finally(() => {
					if (!stale()) setUsageLoading(false);
				});
		},
		[server.environment, bot.id],
	);
	const measure = useCallback(() => load(true), [load]);
	useEffect(measure, [measure]);

	// Lifecycle changes move the projection's environment state: re-read
	// state only.
	const projected = server.environments.get(bot.id);
	useEffect(() => {
		if (overview !== undefined && projected !== overview.state) load(false);
	}, [projected]);
	// The settings tab stays open behind the chat, where a run may update the
	// machine without changing its state: re-read it when the tab comes back.
	const shown = useRef(visible);
	useEffect(() => {
		if (visible && !shown.current) load(false);
		shown.current = visible;
	}, [visible, load]);

	const lifecycle = (
		action: 'start' | 'stop' | 'restart' | 'recreate',
		confirmed = false,
	) => {
		setBusy(action);
		setError(undefined);
		server.environment
			.lifecycle(bot.id, action, { confirmed })
			.then(() => {
				server.refreshBot(bot.id);
				load(false);
			})
			.catch((cause: unknown) =>
				setError({
					title: `The machine did not ${action}`,
					detail: refusalText(cause),
				}),
			)
			.finally(() => setBusy(undefined));
	};
	// Stopping or recreating under a running session ends it, so that asks.
	const ask = async (action: 'stop' | 'recreate') => {
		if (
			running &&
			!(await confirm({
				title:
					action === 'stop' ? `Stop ${bot.name}?` : `Recreate ${bot.name}?`,
				body: `A session is running. ${
					action === 'stop' ? 'Stopping' : 'Recreating'
				} ends it, and ends every process in the container.${
					action === 'recreate' ? ' The home volume is kept.' : ''
				}`,
				verb: action === 'stop' ? 'Stop' : 'Recreate',
			}))
		)
			return;
		lifecycle(action, true);
	};

	if (overview === undefined)
		return (
			<Body>
				{error ? (
					<Banner role="alert" title={error.title} detail={error.detail} />
				) : (
					<Placeholder rows={3} two mark waitingFor="Reading the environment" />
				)}
			</Body>
		);

	// Figures not yet read show as being read, not as blank.
	const reading = usageLoading && overview.usageRead === false;
	const figure = (value: string) => (reading ? 'Reading…' : value);
	const state = overview.state;
	const up = state === 'running';
	const missing = state === 'not-created';
	const settling = state === 'starting' || state === 'building';
	// The one action that brings the machine up, named for what it will do.
	const startLabel =
		busy === 'start' || settling
			? missing || state === 'building'
				? 'Creating…'
				: 'Starting…'
			: missing
				? 'Create environment'
				: state === 'failed'
					? 'Try again'
					: 'Start';
	const busyReason =
		busy === undefined ? undefined : 'Another action is still running';
	const activity = [...sessions]
		.sort((a, b) => b.startedAt - a.startedAt)
		.slice(0, 6);
	const hint = up
		? undefined
		: settling
			? 'Getting ready…'
			: missing
				? 'Create it to use the desktop and shell. Sessions also create it when they start, and files work without it.'
				: state === 'failed'
					? 'Try again, or recreate it from the current image. The home is kept.'
					: 'Start it to use the desktop and shell. Files work while it is stopped.';
	return (
		<Body>
			<div data-terminay-bot-env-state={state}>
				{error ? (
					<Banner role="alert" title={error.title} detail={error.detail} />
				) : null}
				{!overview.current && up ? (
					<Banner
						title="An update is ready"
						detail="It installs before the next run, while no shell or desktop is open. The home volume is kept."
						action={{
							label: 'Update now',
							onPress: () => void ask('recreate'),
						}}
						data={{ 'data-terminay-bot-env-outdated': 'true' }}
					/>
				) : null}
				{overview.limitsChangePending ? (
					<Banner
						title="The new limits apply when the container is recreated"
						action={{
							label: 'Recreate now',
							onPress: () => void ask('recreate'),
						}}
						data={{ 'data-terminay-bot-env-pending': 'true' }}
					/>
				) : null}
				<Section title="Machine">
					<Form card label="Machine">
						<Row
							mark={<Icon of={Monitor} />}
							title={`${bot.name}’s machine`}
							wrap
							detail={
								<>
									<Status
										status={ENVIRONMENT_STATUS[state].status}
										detail={ENVIRONMENT_STATUS[state].detail}
									/>
									{up
										? reading
											? ` · Up ${formatUptime(overview.uptimeMs)} · reading usage…`
											: ` · Up ${formatUptime(overview.uptimeMs)} · ${
													overview.cpuPercent === null
														? '—'
														: `${overview.cpuPercent.toFixed(0)}%`
												} CPU · ${formatBytes(overview.memoryBytes)} memory`
										: null}
								</>
							}
							action={
								<>
									{up ? (
										<Button
											off={busy !== undefined}
											onClick={() => void ask('stop')}
											data-terminay-bot-env-action="stop"
										>
											Stop
										</Button>
									) : (
										<Button
											kind="primary"
											off={busy !== undefined || settling}
											onClick={() => lifecycle('start')}
											data-terminay-bot-env-action="start"
										>
											{startLabel}
										</Button>
									)}
									<MenuButton
										label="Machine actions"
										data={{ 'data-terminay-bot-env-actions': 'true' }}
										items={[
											...(missing
												? [
														{
															id: 'create',
															label: 'Create environment',
															off: busyReason,
															onSelect: () => lifecycle('start'),
															data: {
																'data-terminay-bot-env-action': 'create',
															} as const,
														},
													]
												: []),
											{
												id: 'restart',
												label: 'Restart',
												off: up ? busyReason : 'Needs a running machine',
												onSelect: () => lifecycle('restart', true),
												data: { 'data-terminay-bot-env-action': 'restart' },
											},
											{
												id: 'recreate',
												label: running ? 'Recreate…' : 'Recreate',
												detail:
													'From the current image. The home volume is kept',
												off: missing ? 'Nothing to recreate yet' : busyReason,
												onSelect: () => void ask('recreate'),
												data: { 'data-terminay-bot-env-action': 'recreate' },
											},
										]}
									>
										Actions
									</MenuButton>
								</>
							}
						/>
						{hint ? <CardPart help={hint} /> : null}
					</Form>
				</Section>
				<Section title="Use it">
					<Form card label="Use it">
						{USE_ROWS.map((use) => (
							<Row
								key={use.key}
								mark={<Icon of={use.icon} />}
								title={BOT_ENVIRONMENT_TAB_LABELS[use.key]}
								detail={!up && use.stopped ? use.stopped : use.detail}
								end="next"
								onPress={() => onTabChange(use.key)}
								pressData={{
									'data-terminay-bot-env-tab': use.key,
									'data-terminay-bot-env-use': use.key,
								}}
							/>
						))}
					</Form>
				</Section>
				<Section title="Activity">
					<Form card label="Activity">
						{activity.length === 0 ? (
							<EmptyState text="No sessions yet." />
						) : (
							activity.map((session) => (
								<Row
									key={session.id}
									mark={
										<StatusDot status={SESSION_STATUS[session.state].status} />
									}
									title={sessionTitle(session)}
									detail={`${statusWords(SESSION_STATUS[session.state])} · ${shortAge(session.startedAt, Date.now())}`}
								/>
							))
						)}
					</Form>
				</Section>
				<Section title="Usage">
					<Form card label="Usage">
						<Row
							title="CPU"
							value={figure(
								overview.cpuPercent === null
									? '—'
									: `${overview.cpuPercent.toFixed(1)}%`,
							)}
						/>
						<Row
							title="Memory"
							value={figure(formatBytes(overview.memoryBytes))}
						/>
						<Row
							title="Home size"
							value={figure(formatBytes(overview.homeBytes))}
						/>
						<Row
							title="Read"
							detail={formatFull(overview.sampledAt)}
							action={
								<Button
									off={usageLoading}
									onClick={measure}
									data-terminay-bot-env-refresh="true"
								>
									Refresh
								</Button>
							}
						/>
					</Form>
				</Section>
				<Section title="Details">
					<Form card label="Details">
						<Row
							title="Image"
							wrap
							detail={
								<span className="bots-mono">
									{overview.image || '—'}
									{overview.current ? '' : ' · out of date'}
								</span>
							}
						/>
						<Row
							title="Home volume"
							wrap
							detail={<span className="bots-mono">{overview.homeVolume}</span>}
						/>
						<Row
							title="Limits"
							wrap
							detail={`${overview.limits.cpus} CPU · ${formatBytes(
								overview.limits.memoryBytes,
							)} · ${overview.limits.pids} processes${
								overview.limitsEnforced ? '' : ' (not enforced by this engine)'
							}`}
						/>
						<Row
							title="Engine socket"
							detail={
								overview.engineSocket === 'proxy'
									? 'Proxied'
									: overview.engineSocket === 'not-created'
										? 'Available when started'
										: 'Recreate to enable proxy'
							}
						/>
					</Form>
				</Section>
				<EnvironmentSettingsCard
					server={server}
					bot={bot}
					reloadKey={overview.sampledAt}
					onSaved={() => load(false)}
				/>
				<Section title="Recent log">
					<Form card label="Recent log">
						<CardPart data={{ 'data-terminay-bot-env-log': 'true' }}>
							<Code>
								{reading
									? 'Reading the log…'
									: overview.usageRead === false
										? 'The log could not be read.'
										: overview.log.length === 0
											? 'No output yet.'
											: overview.log}
							</Code>
						</CardPart>
					</Form>
				</Section>
			</div>
		</Body>
	);
}

/** A container's state as one of the eight status words. */
function containerStatus(
	state: string,
): Readonly<{ status: StatusName; detail?: string }> {
	if (state === 'running') return { status: 'working' };
	return state === 'exited' || state === 'stopped'
		? { status: 'stopped' }
		: { status: 'stopped', detail: state };
}

function ContainersView({
	server,
	bot,
	onOverview,
}: Readonly<{ server: ServerBots; bot: BotProfile; onOverview: () => void }>) {
	const confirm = useConfirm();
	const [list, setList] = useState<readonly BotSiblingContainer[]>();
	const [socketMode, setSocketMode] =
		useState<BotEnvironmentOverview['engineSocket']>();
	const [error, setError] = useState<string>();
	const [logs, setLogs] = useState<{ name: string; text: string }>();

	const load = useCallback(() => {
		Promise.all([
			server.environment.containers(bot.id),
			server.environment.overview(bot.id, {}, { usage: false }),
		])
			.then(([containers, overview]) => {
				setList(containers);
				setSocketMode(overview.engineSocket);
				setError(undefined);
			})
			.catch((cause: unknown) => setError(refusalText(cause)));
	}, [server.environment, bot.id]);
	useEffect(load, [load]);

	const act = (
		container: BotSiblingContainer,
		action: 'start' | 'stop' | 'restart' | 'logs' | 'remove',
	) => {
		setError(undefined);
		server.environment
			.containerAction(bot.id, container.id, action, action === 'remove')
			.then((result) => {
				if (action === 'logs')
					setLogs({ name: container.name, text: result ?? '' });
				else load();
			})
			.catch((cause: unknown) => setError(refusalText(cause)));
	};
	const remove = async (container: BotSiblingContainer) => {
		if (
			await confirm({
				title: `Remove ${container.name}?`,
				body: 'The container is removed with everything in it that is not on a volume. This cannot be undone.',
				verb: 'Remove',
				danger: true,
			})
		)
			act(container, 'remove');
	};

	return (
		<Body>
			<div data-terminay-bot-env-containers="true">
				{error ? (
					<Banner
						role="alert"
						title="The containers could not be read or changed"
						detail={error}
					/>
				) : null}
				{socketMode === 'recreate-required' ? (
					<Banner
						title="Recreate to enable the engine proxy"
						detail="This container needs an update before it can use the shared engine with automatic workload attribution. Its home and sign-in are kept."
						action={{
							label: 'Open environment overview',
							onPress: onOverview,
						}}
						data={{ 'data-terminay-bot-proxy-pending': 'true' }}
					/>
				) : null}
				<Section title="Containers">
					<Form card label="Containers">
						<Row
							wrap
							title="Containers created through this bot’s engine proxy"
							detail="The bot can also control other containers on the shared engine."
							action={<Button onClick={load}>Refresh</Button>}
						/>
						{list === undefined ? (
							<Placeholder rows={2} two mark waitingFor="Loading containers" />
						) : list.length === 0 ? (
							<EmptyState text="No containers yet." />
						) : (
							// biome-ignore lint/a11y/useSemanticElements: the rows are the shared Row, which is not a list item.
							<div role="list" aria-label="Bot containers">
								{list.map((container) => {
									const ports = containerPorts(container.ports);
									const isRunning = container.state === 'running';
									const status = containerStatus(container.state);
									const created = Date.parse(container.createdAt);
									return (
										<Row
											key={container.id}
											role="listitem"
											data-terminay-bot-sibling={container.id}
											mark={<StatusDot status={status.status} />}
											wrap
											title={
												<span
													title={container.name}
													data-terminay-bot-sibling-name="true"
												>
													{container.name}
												</span>
											}
											detail={
												<>
													<span className="bots-mono" title={container.image}>
														{container.image}
													</span>
													<br />
													{statusWords(status)}
													{' · Ports: '}
													{ports.length ? (
														ports.map((port, index) => (
															<span key={port}>
																{index > 0 ? ', ' : ''}
																<span
																	className="bots-mono"
																	title="Host → container"
																	data-terminay-bot-sibling-port="true"
																>
																	{port}
																</span>
															</span>
														))
													) : (
														<span>None published</span>
													)}
													{' · Created '}
													<time
														dateTime={container.createdAt || undefined}
														title={
															Number.isFinite(created)
																? formatFull(created)
																: undefined
														}
													>
														{containerAge(container.createdAt)}
													</time>
												</>
											}
											action={
												<>
													<Button
														data-terminay-bot-sibling-action="toggle"
														onClick={() =>
															act(container, isRunning ? 'stop' : 'start')
														}
													>
														{isRunning ? 'Stop' : 'Start'}
													</Button>
													<MenuButton
														icon="more"
														label={`Actions for ${container.name}`}
														data={{
															'data-terminay-bot-sibling-action': 'more',
														}}
														items={[
															...(isRunning
																? [
																		{
																			id: 'restart',
																			label: 'Restart',
																			onSelect: () => act(container, 'restart'),
																		},
																	]
																: []),
															{
																id: 'logs',
																label: 'View logs',
																onSelect: () => act(container, 'logs'),
															},
															{
																id: 'remove',
																label: 'Remove…',
																danger: true,
																onSelect: () => void remove(container),
															},
														]}
													/>
												</>
											}
										/>
									);
								})}
							</div>
						)}
					</Form>
				</Section>
				{logs !== undefined ? (
					<Section title="Logs">
						<Form card label="Logs">
							<Row
								wrap
								title={logs.name}
								action={
									<Button kind="quiet" onClick={() => setLogs(undefined)}>
										Close
									</Button>
								}
							/>
							<CardPart>
								<Code>{logs.text || 'No output.'}</Code>
							</CardPart>
						</Form>
					</Section>
				) : null}
			</div>
		</Body>
	);
}
