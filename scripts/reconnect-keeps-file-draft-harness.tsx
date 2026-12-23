/**
 * The real FilePanel over fake file clients that a test can replace, the way a
 * reconnect replaces them (scripts/reconnect-keeps-file-draft.test.mjs).
 */

import { DesignRoot } from '@terminay/design-system';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { FilePanel } from '../src/components/file-viewer/FilePanel';
import {
	type FilePanelSaveRegistration,
	FilePanelSaveRegistryProvider,
} from '../src/components/file-viewer/FilePanelSaveRegistry';
import { TerminalPanelClientContext } from '../src/components/TerminalPanel';
import { TerminalSettingsClientProvider } from '../src/hooks/useTerminalSettings';
import { defaultTerminalSettings } from '../src/terminalSettings';

const disk = { text: 'hello disk\n', mtimeMs: 1000 };

/** A new one per connection, all reading the same disk. */
/** The client of the connection in use. A replaced one refuses. */
let live = 0;

function connectionClients() {
	const generation = ++live;
	let draft = '';
	const state = { diskRevision: 1, draftRevision: 1 };
	const connected = () => {
		if (generation !== live) throw new Error('The connection was replaced.');
	};
	const client = {
		async openFile() {
			connected();
			return { sessionId: 'session', metadata: { dirty: false, ...state } };
		},
		async editSession(_session: string, next: string) {
			connected();
			draft = next;
			state.draftRevision += 1;
			return { ok: true, value: { ...state } };
		},
		async saveSession() {
			connected();
			disk.text = draft;
			disk.mtimeMs += 1;
			return { ok: true, value: { ...state } };
		},
		async getCapabilities() {
			return {
				isBinary: false,
				isLargeFile: false,
				mimeType: 'text/plain',
				mtimeMs: disk.mtimeMs,
				size: new TextEncoder().encode(disk.text).byteLength,
			};
		},
		async readContentRange(_path: string, offset: number, length: number) {
			return {
				bytes: new TextEncoder()
					.encode(disk.text)
					.slice(offset, offset + length),
				truncated: false,
			};
		},
		async getGitDiff() {
			return { gitAvailable: false, isTracked: false };
		},
	};
	const observation = {
		async startWatch() {
			return { subscriptionId: 'watch' };
		},
		async subscribeWatch() {
			return () => {};
		},
		async stopWatch() {},
	};
	return { client, observation };
}

const settingsClient = {
	get: async () => defaultTerminalSettings,
	update: async () => defaultTerminalSettings,
	reset: async () => defaultTerminalSettings,
	onChanged: () => () => {},
};

const panelApi = {
	id: 'file-1',
	setTitle() {},
	updateParameters() {},
	setActive() {},
};

let registration: FilePanelSaveRegistration | undefined;
const registry = {
	register(_panelId: string, next: FilePanelSaveRegistration) {
		registration = next;
		return () => {};
	},
};

let change: (next: { connection?: boolean; mounted?: boolean }) => void;

function Harness() {
	const [connection, setConnection] = useState(connectionClients);
	const [mounted, setMounted] = useState(true);
	change = (next) => {
		if (next.connection) setConnection(connectionClients());
		if (next.mounted !== undefined) setMounted(next.mounted);
	};
	const context = {
		applicationClient: undefined,
		fileObservationClient: connection.observation,
		fileViewerClient: connection.client,
		projectId: 'project',
		serverId: 'server',
	};
	return (
		<TerminalSettingsClientProvider client={settingsClient as never}>
			<TerminalPanelClientContext.Provider value={context as never}>
				<FilePanelSaveRegistryProvider registry={registry}>
					{mounted && (
						<FilePanel
							{...({
								api: panelApi,
								containerApi: {},
								params: {
									filePath:
										location.hash === '#document'
											? '/project/notes.md'
											: '/project/notes.txt',
									initialMode:
										location.hash === '#document' ? 'document' : 'text',
									preferredEngine: 'performant',
									projectRoot: '/project',
								},
							} as never)}
						/>
					)}
				</FilePanelSaveRegistryProvider>
			</TerminalPanelClientContext.Provider>
		</TerminalSettingsClientProvider>
	);
}

Object.assign(window, {
	harness: {
		reconnect: () => flushSync(() => change({ connection: true })),
		// The workspace is torn down and built again on a new connection.
		remount: () => {
			flushSync(() => change({ mounted: false }));
			flushSync(() => change({ connection: true, mounted: true }));
		},
		/** Answer Discard, close the tab, and open the file again. */
		discardAndReopen: () => {
			registration?.discard();
			flushSync(() => change({ mounted: false }));
			flushSync(() => change({ mounted: true }));
		},
		/** What closing a Document tab does before it goes. */
		save: () => registration?.save(),
		disk: () => disk.text,
		writeDisk(text: string) {
			disk.text = text;
			disk.mtimeMs += 1;
		},
	},
});

const root = document.getElementById('root');
if (root)
	createRoot(root).render(
		<DesignRoot>
			<Harness />
		</DesignRoot>,
	);
