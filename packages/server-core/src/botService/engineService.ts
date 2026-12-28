import { EventEmitter } from 'node:events';
import {
	type BotEngineStatus,
	type JsonValue,
	BOT_ENGINE_OPERATIONS as op,
} from '@terminay/protocol';
import type { OperationRegistries } from '../types.js';
import { assertBotAuthority } from './authority.js';
import { BotBuildTracker } from './buildProgress.js';
import {
	BotEngine,
	type EngineDriver,
	type EnginePin,
	type EnginePinStore,
	samePin,
} from './engine.js';
import {
	BOT_IMAGE,
	type BotAgentInstall,
	type BotImagePlan,
	buildBotImage,
	planBotImage,
} from './image.js';
import { EngineCommandError } from './process.js';
import { BotError } from './store.js';

/** Event-driven engine/image owner. Builds are shared by all bots and callers. */
export class BotEngineService extends EventEmitter {
	private candidates: Awaited<ReturnType<BotEngine['discover']>> = [];
	private plan?: BotImagePlan;
	private imageProbeFailed = false;
	private buildTask?: Promise<void>;
	/** Set while the image is being deleted; no build starts under it. */
	private removeTask?: Promise<void>;
	/** The current image's ID, when it was read; undefined while unknown. */
	private imageId?: string;
	private readonly buildTracker: BotBuildTracker;
	private checkTask?: Promise<void>;
	private image: BotEngineStatus['image'] = {
		state: 'missing',
		fingerprint: null,
		builtAt: null,
		error: null,
	};
	private output = Buffer.alloc(0);
	private revision = 0;
	private signature = '';
	private eventRevision = 0;
	private outputRevision = 0;
	private readonly containerChanged = (event: Record<string, unknown> = {}) => {
		const attributes =
			(event.Actor as { Attributes?: Record<string, string> } | undefined)
				?.Attributes ??
			(event.Attributes as Record<string, string> | undefined);
		if (attributes?.['terminay.role'] === 'helper') return;
		this.eventRevision++;
		this.changed();
	};
	/** Set while a check runs; its intermediate states are never published. */
	private checking = false;
	private currentSignature(): string {
		return JSON.stringify([
			this.engine.availability,
			this.candidates,
			this.image,
			this.buildTracker.revision,
			this.outputRevision,
			this.eventRevision,
		]);
	}
	private readonly availabilityChanged = () => {
		if (!this.checking) this.changed();
	};
	private readonly changed = () => {
		const signature = this.currentSignature();
		if (signature === this.signature) return;
		this.signature = signature;
		this.emit('changed', { revision: ++this.revision });
	};
	constructor(
		readonly engine: BotEngine,
		private readonly pins: EnginePinStore,
		private readonly contextPath: string,
		private readonly installs: () => readonly BotAgentInstall[],
		private readonly serverId: string,
		progressPath?: string,
	) {
		super();
		this.buildTracker = new BotBuildTracker(progressPath);
		this.output = Buffer.from(this.buildTracker.retainedOutput);
		engine.on('availability', this.availabilityChanged);
		engine.on('container-event', this.containerChanged);
	}
	get fingerprint(): string {
		return this.plan?.fingerprint ?? '';
	}
	/** The ID of `terminay-bot:local`, or undefined when unknown or absent. */
	get currentImageId(): string | undefined {
		return this.imageId;
	}
	async driver(): Promise<EngineDriver> {
		if (!this.engine.availability.available) await this.check();
		return this.engine.driver;
	}
	/** An explicit check: what it finds is published to every watcher. */
	async check(): Promise<void> {
		await this.probe();
		this.changed();
	}
	/** Checks without publishing. Overlapping calls share one probe, and only
	 * its final state is ever compared or published. */
	private probe(): Promise<void> {
		if (this.checkTask) return this.checkTask;
		this.checking = true;
		this.checkTask = this.checkNow().finally(() => {
			this.checking = false;
			this.checkTask = undefined;
		});
		return this.checkTask;
	}
	private async checkNow(): Promise<void> {
		this.candidates = await this.engine.discover();
		const available = this.candidates.filter((c) => c.available);
		const pin = await this.pins.load();
		const only =
			available.length === 1 && available[0]?.available
				? available[0].details.pin.kind
				: undefined;
		if (pin || only) await this.engine.check(only && !pin ? only : undefined);
		else {
			// Nothing is pinned and there is no single engine to pin: say why,
			// in one state, without asking the engine for a pin it does not have.
			const failure =
				this.candidates.find(
					(c) => !c.available && c.reason !== 'not-installed',
				) ?? this.candidates.find((c) => !c.available);
			this.engine.close();
			this.engine.availability = {
				available: false,
				// Several engines are up: the dashboard asks which one to use.
				reason:
					available.length === 0 && failure && !failure.available
						? failure.reason
						: 'not-running',
			};
		}
		if (this.engine.availability.available)
			await this.refreshImage(this.engine.driver);
	}
	async use(
		kind: unknown,
		address: unknown,
		confirmed: boolean,
	): Promise<void> {
		if (this.buildTask || this.removeTask)
			throw new Error('wait for the image build before switching engines');
		this.candidates = await this.engine.discover();
		const candidate = this.candidates.find(
			(c) =>
				c.available &&
				c.details.pin.kind === kind &&
				c.details.pin.address === address,
		);
		if (!candidate?.available)
			throw new Error('engine candidate unavailable; check again');
		const previous = await this.pins.load();
		if (previous && !samePin(previous, candidate.details.pin) && !confirmed)
			throw new Error('changing the engine requires confirmation');
		await this.engine.check(
			candidate.details.pin.kind,
			true,
			candidate.details.pin,
		);
		if (!this.engine.availability.available)
			throw new Error('selected engine unavailable');
		if (!previous || !samePin(previous, candidate.details.pin))
			this.forgetImage();
		await this.refreshImage(this.engine.driver);
		this.changed();
	}
	/**
	 * Pins the engine at a socket the user named. Nothing changes until the
	 * socket answers as a supported engine and, when another engine is
	 * pinned, the user has confirmed: until then the engine found there is
	 * returned for confirmation.
	 */
	async useSocket(
		value: unknown,
		confirmed: boolean,
	): Promise<{ confirm?: { kind: 'docker' | 'podman'; address: string } }> {
		const address = namedSocketAddress(value);
		this.assertIdle();
		let details: Awaited<ReturnType<BotEngine['inspect']>>;
		try {
			details = await this.engine.inspect(address);
		} catch (error) {
			throw new BotError('validation', socketRefusal(error));
		}
		// A build or a delete may have started while the socket answered.
		this.assertIdle();
		const previous = await this.pins.load();
		const same =
			previous !== undefined &&
			samePin(previous, details.pin) &&
			this.engine.availability.available;
		if (same) return {};
		if (previous && !samePin(previous, details.pin) && !confirmed)
			return { confirm: { kind: details.pin.kind, address } };
		try {
			// A trial: if the named engine fails now, the engine in use and
			// its bots' sessions are left exactly as they were.
			await this.engine.check(details.pin.kind, true, details.pin, true);
		} catch (error) {
			throw new BotError('validation', socketRefusal(error));
		}
		if (!previous || !samePin(previous, details.pin)) this.forgetImage();
		this.candidates = await this.engine.discover();
		await this.refreshImage(this.engine.driver);
		this.changed();
		return {};
	}
	private assertIdle(): void {
		if (this.buildTask)
			throw new BotError(
				'conflict',
				'Wait for the image build to finish, then try again.',
			);
		if (this.removeTask)
			throw new BotError(
				'conflict',
				'Wait for the image to finish deleting, then try again.',
			);
	}
	/** Another engine's image state, and its failure, say nothing of this one. */
	private forgetImage(): void {
		this.imageId = undefined;
		this.imageProbeFailed = false;
		this.image = {
			state: 'missing',
			fingerprint: null,
			builtAt: null,
			error: null,
		};
	}
	/**
	 * Deletes `terminay-bot:local`, never by force: an image a container
	 * still uses stays. Refused while a build runs or any bot container of
	 * this server exists.
	 */
	removeImage(): Promise<void> {
		if (this.buildTask)
			return Promise.reject(
				new BotError(
					'conflict',
					'The image is building. Wait for the build to finish, then try again.',
				),
			);
		if (this.removeTask) return this.removeTask;
		const work = async () => {
			const driver = await this.driver();
			const containers = (
				await driver.run([
					'container',
					'ls',
					'-aq',
					'--filter',
					`label=terminay.server=${this.serverId}`,
					'--filter',
					'label=terminay.bot',
					'--filter',
					'label=terminay.managed=1',
					'--filter',
					'label!=terminay.helper',
					'--filter',
					'label!=terminay.role=helper',
				])
			)
				.trim()
				.split(/\s+/)
				.filter(Boolean);
			if (containers.length)
				throw new BotError('conflict', inUseRefusal(containers.length));
			try {
				await driver.run(['image', 'rm', BOT_IMAGE]);
			} catch (error) {
				if (error instanceof EngineCommandError && error.code === 'conflict')
					throw new BotError('conflict', inUseRefusal());
				if (
					!(error instanceof EngineCommandError && error.code === 'not-found')
				)
					throw error;
			}
			this.imageId = undefined;
			this.image = {
				state: 'missing',
				fingerprint: null,
				builtAt: null,
				error: null,
			};
			this.buildTracker.forgetCompleted();
			this.output = Buffer.from(this.buildTracker.retainedOutput);
			this.outputRevision++;
			this.changed();
		};
		this.removeTask = work().finally(() => {
			this.removeTask = undefined;
		});
		return this.removeTask;
	}
	private async refreshImage(driver: EngineDriver): Promise<void> {
		let resource: Awaited<ReturnType<EngineDriver['inspect']>>;
		try {
			this.plan = await planBotImage(
				this.contextPath,
				this.installs(),
				driver.details.botUid,
				driver.details.botGid,
			);
			if (this.buildTask) return;
			resource = await driver.inspect('image', BOT_IMAGE);
		} catch {
			this.imageProbeFailed = true;
			this.imageId = undefined;
			this.image = {
				state: 'failed',
				fingerprint: null,
				builtAt: null,
				error:
					'Could not inspect the bot image. Check engine access and try again.',
			};
			return;
		}
		const recoveringProbe = this.imageProbeFailed;
		this.imageProbeFailed = false;
		this.imageId = typeof resource?.Id === 'string' ? resource.Id : undefined;
		const fingerprint =
			resource?.Config?.Labels?.['terminay.fingerprint'] ?? null;
		const created = Date.parse(String(resource?.Created ?? ''));
		this.image = {
			state:
				this.image.state === 'failed' && !recoveringProbe
					? 'failed'
					: !resource
						? 'missing'
						: fingerprint === this.plan.fingerprint
							? 'current'
							: 'outdated',
			fingerprint,
			builtAt: Number.isFinite(created) ? created : null,
			error: recoveringProbe ? null : this.image.error,
		};
	}
	async status(): Promise<BotEngineStatus> {
		// Opening the dashboard checks availability, never a timer. The reader
		// gets the result in this reply, so the check publishes nothing: a
		// watcher that rereads status on every change could otherwise never stop.
		await this.probe();
		const pin = await this.pins.load();
		const a = this.engine.availability;
		let runningContainers = 0,
			botContainers = 0;
		if (a.available) {
			const d = this.engine.driver;
			const count = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
			runningContainers = count(await d.run(['container', 'ls', '-q']));
			botContainers = count(
				await d.run([
					'container',
					'ls',
					'-aq',
					'--filter',
					`label=terminay.server=${this.serverId}`,
					'--filter',
					'label=terminay.bot',
					'--filter',
					'label=terminay.managed=1',
					'--filter',
					'label!=terminay.helper',
				]),
			);
		}
		const build = this.buildTracker.snapshot;
		return {
			engine: a.available ? a.details.pin.kind : (pin?.kind ?? null),
			available: a.available,
			reason: a.available ? null : a.reason,
			detail: a.available
				? a.details.limitsEnforced
					? ''
					: 'Engine resource limits are not enforced'
				: !pin && this.candidates.filter((c) => c.available).length > 1
					? 'Choose a local engine'
					: {
							'not-installed': 'Install Docker or Podman on the server',
							'not-running': 'Start the selected container engine',
							'permission-denied':
								'The server account cannot access the container engine',
							'remote-engine': 'Bots require a local engine',
							'unsupported-engine-mode':
								'This engine mode is unsupported; rootless Docker is not supported',
							'unsupported-platform': 'Bots require macOS or Linux',
							'engine-changed':
								'The pinned engine identity changed; choose Use this engine',
						}[a.reason],
			pinned: pin ? { kind: pin.kind, address: pin.address } : null,
			candidates: this.candidates
				.filter(
					(c) =>
						!a.available ||
						!c.available ||
						c.details.pin.identity !== a.details.pin.identity ||
						c.details.pin.address === a.details.pin.address,
				)
				.map((c) => ({
					kind: c.available ? c.details.pin.kind : c.kind,
					address: c.available ? c.details.pin.address : null,
					available: c.available,
					reason: c.available ? null : c.reason,
				})),
			runningContainers,
			botContainers,
			image: { ...this.image },
			build: build
				? { ...build, steps: build.steps.map((step) => ({ ...step, log: '' })) }
				: null,
		};
	}
	build({ clean = false }: { clean?: boolean } = {}): Promise<void> {
		if (this.buildTask) {
			// A clean rebuild never joins a build that uses the cache.
			if (clean)
				return Promise.reject(
					new BotError(
						'conflict',
						'The image is already building. Wait for the build to finish, then try again.',
					),
				);
			return this.buildTask;
		}
		const work = async () => {
			await this.removeTask?.catch(() => undefined);
			const driver = await this.driver();
			this.plan = await planBotImage(
				this.contextPath,
				this.installs(),
				driver.details.botUid,
				driver.details.botGid,
			);
			const plan = this.plan;
			this.buildTracker.start(
				driver.details.pin.identity,
				plan.fingerprint,
				!!this.image.fingerprint,
			);
			this.output = Buffer.alloc(0);
			// A later probe must not clear this build's failure as its own.
			this.imageProbeFailed = false;
			this.image = { ...this.image, state: 'building', error: null };
			this.changed();
			try {
				await buildBotImage(
					driver,
					this.contextPath,
					plan,
					(chunk) => {
						this.buildTracker.output(chunk);
						this.output = Buffer.from(this.buildTracker.retainedOutput);
						this.outputRevision++;
						this.changed();
					},
					(id, description, state) => {
						this.buildTracker.step(id, description, state);
						this.changed();
					},
					(event) => {
						this.buildTracker.event(event);
						this.changed();
					},
					{ clean },
				);
				try {
					const built = await driver.inspect('image', BOT_IMAGE);
					this.imageId = typeof built?.Id === 'string' ? built.Id : undefined;
				} catch {
					this.imageId = undefined;
				}
				this.buildTracker.finish(true);
				this.output = Buffer.from(this.buildTracker.retainedOutput);
				this.image = {
					state: 'current',
					fingerprint: plan.fingerprint,
					builtAt: Date.now(),
					error: null,
				};
			} catch {
				this.buildTracker.finish(false);
				this.output = Buffer.from(this.buildTracker.retainedOutput);
				this.image = {
					...this.image,
					state: 'failed',
					error: 'Image build failed; inspect the build log',
				};
				throw new Error('bot image build failed');
			} finally {
				this.changed();
			}
		};
		this.buildTask = work().finally(() => {
			this.buildTask = undefined;
		});
		return this.buildTask;
	}
	async ensureImage(driver: EngineDriver): Promise<string> {
		await this.removeTask?.catch(() => undefined);
		await this.refreshImage(driver);
		if (this.image.state !== 'current' && !this.keptImageUsable()) {
			try {
				await this.build();
			} catch (error) {
				// Inspected directly: a probe through refreshImage could replace
				// the build's failure with one of its own.
				await this.removeTask?.catch(() => undefined);
				const kept = await driver
					.inspect('image', BOT_IMAGE)
					.catch(() => undefined);
				const fingerprint = kept?.Config?.Labels?.['terminay.fingerprint'];
				if (!this.plan || fingerprint !== this.plan.fingerprint) throw error;
				this.imageId = typeof kept?.Id === 'string' ? kept.Id : undefined;
				return this.plan.fingerprint;
			}
		}
		return this.image.fingerprint!;
	}
	/** A failed build leaves the previous image. One with the current
	 * fingerprint is what a build would make, so it serves as it is, while the
	 * state stays `failed` to keep the failure shown. */
	private keptImageUsable(): boolean {
		return (
			// While a build runs the state may be stale: join the build.
			!this.buildTask &&
			this.image.state === 'failed' &&
			this.image.fingerprint !== null &&
			this.image.fingerprint === this.plan?.fingerprint
		);
	}
	operations(): OperationRegistries {
		const authorize = (r: Parameters<typeof assertBotAuthority>[0]) =>
			assertBotAuthority(r);
		return {
			policies: Object.fromEntries(
				Object.values(op).map((name) => [name, { scope: 'write' as const }]),
			),
			queries: {
				[op.progress]: (r) => {
					authorize(r.context);
					return this.buildTracker.snapshot as unknown as JsonValue;
				},
				[op.status]: async (r) => {
					authorize(r.context);
					const result = await this.status();
					authorize(r.context);
					return result as unknown as JsonValue;
				},
				[op.log]: (r) => {
					authorize(r.context);
					return {
						result: { encoding: 'utf-8', bytes: this.output.length },
						body: new Uint8Array(this.output),
					};
				},
			},
			commands: {
				[op.check]: async (r) => {
					authorize(r.context);
					await this.check();
					return { result: null };
				},
				[op.build]: async (r) => {
					authorize(r.context);
					const p = r.envelope.payload as Record<string, JsonValue> | null;
					const clean = p?.clean;
					if (clean !== undefined && typeof clean !== 'boolean')
						throw new BotError('validation', 'invalid build request');
					await this.build({ clean: clean === true });
					return { result: null };
				},
				[op.remove]: async (r) => {
					authorize(r.context);
					await this.removeImage();
					return { result: null };
				},
				[op.useSocket]: async (r) => {
					authorize(r.context);
					const p = r.envelope.payload as Record<string, JsonValue> | null;
					const confirmed = p?.confirmed;
					if (confirmed !== undefined && typeof confirmed !== 'boolean')
						throw new BotError('validation', 'invalid socket request');
					const answer = await this.useSocket(p?.address, confirmed === true);
					return { result: (answer.confirm ? answer : null) as JsonValue };
				},
				[op.acknowledge]: async (r) => {
					authorize(r.context);
					const buildId = (r.envelope.payload as Record<string, JsonValue>)
						?.buildId;
					if (typeof buildId !== 'string' || !buildId || buildId.length > 128)
						throw new TypeError('invalid build id');
					if (this.buildTracker.acknowledge(buildId)) this.changed();
					return { result: null };
				},
				[op.use]: async (r) => {
					authorize(r.context);
					const p = r.envelope.payload as Record<string, JsonValue>;
					await this.use(p?.kind, p?.address, p?.confirmed === true);
					return { result: null };
				},
			},
		};
	}
	async close(): Promise<void> {
		await this.buildTask?.catch(() => undefined);
		await this.removeTask?.catch(() => undefined);
		this.engine.off('availability', this.availabilityChanged);
		this.engine.off('container-event', this.containerChanged);
		this.engine.close();
	}
}

