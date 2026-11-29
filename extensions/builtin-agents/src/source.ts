import { createRequire } from 'node:module';
import { isAbsolute } from 'node:path';
import type {
	AgentsError,
	AllYourAgentsInstance,
	EventMeta,
	InstanceOptions,
	Provider,
	Session,
	Subagent,
} from '@markwylde/all-your-agents';
import AllYourAgents, {
	antigravityCli,
	claudeCode,
	codexCli,
	grokBuild,
	ohMyPi,
} from '@markwylde/all-your-agents';
import type {
	AgentSessionPublisher,
	AgentSessionSnapshot,
	AgentSessionSourceRuntime,
	AgentSubagentSnapshot,
} from '@terminay/extension-api';
import {
	boundedAgentText,
	defineSessionSource,
	EXTENSION_LIMITS,
} from '@terminay/extension-api';

export type HarnessDefinition = Readonly<{
	id: string;
	displayName: string;
	createProvider(): Provider;
}>;

/** The declared harnesses, each backed by exactly one library provider. */
export const HARNESSES: readonly HarnessDefinition[] = [
	{
		id: 'claude-code',
		displayName: 'Claude Code',
		createProvider: () => claudeCode(),
	},
	{ id: 'codex', displayName: 'Codex', createProvider: () => codexCli() },
	{ id: 'grok', displayName: 'Grok', createProvider: () => grokBuild() },
	{ id: 'oh-my-pi', displayName: 'oh-my-pi', createProvider: () => ohMyPi() },
	{
		id: 'antigravity',
		displayName: 'Antigravity',
		createProvider: () => antigravityCli(),
	},
];

/**
 * `waitingFor` words the library uses for a turn that has ended while background
 * work it started is still running. Nothing is asked of the user.
 */
const BACKGROUND_WAITS: ReadonlySet<string> = new Set([
	'shell',
	'monitor',
	'task',
	'subagent',
]);

export type SessionSourceOptions = {
	harnesses?: readonly HarnessDefinition[];
	/** Passed to the library as-is, except `providers`, which the enabled harnesses decide. */
	instanceOptions?: Omit<InstanceOptions, 'providers'>;
	/** Whether the library's native process-exit watch can load. */
	processWatchAvailable?: () => boolean;
};

type Tracked = {
	session: Session;
	harness: string;
	subagents: Map<string, AgentSubagentSnapshot>;
};

/**
 * Reports every live session the library sees on this machine. All detection,
 * status, titles, and subagents come from the library; this adapter only
 * bounds what crosses to the host.
 *
 * Each harness has a library instance of its own, so one that is slow, hung, or
 * broken delays only itself. Starting does not wait for any of them.
 */
export function createSessionSource(
	options: SessionSourceOptions = {},
): AgentSessionSourceRuntime {
	const harnesses = options.harnesses ?? HARNESSES;
	const processWatchAvailable =
		options.processWatchAvailable ?? libraryProcessWatchAvailable;
	// Settles once a harness's last instance has stopped. It outlives one start,
	// so starting the source again never runs two instances of a harness.
	const stopped = new Map<string, Promise<void>>();

	return defineSessionSource({
		start({ enabledHarnesses, publisher, signal, onEnabledHarnessesChanged }) {
			if (!processWatchAvailable()) {
				publisher.diagnostic({
					code: 'process-watch-degraded',
					message:
						'Native process-exit watching is unavailable; closed agents are noticed on their next file change.',
				});
			}
			const runs = new Map<string, HarnessRun>();
			const report = (): void => {
				const inState = (state: HarnessRun['state']): string[] =>
					harnesses
						.map(({ id }) => id)
						.filter((id) => runs.get(id)?.state === state);
				publisher.readiness({
					pending: inState('pending'),
					failed: inState('failed'),
				});
			};
			const scope = (enabled: readonly string[]): void => {
				for (const harness of harnesses) {
					const current = runs.get(harness.id);
					if (signal.aborted || !enabled.includes(harness.id)) {
						runs.delete(harness.id);
						current?.stop();
					} else if (current === undefined || current.state === 'failed') {
						runs.set(
							harness.id,
							launch(harness, {
								publisher,
								instanceOptions: options.instanceOptions,
								stopped,
								changed: report,
							}),
						);
					}
				}
				if (!signal.aborted) report();
			};

			const subscription = onEnabledHarnessesChanged(scope);
			signal.addEventListener(
				'abort',
				() => {
					void subscription.dispose();
					scope([]);
				},
				{ once: true },
			);
			publisher.reset([]);
			scope(enabledHarnesses);
		},
	});
}

type HarnessRun = {
	state: 'pending' | 'live' | 'failed';
	stop(): void;
};

