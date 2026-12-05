import {
	type AgentSessionSourceContribution,
	validateAgentSessionSourceReadiness,
} from '@terminay/extension-api';
import type { AgentStatusService } from '../activity/agentService.js';
import type {
	TerminalProgramStatusListener,
	TerminalProgramStatusRelay,
} from '../activity/programStatusRelay.js';
import type { SessionSourceBridge } from '../activity/sessionSourceBridge.js';
import type { ExtensionHostManager } from './manager.js';
import type { ExtensionAgentBroker } from './types.js';

/**
 * Per-harness switches, keyed `<sourceId>/<harnessId>`. A missing key means
 * on. This is the `agentIntegration.harnesses` server setting.
 */
export type AgentHarnessSwitches = Readonly<Record<string, boolean>>;

/** What a source is doing, as Extensions shows it. */
export interface SessionSourceStatus {
	readonly state: 'starting' | 'live' | 'reconnecting';
	/** Enabled harnesses still catching up. */
	readonly pending: readonly string[];
	/** Enabled harnesses that could not start. */
	readonly failed: readonly string[];
}

export interface SessionSourceSupervisorOptions {
	readonly bridge: SessionSourceBridge;
	readonly agents: AgentStatusService;
	readonly harnessSwitches?: AgentHarnessSwitches;
	/** An attempt that failed. The source is tried again. */
	readonly onStartFailure?: (sourceId: string, error: unknown) => void;
	/** Whether every wanted harness is being observed. Told only of changes. */
	readonly onSettledChange?: (settled: boolean) => void;
	readonly setTimeout?: (handler: () => void, milliseconds: number) => unknown;
	readonly clearTimeout?: (handle: unknown) => void;
}

/** Retries are bounded by attempt count (ADR-0028, ADR-0154). */
const MAX_RETRIES = 20;
const FIRST_RETRY_MS = 1_000;
const LONGEST_RETRY_MS = 60_000;

interface SupervisedSource {
	readonly extensionId: string;
	readonly contribution: AgentSessionSourceContribution;
	enabled: readonly string[];
	/** As shown: `reconnecting` from a failure until live again. */
	state: SessionSourceStatus['state'];
	/** Whether an attempt is under way or the source is live. */
	running: boolean;
	/** Changes with every attempt and every end, so late results are ignored. */
	attempt: number;
	retries: number;
	harnessRetries: number;
	timer: unknown;
	pending: readonly string[];
	failed: readonly string[];
	/** Readiness reports are applied in the order they arrived. */
	reports: Promise<unknown>;
}

/**
 * Starts every registered session source while agent status is on, and stops
 * them all when it is switched off, so no source keeps a watch for a disabled
 * feature. It also delivers the per-harness switches: a harness switched off
 * is dropped from the host at once and its source asked to stop reporting it.
 *
 * A source that cannot start, or ends while its host runs, is tried again on a
 * growing delay, and so are the harnesses a live source reports failed.
 *
 * The same object is the host's private publication broker, so a source that
 * stops for any reason — disposed, its extension stopped, its child dead — is
 * noticed here and forgotten by the bridge together.
 */
export class SessionSourceSupervisor implements ExtensionAgentBroker {
	private readonly bridge: SessionSourceBridge;
	private readonly agents: AgentStatusService;
	private readonly options: SessionSourceSupervisorOptions;
	private hosts: ExtensionHostManager | undefined;
	private programStatus: TerminalProgramStatusRelay | undefined;
	/** Subscriptions made before a relay was bound, wired up when one is. */
	private readonly unboundProgramStatus = new Set<{
		readonly listener: TerminalProgramStatusListener;
		unsubscribe?: () => void;
	}>();
	private switches: AgentHarnessSwitches;
	private readonly sources = new Map<string, SupervisedSource>();
	private attempts = 0;
	private settled = true;
	private readonly unsubscribe: Array<() => void> = [];
	private readonly switchListeners = new Set<
		(switches: AgentHarnessSwitches) => void
	>();
	private readonly statusListeners = new Set<() => void>();
	private disposed = false;