export function validateEnginePin(value: unknown): EnginePin {
	const p = value as EnginePin;
	if (
		!p ||
		!['docker', 'podman'].includes(p.kind) ||
		typeof p.address !== 'string' ||
		!p.address ||
		typeof p.identity !== 'string' ||
		!p.identity ||
		typeof p.connection !== 'boolean' ||
		(p.version !== undefined && p.version !== 2) ||
		(p.version === 2 && (!p.address.startsWith('unix:///') || p.connection))
	)
		throw new TypeError('invalid engine pin');
	return {
		kind: p.kind,
		address: p.address,
		identity: p.identity,
		connection: p.connection,
		...(p.version === 2 ? { version: 2 as const } : {}),
	};
}

/** A socket the user named, as a `unix://` address, or a refusal in words. */
export function namedSocketAddress(value: unknown): string {
	if (typeof value !== 'string')
		throw new BotError('validation', 'Enter the path of a Unix socket.');
	if (
		value.length > 4096 ||
		[...value].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)
	)
		throw new BotError('validation', 'That socket path is not valid.');
	const text = value.trim();
	if (!text)
		throw new BotError('validation', 'Enter the path of a Unix socket.');
	const address = text.startsWith('/') ? `unix://${text}` : text;
	if (
		!address.startsWith('unix:///') ||
		address.includes('?') ||
		address.includes('#')
	)
		throw new BotError(
			'validation',
			'Bots need a local Unix socket, such as /var/run/docker.sock.',
		);
	return address;
}

function socketRefusal(error: unknown): string {
	const code = error instanceof EngineCommandError ? error.code : '';
	switch (code) {
		case 'remote-engine':
			return 'Bots need a local Unix socket, such as /var/run/docker.sock.';
		case 'not-installed':
			return 'Nothing is at that socket path.';
		case 'permission-denied':
			return 'The server account is not allowed to use that socket.';
		case 'unsupported-engine-mode':
			return 'That engine is not supported. Rootless Docker is not supported: use rootful Docker or Podman.';
		case 'unsupported-platform':
			return 'Bots are not supported on this platform.';
		default:
			return 'Nothing answered at that socket. Start the engine, then try again.';
	}
}

function inUseRefusal(count?: number): string {
	const who =
		count === undefined
			? 'Bot containers still use'
			: count === 1
				? 'A bot container still uses'
				: `${count} bot containers still use`;
	return `${who} the image, so it cannot be deleted. Rebuild image replaces it instead.`;
}