/** Run one harness. Nothing it does can throw into, or wait on, another. */
function launch(
	harness: HarnessDefinition,
	{
		publisher,
		instanceOptions,
		stopped,
		changed,
	}: {
		publisher: AgentSessionPublisher;
		instanceOptions: SessionSourceOptions['instanceOptions'];
		stopped: Map<string, Promise<void>>;
		changed: () => void;
	},
): HarnessRun {
	const tracked = new Map<string, Tracked>();
	// Ids the host currently holds, so a removal is sent only for a session it knows.
	const published = new Set<string>();
	let ended = false;
	let aya: AllYourAgentsInstance | undefined;
	const release = (): void => {
		const instance = aya;
		aya = undefined;
		if (instance === undefined) return;
		// The library finishes a start in flight before it stops.
		stopped.set(
			harness.id,
			instance.stop().catch(() => undefined),
		);
	};
	const run: HarnessRun = {
		state: 'pending',
		stop() {
			ended = true;
			tracked.clear();
			release();
		},
	};
	const fail = (): void => {
		if (ended) return;
		run.state = 'failed';
		ended = true;
		for (const id of published) publisher.remove(id);
		published.clear();
		tracked.clear();
		release();
		changed();
	};
	const active = (): boolean => run.state === 'live' && !ended;

	const publish = (entry: Tracked): void => {
		if (!active()) return;
		const snapshot = toSnapshot(entry);
		if (snapshot) {
			published.add(snapshot.id);
			publisher.upsert(snapshot);
		} else if (published.delete(entry.session.id)) {
			publisher.remove(entry.session.id);
		}
	};

	const begin = (): void => {
		if (ended) return;
		const provider = harness.createProvider();
		let watchFailed = false;
		const watched: Provider = Object.assign(Object.create(provider), {
			id: provider.id,
			async watch(context: Parameters<Provider['watch']>[0]) {
				try {
					return await provider.watch(context);
				} catch (error) {
					watchFailed = true;
					throw error;
				}
			},
		});
		const instance = AllYourAgents({ ...instanceOptions, providers: [watched] });
		aya = instance;

		const track = (session: Session): Tracked | undefined => {
			if (session.provider !== provider.id) return undefined;
			const existing = tracked.get(session.id);
			if (existing) {
				existing.session = session;
				return existing;
			}
			const entry: Tracked = {
				session,
				harness: harness.id,
				subagents: new Map(),
			};
			tracked.set(session.id, entry);
			return entry;
		};
		const onSession = (session: Session, _meta: EventMeta): void => {
			if (ended) return;
			const entry = track(session);
			if (entry) publish(entry);
		};
		instance.on('session:create', onSession);
		instance.on('session:open', onSession);
		instance.on('session:status', onSession);
		instance.on('session:update', onSession);
		instance.on('session:activity', onSession);
		instance.on('session:close', (session: Session) => {
			tracked.delete(session.id);
			if (active() && published.delete(session.id))
				publisher.remove(session.id);
		});
		const onSubagent = (subagent: Subagent, session: Session): void => {
			if (ended) return;
			const entry = track(session);
			if (!entry) return;
			entry.subagents.set(subagent.id, toSubagent(subagent));
			publish(entry);
		};
		instance.on('subagent:start', onSubagent);
		instance.on('subagent:end', onSubagent);
		instance.on('ready', () => {
			if (ended) return;
			if (watchFailed) return fail();
			run.state = 'live';
			const sessions: AgentSessionSnapshot[] = [];
			for (const entry of tracked.values()) {
				const snapshot = toSnapshot(entry);
				if (snapshot) sessions.push(snapshot);
			}
			for (const snapshot of sessions.slice(
				0,
				EXTENSION_LIMITS.agentSessionsPerReset,
			)) {
				published.add(snapshot.id);
				publisher.upsert(snapshot);
			}
			changed();
		});
		instance.on('error', (error: AgentsError) => {
			if (ended) return;
			// Provider and listener failures carry paths and conversation text; only their kind crosses.
			publisher.diagnostic(
				error.source === 'provider'
					? {
							code: 'provider-error',
							message: `The ${error.provider} provider failed.`,
						}
					: {
							code: 'listener-error',
							message: `Handling ${error.event} failed.`,
						},
			);
		});
		instance.start().catch(fail);
	};

	const attempt = (): void => {
		try {
			begin();
		} catch {
			fail();
		}
	};
	const previous = stopped.get(harness.id);
	if (previous === undefined) attempt();
	else void previous.then(attempt);
	return run;
}