	constructor(options: SessionSourceSupervisorOptions) {
		this.options = options;
		this.bridge = options.bridge;
		this.agents = options.agents;
		this.switches = { ...(options.harnessSwitches ?? {}) };
		this.unsubscribe.push(
			this.agents.observeIntegrationEnabled(() => {
				void this.reconcile();
			}),
		);
	}

	/** Bind the host manager once the extension composition exists. */
	attach(hosts: ExtensionHostManager): void {
		this.hosts = hosts;
		this.unsubscribe.push(hosts.onContributionsChanged(() => this.reconcile()));
		// A host that crashes or is quarantined withdraws its sources here, before
		// any retry of theirs can run.
		const stop = hosts.onHostStateChanged?.(() => {
			void this.reconcile();
		});
		if (stop !== undefined) this.unsubscribe.push(stop);
		void this.reconcile();
	}

	/** Bind the terminals' program status once the server composition exists. */
	bindTerminalProgramStatus(
		relay: TerminalProgramStatusRelay | undefined,
	): void {
		this.programStatus = relay;
		if (relay === undefined) return;
		for (const waiting of [...this.unboundProgramStatus]) {
			this.unboundProgramStatus.delete(waiting);
			waiting.unsubscribe = relay.subscribe(waiting.listener);
		}
	}

	setHarnessSwitches(switches: AgentHarnessSwitches): void {
		this.switches = { ...switches };
		for (const listener of [...this.switchListeners]) {
			try {
				listener(this.harnessSwitches());
			} catch {
				/* a listener cannot stop the switches reaching the sources */
			}
		}
		void this.reconcile();
	}

	/** The per-harness switches as last set. */
	harnessSwitches(): AgentHarnessSwitches {
		return Object.freeze({ ...this.switches });
	}

	/** Hear every change to the per-harness switches, such as terminal launchers do. */
	observeHarnessSwitches(
		listener: (switches: AgentHarnessSwitches) => void,
	): () => void {
		this.switchListeners.add(listener);
		return () => this.switchListeners.delete(listener);
	}

	/** One source's state, or `undefined` while it is not wanted or its host is
	 * not running. */
	sourceStatus(sourceId: string): SessionSourceStatus | undefined {
		const source = this.sources.get(sourceId);
		return source === undefined
			? undefined
			: Object.freeze({
					state: source.state,
					pending: source.pending,
					failed: source.failed,
				});
	}

	/** Hear that some source's status changed. */
	observeStatus(listener: () => void): () => void {
		this.statusListeners.add(listener);
		return () => this.statusListeners.delete(listener);
	}

	/** Start what should run, stop what should not, re-scope the rest. Resolves
	 * once every stop it asked for has been answered. */
	async reconcile(): Promise<void> {
		await Promise.all(this.reconcileNow());
	}

	async dispose(): Promise<void> {
		this.disposed = true;
		for (const stop of this.unsubscribe.splice(0)) stop();
		this.unboundProgramStatus.clear();
		await this.reconcile();
	}

	publish: ExtensionAgentBroker['publish'] = (request, signal) =>
		this.bridge.publish(request, signal);

	diagnostic(
		request: Readonly<{
			extensionId: string;
			sourceId: string;
			diagnostic: unknown;
		}>,
	): void {
		this.bridge.diagnostic(request);
	}

	/** Apply one readiness report, once everything published before it is bound
	 * to its terminal, so that settling never shows a half-read state. */
	readiness(
		request: Readonly<{
			extensionId: string;
			sourceId: string;
			pending: unknown;
			failed: unknown;
		}>,
	): Promise<boolean> {
		const source = this.sources.get(request.sourceId);
		if (
			source === undefined ||
			source.extensionId !== request.extensionId ||
			!source.running
		)
			return Promise.resolve(false);
		const report = validateAgentSessionSourceReadiness(
			{ pending: request.pending, failed: request.failed },
			new Set(source.contribution.harnesses.map(({ id }) => id)),
		);
		if (!report.ok) return Promise.resolve(false);
		const attempt = source.attempt;
		const applied = source.reports.then(async () => {
			await this.bridge.sourceSettled(request.sourceId);
			if (!this.isCurrent(source, attempt)) return false;
			const on = (id: string) => source.enabled.includes(id);
			source.pending = Object.freeze(report.value.pending.filter(on));
			source.failed = Object.freeze(report.value.failed.filter(on));
			this.superviseHarnesses(source);
			this.changed();
			return true;
		});
		source.reports = applied;
		return applied;
	}

