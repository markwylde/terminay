/**
 * Settings › AI › Dictation against a fake server, for
 * e2e/settings-dictation-install.spec.ts. The fake holds every
 * runtime-status poll and the install command open until the test settles
 * them through `window.__harness`, so the test decides the order in which
 * they answer.
 */

import { ConfirmProvider, DesignRoot } from '@terminay/design-system';
import '@terminay/design-system/styles.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SettingsWindow } from '../../src/components/SettingsWindow';
import type { TerminalSettingsClient } from '../../src/hooks/useTerminalSettings';
import { defaultTerminalSettings } from '../../src/terminalSettings';
import '../../src/settings.css';

type Status = Record<string, unknown>;
type Pending = { resolve: (status: Status) => void };

const MODEL = 'mlx-community/parakeet-tdt-0.6b-v3';
const polls: Pending[] = [];
let install: Pending | undefined;
let statusQueries = 0;

function deferred(): { promise: Promise<Status>; pending: Pending } {
	let resolve!: (status: Status) => void;
	const promise = new Promise<Status>((r) => {
		resolve = r;
	});
	return { promise, pending: { resolve } };
}

function fakeServer() {
	// No negotiated capabilities: the page shows only what every server has.
	return {
		snapshot: {},
		onStateChange() {
			return () => undefined;
		},
		async subscribe() {
			return new Promise(() => undefined);
		},
		async query(operation: string) {
			if (operation === 'ai.dictation.credential.status') {
				return { result: { configured: false } };
			}
			throw new Error(`unexpected query ${operation}`);
		},
		async command(operation: string): Promise<unknown> {
			throw new Error(`unexpected command ${operation}`);
		},
	};
}

/** Studio: the server the install runs on, under the test's control. */
const studio = fakeServer();
const studioQuery = studio.query;
studio.query = async (operation: string) => {
	if (operation !== 'ai.dictation.runtime.status') return studioQuery(operation);
	statusQueries += 1;
	// The first query is the page's initial load; answer it at once.
	if (statusQueries === 1) {
		return { result: { state: 'not-installed', model: MODEL } };
	}
	const { promise, pending } = deferred();
	polls.push(pending);
	return { result: await promise };
};
studio.command = async (operation: string) => {
	if (operation !== 'ai.dictation.runtime.install')
		throw new Error(`unexpected command ${operation}`);
	const { promise, pending } = deferred();
	install = pending;
	return { result: await promise };
};

/** Lab: another server, which has no engine installed. */
const lab = fakeServer();
const labQuery = lab.query;
lab.query = async (operation: string) =>
	operation === 'ai.dictation.runtime.status'
		? { result: { state: 'not-installed', model: MODEL } }
		: labQuery(operation);

let settings = {
	...defaultTerminalSettings,
	dictation: { ...defaultTerminalSettings.dictation, provider: 'parakeet' },
};
const settingsClient: TerminalSettingsClient = {
	async get<T>() {
		return settings as T;
	},
	async update<T>(next: unknown) {
		settings = next as typeof settings;
		return settings as T;
	},
	async reset<T>() {
		return settings as T;
	},
	onChanged() {
		return () => undefined;
	},
};

const remoteAccessStatusClient = new Proxy(
	{},
	{
		get(_target, property) {
			if (property === 'subscribe') return () => () => undefined;
			if (property === 'then') return undefined;
			return () => new Promise(() => undefined);
		},
	},
);

let setMounted: (mounted: boolean) => void = () => undefined;
let setServer: (server: 'studio' | 'lab') => void = () => undefined;

function Harness() {
	const [mounted, set] = useState(true);
	const [server, choose] = useState<'studio' | 'lab'>('studio');
	setMounted = set;
	setServer = choose;
	return mounted ? (
		<SettingsWindow
			applicationClient={(server === 'studio' ? studio : lab) as never}
			library={{ serverId: server, applicationClient: (server === 'studio' ? studio : lab) as never }}
			initialSectionId="dictation"
			remoteAccessStatusClient={remoteAccessStatusClient as never}
			settingsClient={settingsClient}
			places={{
				deviceKind: 'browser',
				desktop: false,
				servers: [{ id: 'server', name: 'Studio', identity: 'server', online: true }],
				selectedServerId: 'server',
				onSelectServer: () => undefined,
			}}
		/>
	) : null;
}

declare global {
	interface Window {
		__harness: unknown;
	}
}

window.__harness = {
	pendingPolls: () => polls.length,
	installStarted: () => install !== undefined,
	/** Answer every poll still in flight with `status`. */
	answerPolls(status: Status) {
		for (const poll of polls.splice(0)) poll.resolve({ model: MODEL, ...status });
	},
	finishInstall(status: Status) {
		install?.resolve({ model: MODEL, ...status });
	},
	unmount() {
		setMounted(false);
	},
	/** Point Settings at Lab, as choosing another server does. */
	switchServer() {
		setServer('lab');
	},
	statusQueries: () => statusQueries,
};

const root = document.getElementById('root');
if (root === null) throw new Error('missing #root');
createRoot(root).render(
	<DesignRoot>
		<ConfirmProvider>
			<Harness />
		</ConfirmProvider>
	</DesignRoot>,
);