/** Only live sessions with a usable id and absolute cwd cross to the host. */
function toSnapshot({
	session,
	harness,
	subagents,
}: Tracked): AgentSessionSnapshot | undefined {
	const { pid, cwd, id } = session;
	if (pid === undefined || !Number.isSafeInteger(pid) || pid <= 0)
		return undefined;
	if (id.length === 0 || id.length > EXTENSION_LIMITS.agentSessionIdLength)
		return undefined;
	if (
		cwd === undefined ||
		!isAbsolute(cwd) ||
		cwd.length > EXTENSION_LIMITS.agentPathLength
	)
		return undefined;

	const snapshot: AgentSessionSnapshot = { id, harness, pid, cwd };
	const title = boundedAgentText(
		session.title?.trim(),
		EXTENSION_LIMITS.agentTitleLength,
	);
	if (title) snapshot.title = title;
	const model = boundedAgentText(
		session.model,
		EXTENSION_LIMITS.agentModelLength,
	);
	if (model) snapshot.model = model;
	// The library also reports `waiting` for an ended turn whose background
	// shell, monitor, task or subagent is still running. Nothing is asked of
	// the user there, so it crosses as `running`.
	const backgroundWait =
		session.status === 'waiting' &&
		session.waitingFor !== undefined &&
		BACKGROUND_WAITS.has(session.waitingFor);
	if (session.status)
		snapshot.status = backgroundWait ? 'running' : session.status;
	const waitingFor = boundedAgentText(
		backgroundWait ? undefined : session.waitingFor,
		EXTENSION_LIMITS.agentWaitingForLength,
	);
	if (waitingFor) snapshot.waitingFor = waitingFor;
	const tool = boundedAgentText(
		session.activity.tool?.name,
		EXTENSION_LIMITS.agentToolNameLength,
	);
	if (tool) snapshot.tool = tool;
	if (session.activity.lastTurn) snapshot.lastTurn = session.activity.lastTurn;
	const lastTurnEndedAt = wholeMilliseconds(session.activity.lastTurnEndedAt);
	if (lastTurnEndedAt !== undefined) snapshot.lastTurnEndedAt = lastTurnEndedAt;
	const error = boundedAgentText(
		session.activity.error,
		EXTENSION_LIMITS.agentErrorLength,
	);
	if (error) snapshot.error = error;
	if (subagents.size > 0) snapshot.subagents = boundedSubagents(subagents);
	return snapshot;
}

/**
 * The host accepts a turn end time only as whole epoch milliseconds. Some
 * harnesses (agy) record sub-millisecond precision, which is floored so the
 * end never moves later. A value that cannot be published is left out, so no
 * library timestamp can make the host refuse a publication.
 */
function wholeMilliseconds(value: number | undefined): number | undefined {
	if (value === undefined || !Number.isFinite(value)) return undefined;
	const whole = Math.floor(value);
	return whole >= 0 && whole <= Number.MAX_SAFE_INTEGER ? whole : undefined;
}

/** Keep running subagents first, then the most recently seen finished ones. */
function boundedSubagents(
	subagents: Map<string, AgentSubagentSnapshot>,
): AgentSubagentSnapshot[] {
	const all = [...subagents.values()];
	const running = all.filter((subagent) => subagent.status === 'running');
	const finished = all
		.filter((subagent) => subagent.status !== 'running')
		.reverse();
	const kept = [...running, ...finished].slice(
		0,
		EXTENSION_LIMITS.agentSubagents,
	);
	const ids = new Set(kept.map((subagent) => subagent.id));
	// A parent that did not fit is dropped from the child rather than dangling.
	return kept.map((subagent) =>
		subagent.parentId === undefined || ids.has(subagent.parentId)
			? subagent
			: {
					id: subagent.id,
					type: subagent.type,
					status: subagent.status,
					...(subagent.title ? { title: subagent.title } : {}),
				},
	);
}

function toSubagent(subagent: Subagent): AgentSubagentSnapshot {
	const snapshot: AgentSubagentSnapshot = {
		id:
			boundedAgentText(subagent.id, EXTENSION_LIMITS.agentSessionIdLength) ??
			'subagent',
		type:
			boundedAgentText(
				subagent.type,
				EXTENSION_LIMITS.agentSubagentTypeLength,
			) ?? 'agent',
		status: subagent.status,
	};
	const parentId = boundedAgentText(
		subagent.parentId,
		EXTENSION_LIMITS.agentSessionIdLength,
	);
	if (parentId) snapshot.parentId = parentId;
	const title = boundedAgentText(
		subagent.title?.trim(),
		EXTENSION_LIMITS.agentTitleLength,
	);
	if (title) snapshot.title = title;
	return snapshot;
}

/** The library loads its optional `koffi` dependency for process-exit watches. */
function libraryProcessWatchAvailable(): boolean {
	try {
		createRequire(import.meta.resolve('@markwylde/all-your-agents')).resolve(
			'koffi',
		);
		return true;
	} catch {
		return false;
	}
}