	/** Only a running source of the extension that declared it subscribes. A
	 * server without terminals accepts and never delivers. */
	subscribeTerminalProgramStatus(
		request: Readonly<{ extensionId: string; sourceId: string }>,
		listener: TerminalProgramStatusListener,
	): (() => void) | undefined {
		const source = this.sources.get(request.sourceId);
		if (
			this.disposed ||
			source === undefined ||
			source.extensionId !== request.extensionId ||
			!source.running
		)
			return undefined;
		if (this.programStatus !== undefined)
			return this.programStatus.subscribe(listener);
		// No terminals yet: the subscription is wired up once they are bound.
		const waiting: {
			readonly listener: TerminalProgramStatusListener;
			unsubscribe?: () => void;
		} = { listener };
		this.unboundProgramStatus.add(waiting);
		return () => {
			this.unboundProgramStatus.delete(waiting);
			waiting.unsubscribe?.();
			waiting.unsubscribe = undefined;
		};
	}

	sourceStopped(
		request: Readonly<{ extensionId: string; sourceId: string }>,
	): void {
		const source = this.sources.get(request.sourceId);
		// A source already waiting to be retried was stopped from here.
		if (
			source === undefined ||
			source.extensionId !== request.extensionId ||
			!source.running
		)
			return;
		this.lose(source);
	}

	private enabledHarnesses(
		sourceId: string,
		harnesses: readonly { readonly id: string }[],
	): readonly string[] {
		return harnesses
			.map((harness) => harness.id)
			.filter((id) => this.switches[`${sourceId}/${id}`] !== false);
	}

	private reconcileNow(): Promise<unknown>[] {
		const hosts = this.hosts;
		const active =
			!this.disposed && hosts !== undefined && this.agents.integrationEnabled;
		const wanted = active ? hosts.sessionSourceContributions() : [];
		const wantedIds = new Set(
			wanted.map((provider) => provider.contribution.id),
		);
		const expected = new Set(
			active ? this.expectedIds(hosts) : ([] as readonly string[]),
		);
		const stops: Promise<unknown>[] = [];
		for (const [sourceId, source] of [...this.sources]) {
			if (wantedIds.has(sourceId)) continue;
			this.clearTimer(source);
			source.attempt = ++this.attempts;
			this.sources.delete(sourceId);
			// Unsettled first, so a lost agent's terminal never reads as working.
			this.changed();
			this.bridge.retireSource(sourceId, {
				observationLost: expected.has(sourceId),
			});
			if (source.running) stops.push(this.stopHost(sourceId));
		}
		if (active)
			for (const { extensionId, contribution } of wanted)
				this.want(hosts, extensionId, contribution);
		this.changed();
		return stops;
	}

	private want(
		hosts: ExtensionHostManager,
		extensionId: string,
		contribution: AgentSessionSourceContribution,
	): void {
		const enabled = this.enabledHarnesses(
			contribution.id,
			contribution.harnesses,
		);
		const current = this.sources.get(contribution.id);
		if (current === undefined) {
			const source: SupervisedSource = {
				extensionId,
				contribution,
				enabled,
				state: 'starting',
				running: false,
				attempt: 0,
				retries: 0,
				harnessRetries: 0,
				timer: undefined,
				pending: [],
				failed: [],
				reports: Promise.resolve(),
			};
			this.sources.set(contribution.id, source);
			this.begin(hosts, source);
			return;
		}
		if (sameList(current.enabled, enabled)) return;
		current.enabled = enabled;
		current.retries = 0;
		current.harnessRetries = 0;
		this.clearTimer(current);
		if (!current.running) {
			this.begin(hosts, current);
			return;
		}
		const on = (id: string) => enabled.includes(id);
		current.pending = Object.freeze(current.pending.filter(on));
		current.failed = Object.freeze(current.failed.filter(on));
		this.bridge.setEnabledHarnesses(contribution.id, enabled);
		this.sendHarnesses(current);
		this.superviseHarnesses(current);
	}

