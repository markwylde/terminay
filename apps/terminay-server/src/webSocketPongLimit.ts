/**
 * The most automatic pong replies one WebSocket may hold unwritten before ws
 * terminates it. Without a bound, a peer that pings and never reads grows the
 * server's memory until it dies (GHSA-37g9-w4hg-h9qr).
 */
export const WEBSOCKET_MAX_PENDING_AUTO_PONGS = 60;

/** ws ≥ 8.23 options that @types/ws does not declare yet. */
export interface WebSocketPongLimitOptions {
	autoPong: true;
	maxPendingAutoPongs: number;
}

/** Spread into every WebSocket or WebSocketServer the server constructs. */
export const WEBSOCKET_PONG_LIMIT: WebSocketPongLimitOptions = {
	autoPong: true,
	maxPendingAutoPongs: WEBSOCKET_MAX_PENDING_AUTO_PONGS,
};
