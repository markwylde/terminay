import {
	type PreviewLinkState,
	previewExternalUrl,
} from '../file-viewer/preview/htmlPreviewLinks.ts';
import type { PreviewHost } from './PreviewHost';
import {
	isPreviewExternalUrl,
	isPreviewMessage,
	isPreviewResourceRequest,
	isPreviewStorageMutation,
	type MdxPreviewMessage,
} from './previewMessages.ts';
import { previewGuestDocument } from './previewGuest.ts';
import type { PreviewStorageBroker } from './PreviewStorageBroker';
import {
	PREVIEW_RUNTIME_LIMITS,
	nextPreviewRestart,
	type PreviewResource,
} from './previewRuntime.ts';

export { PREVIEW_RUNTIME_LIMITS } from './previewRuntime.ts';

export type PreviewRuntimeState =
	| 'loading'
	| 'ready'
	| 'compile-timeout'
	| 'resource-timeout'
	| 'crash'
	| 'unresponsive'
	| 'repeated-restart'
	| 'unavailable'
	| 'closed';

export interface PreviewControllerOptions {
	readonly runtimeId: string;
	readonly bundle: Uint8Array;
	readonly storageKey: string;
	readonly host: PreviewHost;
	readonly storage: PreviewStorageBroker;
	readonly resources?: readonly PreviewResource[];
	readonly onMessage?: (message: MdxPreviewMessage) => void;
	readonly onExternalUrl?: (url: string) => void;
	readonly now?: () => number;
	/** Whether the user's latest gesture was made in this preview; none by default. */
	readonly userActive?: () => boolean;
	/** Interval state for links and downloads, kept by the host across rebuilds. */
	readonly linkState?: PreviewLinkState;
	/** The least time between two honoured links or downloads; one second by default. */
	readonly minLinkIntervalMs?: number;
	readonly setTimeout?: (handler: () => void, ms: number) => number;
	readonly clearTimeout?: (id: number) => void;
}

export class PreviewController {
	state: PreviewRuntimeState = 'loading';
	private readonly listeners: Array<() => void> = [];
	private timer: number | undefined;
	private resourceToken: string | undefined;
	private restarts = 0;
	private readonly linkState: PreviewLinkState;
	private destroyed = false;
	private readonly options: PreviewControllerOptions;
	constructor(options: PreviewControllerOptions) {
		this.options = options;
		this.linkState = options.linkState ?? {
			lastOpenedAt: Number.NEGATIVE_INFINITY,
		};
		if (!options.host.capability.available) this.state = 'unavailable';
	}
	track(cleanup: () => void): void {
		this.listeners.push(cleanup);
	}
	attach(frame: {
		srcdoc: string;
		setAttribute(name: string, value: string): void;
	}): void {
		if (
			this.state === 'unavailable' ||
			!this.options.host.capability.available
		) {
			this.state = 'unavailable';
			return;
		}
		if (this.destroyed) return;
		frame.setAttribute('sandbox', this.options.host.capability.sandbox);
		// Each attachment gets a fresh token even if it reuses the same compilation.
		this.resourceToken = this.options.resources?.length
			? crypto.getRandomValues(new Uint32Array(4)).join('-')
			: undefined;
		frame.srcdoc = previewGuestDocument(
			this.options.runtimeId,
			new TextDecoder().decode(this.options.bundle),
			this.options.storage.snapshot(this.options.storageKey),
			this.resourceToken,
		);
		this.watchReady();
	}
	handleMessage(
		event: { source: unknown; data: unknown; ports?: readonly MessagePort[] },
		source: unknown,
	): void {
		if (this.destroyed || source == null || event.source !== source) return;
		const port = event.ports?.length === 1 ? event.ports[0] : undefined;
		if (
			port &&
			this.resourceToken &&
			isPreviewResourceRequest(
				event.data,
				this.options.runtimeId,
				this.resourceToken,
			)
		) {
			this.resourceToken = undefined;
			try {
				port.postMessage(
					this.options.resources?.map(({ resourceId, blob }) => ({
						resourceId,
						blob,
					})),
				);
			} finally {
				port.close();
			}
			return;
		}
		if (isPreviewStorageMutation(event.data, this.options.runtimeId)) {
			this.options.storage.persist(this.options.storageKey, event.data);
			return;
		}
		if (isPreviewExternalUrl(event.data, this.options.runtimeId)) {
			const url = this.externalUrl(event.data.url);
			if (url !== undefined) this.options.onExternalUrl?.(url);
			return;
		}
		if (!isPreviewMessage(event.data, this.options.runtimeId)) return;
		if (event.data.kind === 'download') {
			const url = this.externalUrl(event.data.url);
			if (url !== undefined) this.options.onMessage?.({ ...event.data, url });
			return;
		}
		if (event.data.kind === 'ready') {
			this.state = 'ready';
			this.clearTimer();
		}
		this.options.onMessage?.(event.data);
	}
	fail(
		state: 'compile-timeout' | 'resource-timeout' | 'crash' | 'unresponsive',
	): void {
		if (this.destroyed) return;
		this.destroyRuntime();
		if (nextPreviewRestart(this.restarts) === 'repeated-restart') {
			this.state = 'repeated-restart';
			this.options.onMessage?.({
				version: 1,
				kind: 'diagnostic',
				runtimeId: this.options.runtimeId,
				message: 'Preview crashed repeatedly. Restart it to try again.',
			});
			return;
		}
		this.restarts += 1;
		this.state = state;
	}
	dispose(): void {
		this.destroyed = true;
		this.state = 'closed';
		this.destroyRuntime();
		this.options.host.destroy();
	}
	/** Links and downloads leave Terminay only on a gesture, one a second (ADR-0197). */
	private externalUrl(raw: string): string | undefined {
		return previewExternalUrl(raw, this.linkState, {
			now: (this.options.now ?? (() => performance.now()))(),
			userActive: this.options.userActive?.() === true,
			minIntervalMs: this.options.minLinkIntervalMs,
		});
	}
	private watchReady(): void {
		const setTimer =
			this.options.setTimeout ??
			((handler, ms) => window.setTimeout(handler, ms));
		this.timer = setTimer(() => {
			if (this.state === 'ready' || this.destroyed) return;
			this.fail('unresponsive');
			this.options.onMessage?.({
				version: 1,
				kind: 'diagnostic',
				runtimeId: this.options.runtimeId,
				message: 'Preview did not become ready. Restart it to try again.',
			});
		}, PREVIEW_RUNTIME_LIMITS.readyTimeoutMs);
	}
	private destroyRuntime(): void {
		this.resourceToken = undefined;
		this.clearTimer();
		for (const listener of this.listeners) listener();
		this.listeners.length = 0;
	}
	private clearTimer(): void {
		if (this.timer === undefined) return;
		this.clearTimeoutId(this.timer);
		this.timer = undefined;
	}
	private clearTimeoutId(id: number): void {
		(this.options.clearTimeout ?? ((timer) => window.clearTimeout(timer)))(id);
	}
}