	private begin(hosts: ExtensionHostManager, source: SupervisedSource): void {
		const sourceId = source.contribution.id;
		const attempt = ++this.attempts;
		source.attempt = attempt;
		source.pending = [];
		source.failed = [];
		source.reports = Promise.resolve();
		this.bridge.registerSource(
			{
				id: sourceId,
				extensionId: source.extensionId,
				harnesses: source.contribution.harnesses,
			},
			source.enabled,
		);
		source.running = true;
		this.changed();
		void (async () => {
			try {
				await hosts.startSessionSource(sourceId, source.enabled);
			} catch (error) {
				if (!this.isCurrent(source, attempt)) return;
				try {
					this.options.onStartFailure?.(sourceId, error);
				} catch {
					/* a diagnostic sink cannot affect supervision */
				}
				this.lose(source);
				void this.stopHost(sourceId);
				return;
			}
			// Reports and publications made during start come before its result.
			await source.reports;
			await this.bridge.sourceSettled(sourceId);
			if (!this.isCurrent(source, attempt)) return;
			source.state = 'live';
			source.retries = 0;
			this.superviseHarnesses(source);
			this.changed();
		})();
	}

	/** An attempt failed or a running source ended: forget it and try again. */
	private lose(source: SupervisedSource): void {
		const sourceId = source.contribution.id;
		source.attempt = ++this.attempts;
		source.state = 'reconnecting';
		source.running = false;
		source.pending = [];
		source.failed = [];
		this.clearTimer(source);
		this.changed();
		this.bridge.retireSource(sourceId, { observationLost: true });
		if (source.retries >= MAX_RETRIES) return;
		const delay = retryDelay(source.retries);
		source.retries += 1;
		this.schedule(source, delay, () => {
			if (this.hosts !== undefined) this.begin(this.hosts, source);
		});
	}

	/** Ask for failed harnesses again. The count survives a harness that only
	 * gets as far as pending, so one that flaps still backs off. */
	private superviseHarnesses(source: SupervisedSource): void {
		if (source.state !== 'live') return;
		if (source.failed.length === 0) {
			this.clearTimer(source);
			if (source.pending.length === 0) source.harnessRetries = 0;
			return;
		}
		if (source.timer !== undefined || source.harnessRetries >= MAX_RETRIES)
			return;
		const delay = retryDelay(source.harnessRetries);
		source.harnessRetries += 1;
		this.schedule(source, delay, () => this.sendHarnesses(source));
	}

	private sendHarnesses(source: SupervisedSource): void {
		const attempt = source.attempt;
		void this.hosts
			?.setSessionSourceHarnesses(source.contribution.id, source.enabled)
			.catch(() => {
				if (this.isCurrent(source, attempt)) this.superviseHarnesses(source);
			});
	}

	private schedule(
		source: SupervisedSource,
		milliseconds: number,
		work: () => void,
	): void {
		const handler = () => {
			source.timer = undefined;
			work();
		};
		if (this.options.setTimeout !== undefined) {
			source.timer = this.options.setTimeout(handler, milliseconds);
			return;
		}
		const timer = setTimeout(handler, milliseconds);
		timer.unref?.();
		source.timer = timer;
	}

	private clearTimer(source: SupervisedSource): void {
		if (source.timer === undefined) return;
		if (this.options.clearTimeout !== undefined)
			this.options.clearTimeout(source.timer);
		else clearTimeout(source.timer as ReturnType<typeof setTimeout>);
		source.timer = undefined;
	}

