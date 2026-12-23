import {
	type BotSessionRecord,
	SERVER_SUMMARY_LIST_MAX,
	SERVER_SUMMARY_VERSION,
	type ServerSummary,
	type ServerSummaryBot,
	type ServerSummaryWorkflow,
	serverSummaryName,
} from '@terminay/protocol';
import type { ActivitySnapshot } from '../activity/types.js';
import { isSettled } from '../workflowService/steps.js';
import type { SessionWorkflowView } from '../workflowService/types.js';
import { isAutomationSpace, type WorkspaceState } from '../workspace.js';
import type { HostUseReader } from './hostUse.js';

/** What a summary is counted from. An absent one counts as nothing. */
export interface ServerSummarySources {
	readonly host: Pick<HostUseReader, 'read'>;
	readonly workspace?: () => WorkspaceState;
	readonly activity?: () => ActivitySnapshot;
	readonly workflows?: () => readonly SessionWorkflowView[];
	readonly bots?: () => readonly {
		readonly name: string;
		/** Its work that has not ended. */
		readonly work: readonly Pick<BotSessionRecord, 'origin' | 'state'>[];
	}[];
}

/**
 * Builds the summary a paired device reads before it opens this server
 * (ADR-0232). It names bots and nothing else: no title, path or free text.
 */
export class ServerSummaryService {
	constructor(private readonly sources: ServerSummarySources) {}

	async read(): Promise<ServerSummary> {
		const { cpu, memory, disk } = await this.sources.host.read();
		// Counted after the host has been read, so the counts are of now.
		const hidden = this.hiddenProjects();
		const workflows = this.workflows(hidden);
		const bots = this.bots();
		return {
			v: SERVER_SUMMARY_VERSION,
			cpu,
			memory,
			disk,
			projects: this.projects(hidden),
			busyTerminals: this.busyTerminals(hidden),
			workflows: { active: workflows.length, shown: shown(workflows) },
			bots: { running: bots.length, shown: shown(bots) },
		};
	}

	/** The automation terminal space (ADR-0030), which clients do not list. */
	private hiddenProjects(): ReadonlySet<string> {
		const projects = this.sources.workspace?.().projects ?? {};
		return new Set(
			Object.values(projects)
				.filter(isAutomationSpace)
				.map((project) => project.id),
		);
	}

	private projects(hidden: ReadonlySet<string>): number {
		const projects = this.sources.workspace?.().projects ?? {};
		return Object.keys(projects).length - hidden.size;
	}

	private busyTerminals(hidden: ReadonlySet<string>): number {
		const sessions = this.sources.activity?.().sessions ?? {};
		return Object.values(sessions).filter(
			(session) =>
				session.status === 'working' &&
				(session.projectId === undefined || !hidden.has(session.projectId)),
		).length;
	}

	private workflows(hidden: ReadonlySet<string>): ServerSummaryWorkflow[] {
		const active: ServerSummaryWorkflow[] = [];
		for (const view of this.sources.workflows?.() ?? []) {
			if (
				view.state !== 'attached' ||
				view.endedAt !== null ||
				!view.unfinished ||
				hidden.has(view.projectId)
			)
				continue;
			const { steps } = view.workflow;
			if (steps.every((step) => step.status === 'not_started')) continue;
			active.push({
				done: steps.filter((step) => isSettled(step.status)).length,
				total: steps.length,
				state: steps.some(
					(step) => step.status === 'failed' || step.status === 'needs_input',
				)
					? 'needs-you'
					: 'running',
			});
		}
		return active;
	}

	private bots(): ServerSummaryBot[] {
		const running: ServerSummaryBot[] = [];
		for (const { name, work } of this.sources.bots?.() ?? []) {
			const states = work
				.filter((session) => session.origin.kind !== 'remember')
				.map((session) => session.state);
			const needsYou = states.includes('needs-you');
			if (!needsYou && !states.includes('running') && !states.includes('queued'))
				continue;
			running.push({
				name: serverSummaryName(name),
				state: needsYou ? 'needs-you' : 'working',
			});
		}
		return running;
	}
}

/** Those that need the user first, so a cut never hides one behind others. */
function shown<Item extends { readonly state: string }>(
	items: readonly Item[],
): Item[] {
	return [
		...items.filter((item) => item.state === 'needs-you'),
		...items.filter((item) => item.state !== 'needs-you'),
	].slice(0, SERVER_SUMMARY_LIST_MAX);
}
