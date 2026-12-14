import type {
	TerminayHostConnectionAttachment,
	TerminayHostConnectionProfile,
	TerminayHostConnectionStatus,
	TerminayWorkspaceComposition,
} from '@terminay/protocol';

/** Non-secret profile metadata the host is allowed to name in the bridge. It
 * deliberately excludes origins, credentials, and pairing material. */
export type DesktopConnectionProfileRecord = Readonly<{
	id: string;
	isLocal: boolean;
	label: string;
	serverId?: string;
}>;

/** One live connection owned by main. The renderer holds only its opaque
 * connection id; the transport, credential, and MessagePort stay here. */
export type DesktopConnectionLane = Readonly<{
	/** Stable server identity this lane's byte endpoint is bound to. */
	serverId: string;
	close: () => Promise<void> | void;
}>;

export type DesktopWindowConnectionsOptions = Readonly<{
	/** The profile whose bundle this window runs. Never rebound by attach. */
	primaryProfileId: string;
	/** Server identity of the primary connection. */
	primaryServerId: string;
	listProfiles: () => readonly DesktopConnectionProfileRecord[];
	/**
	 * Open this profile's transport and hand the renderer its byte endpoint.
	 * Everything credential-bearing happens inside this callback, in main.
	 * `onLost` is invoked if the lane dies without an explicit detach.
	 * `signal` aborts once the attachment is detached, replaced, or released
	 * with its document: the open must then stop and post no endpoint.
	 */
	openLane: (
		profile: DesktopConnectionProfileRecord,
		connectionId: string,
		onLost: () => void,
		signal: AbortSignal,
	) => Promise<DesktopConnectionLane>;
	/** Publish `connections.changed` to the bound document. */
	onChanged?: (profiles: readonly TerminayHostConnectionProfile[]) => void;
	/** Persist this window's composition as device-local presentation state. */
	persistComposition?: (composition: TerminayWorkspaceComposition) => void;
	composition?: TerminayWorkspaceComposition;
}>;

type AttachedRecord = {
	connectionId: string;
	profileId: string;
	serverId?: string;
	status: TerminayHostConnectionStatus;
	lane?: DesktopConnectionLane;
	abort: AbortController;
	/** Set while the lane is opening; every attach in that time shares it. */
	opening?: Promise<TerminayHostConnectionAttachment>;
};

let attachSequence = 0;

/**
 * Per-window bookkeeping for one primary connection plus an attached set.
 *
 * A window's primary stays the profile it was bound with (Local for a normal
 * Desktop window); `attach` never rebinds it. Every attached connection is
 * torn down with the window.
 */
export class DesktopWindowConnections {
	private readonly attached = new Map<string, AttachedRecord>();
	private currentComposition: TerminayWorkspaceComposition | undefined;
	private disposed = false;
	/** Settles once every lane released with a replaced document is closed. */
	private released: Promise<void> = Promise.resolve();

	constructor(private readonly options: DesktopWindowConnectionsOptions) {
		this.currentComposition = options.composition;
	}

	get composition(): TerminayWorkspaceComposition | undefined {
		return this.currentComposition;
	}

	/** The profile whose bundle this window runs. */
	get primaryProfileId(): string {
		return this.options.primaryProfileId;
	}

	/** Publish the profile list again after the remembered set changed. */
	refresh(): void {
		this.publish();
	}

	/** The sanitized profile list the `connections.list` action answers with. */
	list(): readonly TerminayHostConnectionProfile[] {
		const profiles = this.options
			.listProfiles()
			.map((profile) => this.sanitize(profile));
		return Object.freeze(profiles);
	}