	private async stopHost(sourceId: string): Promise<void> {
		await this.hosts?.stopSessionSource(sourceId).catch(() => undefined);
	}

	private isCurrent(source: SupervisedSource, attempt: number): boolean {
		return (
			source.attempt === attempt &&
			this.sources.get(source.contribution.id) === source
		);
	}

	private expectedIds(hosts: ExtensionHostManager): readonly string[] {
		return (
			hosts.expectedSessionSources?.().map(({ sourceId }) => sourceId) ?? []
		);
	}

	private changed(): void {
		const hosts = this.hosts;
		const settled =
			this.disposed ||
			hosts === undefined ||
			!this.agents.integrationEnabled ||
			([...this.sources.values()].every(
				(source) =>
					source.state === 'live' &&
					source.pending.length === 0 &&
					source.failed.length === 0,
			) &&
				this.expectedIds(hosts).every((id) => this.sources.has(id)));
		if (settled !== this.settled) {
			this.settled = settled;
			try {
				this.options.onSettledChange?.(settled);
			} catch {
				/* an observer cannot affect supervision */
			}
		}
		for (const listener of [...this.statusListeners]) {
			try {
				listener();
			} catch {
				/* an observer cannot affect supervision */
			}
		}
	}
}

function retryDelay(retries: number): number {
	return Math.min(FIRST_RETRY_MS * 2 ** retries, LONGEST_RETRY_MS);
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
	return (
		left.length === right.length &&
		left.every((value, index) => value === right[index])
	);
}

/** `agentIntegration.harnesses` from a settings object; anything malformed is
 * ignored, so a missing or broken value leaves every harness on. */
export function agentHarnessSwitchesFromSettings(
	settings: unknown,
): AgentHarnessSwitches {
	const integration = settingsRecord(
		settingsRecord(settings)?.agentIntegration,
	);
	const harnesses = settingsRecord(integration?.harnesses);
	if (harnesses === undefined) return Object.freeze({});
	return Object.freeze(
		Object.fromEntries(
			Object.entries(harnesses)
				.filter(
					([key, value]) =>
						typeof value === 'boolean' && key.length > 0 && key.length <= 256,
				)
				.slice(0, 256),
		) as Record<string, boolean>,
	);
}

/** `agentIntegration.enabled` from a settings object, on unless set false. */
export function agentIntegrationEnabledFromSettings(
	settings: unknown,
): boolean {
	return (
		settingsRecord(settingsRecord(settings)?.agentIntegration)?.enabled !==
		false
	);
}

function settingsRecord(value: unknown): Record<string, unknown> | undefined {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

/** The bundled session source that replaced the per-agent built-ins. */
export const BUILT_IN_AGENT_SOURCE_ID = 'com.terminay.builtin-agents/agents';

/** Which harness switch each withdrawn per-agent built-in maps to. OpenCode
 * has no successor harness, so its choice has nothing to carry to. */
const WITHDRAWN_AGENT_EXTENSIONS: Readonly<Record<string, string>> =
	Object.freeze({
		'com.terminay.agent.claude-code': 'claude-code',
		'com.terminay.agent.codex': 'codex',
		'com.terminay.agent.grok': 'grok',
		'com.terminay.agent.omp': 'oh-my-pi',
	});

/**
 * The harness switch a withdrawn per-agent built-in's disabled state becomes,
 * or `undefined` when there is nothing to carry: it was enabled, or it has no
 * successor. Carried once, when reconciliation retires the old record.
 */
export function withdrawnAgentExtensionSwitches(
	record: Readonly<{ extensionId: string; enabled: boolean }>,
): AgentHarnessSwitches | undefined {
	const harness = WITHDRAWN_AGENT_EXTENSIONS[record.extensionId];
	if (harness === undefined || record.enabled) return undefined;
	return Object.freeze({ [`${BUILT_IN_AGENT_SOURCE_ID}/${harness}`]: false });
}
