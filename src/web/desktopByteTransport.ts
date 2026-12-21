import {
	abortIfSignalled,
	type ByteTransport,
	type TerminayHostContext,
	type TerminayHostEvent,
	type TransportCloseReason,
	type TransportSendOptions,
	type TransportState,
	validateTransportFrame,
} from '@terminay/protocol';

/** One opaque byte endpoint. The primary connection's endpoint is the bridge
 * itself; an attached connection gets its own channel from `openConnection`. */
export interface DesktopByteChannel {
	send(frame: Uint8Array): Promise<void>;
	subscribe(listener: (frame: Uint8Array | null) => void): () => void;
	/** Present on a per-connection channel, which the renderer owns and closes. */
	close?(): void;
}

import type { ConnectionMilestone } from '../../electron/connectionMilestones';
import type { DesktopRemoteByteBridge } from '../../electron/serverUiHostContract';

export interface DesktopByteBridge
	extends DesktopByteChannel,
		Partial<DesktopRemoteByteBridge> {
	/** Version 2 adds `openConnection`; version 1 preloads carry the primary
	 * endpoint only and cannot reach an attached server. */
	readonly version: 1 | 2;
	/**
	 * Present only in preloads that can replace a failed Desktop document port.
	 * A normal bootstrap uses the port already handed to the document, so a
	 * renderer hot update remains compatible with the currently loaded preload.
	 */
	replaceEndpoint?(): Promise<void>;
	/** Bytes for the connection the host attached under this id, on their own
	 * channel. The primary endpoint is untouched. */
	openConnection?(connectionId: string): Promise<DesktopByteChannel>;
}

export interface DesktopHostBridge {
	getContext(): Promise<TerminayHostContext>;
	reportConnectionMilestone?(milestone: ConnectionMilestone): void;
	subscribeEvent(
		listener: (event: TerminayHostEvent) => Promise<void> | void,
	): () => void;
}

export type DesktopServerBootstrap = Readonly<{
	context: TerminayHostContext;
	transport: ByteTransport;
}>;

const MAX_FRAME_BYTES = 16 * 1024 * 1024;

/** Renderer-side adapter for one private server byte endpoint supplied by
 * Desktop: the window primary bridge, or one attached connection channel. */
export class DesktopByteTransport implements ByteTransport {
	private currentState: TransportState = 'opening';
	private readonly inbound: Uint8Array[] = [];
	private readonly waiters: Array<{
		resolve: (value: IteratorResult<Uint8Array>) => void;
		reject: (reason?: unknown) => void;
	}> = [];
	private readonly listeners = new Set<
		(state: TransportState, reason?: TransportCloseReason) => void
	>();
	private unsubscribe: (() => void) | undefined;

	constructor(private readonly bridge: DesktopByteChannel) {}

	get state(): TransportState {
		return this.currentState;
	}

	get queuedBytes(): number {
		return 0;
	}

	get bufferedBytes(): number {
		return this.inbound.reduce((total, frame) => total + frame.byteLength, 0);
	}

	get incoming(): AsyncIterable<Uint8Array> {
		return {
			[Symbol.asyncIterator]: () => ({
				next: () => this.next(),
				return: async () => {
					await this.close();
					return { done: true, value: undefined };
				},
			}),
		};
	}

	async open(signal?: AbortSignal): Promise<void> {
		abortIfSignalled(signal);
		if (this.currentState === 'open') return;
		if (this.currentState !== 'opening')
			throw new Error(`Desktop server transport is ${this.currentState}.`);
		this.unsubscribe = this.bridge.subscribe((frame) => {
			if (frame === null) {
				this.fail({
					code: 'protocol_error',
					message: 'Desktop server byte endpoint failed.',
				});
				return;
			}
			try {
				validateTransportFrame(frame, MAX_FRAME_BYTES);
			} catch (cause) {
				this.fail({
					code: 'protocol_error',
					message: 'Desktop server frame is invalid.',
					cause,
				});
				return;
			}
			const waiter = this.waiters.shift();
			if (waiter !== undefined)
				waiter.resolve({ done: false, value: frame.slice() });
			else this.inbound.push(frame.slice());
		});
		this.currentState = 'open';
		this.notify();
	}

	async send(
		frame: Uint8Array,
		options: TransportSendOptions = {},
	): Promise<void> {
		abortIfSignalled(options.signal);
		validateTransportFrame(frame, MAX_FRAME_BYTES);
		if (this.currentState !== 'open')
			throw new Error(`Desktop server transport is ${this.currentState}.`);
		await this.bridge.send(frame.slice());
	}