	/**
	 * Open an attached connection and post its endpoint to the document.
	 *
	 * An endpoint is posted once, when its lane opens. So a record is shared
	 * only while it is still opening; a document that asks again for a lost or
	 * already-delivered connection has no live channel for it, and gets a fresh
	 * lane under a new connection id. The old lane is closed first, so it never
	 * holds a server window slot the new one needs.
	 */
	async attach(profileId: string): Promise<TerminayHostConnectionAttachment> {
		if (this.disposed) throw new Error('This window is closed.');
		if (profileId === this.options.primaryProfileId)
			throw new Error('The primary connection is already attached.');
		const existing = this.attached.get(profileId);
		if (existing?.opening !== undefined) return existing.opening;
		const profile = this.options
			.listProfiles()
			.find((candidate) => candidate.id === profileId);
		if (profile === undefined) {
			if (existing !== undefined) {
				this.attached.delete(profileId);
				existing.abort.abort();
				this.publish();
				await closeQuietly(existing.lane);
			}
			throw new Error('That connection profile is no longer available.');
		}
		existing?.abort.abort();
		attachSequence += 1;
		const connectionId = `connection:${attachSequence.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
		const record: AttachedRecord = {
			connectionId,
			profileId,
			status: 'connecting',
			abort: new AbortController(),
			...(profile.serverId === undefined ? {} : { serverId: profile.serverId }),
		};
		this.attached.set(profileId, record);
		this.publish();
		const opening = this.open(record, profile, existing?.lane);
		record.opening = opening;
		const settled = () => {
			record.opening = undefined;
		};
		opening.then(settled, settled);
		return opening;
	}

	private async open(
		record: AttachedRecord,
		profile: DesktopConnectionProfileRecord,
		replaced: DesktopConnectionLane | undefined,
	): Promise<TerminayHostConnectionAttachment> {
		const { connectionId, profileId } = record;
		try {
			await closeQuietly(replaced);
			await this.released;
			if (this.disposed || this.attached.get(profileId) !== record)
				throw new Error('That connection was detached while it opened.');
			const lane = await this.options.openLane(
				profile,
				connectionId,
				() => this.markLost(profileId, connectionId),
				record.abort.signal,
			);
			if (this.disposed || this.attached.get(profileId) !== record) {
				await closeQuietly(lane);
				throw new Error('That connection was detached while it opened.');
			}
			if (record.status !== 'connecting') {
				await closeQuietly(lane);
				throw new Error('That connection was lost while it opened.');
			}
			record.lane = lane;
			record.serverId = lane.serverId;
			record.status = 'connected';
			this.publish();
			return Object.freeze({
				connectionId,
				profileId,
				serverId: lane.serverId,
			});
		} catch (error) {
			if (this.attached.get(profileId) === record) {
				this.attached.delete(profileId);
				record.abort.abort();
				this.publish();
			}
			throw error;
		}
	}

	async detach(profileId: string): Promise<void> {
		if (profileId === this.options.primaryProfileId)
			throw new Error('The primary connection cannot be detached.');
		const record = this.attached.get(profileId);
		if (record === undefined) return;
		this.attached.delete(profileId);
		record.abort.abort();
		await closeQuietly(record.lane);
		this.publish();
	}

	/** Store the window's composition. Profiles that are not attached, or not
	 * reachable, stay in the record: the renderer greys their tabs. */
	writeComposition(composition: TerminayWorkspaceComposition): void {
		this.currentComposition = composition;
		this.options.persistComposition?.(composition);
	}

	/**
	 * Release every attached connection the current document holds, because
	 * that document is being replaced (a main-frame load) or its render process
	 * is gone. Unlike `dispose`, the window stays usable: its next document
	 * attaches again, and those opens wait until these lanes are closed.
	 */
	releaseDocument(): Promise<void> {
		if (this.disposed || this.attached.size === 0) return this.released;
		const records = [...this.attached.values()];
		this.attached.clear();
		for (const record of records) record.abort.abort();
		this.publish();
		const previous = this.released;
		this.released = (async () => {
			await previous;
			await Promise.all(records.map((record) => closeQuietly(record.lane)));
		})();
		return this.released;
	}

	/** Release every attached connection with the window. */
	async dispose(): Promise<void> {
		if (this.disposed) return;
		this.disposed = true;
		const records = [...this.attached.values()];
		this.attached.clear();
		for (const record of records) record.abort.abort();
		for (const record of records) await closeQuietly(record.lane);
	}

	private markLost(profileId: string, connectionId: string): void {
		const record = this.attached.get(profileId);
		if (record === undefined || record.connectionId !== connectionId) return;
		if (record.status === 'offline') return;
		const lane = record.lane;
		record.status = 'offline';
		record.lane = undefined;
		void closeQuietly(lane);
		this.publish();
	}

	private sanitize(
		profile: DesktopConnectionProfileRecord,
	): TerminayHostConnectionProfile {
		const isPrimary = profile.id === this.options.primaryProfileId;
		const record = this.attached.get(profile.id);
		const status: TerminayHostConnectionStatus = isPrimary
			? 'connected'
			: (record?.status ?? 'offline');
		const serverId = isPrimary
			? this.options.primaryServerId
			: (record?.serverId ?? profile.serverId);
		return Object.freeze({
			id: profile.id,
			isLocal: profile.isLocal,
			label: profile.label,
			status,
			attached: isPrimary || record !== undefined,
			...(serverId === undefined ? {} : { serverId }),
		});
	}

	private publish(): void {
		if (this.disposed) return;
		try {
			this.options.onChanged?.(this.list());
		} catch {
			// Status publication is observability for the bound document. It must
			// never destabilize an attach, detach, or window teardown path.
		}
	}
}

async function closeQuietly(lane: DesktopConnectionLane | undefined) {
	if (lane === undefined) return;
	try {
		await lane.close();
	} catch {
		// A lane whose transport already failed needs no further teardown.
	}
}

/** The navigation and crash events of a window's webContents this needs. */
export type DocumentLossSource = {
	on(
		event: 'did-start-navigation',
		listener: (
			event: unknown,
			url: string,
			isInPlace: boolean,
			isMainFrame: boolean,
		) => void,
	): unknown;
	on(event: 'render-process-gone', listener: () => void): unknown;
};

/**
 * Call `release` whenever the window's document is replaced or lost: a
 * cross-document load of the main frame (reload, Force reload) or a gone
 * render process. A frame loading inside the document, or a same-document
 * navigation, keeps every channel the document holds.
 */
export function releaseOnDocumentLoss(
	source: DocumentLossSource,
	release: () => void,
): void {
	source.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
		if (isMainFrame && !isInPlace) release();
	});
	source.on('render-process-gone', () => release());
}
