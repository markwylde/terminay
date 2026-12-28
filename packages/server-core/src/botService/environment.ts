import { EventEmitter } from 'node:events';
import {
	type BotContainerAction,
	type BotEnvironmentOverview,
	type BotEnvironmentSetSettings,
	type BotEnvironmentSettings,
	type BotEnvironmentState,
	type BotResourceLimits,
	type BotSiblingContainer,
	botEnvironmentId,
	botResourceLimits,
	DEFAULT_BOT_IDLE_STOP_MS,
	DEFAULT_BOT_RESOURCE_LIMITS,
	parseBotEnvironmentSetSettings,
	protocolError,
} from '@terminay/protocol';
import { BOT_BROWSER_SECURITY_OPT } from './browserSandbox.js';
import type { BotEngine, EngineDriver, EngineResource } from './engine.js';
import { ownedResource, removeContainer } from './engine.js';
import {
	type BotActivity,
	type BotDeadlineClock,
	BotIdleDeadline,
} from './idle.js';
import { BOT_IMAGE } from './image.js';
import { BotLogTail } from './log.js';
import { EngineCommandError } from './process.js';
import { BotError, BotImageBuildError, type BotStore } from './store.js';
import type { BotTokenLease } from './tokens.js';

export interface BotConfigFile {
	readonly path: string;
	readonly content: string;
}
export interface BotEnvironmentDefinition {
	readonly id: string;
	readonly limits?: BotResourceLimits;
	readonly idleStopMs?: number | null;
	readonly configFiles?: readonly BotConfigFile[];
	/** The agent's declared native memory directory, relative to /home/bot. */
	readonly nativeMemory?: string;
}
/**
 * What `terminay-init --memory-link` did: placed the link, found it already
 * in place, or left the location alone for the given reason.
 */
export type BotMemoryLinkStatus = 'linked' | 'unchanged' | `refused:${string}`;
/** What a session starts with once its container is prepared. */
export interface BotPreparedSession {
	readonly environment: Readonly<Record<string, string>>;
	/** Null when the agent declares no native memory directory. */
	readonly memoryLink: BotMemoryLinkStatus | null;
}
export interface BotEnvironmentHooks {
	/** These callbacks are server-owned, never extension or renderer callbacks. */
	readonly engine: () => Promise<EngineDriver>;
	readonly settings?: Pick<
		BotStore,
		'environmentSettings' | 'setEnvironmentSettings'
	>;
	readonly ensureImage: (
		driver: EngineDriver,
		progress: (chunk: string) => void,
	) => Promise<string>;
	readonly currentFingerprint: () => string;
	/** The current bot image's ID; undefined when unknown or absent. */
	readonly currentImageId?: () => string | undefined;
	readonly closeHelper: (botId: string) => Promise<void>;
	readonly stopSessions: (botId: string) => Promise<void>;
	/** Vault-backed bootstrap delivered on stdin. */
	readonly bootstrap: (botId: string) => Promise<{
		readonly vncPassword: string;
		/** Authenticates view-only streams: no input, no clipboard. */
		readonly vncViewPassword: string;
	}>;
	/** Resolve the engine-side gid (including inside a Podman machine). */
	readonly socketGid?: (driver: EngineDriver) => Promise<number>;
	readonly secrets: (botId: string) => Promise<readonly string[]>;
	readonly logTokens?: (botId: string) => Promise<BotTokenLease>;
	readonly now?: () => number;
	readonly timers?: BotDeadlineClock;
}
const defaults = DEFAULT_BOT_RESOURCE_LIMITS;
const noActivity: BotActivity = {
	runningSessions: 0,
	queuedSessions: 0,
	shells: 0,
	desktops: 0,
};
const nameFor = (id: string) => `terminay-bot-${botEnvironmentId(id)}`;

/** The AppArmor profile bot containers run under (ADR-0120). */
export type BotAppArmorProfile = 'terminay-bot' | 'default';
export interface BotAppArmorDecision {
	readonly profile: BotAppArmorProfile;
	/** User namespaces are refused and `terminay-bot` is not loaded. */
	readonly sandboxRefused: boolean;
}
const ENGINE_DEFAULT: BotAppArmorDecision = Object.freeze({
	profile: 'default',
	sandboxRefused: false,
});
export const BOT_APPARMOR_LABEL = 'terminay.apparmor';
export const BOT_BROWSER_SANDBOX_REFUSED = 'userns-refused-no-profile';
const APPARMOR_PROBE_DEADLINE_MS = 20_000;

/** A container's recorded AppArmor choice; one created before it was
 * recorded ran under the engine default. */
export const botAppArmorLabel = (
	container: EngineResource | undefined,
): BotAppArmorProfile =>
	container?.Config?.Labels?.[BOT_APPARMOR_LABEL] === 'terminay-bot'
		? 'terminay-bot'
		: 'default';

/** An image ID without its optional `sha256:` prefix. */
function imageDigest(id: string | undefined): string | undefined {
	return id?.replace(/^sha256:/, '') || undefined;
}

/** Current when it runs the current image, of the current inputs, under the
 * AppArmor choice the server would give a new container now. An unknown
 * choice or image ID (the engine could not be asked, or no image exists)
 * never makes a container out of date. */