	async waitForWritable(
		requiredBytes = 1,
		signal?: AbortSignal,
	): Promise<void> {
		abortIfSignalled(signal);
		if (
			!Number.isSafeInteger(requiredBytes) ||
			requiredBytes <= 0 ||
			requiredBytes > MAX_FRAME_BYTES
		)
			throw new RangeError('requiredBytes is out of bounds.');
		if (this.currentState !== 'open')
			throw new Error(`Desktop server transport is ${this.currentState}.`);
	}

	async close(
		reason: TransportCloseReason = { code: 'normal' },
	): Promise<void> {
		if (this.currentState === 'closed' || this.currentState === 'failed')
			return;
		this.currentState = 'closing';
		this.notify(reason);
		this.unsubscribe?.();
		this.unsubscribe = undefined;
		this.bridge.close?.();
		this.finish();
		this.currentState = 'closed';
		this.notify(reason);
	}

	onStateChange(
		listener: (state: TransportState, reason?: TransportCloseReason) => void,
	): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private next(): Promise<IteratorResult<Uint8Array>> {
		const frame = this.inbound.shift();
		if (frame !== undefined)
			return Promise.resolve({ done: false, value: frame });
		if (this.currentState === 'closed' || this.currentState === 'failed')
			return Promise.resolve({ done: true, value: undefined });
		return new Promise((resolve, reject) =>
			this.waiters.push({ resolve, reject }),
		);
	}

	private fail(reason: TransportCloseReason): void {
		if (this.currentState === 'closed' || this.currentState === 'failed')
			return;
		this.unsubscribe?.();
		this.unsubscribe = undefined;
		this.bridge.close?.();
		this.currentState = 'failed';
		this.finish(
			new Error(reason.message ?? 'Desktop server transport failed.'),
		);
		this.notify(reason);
	}

	private finish(error?: Error): void {
		this.inbound.splice(0);
		for (const waiter of this.waiters.splice(0)) {
			if (error === undefined) waiter.resolve({ done: true, value: undefined });
			else waiter.reject(error);
		}
	}

	private notify(reason?: TransportCloseReason): void {
		for (const listener of this.listeners) listener(this.currentState, reason);
	}
}

export async function acquireDesktopServerBootstrap(
	host: DesktopHostBridge | undefined,
	bytes: DesktopByteBridge | undefined,
	options: Readonly<{ replaceEndpoint?: boolean; manual?: boolean }> = {},
): Promise<DesktopServerBootstrap | undefined> {
	if (host === undefined && bytes === undefined) return undefined;
	if (
		host === undefined ||
		bytes === undefined ||
		(bytes.version !== 1 && bytes.version !== 2)
	)
		throw new Error('Desktop server bootstrap is incomplete.');
	const context = await host.getContext();
	if (context.hostKind !== 'desktop')
		throw new Error('Desktop server bootstrap has the wrong host kind.');
	if (
		context.profile?.isLocal === false &&
		bytes.openRemoteEndpoint !== undefined
	) {
		const channel = await bytes.openRemoteEndpoint(
			options.replaceEndpoint === true,
			options.manual === true,
		);
		return Object.freeze({
			context,
			transport: new DesktopByteTransport(channel),
		});
	}
	if (options.replaceEndpoint === true) {
		if (typeof bytes.replaceEndpoint !== 'function')
			throw new Error(
				'Desktop connection recovery requires restarting the Electron window.',
			);
		await bytes.replaceEndpoint();
	}
	return Object.freeze({ context, transport: new DesktopByteTransport(bytes) });
}

/** Open the byte endpoint the host created for an already-attached connection.
 * The renderer never learns the profile's origin, credential, or transport: it
 * holds one opaque channel keyed by the connection id `connections.attach`
 * returned. The window's primary endpoint is unaffected. */
export async function acquireDesktopAttachedTransport(
	bridge: DesktopByteBridge | undefined,
	connectionId: string,
): Promise<ByteTransport> {
	if (bridge === undefined)
		throw new Error('Desktop byte bridge is unavailable.');
	if (bridge.version < 2 || typeof bridge.openConnection !== 'function')
		throw new Error(
			'This Desktop version cannot open an attached server connection.',
		);
	if (typeof connectionId !== 'string' || connectionId.length === 0)
		throw new TypeError('connection id is invalid.');
	return new DesktopByteTransport(await bridge.openConnection(connectionId));
}
