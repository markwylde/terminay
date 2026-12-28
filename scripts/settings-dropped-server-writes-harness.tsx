/**
 * The real workspace and Settings over two fake servers: the window's own (A)
 * and an attached one (B) that the active tab is on and a test can drop
 * (scripts/settings-dropped-server-writes.test.mjs).
 */
import { ConfirmProvider, DesignRoot } from '@terminay/design-system';
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { ConnectionsProvider, useConnections } from '../src/shared/connections/ConnectionsContext';
import { ConnectedWebRendererWorkspace } from '../src/web/ConnectedWebRendererWorkspace';

/** Everything asked of a server since B dropped. */
const requests: { server: string; operation: string }[] = [];
const state = { result: { revision: 1, settings: {} } };
/** While set, a read of B's settings is never answered, even later. */
let held = false;
const client = (server: string) => ({
	onStateChange: () => () => {},
	snapshot: { negotiated: { capabilities: [] as string[] } },
	capabilities: [] as string[],
	query: async (operation: string) => {
		requests.push({ server, operation });
		if (held && server === 'b' && operation === 'settings.get') await new Promise(() => {});
		return operation.startsWith('settings.') ? state : { result: {} };
	},
	command: async (operation: string) => {
		requests.push({ server, operation });
		return operation.startsWith('settings.') ? state : { result: {} };
	},
	subscribe: async (event: string) => {
		requests.push({ server, operation: `subscribe ${event}` });
		return { unsubscribe: async () => {}, onEvent() {}, onResync() {} };
	},
});
const clients = { a: client('a'), b: client('b') };
const connection = (id: 'a' | 'b', up: boolean) => ({
	profileId: id,
	serverId: id,
	label: `Server ${id.toUpperCase()}`,
	role: id === 'a' ? 'primary' : 'attached',
	phase: up ? 'ready' : 'reconnecting',
	...(up
		? { context: { serverId: id, applicationClient: clients[id], serverCapabilities: [] } }
		: {}),
});
const snapshotOf = (bUp: boolean) => {
	const connections = [connection('a', true), connection('b', bUp)];
	return {
		primary: connections[0],
		connections,
		byServerId: new Map(connections.map((entry) => [entry.serverId, entry])),
	};
};
/** `&away`: B is already out of reach when Settings opens. */
let snapshot = snapshotOf(!new URLSearchParams(window.location.search).has('away'));
const listeners = new Set<() => void>();
const registry = {
	get snapshot() {
		return snapshot;
	},
	subscribe: (listener: () => void) => {
		listeners.add(listener);
		return () => listeners.delete(listener);
	},
	attach() {},
	detach: async () => {},
};
const setB = (up: boolean) => {
	snapshot = snapshotOf(up);
	for (const listener of listeners) listener();
};
Object.assign(window, {
	__harness: {
		drop: () => {
			requests.length = 0;
			setB(false);
		},
		back: () => setB(true),
		requests: () => requests,
		hold: (on: boolean) => {
			held = on;
		},
		activate: (id: string) => activate(id),
	},
});

let activate: (id: string) => void = () => {};
/** `&active=a`: the active tab starts on A instead. */
const firstActive = new URLSearchParams(window.location.search).get('active') ?? 'b';

/** Settings mounts once the window says where the active tab is. */
function Window() {
	const { activeServerId, setActiveServerId } = useConnections();
	useEffect(() => {
		activate = setActiveServerId;
		setActiveServerId(firstActive);
	}, [setActiveServerId]);
	return activeServerId !== undefined ? (
		<ConnectedWebRendererWorkspace
			onBack={() => {}}
			connectionRoute={{} as never}
			terminalClientContext={
				{ serverId: 'a', connectionLabel: 'Server A', client: client('a'), applicationClient: clients.a } as never
			}
		/>
	) : null;
}

createRoot(document.getElementById('root') as HTMLElement).render(
	<DesignRoot>
	<ConfirmProvider>
	<ConnectionsProvider registry={registry as never}>
		<Window />
	</ConnectionsProvider>
	</ConfirmProvider>
	</DesignRoot>,
);
