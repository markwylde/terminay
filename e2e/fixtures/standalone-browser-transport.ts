import { WebSocketByteTransport } from '@terminay/client-core';
import { AUTHENTICATED_WEBRTC_TRANSPORT_VERSION } from '@terminay/protocol';
import type { SessionTransportHost } from '../../src/web/sessionTransportHost';

/** Connect the production browser workspace to a test-owned standalone server. */
export function standaloneBrowserTransport(origin: string, token: string): SessionTransportHost {
	return {
		version: 1,
		authenticatedTransportVersion: AUTHENTICATED_WEBRTC_TRANSPORT_VERSION,
		sessionId: 'standalone-browser-acceptance',
		origin: window.location.origin,
		prepareWorkspace: async () => {
			throw new Error('The fixture loads the workspace directly');
		},
		connect: async ({ onStateChange }) => {
			const transport = new WebSocketByteTransport({
				origin,
				authToken: token,
			});
			transport.onStateChange((state) => {
				if (state === 'closed') onStateChange('closed');
			});
			await transport.open();
			return transport;
		},
	};
}
