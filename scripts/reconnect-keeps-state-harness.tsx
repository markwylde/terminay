/**
 * The automation editor, a Run tab and a bot projection, fed by the real
 * per-server projections (useServerAutomations, useServerBots) over a fake
 * connection, for scripts/reconnect-keeps-state.test.mjs.
 *
 * `window.__harness.reconnect()` swaps in a new connection, as a link blip
 * does; `hold(op)` makes the new connection's answers to `op` wait until
 * `release(op)`, so a test can look at the tabs between the reads.
 */

import type { TerminayClient } from '@terminay/client-core';
import { ConfirmProvider, DesignRoot } from '@terminay/design-system';
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
	AutomationEditorPanel,
	AutomationRunPanel,
	type AutomationsData,
	AutomationsListPanel,
	type AutomationTabHost,
} from '../src/workspace/automations/AutomationPanels';
import { MissedRunsNotice } from '../src/workspace/automations/MissedRunsNotice';
import { useServerAutomations } from '../src/workspace/automations/useServerAutomations';
import { useServerBots } from '../src/workspace/bots/useServerBots';

declare global {
	interface Window {
		__harness: {
			reconnect: () => void;
			disconnect: () => void;
			hold: (op: string) => void;
			release: (op: string) => void;
			/** Remove the run and the bot on the server, as another client would. */
			removeElsewhere: () => void;
		};
		__closed: { tab: string; why?: string }[];
		__reads: string[];
		/** While set, the runs read is refused. */
		__failRuns?: boolean;
	}
}

const SERVER = 'server000001';
const AUTOMATION = 'auto00000001';
const RUN = 'run000000001';
const BOT = 'birdbot00001';
const CAPABILITIES = ['automations.v1', 'bots.v1'];
const NOW = Date.now();

const held = new Map<string, (() => void)[]>();
const server = { runListed: true, botListed: true };
window.__closed = [];
window.__reads = [];

async function gate(op: string) {
	window.__reads.push(op);
	const waiting = held.get(op);
	if (waiting !== undefined)
		await new Promise<void>((resolve) => waiting.push(resolve));
}

const RUN_ENTRY = {
	runId: RUN,
	automationId: AUTOMATION,
	triggerKind: 'schedule',
	firedAt: NOW - 60_000,
	startedBy: 'user',
	status: 'finished',
	outcome: 'succeeded',
	startedAt: NOW - 60_000,
	finishedAt: NOW - 30_000,
	suppressedEvents: 0,
};

const BOT_PROFILE = {
	id: BOT,
	name: 'Birdbot',
	avatar: '',
	colour: '#7cc4f5',
	description: '',
	instructions: '',
	agentId: 'codex',
	modelId: null,
	signIn: { kind: 'none' },
	approvalMode: 'autonomous',
	pinnedMemories: [],
	createdAt: NOW - 86_400_000,
	updatedAt: NOW - 86_400_000,
};

function answer(op: string): unknown {
	switch (op) {
		case 'automations.get':
			return { schemaVersion: 1, revision: 1, cursor: 'c1', automations: [] };
		case 'automations.runs':
			if (window.__failRuns) throw new Error('Runs refused for testing');
			return {
				runs: server.runListed ? [RUN_ENTRY] : [],
				missed: [
					{
						automationId: AUTOMATION,
						missedCount: 2,
						latestDueAt: NOW - 3_600_000,
					},
				],
			};
		default:
			throw new Error(`${op} is not served here`);
	}
}

/** A connection that answers the reads the projections make. */
function connection(): TerminayClient {
	return {
		query: async (op: string) => {
			await gate(op);
			return { result: answer(op) };
		},
		command: async (op: string) => {
			throw new Error(`${op} is not served here`);
		},
		queryWithBody: async (op: string) => {
			await gate(op);
			if (op !== 'bots.list') throw new Error(`${op} is not served here`);
			const body = new TextEncoder().encode(
				JSON.stringify({
					revision: 1,
					bots: server.botListed ? [BOT_PROFILE] : [],
				}),
			);
			return {
				envelope: {
					result: {
						encoding: 'json',
						version: 'v1',
						offset: 0,
						totalBytes: body.byteLength,
					},
				},
				body,
			};
		},
	} as unknown as TerminayClient;
}

function host(tab: string, onClose: () => void): AutomationTabHost {
	return {
		open: () => {},
		close: (why) => {
			window.__closed.push({ tab, ...(why === undefined ? {} : { why }) });
			onClose();
		},
		requestClose: () => {},
		setTitle: () => {},
		setDirty: () => {},
		compact: false,
	};
}

function Harness() {
	const [client, setClient] = useState<TerminayClient | undefined>(() =>
		connection(),
	);
	const [runOpen, setRunOpen] = useState(true);
	window.__harness = {
		reconnect: () => setClient(connection()),
		disconnect: () => setClient(undefined),
		hold: (op) => {
			if (!held.has(op)) held.set(op, []);
		},
		removeElsewhere: () => {
			server.runListed = false;
			server.botListed = false;
		},
		release: (op) => {
			const waiting = held.get(op) ?? [];
			held.delete(op);
			for (const resolve of waiting) resolve();
		},
	};
	const entries = useMemo(
		() => [
			{
				serverId: SERVER,
				label: 'Studio',
				capabilities: CAPABILITIES,
				...(client === undefined ? {} : { applicationClient: client }),
			},
		],
		[client],
	);
	const automations = useServerAutomations(entries);
	const bots = useServerBots(entries);
	const data: AutomationsData = {
		// As App builds them: a server between connections is not usable and
		// reports no capabilities.
		servers: [
			{
				serverId: SERVER,
				label: 'Studio',
				usable: client !== undefined,
				...(client === undefined ? {} : { capabilities: CAPABILITIES }),
			},
		],
		automations,
		now: NOW,
	};
	const editorHost = useMemo(() => host('editor', () => {}), []);
	const listHost = useMemo(() => host('list', () => {}), []);
	const runHost = useMemo(() => host('run', () => setRunOpen(false)), []);
	const projection = bots.get(SERVER);
	return (
		<>
			<section data-harness-tab="notice">
				<MissedRunsNotice automations={automations} />
			</section>
			<section data-harness-tab="list">
				<AutomationsListPanel data={data} host={listHost} />
			</section>
			<section data-harness-tab="editor">
				<AutomationEditorPanel
					data={data}
					host={editorHost}
					serverId={SERVER}
				/>
			</section>
			<section data-harness-tab="run">
				{runOpen ? (
					<AutomationRunPanel
						data={data}
						host={runHost}
						serverId={SERVER}
						automationId={AUTOMATION}
						runId={RUN}
					/>
				) : null}
			</section>
			<output
				data-harness-bots={JSON.stringify({
					status: projection?.status ?? 'absent',
					bots: projection?.bots.map((bot) => bot.id) ?? [],
				})}
			/>
		</>
	);
}

createRoot(document.getElementById('root') as HTMLElement).render(
	<DesignRoot>
		<ConfirmProvider>
			<Harness />
		</ConfirmProvider>
	</DesignRoot>,
);
