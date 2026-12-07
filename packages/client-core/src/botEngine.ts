import {
	BOT_ENGINE_CHANGED,
	type BotBuildProgress,
	type BotEngineKind,
	type BotEngineStatus,
	BOT_ENGINE_OPERATIONS as op,
	parseBotBuildProgress,
	parseBotEngineStatus,
} from '@terminay/protocol';
import type { BotTransport } from './bots.js';
import type { CommandOptions, QueryOptions } from './types.js';

export class BotEngineClient {
	constructor(private readonly transport: BotTransport) {}
	async status(options: QueryOptions = {}): Promise<BotEngineStatus> {
		return parseBotEngineStatus(
			await this.transport.query(op.status, {}, options),
		);
	}
	async check(options: CommandOptions = {}): Promise<void> {
		await this.transport.command(op.check, {}, options);
	}
	async use(
		kind: BotEngineKind,
		address: string,
		confirmed = false,
		options: CommandOptions = {},
	): Promise<void> {
		await this.transport.command(op.use, { kind, address, confirmed }, options);
	}
	/**
	 * Pins the engine at a socket the user named. When another engine is
	 * pinned and `confirmed` is false, nothing changes and the engine found
	 * there is returned for the user to confirm.
	 */
	async useSocket(
		address: string,
		confirmed = false,
		options: CommandOptions = {},
	): Promise<{ confirm?: { kind: BotEngineKind; address: string } }> {
		const result = await this.transport.command(
			op.useSocket,
			{ address, confirmed },
			options,
		);
		if (result === null || result === undefined) return {};
		const confirm =
			typeof result === 'object' && !Array.isArray(result)
				? (result as Record<string, unknown>).confirm
				: undefined;
		if (confirm === undefined) return {};
		const c = confirm as Record<string, unknown> | null;
		if (
			!c ||
			typeof c !== 'object' ||
			(c.kind !== 'docker' && c.kind !== 'podman') ||
			typeof c.address !== 'string'
		)
			throw new TypeError('invalid engine socket confirmation');
		return { confirm: { kind: c.kind, address: c.address } };
	}
	/** Builds the image; `clean` builds without cache and with a fresh base. */
	async build(
		{ clean = false }: { clean?: boolean } = {},
		options: CommandOptions = {},
	): Promise<void> {
		await this.transport.command(op.build, clean ? { clean: true } : {}, {
			deadlineMs: (clean ? 31 : 16) * 60_000,
			...options,
		});
	}
	/** Deletes the bot image. Refused while a build runs or bot containers exist. */
	async removeImage(options: CommandOptions = {}): Promise<void> {
		await this.transport.command(op.remove, {}, options);
	}
	async acknowledgeImage(
		buildId: string,
		options: CommandOptions = {},
	): Promise<void> {
		await this.transport.command(op.acknowledge, { buildId }, options);
	}
	async progress(options: QueryOptions = {}): Promise<BotBuildProgress | null> {
		return parseBotBuildProgress(
			await this.transport.query(op.progress, {}, options),
		);
	}
	async log(options: QueryOptions = {}): Promise<string> {
		const r = await this.transport.queryWithBody(op.log, {}, options);
		if (r.body.byteLength > 256 * 1024)
			throw new TypeError('invalid image log');
		return new TextDecoder().decode(r.body);
	}
	watch(
		listener: (event: { revision: number }) => void,
		onResync?: () => void,
	): () => void {
		return this.transport.subscribe(
			BOT_ENGINE_CHANGED,
			(v) => {
				if (
					!v ||
					typeof v !== 'object' ||
					Array.isArray(v) ||
					Object.keys(v).join(',') !== 'revision' ||
					!Number.isSafeInteger(v.revision)
				)
					throw new TypeError('invalid engine invalidation');
				listener({ revision: v.revision as number });
			},
			onResync,
		);
	}
}
