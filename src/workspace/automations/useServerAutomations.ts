/**
 * Each attached server's automations, kept current.
 *
 * Automations are server-owned: this holds a read-through projection per
 * connection that serves `automations.v1`, never a copy that could drift.
 * Journal events carry only ids, enums, and timestamps, so every event is a
 * cue to refetch the detail through `automations.get` / `automations.runs`,
 * which revalidate authority on each request.
 *
 * One projection feeds the Home overview, the Automations section, and the
 * missed-run notice, so the three can never disagree.
 */

import {
	AutomationClient,
	type AutomationDefinition,
	type AutomationMissedRecord,
	type AutomationRunEntry,
	type TerminayClient,
	TerminayClientFacade,
} from '@terminay/client-core';
import {
	type ProjectionController,
	type PublishProjection,
	useServerProjections,
} from '../useServerProjections';
import { refusalMessage, supportsAutomations } from './automationsModel';

/** One connection, as the projection needs it. */
export type AutomationConnectionEntry = Readonly<{
	serverId: string;
	label: string;
	applicationClient?: TerminayClient;
	capabilities?: readonly string[];
}>;

export type ServerAutomations = Readonly<{
	serverId: string;
	label: string;
	client: AutomationClient;
	status: 'loading' | 'ready' | 'error';
	/** Why the server could not be read, in a sentence. */
	error?: string;
	/** When the definitions on show were last read. A failed refresh keeps
	 * them and this time, so the list can say how old it is (rule 44). */
	loadedAt?: number;
	automations: readonly AutomationDefinition[];
	revision: number;
	/** The IANA zone the server evaluates schedules in, once known. Next-run
	 * previews use it, never this device's zone. */
	timeZone?: string;
	/** Newest first. Empty and meaningless until `runsLoaded`. */
	runs: readonly AutomationRunEntry[];
	/** Whether a runs read has answered. Until then the runs are unknown, not
	 * empty, so no run can be judged removed. */
	runsLoaded: boolean;
	/** Why the newest runs read failed, until one works. */
	runsError?: string;
	missed: readonly AutomationMissedRecord[];
	/** Refetch definitions and runs now. */
	refresh: () => void;
}>;

const RUN_REFETCH_DELAY_MS = 120;

function startController(
	entry: AutomationConnectionEntry & { applicationClient: TerminayClient },
	publish: PublishProjection<ServerAutomations>,
	previous: ServerAutomations | undefined,
): ProjectionController {
	const client = new AutomationClient(
		new TerminayClientFacade(entry.applicationClient),
	);
	let disposed = false;
	let runTimer: ReturnType<typeof setTimeout> | undefined;
	let current: ServerAutomations;
	const set = (patch: Partial<ServerAutomations>) => {
		if (disposed) return;
		current = Object.freeze({ ...current, ...patch });
		publish(entry.serverId, current);
	};
	const loadDefinitions = async () => {
		try {
			const state = await client.get();
			set({
				automations: state.automations,
				revision: state.revision,
				...(state.timeZone === undefined ? {} : { timeZone: state.timeZone }),
				status: 'ready',
				error: undefined,
				loadedAt: Date.now(),
			});
		} catch (error) {
			// What was read before stays in `automations`; only the status says
			// the newest read failed.
			set({ status: 'error', error: refusalMessage(error) });
		}
	};
	const loadRuns = async () => {
		try {
			const snapshot = await client.runs();
			set({
				runs: snapshot.runs,
				missed: snapshot.missed,
				runsLoaded: true,
				runsError: undefined,
			});
		} catch (error) {
			// Runs never read stay unknown; a Run tab says why and offers a retry.
			set({ runsError: refusalMessage(error) });
		}
	};
	const scheduleRuns = () => {
		if (runTimer !== undefined) return;
		runTimer = setTimeout(() => {
			runTimer = undefined;
			void loadRuns();
		}, RUN_REFETCH_DELAY_MS);
	};
	const refresh = () => {
		void loadDefinitions();
		void loadRuns();
	};
	// A restart after a reconnect starts from what was read before, so tabs
	// keep their place until the new connection answers.
	current = Object.freeze({
		automations: Object.freeze([]),
		revision: 0,
		runs: Object.freeze([]),
		runsLoaded: false,
		missed: Object.freeze([]),
		...(previous === undefined
			? {}
			: {
					automations: previous.automations,
					revision: previous.revision,
					runs: previous.runs,
					runsLoaded: previous.runsLoaded,
					missed: previous.missed,
					...(previous.loadedAt === undefined
						? {}
						: { loadedAt: previous.loadedAt }),
					...(previous.timeZone === undefined
						? {}
						: { timeZone: previous.timeZone }),
				}),
		serverId: entry.serverId,
		label: entry.label,
		client,
		status: 'loading',
		refresh,
	});
	publish(entry.serverId, current);
	const unsubscribes: (() => void)[] = [];
	try {
		unsubscribes.push(client.onChanged(() => void loadDefinitions()));
		unsubscribes.push(client.onRunChanged(scheduleRuns));
		unsubscribes.push(client.onRunsRemoved(scheduleRuns));
		unsubscribes.push(client.onMissedChanged((missed) => set({ missed })));
	} catch {
		// A transport without subscriptions still answers the initial reads;
		// the section offers a refresh.
	}
	refresh();
	return Object.freeze({
		applicationClient: entry.applicationClient,
		dispose: () => {
			disposed = true;
			if (runTimer !== undefined) clearTimeout(runTimer);
			for (const unsubscribe of unsubscribes) unsubscribe();
		},
	});
}

/** Automations of every attached server that serves them, by server id. */
export function useServerAutomations(
	entries: readonly AutomationConnectionEntry[],
): ReadonlyMap<string, ServerAutomations> {
	return useServerProjections(entries, supportsAutomations, startController);
}
