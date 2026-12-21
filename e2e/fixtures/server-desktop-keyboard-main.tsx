import {
	ServerDesktopClient,
	type ServerDesktopController,
	type ServerDesktopMode,
} from '@terminay/client-core';
import { DesignRoot } from '@terminay/design-system';
import '@terminay/design-system/styles.css';
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ServerDesktopHubProvider } from '../../src/workspace/serverDesktop/ServerDesktopHub';
import { ServerDesktopTabView } from '../../src/workspace/serverDesktop/ServerDesktopSurfaces';
import { type StandInDesktop, standInDesktop } from './stand-in-desktop';

/**
 * The server desktop's tab as a client mounts it, over a desktop that lives
 * in the page. The hub, the tab and the viewer are the production ones; only
 * the server is a stand-in. `?copy` shows a second tab beside the first;
 * `?resize` is a desktop that takes the size its viewer asks for.
 */

const BAR = 56;
const desktop = standInDesktop(
	window.innerWidth,
	window.innerHeight - BAR,
	new URLSearchParams(location.search).has('resize'),
);
const ME: ServerDesktopController = { clientId: 'me', deviceName: 'Phone' };
const OTHER: ServerDesktopController = { clientId: 'other', deviceName: 'Laptop' };
let controller: ServerDesktopController | null = null;
let announce: ((next: ServerDesktopController | null) => void) | undefined;

class StandInClient extends ServerDesktopClient {
	constructor() {
		super({} as ConstructorParameters<typeof ServerDesktopClient>[0]);
	}
	override status = async () => ({
		status: { state: 'ready', display: 765 } as never,
		controller,
	});
	override watch = async (
		listeners: Parameters<ServerDesktopClient['watch']>[0],
	) => {
		announce = listeners.controller;
		return () => undefined;
	};
	private start(mode: ServerDesktopMode) {
		return Promise.resolve({ ...desktop.open(), mode, controller } as never);
	}
	override open = () => {
		if (controller === null) controller = ME;
		return this.start(controller === ME ? 'control' : 'view-only');
	};
	override takeControl = () => {
		controller = ME;
		return this.start('control');
	};
	override releaseControl = () => {
		controller = null;
		return this.start('view-only');
	};
}

declare global {
	interface Window {
		standIn: StandInDesktop & {
			takeOver: () => void;
			showTab: (shown: boolean) => void;
		};
	}
}

function Fixture() {
	const client = useMemo(() => new StandInClient(), []);
	const [shown, setShown] = useState(true);
	window.standIn = {
		...desktop,
		showTab: setShown,
		takeOver: () => {
			controller = OTHER;
			announce?.(OTHER);
		},
	};
	const copy = new URLSearchParams(location.search).has('copy');
	const tab = (id: string, isActive: boolean) => (
		<div
			style={{ flex: 1, minHeight: 0, display: shown ? 'block' : 'none' }}
		>
			<ServerDesktopTabView
				tabId={id}
				serverId="studio"
				location="home"
				isVisible={shown}
				isActive={isActive}
				closeHere={() => undefined}
			/>
		</div>
	);
	return (
		<ServerDesktopHubProvider
			client={client}
			serverId="studio"
			serverLabel="studio.example"
		>
			<div
				style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}
			>
				{tab('one', true)}
				{copy ? tab('two', false) : null}
			</div>
		</ServerDesktopHubProvider>
	);
}

const root = document.getElementById('server-desktop-root');
if (root === null) throw new Error('Missing server desktop root');
createRoot(root).render(
	<DesignRoot>
		<Fixture />
	</DesignRoot>,
);