export function botContainerCurrent(
	container: EngineResource | undefined,
	fingerprint: string,
	appArmor: BotAppArmorProfile | undefined,
	imageId?: string,
): boolean {
	const current = imageDigest(imageId);
	const running = imageDigest(container?.Image);
	return (
		container?.Config?.Labels?.['terminay.fingerprint'] === fingerprint &&
		(appArmor === undefined || botAppArmorLabel(container) === appArmor) &&
		(current === undefined || running === undefined || running === current)
	);
}

/** Bot definitions can be registered while the engine is absent. Resources are
 * touched only on demand. Per-bot queues serialize lifecycle and event repair. */
export class BotEnvironmentService extends EventEmitter {
	private closed = false;
	private readonly bots = new Map<string, BotEnvironmentDefinition>();
	private readonly states = new Map<string, BotEnvironmentState>();
	private readonly queues = new Map<string, Promise<unknown>>();
	private readonly deadlines = new Map<string, BotIdleDeadline>();
	private readonly activity = new Map<string, BotActivity>();
	/** Bots whose remember execution has begun preparing its container, and
	 * may have a process in it, until no remember execution is active. */
	private readonly rememberInContainer = new Set<string>();
	private readonly appArmorDecisions = new Map<
		string,
		Promise<BotAppArmorDecision>
	>();
	/** Decisions whose probe has finished, for reads that must not wait on one. */
	private readonly settledAppArmor = new Map<string, BotAppArmorDecision>();
	constructor(
		readonly serverId: string,
		private readonly hooks: BotEnvironmentHooks,
	) {
		super();
	}
	register(bot: BotEnvironmentDefinition): void {
		botEnvironmentId(bot.id);
		botResourceLimits(bot.limits ?? defaults);
		if (
			bot.idleStopMs !== undefined &&
			bot.idleStopMs !== null &&
			(!Number.isSafeInteger(bot.idleStopMs) || bot.idleStopMs <= 0)
		)
			throw new TypeError('invalid idle stop');
		validateConfigFiles(bot.configFiles ?? []);
		if (bot.nativeMemory !== undefined) validateNativeMemory(bot.nativeMemory);
		this.bots.set(bot.id, structuredClone(bot));
		if (!this.states.has(bot.id)) this.states.set(bot.id, 'not-created');
		this.armIdle(bot.id);
	}
	definition(id: string): BotEnvironmentDefinition {
		const bot = this.bots.get(botEnvironmentId(id));
		if (!bot) throw new Error('bot not found');
		return structuredClone({
			...bot,
			...this.hooks.settings?.environmentSettings(id),
		});
	}
	async settings(id: string): Promise<BotEnvironmentSettings> {
		return this.readSettings(id, await this.hooks.engine());
	}
	private readSettings(
		id: string,
		driver: EngineDriver,
	): BotEnvironmentSettings {
		const bot = this.definition(id);
		return {
			botId: id,
			idleStopMs:
				bot.idleStopMs === undefined
					? DEFAULT_BOT_IDLE_STOP_MS
					: bot.idleStopMs,
			limits: bot.limits ?? defaults,
			revision: this.hooks.settings?.environmentSettings(id).revision ?? 0,
			limitsEnforced: driver.details.limitsEnforced,
		};
	}
	setSettings(
		input: BotEnvironmentSetSettings,
	): Promise<BotEnvironmentSettings> {
		return this.enqueue(input.botId, async () => {
			const patch = parseBotEnvironmentSetSettings(input);
			if (!this.hooks.settings)
				throw new Error('bot settings store unavailable');
			const driver = await this.hooks.engine();
			const previous = this.hooks.settings.environmentSettings(patch.botId);
			if (
				patch.expectedRevision !== undefined &&
				patch.expectedRevision !== previous.revision
			)
				throw protocolError('conflict', 'bot environment revision changed', {
					details: { reason: 'conflict' },
				});
			this.hooks.settings.setEnvironmentSettings(patch);
			this.armIdle(patch.botId);
			return this.readSettings(patch.botId, driver);
		});
	}
	state(id: string): BotEnvironmentState {
		this.definition(id);
		return this.states.get(id) ?? 'not-created';
	}
	private setState(id: string, state: BotEnvironmentState): void {
		if (this.closed || !this.bots.has(id) || this.states.get(id) === state)
			return;
		this.states.set(id, state);
		this.armIdle(id);
		this.emit('changed', { botId: id });
	}
	private enqueue<T>(id: string, work: () => Promise<T>): Promise<T> {
		this.definition(id);
		const result = (this.queues.get(id) ?? Promise.resolve())
			.catch(() => undefined)
			.then(() => {
				if (this.closed) throw new Error('bot environments closed');
				this.definition(id);
				return work();
			});
		this.queues.set(id, result);
		void result
			.finally(() => {
				if (this.queues.get(id) === result) this.queues.delete(id);
			})
			.catch(() => undefined);
		return result;
	}
	private labels(id: string): string[] {
		return [
			'--label',
			'terminay.managed=1',
			'--label',
			`terminay.server=${this.serverId}`,
			'--label',
			`terminay.bot=${id}`,
		];
	}
	private async owned(
		driver: EngineDriver,
		kind: 'container' | 'volume' | 'network',
		name: string,
		id: string,
	): Promise<EngineResource | undefined> {
		const resource = await driver.inspect(kind, name);
		if (resource && !ownedResource(resource, this.serverId, id))
			throw new Error('bot resource name belongs to another owner');
		return resource;
	}
	private async removeResources(
		driver: EngineDriver,
		id: string,
		deleteHome: boolean,
	): Promise<void> {
		await this.hooks.closeHelper(id);
		const name = nameFor(id);
		if (await this.owned(driver, 'container', name, id))
			await removeContainer(driver, name, { timers: this.hooks.timers });
		if (await this.owned(driver, 'network', name, id))
			await driver.run(['network', 'rm', name]);
		if (deleteHome && (await this.owned(driver, 'volume', `${name}-home`, id)))
			await driver.run(['volume', 'rm', `${name}-home`]);
	}
	private async ensureHome(driver: EngineDriver, id: string): Promise<void> {
		const volume = `${nameFor(id)}-home`;
		if (!(await this.owned(driver, 'volume', volume, id)))
			await driver.run(['volume', 'create', ...this.labels(id), volume]);
	}
	/** Hold both lifecycle queues in stable order for the copy. A new
	 * destination needs only a volume, not a running machine. */
	withLoginHomes(
		source: string,
		destination: string,
		copy: (driver: EngineDriver, imageId: string) => Promise<void>,
	): Promise<void> {
		if (source === destination)
			throw new BotError('validation', 'Choose another bot.');
		const [first, second] =
			source < destination ? [source, destination] : [destination, source];
		return this.enqueue(first, () =>
			this.enqueue(second, async () => {
				const driver = await this.hooks.engine();
				if (
					!(await this.owned(
						driver,
						'volume',
						`${nameFor(source)}-home`,
						source,
					))
				)
					throw new BotError(
						'unavailable',
						'The other bot has no saved home. Sign in here instead.',
					);
				await this.hooks.ensureImage(driver, () =>
					this.emit('changed', { botId: destination }),
				);
				// Keep the helper on the verified image even if the tag changes.
				const imageId = this.hooks.currentImageId?.();
				if (!imageId)
					throw new BotError(
						'unavailable',
						'Check the bot image and try again.',
					);
				await this.ensureHome(driver, destination);
				await copy(driver, imageId);
			}),
		);
	}
	private async create(
		driver: EngineDriver,
		bot: BotEnvironmentDefinition,
		fingerprint: string,
		appArmor: BotAppArmorDecision,
	): Promise<void> {
		const name = nameFor(bot.id);
		await this.ensureHome(driver, bot.id);
		if (!(await this.owned(driver, 'network', name, bot.id)))
			await driver.run(['network', 'create', ...this.labels(bot.id), name]);
		const limits = botResourceLimits(bot.limits ?? defaults);
		const args = [
			'container',
			'create',
			'--name',
			name,
			...this.labels(bot.id),
			'--label',
			`terminay.fingerprint=${fingerprint}`,
			'--label',
			`${BOT_APPARMOR_LABEL}=${appArmor.profile}`,
			'--label',
			'terminay.socket=proxy',
			'--label',
			`terminay.limits=${JSON.stringify(limits)}`,
			'--mount',
			`type=volume,source=${name}-home,target=/home/bot`,
			'--network',
			name,
			'--cpus',
			String(limits.cpus),
			'--memory',
			String(limits.memoryBytes),
			'--pids-limit',
			String(limits.pids),
			'--env',
			`TERMINAY_BOT_ID=${bot.id}`,
			'--env',
			'DOCKER_HOST=unix:///var/run/docker.sock',
			'--env',
			'CONTAINER_HOST=unix:///var/run/docker.sock',
			'--entrypoint',
			'terminay-init',
		];
		// Docker blocks Chromium's namespace sandbox by default. Podman's API
		// accepts daemon paths rather than inline profiles; keep its native policy.
		if (driver.details.pin.kind === 'docker')
			args.push('--security-opt', BOT_BROWSER_SECURITY_OPT);
		if (appArmor.profile === 'terminay-bot')
			args.push('--security-opt', 'apparmor=terminay-bot');
		if (appArmor.sandboxRefused)
			args.push(
				'--env',
				`TERMINAY_BROWSER_SANDBOX=${BOT_BROWSER_SANDBOX_REFUSED}`,
			);
		if (driver.details.platform === 'linux')
			args.push('--add-host', 'host.docker.internal:host-gateway');
		if (driver.details.pin.kind === 'podman' && driver.details.rootless)
			args.push(
				'--userns',
				`keep-id:uid=${driver.details.botUid},gid=${driver.details.botGid}`,
			);
		{
			if (!driver.details.socketPath.startsWith('/'))
				throw new Error(
					'The engine did not report a socket that can be shared',
				);
			if (driver.details.pin.kind === 'podman')
				args.push('--security-opt', 'label=disable');
			const gid = this.hooks.socketGid
				? await this.hooks.socketGid(driver)
				: await this.socketGid(driver, bot.id);
			if (!Number.isSafeInteger(gid) || gid < 0)
				throw new Error('invalid engine socket gid');
			args.push(
				'--mount',
				`type=bind,source=${driver.details.socketPath},target=/run/terminay-engine/engine.sock`,
				'--group-add',
				String(gid),
			);
		}
		args.push(BOT_IMAGE);
		try {
			await driver.run(args);
		} catch (error) {
			if (!(error instanceof EngineCommandError) || error.code !== 'conflict')
				throw error;
			// The engine refuses the name yet lists no container for it: storage
			// a removed container left behind still holds it. Remove that storage
			// by its own id, so a container that takes the name meanwhile is
			// never touched, and create once more.
			if (await driver.inspect('container', name)) throw error;
			const leftover = await driver.leftover?.(name).catch(() => undefined);
			if (!leftover) throw error;
			await driver.run(['container', 'rm', '-f', leftover]);
			await driver.run(args);
		}
	}
	private async socketGid(driver: EngineDriver, id: string): Promise<number> {
		// Inspect the daemon-side inode in the same uid namespace as the bot.
		// Host stat() would inspect the wrong socket on Docker Desktop/Podman
		// machine. The existing local image supplies stat; nothing is pulled.
		const args = [
			'run',
			'--rm',
			'--pull',
			'never',
			'--network',
			'none',
			...this.labels(id),
			'--label',
			'terminay.helper=socket-stat',
			'--cpus',
			'0.25',
			'--memory',
			'134217728',
			'--pids-limit',
			'16',
			'--user',
			'root',
			'--mount',
			`type=bind,source=${driver.details.socketPath},target=/run/engine.sock,readonly`,
			'--entrypoint',
			'stat',
		];
		if (driver.details.pin.kind === 'podman' && driver.details.rootless)
			args.push(
				'--userns',
				`keep-id:uid=${driver.details.botUid},gid=${driver.details.botGid}`,
			);
		if (driver.details.pin.kind === 'podman')
			args.push('--security-opt', 'label=disable');
		args.push(BOT_IMAGE, '-c', '%g', '/run/engine.sock');
		const value = (await driver.run(args)).trim();
		if (!/^\d+$/.test(value)) throw new Error('engine socket gid unavailable');
		return Number(value);
	}
	/**
	 * Which AppArmor profile bot containers use on this engine (ADR-0120).
	 *
	 * The server cannot read the host's loaded profiles, and the engine's kernel
	 * may not be the server's, so it asks the engine: a short container from the
	 * bot image, as the bot user under the bot seccomp profile, tries to create
	 * a user namespace under the engine default and then under `terminay-bot`.
	 * Asked once per engine for the life of this process; a profile loaded by
	 * hand is used after the server restarts. An engine that could not be asked
	 * is asked again next time, and meanwhile the choice is unknown.
	 */
	private appArmorDecision(
		driver: EngineDriver,
	): Promise<BotAppArmorDecision | undefined> {
		const details = driver.details;
		if (details.pin.kind !== 'docker' || details.appArmor !== true)
			return Promise.resolve(ENGINE_DEFAULT);
		const key = `${details.pin.address}\0${details.pin.identity}`;
		let pending = this.appArmorDecisions.get(key);
		if (!pending) {
			pending = this.probeAppArmor(driver);
			this.appArmorDecisions.set(key, pending);
			const settling = pending;
			settling.then(
				(decision) => {
					if (this.appArmorDecisions.get(key) === settling)
						this.settledAppArmor.set(key, decision);
				},
				() => undefined,
			);
			pending.catch(() => {
				if (this.appArmorDecisions.get(key) === pending)
					this.appArmorDecisions.delete(key);
			});
		}
		return pending.catch(() => undefined);
	}
	/**
	 * The AppArmor decision if it is already known, without probing. Undefined
	 * while a probe is pending or has not run: currency is then judged by
	 * fingerprint alone, and a full read settles it.
	 */
	private settledAppArmorDecision(
		driver: EngineDriver,
	): BotAppArmorDecision | undefined {
		const details = driver.details;
		if (details.pin.kind !== 'docker' || details.appArmor !== true)
			return ENGINE_DEFAULT;
		return this.settledAppArmor.get(
			`${details.pin.address}\0${details.pin.identity}`,
		);
	}
	private async probeAppArmor(
		driver: EngineDriver,
	): Promise<BotAppArmorDecision> {
		const createsUserNamespace = async (
			profile: BotAppArmorProfile,
		): Promise<boolean> => {
			const args = [
				'run',
				'--rm',
				'--pull',
				'never',
				'--network',
				'none',
				'--label',
				'terminay.managed=1',
				'--label',
				`terminay.server=${this.serverId}`,
				'--label',
				'terminay.helper=apparmor-probe',
				'--cpus',
				'0.25',
				'--memory',
				'134217728',
				'--pids-limit',
				'16',
				'--user',
				'bot',
				'--security-opt',
				BOT_BROWSER_SECURITY_OPT,
				...(profile === 'terminay-bot'
					? ['--security-opt', 'apparmor=terminay-bot']
					: []),
				'--entrypoint',
				'unshare',
				BOT_IMAGE,
				'-Ur',
				'true',
			];
			try {
				await driver.run(args, {
					deadlineMs: APPARMOR_PROBE_DEADLINE_MS,
					startDeadlineMs: APPARMOR_PROBE_DEADLINE_MS,
				});
				return true;
			} catch (error) {
				// The command ran and was refused.
				if (error instanceof EngineCommandError && error.exitCode !== undefined)
					return false;
				// The engine could not start a container under the named profile:
				// it is not loaded. Under the default, the engine itself failed.
				if (profile === 'terminay-bot') return false;
				throw error;
			}
		};
		if (await createsUserNamespace('default')) return ENGINE_DEFAULT;
		if (await createsUserNamespace('terminay-bot'))
			return { profile: 'terminay-bot', sandboxRefused: false };
		return { profile: 'default', sandboxRefused: true };
	}
	start(id: string): Promise<void> {
		return this.enqueue(id, () => this.startNow(id));
	}
	private async startNow(id: string, updateIfIdle = false): Promise<void> {
		try {
			const driver = await this.hooks.engine();
			const bot = this.definition(id);
			const name = nameFor(id);
			let container = await this.owned(driver, 'container', name, id);
			let built: string | undefined;
			if (
				updateIfIdle &&
				container?.State?.Running &&
				(await this.outdatedWhileIdle(driver, id, container))
			) {
				// Nothing else is using the machine: apply the update before the
				// run instead of asking the user to recreate it (home is kept).
				// Build first, so a failed build leaves the working container.
				try {
					built = await this.hooks.ensureImage(driver, () =>
						this.emit('changed', { botId: id }),
					);
				} catch {
					this.setState(id, 'running');
					return;
				}
				this.setState(id, 'starting');
				const appArmor = await this.appArmorDecision(driver);
				if (
					botContainerCurrent(
						container,
						built,
						appArmor?.profile,
						this.hooks.currentImageId?.(),
					) ||
					!(await this.outdatedWhileIdle(driver, id, container))
				) {
					this.setState(id, 'running');
					return;
				}
				await this.removeResources(driver, id, false);
				container = undefined;
			}
			if (
				container &&
				!container.State?.Running &&
				!(await this.owned(driver, 'volume', `${name}-home`, id))
			) {
				// Recreate before start so an engine cannot implicitly make an
				// unlabelled replacement volume for a stale container mount.
				await this.removeResources(driver, id, false);
				container = undefined;
			}
			if (container?.State?.Running) {
				this.setState(id, 'running');
				return;
			}
			this.setState(id, 'building');
			const fingerprint =
				built ??
				(await this.hooks
					.ensureImage(driver, () => this.emit('changed', { botId: id }))
					.catch(() => {
						throw new BotImageBuildError();
					}));
			const appArmor = await this.appArmorDecision(driver);
			if (
				container &&
				!botContainerCurrent(
					container,
					fingerprint,
					appArmor?.profile,
					this.hooks.currentImageId?.(),
				)
			) {
				await this.removeResources(driver, id, false);
				container = undefined;
			}
			this.setState(id, 'starting');
			if (!container)
				await this.create(driver, bot, fingerprint, appArmor ?? ENGINE_DEFAULT);
			await driver.run(['container', 'start', name]);
			try {
				const bootstrap = await this.hooks.bootstrap(id);
				await driver.exec(name, ['terminay-init', '--bootstrap'], {
					user: 'root',
					input: JSON.stringify({
						...bootstrap,
						botId: id,
						serverId: this.serverId,
					}),
					deadlineMs: 40_000,
				});
				await this.restoreConfig(driver, bot);
			} catch (error) {
				await driver.run(['container', 'stop', name]);
				throw error;
			}
			this.setState(id, 'running');
		} catch (error) {
			this.setState(id, 'failed');
			throw error;
		}
	}
	/** A running container is updated on its own only when it is out of date
	 * and idle: the session being prepared is the only work execution, no
	 * remember execution has begun preparing (one only waiting to start does
	 * not count), and no shell or desktop is open. An unknown image
	 * fingerprint never counts as out of date. */
	private async outdatedWhileIdle(
		driver: EngineDriver,
		id: string,
		container: EngineResource,
	): Promise<boolean> {
		const fingerprint = this.hooks.currentFingerprint();
		if (!fingerprint) return false;
		const activity = this.activity.get(id) ?? noActivity;
		if (
			activity.runningSessions - (activity.rememberSessions ?? 0) > 1 ||
			this.rememberInContainer.has(id) ||
			activity.shells > 0 ||
			activity.desktops > 0
		)
			return false;
		const appArmor = await this.appArmorDecision(driver);
		return !botContainerCurrent(
			container,
			fingerprint,
			appArmor?.profile,
			this.hooks.currentImageId?.(),
		);
	}
	stop(id: string): Promise<void> {
		return this.enqueue(id, () => this.stopNow(id));
	}
	private async stopNow(id: string): Promise<void> {
		try {
			const driver = await this.hooks.engine();
			const container = await this.owned(driver, 'container', nameFor(id), id);
			if (!container) {
				this.setState(id, 'not-created');
				return;
			}
			this.setState(id, 'stopping');
			await this.hooks.stopSessions(id);
			await driver.run(['container', 'stop', nameFor(id)]);
			this.setState(id, 'stopped');
		} catch (error) {
			this.setState(id, 'failed');
			throw error;
		}
	}
	restart(id: string): Promise<void> {
		return this.enqueue(id, async () => {
			await this.stopNow(id);
			await this.startNow(id);
		});
	}
	recreate(id: string, confirmed = false): Promise<void> {
		if ((this.activity.get(id)?.runningSessions ?? 0) > 0 && !confirmed)
			return Promise.reject(
				new Error('recreating an active session needs confirmation'),
			);
		return this.enqueue(id, async () => {
			try {
				const driver = await this.hooks.engine();
				await this.hooks.stopSessions(id);
				await this.removeResources(driver, id, false);
				this.setState(id, 'not-created');
				await this.startNow(id);
			} catch (error) {
				this.setState(id, 'failed');
				throw error;
			}
		});
	}
	remove(id: string, deleteHome: boolean): Promise<void> {
		return this.enqueue(id, async () => {
			const driver = await this.hooks.engine();
			await this.hooks.stopSessions(id);
			await this.removeResources(driver, id, deleteHome);
			this.setState(id, 'not-created');
			this.forget(id);
		});
	}
	/** Local registration can be removed even when the engine is unreachable. */
	forget(id: string): void {
		this.deadlines.get(id)?.close();
		this.deadlines.delete(id);
		this.bots.delete(id);
		this.activity.delete(id);
		this.rememberInContainer.delete(id);
		this.states.delete(id);
	}
	async cleanupDeleted(
		driver: EngineDriver,
		id: string,
		deleteHome: boolean,
	): Promise<void> {
		await this.removeResources(driver, id, deleteHome);
	}

