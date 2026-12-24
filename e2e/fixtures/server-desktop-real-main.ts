import { standaloneBrowserTransport } from './standalone-browser-transport';

declare global {
	interface Window {
		__TERMINAY_TEST_DESKTOP_ENDPOINT__: Readonly<{
			origin: string;
			token: string;
		}>;
	}
}

// Replace the hosted connection manager with the standalone server's loopback
// transport. The browser runs the production workspace over its real protocol.
const { origin, token } = window.__TERMINAY_TEST_DESKTOP_ENDPOINT__;
const root = document.getElementById('web-root');
if (root === null) throw new Error('Missing standalone fixture root');

window.__TERMINAY_SESSION_TRANSPORT__ = standaloneBrowserTransport(origin, token);
const { mountSessionWorkspace } = await import('../../src/web/main');
mountSessionWorkspace(root);