	/** Called after acquiring the turn lease: the container runs, the agent's
	 * own config files are in place, and its native memory directory is linked
	 * to the bot's memories. The per-bot queue runs the link step for one
	 * preparation at a time. A remember execution never updates the container
	 * itself, and from its preparation on, no other preparation replaces the
	 * container under it (ADR-0152). */
	prepareSession(
		id: string,
		options: { readonly remember?: boolean } = {},
	): Promise<BotPreparedSession> {
		return this.enqueue(id, async () => {
			if (options.remember) this.rememberInContainer.add(id);
			await this.startNow(id, !options.remember);
			const driver = await this.hooks.engine();
			const bot = this.definition(id);
			await this.restoreConfig(driver, bot);
			return {
				environment: {},
				memoryLink: await this.linkMemory(driver, bot),
			};
		});
	}
	/** A link that cannot be placed is logged and never fails the start; the
	 * session then gets its memory index in the context block instead. */
	private async linkMemory(
		driver: EngineDriver,
		bot: BotEnvironmentDefinition,
	): Promise<BotMemoryLinkStatus | null> {
		if (bot.nativeMemory === undefined) return null;
		let status: BotMemoryLinkStatus;
		try {
			const output = (
				await driver.exec(
					nameFor(bot.id),
					['terminay-init', '--memory-link', bot.nativeMemory],
					{ user: 'root', deadlineMs: 30_000 },
				)
			).trim();
			status = /^(?:linked|unchanged|refused:[a-z0-9-]{1,64})$/.test(output)
				? (output as BotMemoryLinkStatus)
				: 'refused:unexpected-output';
		} catch {
			status = 'refused:exec-failed';
		}
		if (status.startsWith('refused:'))
			console.error(
				`[terminay] bot memory link not placed: bot=${bot.id} ${status.slice('refused:'.length)}`,
			);
		return status;
	}
	private async restoreConfig(
		driver: EngineDriver,
		bot: BotEnvironmentDefinition,
	): Promise<void> {
		if (!bot.configFiles?.length) return;
		await driver.exec(nameFor(bot.id), ['terminay-init', '--config'], {
			user: 'root',
			input: JSON.stringify(bot.configFiles),
		});
	}
	reconcile(id: string): Promise<void> {
		return this.enqueue(id, async () => {
			const driver = await this.hooks.engine();
			const container = await driver.inspect('container', nameFor(id));
			if (!container || !ownedResource(container, this.serverId, id))
				this.setState(id, 'not-created');
			else
				this.setState(
					id,
					container.State?.Running
						? 'running'
						: container.State?.Status === 'exited' &&
								Number(
									(container.State as Record<string, unknown>).ExitCode,
								) !== 0
							? 'failed'
							: 'stopped',
				);
		});
	}
	async reconcileAll(): Promise<void> {
		await Promise.all([...this.bots.keys()].map((id) => this.reconcile(id)));
	}
	follow(engine: BotEngine): () => void {
		let disposed = false;
		const pending = new Map<string, { again: boolean }>();
		const reconcile = (event: Record<string, unknown>) => {
			if (disposed) return;
			const actor = event.Actor as
				| { Attributes?: Record<string, string> }
				| undefined;
			const attributes =
				actor?.Attributes ??
				(event.Attributes as Record<string, string> | undefined);
			const name = String(
				attributes?.name ?? event.Name ?? event.name ?? '',
			).replace(/^\//, '');
			const id = name.startsWith('terminay-bot-')
				? name.slice('terminay-bot-'.length)
				: '';
			if (!this.bots.has(id) || name !== nameFor(id)) return;
			if (
				attributes &&
				((attributes['terminay.server'] !== undefined &&
					attributes['terminay.server'] !== this.serverId) ||
					(attributes['terminay.bot'] !== undefined &&
						attributes['terminay.bot'] !== id) ||
					attributes['terminay.role'] === 'helper' ||
					attributes['terminay.workload'] === '1')
			)
				return;
			const existing = pending.get(id);
			if (existing) {
				existing.again = true;
				return;
			}
			const state = { again: false };
			pending.set(id, state);
			void (async () => {
				try {
					do {
						state.again = false;
						if (disposed || !this.bots.has(id)) return;
						await this.reconcile(id);
					} while (state.again && !disposed);
				} catch {
					/* Availability is reported by the engine. */
				} finally {
					pending.delete(id);
				}
			})();
		};
		const unavailable = () => {
			if (engine.availability.available)
				void this.reconcileAll().catch(() => undefined);
			else
				for (const id of this.bots.keys()) {
					this.setState(id, 'failed');
					void this.hooks.stopSessions(id).catch(() => undefined);
				}
		};
		engine.on('container-event', reconcile);
		engine.on('availability', unavailable);
		return () => {
			disposed = true;
			engine.off('container-event', reconcile);
			engine.off('availability', unavailable);
		};
	}
	setActivity(id: string, activity: BotActivity): void {
		this.definition(id);
		if (
			!Object.values(activity).every((v) => Number.isSafeInteger(v) && v >= 0)
		)
			throw new TypeError('invalid bot activity');
		this.activity.set(id, { ...activity });
		if (!activity.rememberSessions) this.rememberInContainer.delete(id);
		this.armIdle(id);
	}
	private armIdle(id: string): void {
		if (this.closed || !this.bots.has(id)) return;
		const bot = this.definition(id);
		let deadline = this.deadlines.get(id);
		if (!deadline) {
			deadline = new BotIdleDeadline(() => {
				void this.enqueue(id, async () => {
					if (
						this.state(id) === 'running' &&
						Object.values(this.activity.get(id) ?? noActivity).every(
							(count) => count === 0,
						)
					)
						await this.stopNow(id);
				}).catch(() => undefined);
			}, this.hooks.timers);
			this.deadlines.set(id, deadline);
		}
		deadline.update(
			this.states.get(id) === 'running',
			this.activity.get(id) ?? noActivity,
			bot.idleStopMs === undefined ? DEFAULT_BOT_IDLE_STOP_MS : bot.idleStopMs,
		);
	}
	/**
	 * The environment as the Overview shows it. With `usage: false` it reads
	 * only the container's own record, so the Overview can render at once;
	 * CPU, memory, home size, and the log are then read in a second call.
	 */
	async overview(
		id: string,
		{ usage = true }: { readonly usage?: boolean } = {},
	): Promise<BotEnvironmentOverview> {
		const bot = this.definition(id);
		const driver = await this.hooks.engine();
		const name = nameFor(id);
		const container = await driver.inspect('container', name);
		const owned =
			container && ownedResource(container, this.serverId, id)
				? container
				: undefined;
		// Usage figures are best-effort: a failed read leaves them blank rather
		// than failing the whole overview. The reads are independent, so they
		// run together and the slowest one bounds the wait.
		const [stats, homeBytes, log] = usage
			? await Promise.all([
					owned?.State?.Running
						? this.readStats(driver, name)
						: { cpuPercent: null, memoryBytes: null },
					this.readHomeBytes(driver, name, id),
					owned
						? this.readLogs(driver, name, id).catch(() => '')
						: Promise.resolve(''),
				])
			: [{ cpuPercent: null, memoryBytes: null }, null, ''];
		const { cpuPercent, memoryBytes } = stats;
		const started = Date.parse(owned?.State?.StartedAt ?? '');
		const now = this.hooks.now?.() ?? Date.now();
		return {
			botId: id,
			state: owned
				? owned.State?.Running
					? 'running'
					: owned.State?.Status === 'exited' &&
							Number((owned.State as Record<string, unknown>).ExitCode) !== 0
						? 'failed'
						: 'stopped'
				: 'not-created',
			uptimeMs:
				owned?.State?.Running && Number.isFinite(started)
					? Math.max(0, now - started)
					: 0,
			image: BOT_IMAGE,
			fingerprint: this.hooks.currentFingerprint(),
			current: botContainerCurrent(
				owned,
				this.hooks.currentFingerprint(),
				!owned
					? undefined
					: usage
						? (await this.appArmorDecision(driver))?.profile
						: this.settledAppArmorDecision(driver)?.profile,
				this.hooks.currentImageId?.(),
			),
			homeVolume: `${name}-home`,
			limits: bot.limits ?? defaults,
			limitsEnforced: driver.details.limitsEnforced,
			engineSocket: !owned
				? 'not-created'
				: owned.Config?.Labels?.['terminay.socket'] === 'proxy'
					? 'proxy'
					: 'recreate-required',
			limitsChangePending:
				Boolean(owned) &&
				(owned?.Config?.Labels?.['terminay.limits'] ??
					JSON.stringify(defaults)) !==
					JSON.stringify(botResourceLimits(bot.limits ?? defaults)),
			cpuPercent,
			memoryBytes,
			homeBytes,
			sampledAt: now,
			log,
			usageRead: usage,
		};
	}
	private async readStats(
		driver: EngineDriver,
		name: string,
	): Promise<{ cpuPercent: number | null; memoryBytes: number | null }> {
		try {
			const raw = await driver.run([
				'stats',
				'--no-stream',
				'--format',
				'json',
				name,
			]);
			const parsed = JSON.parse(raw) as
				| Record<string, unknown>
				| Record<string, unknown>[];
			const usage = Array.isArray(parsed) ? parsed[0] : parsed;
			return {
				cpuPercent: parsePercent(
					usage?.CPUPerc ?? usage?.cpu_percent ?? usage?.CPU,
				),
				memoryBytes: parseMemory(
					String(
						usage?.MemUsage ?? usage?.mem_usage ?? usage?.MemUsageBytes ?? '',
					).split('/')[0] ?? '',
				),
			};
		} catch {
			return { cpuPercent: null, memoryBytes: null };
		}
	}
	/** Read on demand: the Overview asks only after it opens and on Refresh. */
	private async readHomeBytes(
		driver: EngineDriver,
		name: string,
		id: string,
	): Promise<number | null> {
		// A home volume owned by someone else fails the overview, as before.
		if (!(await this.owned(driver, 'volume', `${name}-home`, id))) return null;
		try {
			const size = await driver.run([
				'run',
				'--rm',
				'--pull',
				'never',
				'--network',
				'none',
				...this.labels(id),
				'--label',
				'terminay.role=helper',
				'--cpus',
				'0.25',
				'--memory',
				'134217728',
				'--pids-limit',
				'64',
				'--user',
				'bot',
				'--mount',
				`type=volume,source=${name}-home,target=/home/bot,readonly`,
				'--entrypoint',
				'du',
				BOT_IMAGE,
				'-sk',
				'/home/bot',
			]);
			const kib = Number(size.trim().split(/\s+/)[0]);
			return Number.isFinite(kib) && kib >= 0 ? kib * 1024 : null;
		} catch {
			return null;
		}
	}
	private async readLogs(
		driver: EngineDriver,
		container: string,
		botId: string,
	): Promise<string> {
		const lease = await this.hooks.logTokens?.(botId);
		const tail = new BotLogTail(
			lease ? () => lease.redactor() : await this.hooks.secrets(botId),
		);
		try {
			await driver.run(['logs', container], {
				onOutput: (chunk, source) => tail.push(chunk, source),
				tail: true,
				maxBytes: 256 * 1024,
			});
			return tail.finish();
		} finally {
			tail.close();
			lease?.release();
		}
	}
	async containers(id: string): Promise<readonly BotSiblingContainer[]> {
		this.definition(id);
		const driver = await this.hooks.engine();
		const ids = await driver.run([
			'container',
			'ls',
			'-aq',
			'--filter',
			`label=terminay.bot=${id}`,
		]);
		const containers: BotSiblingContainer[] = [];
		for (const containerId of ids.trim().split(/\s+/).filter(Boolean)) {
			const container = await driver.inspect('container', containerId);
			const labels = container?.Config?.Labels;
			if (
				!container ||
				container.Name?.replace(/^\//, '') === nameFor(id) ||
				labels?.['terminay.bot'] !== id ||
				(labels['terminay.workload'] !== '1' &&
					(labels['terminay.managed'] === '1' ||
						labels['terminay.helper'] !== undefined))
			)
				continue;
			containers.push({
				id: container.Id ?? containerId,
				name: container.Name?.replace(/^\//, '') ?? containerId,
				image: container.Config?.Image ?? '',
				state: container.State?.Status ?? 'unknown',
				ports: JSON.stringify(
					(container.NetworkSettings as { Ports?: unknown } | undefined)
						?.Ports ?? {},
				),
				createdAt: String(container.Created ?? ''),
			});
		}
		return containers;
	}
	async containerAction(
		id: string,
		containerId: string,
		action: BotContainerAction,
		confirmed = false,
	): Promise<string | null> {
		if (!/^[a-f0-9]{12,64}$/.test(containerId))
			throw new TypeError('invalid container id');
		if (!['start', 'stop', 'restart', 'logs', 'remove'].includes(action))
			throw new TypeError('invalid container action');
		if (action === 'remove' && !confirmed)
			throw new Error('container removal needs confirmation');
		if (
			!(await this.containers(id)).some(
				(container) => container.id === containerId,
			)
		)
			throw new Error('container does not belong to bot');
		const driver = await this.hooks.engine();
		if (action === 'logs') return this.readLogs(driver, containerId, id);
		await driver.run([
			'container',
			action === 'remove' ? 'rm' : action,
			...(action === 'remove' ? ['-f'] : []),
			containerId,
		]);
		return null;
	}
	close(): void {
		this.closed = true;
		for (const timer of this.deadlines.values()) timer.close();
		this.deadlines.clear();
	}
}
function parsePercent(value: unknown): number | null {
	const result = Number.parseFloat(String(value ?? ''));
	return Number.isFinite(result) && result >= 0 ? result : null;
}
function parseMemory(value: string): number | null {
	const match = /^\s*([\d.]+)\s*(B|KiB|MiB|GiB|kB|MB|GB)?\s*$/.exec(value);
	if (!match) return null;
	const scales: Record<string, number> = {
		B: 1,
		KiB: 1024,
		MiB: 1024 ** 2,
		GiB: 1024 ** 3,
		kB: 1000,
		MB: 1e6,
		GB: 1e9,
	};
	return Number(match[1]) * (scales[match[2] ?? 'B'] ?? 1);
}
function validateNativeMemory(directory: string): void {
	if (
		typeof directory !== 'string' ||
		directory.length > 1024 ||
		directory.startsWith('/') ||
		directory.split('/').some((part) => ['..', '.', ''].includes(part)) ||
		['memories', '.terminay'].includes(directory.split('/')[0]!) ||
		[...directory].some((character) => character.charCodeAt(0) < 32)
	)
		throw new TypeError('invalid native memory directory');
}
function validateConfigFiles(files: readonly BotConfigFile[]): void {
	if (Buffer.byteLength(JSON.stringify(files)) > 64 * 1024 || files.length > 32)
		throw new TypeError('too many bot config files');
	for (const file of files)
		if (
			!file.path ||
			file.path.startsWith('/') ||
			file.path
				.split('/')
				.some((part) =>
					['..', '.', '', 'memories', '.terminay'].includes(part),
				) ||
			[...file.path].some((character) => character.charCodeAt(0) < 32) ||
			Buffer.byteLength(file.content) > 64 * 1024
		)
			throw new TypeError('invalid bot config file');
}
