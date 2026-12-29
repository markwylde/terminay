import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
	BOT_OTHER_BOTS,
	botCustomProviderUrl,
	botSignInIdentity,
	isBotReasoningEffort,
	type BotDraft,
	type BotEnvironmentSetSettings,
	type BotEnvironmentSettings,
	type BotFailureCause,
	type BotOtherBots,
	type BotProfile,
	type BotResourceLimits,
	type BotSignIn,
	type BotTrigger,
	type BotTriggerFiring,
	botEnvironmentId,
	botIdleStopMs,
	botResourceLimits,
	DEFAULT_BOT_IDLE_STOP_MS,
	DEFAULT_BOT_RESOURCE_LIMITS,
	parseBotEnvironmentSetSettings,
} from '@terminay/protocol';
import {
	loadCanonicalStateSync,
	writeFileDurablySync,
} from '../durableFile.js';

import {
	firingReason,
	storedFiring,
	storedTrigger,
	triggerSubstance,
} from './triggerState.js';

export class BotError extends Error {
	readonly code: string;
	/** A finer reason than `code` for a client to act on, sent as `details.reason`. */
	readonly reason?: string;
	constructor(code: string, message: string, reason?: string) {
		super(message);
		if (reason !== undefined) this.reason = reason;
		this.code =
			code === 'busy' ? 'resource' : code === 'timeout' ? 'deadline' : code;
	}
}
/** A failure whose cause also stops any new execution of the bot. */
export class BotBlockedError extends BotError {
	readonly failureCause: BotFailureCause;
	constructor(failureCause: BotFailureCause, message: string) {
		super('unavailable', message);
		this.failureCause = failureCause;
	}
}
/** Work refused at admission for a stated reason, recorded as a skipped firing. */
export class BotSkippedError extends BotError {
	constructor(reason: string) {
		super('conflict', reason);
	}
}
export class BotImageBuildError extends BotError {
	constructor() {
		super('unavailable', 'bot image build failed');
	}
}
export function object(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== 'object' || Array.isArray(value))
		throw new BotError('validation', 'expected an object');
	return value as Record<string, unknown>;
}
export function text(
	value: unknown,
	limit: number,
	field: string,
	empty = false,
): string {
	if (
		typeof value !== 'string' ||
		(!empty && !value.trim()) ||
		Buffer.byteLength(value) > limit ||
		value.includes('\0')
	)
		throw new BotError('validation', `invalid ${field}`);
	return value;
}
export function memoryPath(value: unknown): string {
	const path = text(value, 255, 'memory path');
	if (
		!/^[\p{L}\p{N}_-][\p{L}\p{N}_. -]*\.md$/u.test(path) ||
		path.includes('..')
	)
		throw new BotError('validation', 'memory must be a Markdown filename');
	return path;
}
/**
 * The Other bots level (ADR-0177). A profile saved before the setting
 * existed loads its Inspect other bots switch: on reads as 'read'.
 */
function otherBots(d: Record<string, unknown>): BotOtherBots {
	if (d.otherBots === undefined)
		return d.inspectOtherBots === true ? 'read' : 'none';
	if (
		typeof d.otherBots === 'string' &&
		BOT_OTHER_BOTS.includes(d.otherBots as BotOtherBots)
	)
		return d.otherBots as BotOtherBots;
	throw new BotError('validation', 'invalid Other bots setting');
}
function initialOf(name: string): string {
	const first = [
		...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(
			name.trim(),
		),
	][0]?.segment;
	return first ? first.toUpperCase() : '?';
}
export function signIn(value: unknown): BotSignIn {
	const data = object(value);
	if (data.kind === 'none' || data.kind === 'device')
		return { kind: data.kind };
	if (data.kind === 'custom') {
		const baseUrl = botCustomProviderUrl(data.baseUrl);
		if (baseUrl !== null) return { kind: 'custom', baseUrl };
	}
	if (
		data.kind === 'token' &&
		typeof data.environmentVariable === 'string' &&
		/^[A-Z][A-Z0-9_]{0,127}$/.test(data.environmentVariable)
	)
		return { kind: 'token', environmentVariable: data.environmentVariable };
	throw new BotError('validation', 'invalid sign-in setting');
}
function profile(value: unknown): BotProfile {
	const d = object(value);
	const name = text(d.name, 160, 'name').trim();
	if ([...name].length > 40)
		throw new BotError('validation', 'name exceeds 40 characters');
	const description = text(d.description, 800, 'description', true);
	if ([...description].length > 200)
		throw new BotError('validation', 'description exceeds 200 characters');
	const avatarStyle =
		d.avatarStyle === undefined
			? 'critter'
			: d.avatarStyle === 'critter' || d.avatarStyle === 'character'
				? d.avatarStyle
				: (() => {
						throw new BotError('validation', 'invalid avatar style');
					})();
	// Pre-release builds defaulted every bot to a robot; it shows the initial.
	// A Critter bot with an empty character field also falls back to its initial.
	const avatar =
		d.avatar === '🤖' || (avatarStyle === 'critter' && d.avatar === '')
			? initialOf(name)
			: text(d.avatar, 64, 'avatar');
	if (
		[
			...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(
				avatar,
			),
		].length !== 1
	)
		throw new BotError('validation', 'avatar must be one character or emoji');
	if (d.approvalMode !== 'autonomous' && d.approvalMode !== 'ask')
		throw new BotError('validation', 'invalid approval mode');
	if (!Array.isArray(d.pinnedMemories) || d.pinnedMemories.length > 10000)
		throw new BotError('validation', 'invalid memory pins');
	const pins = d.pinnedMemories.map(memoryPath);
	if (new Set(pins).size !== pins.length)
		throw new BotError('validation', 'duplicate memory pins');
	for (const key of ['createdAt', 'updatedAt'])
		if (
			typeof d[key] !== 'number' ||
			!Number.isFinite(d[key]) ||
			(d[key] as number) < 0
		)
			throw new BotError('validation', 'invalid timestamp');
	return {
		id: botEnvironmentId(d.id),
		enabled:
			d.enabled === undefined
				? true
				: typeof d.enabled === 'boolean'
					? d.enabled
					: (() => {
							throw new Error('invalid bot enabled state');
						})(),
		name,
		description,
		avatar,
		avatarStyle,
		colour: text(d.colour, 64, 'colour'),
		instructions: text(d.instructions, 32 * 1024, 'instructions', true),
		agentId: text(d.agentId, 256, 'agent id'),
		modelId: d.modelId === null ? null : text(d.modelId, 256, 'model id'),
		...(d.reasoningEffort === null || isBotReasoningEffort(d.reasoningEffort)
			? { reasoningEffort: d.reasoningEffort }
			: {}),
		signIn: signIn(d.signIn),
		...(typeof d.deviceSignInRevision === 'number' && Number.isSafeInteger(d.deviceSignInRevision) && d.deviceSignInRevision > 0
			? { deviceSignInRevision: d.deviceSignInRevision }
			: {}),
		customProviderUrl: botCustomProviderUrl(d.customProviderUrl),
		approvalMode: d.approvalMode,
		investigateFailures:
			d.investigateFailures === undefined
				? true
				: typeof d.investigateFailures === 'boolean'
					? d.investigateFailures
					: (() => {
							throw new BotError(
								'validation',
								'invalid investigate failures setting',
							);
						})(),
		rememberRules:
			d.rememberRules === undefined
				? true
				: typeof d.rememberRules === 'boolean'
					? d.rememberRules
					: (() => {
							throw new BotError(
								'validation',
								'invalid Remember rules setting',
							);
						})(),
		terminayMcpAccess:
			d.terminayMcpAccess === undefined
				? false
				: typeof d.terminayMcpAccess === 'boolean'
					? d.terminayMcpAccess
					: (() => {
							throw new BotError(
								'validation',
								'invalid Terminay MCP access setting',
							);
						})(),
		otherBots: otherBots(d),
		pinnedMemories: pins,
		createdAt: d.createdAt as number,
		updatedAt: d.updatedAt as number,
	};
}
type StoredEnvironmentSettings = Pick<
	BotEnvironmentSettings,
	'idleStopMs' | 'limits' | 'revision'
>;
function environmentSettings(value: unknown): StoredEnvironmentSettings {
	const d = object(value);
	if (!Number.isSafeInteger(d.revision) || (d.revision as number) < 0)
		throw new TypeError('invalid stored bot environment settings');
	return {
		idleStopMs: botIdleStopMs(d.idleStopMs),
		limits: botResourceLimits(object(d.limits) as unknown as BotResourceLimits),
		revision: d.revision as number,
	};
}
interface State {
	version: 2;
	revision: number;
	/** The bots array is the user's order (ADR-0181). Without it, the bots are
	 * shown by name until the next write marks the file. */
	ordered: true;
	bots: BotProfile[];
	triggers: BotTrigger[];
	firings: BotTriggerFiring[];
	environments: Record<string, StoredEnvironmentSettings>;
}
function state(value: unknown): State {
	const data = object(value);
	if (
		(data.version !== 1 && data.version !== 2) ||
		!Number.isSafeInteger(data.revision) ||
		(data.revision as number) < 0 ||
		!Array.isArray(data.bots)
	)
		throw new Error('invalid bot state');
	const bots = data.bots.map(profile);
	const environments = Object.fromEntries(
		Object.entries(
			data.environments === undefined ? {} : object(data.environments),
		).map(([id, settings]) => {
			if (!bots.some((b) => b.id === id))
				throw new Error('invalid environment owner');
			return [id, environmentSettings(settings)];
		}),
	);
	if (
		new Set(bots.map((b) => b.id)).size !== bots.length ||
		new Set(bots.map((b) => b.name)).size !== bots.length
	)
		throw new Error('duplicate bot');
	const triggers =
		data.triggers === undefined
			? []
			: Array.isArray(data.triggers)
				? data.triggers.map(storedTrigger)
				: (() => {
						throw new Error('invalid triggers');
					})();
	const firings =
		data.firings === undefined
			? []
			: Array.isArray(data.firings)
				? data.firings.map(storedFiring)
				: (() => {
						throw new Error('invalid firings');
					})();
	if (
		new Set(triggers.map((t) => t.id)).size !== triggers.length ||
		new Set(firings.map((f) => f.id)).size !== firings.length ||
		triggers.some((t) => !bots.some((b) => b.id === t.botId)) ||
		firings.some(
			(f) => !triggers.some((t) => t.id === f.triggerId && t.botId === f.botId),
		) ||
		bots.some(
			(b) =>
				triggers.filter((t) => t.botId === b.id).length > 50 ||
				firings.filter((f) => f.botId === b.id).length > 200,
		)
	)
		throw new Error('invalid bot trigger ownership or limits');
	return {
		version: 2,
		revision: data.revision as number,
		ordered: true,
		// A file from before the order was kept is shown in the name order it
		// was always shown in, with a collation that does not depend on the
		// server's locale.
		bots:
			data.ordered === true
				? bots
				: [...bots].sort((a, b) => NAME_ORDER.compare(a.name, b.name)),
		triggers,
		firings,
		environments,
	};
}
const NAME_ORDER = new Intl.Collator('en');
/** Canonical profiles. Saving never touches a container engine. */
export class BotStore extends EventEmitter {
	private current: State;
	constructor(
		private readonly path: string,
		private readonly now = Date.now,
	) {
		super();
		mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
		let prior: Record<string, unknown> | undefined;
		let raw: string | undefined;
		try {
			raw = readFileSync(path, 'utf8');
			prior = JSON.parse(raw);
		} catch {
			/* Canonical recovery preserves invalid files. */
		}
		if (
			prior &&
			typeof prior.version === 'number' &&
			prior.version !== 1 &&
			prior.version !== 2
		)
			throw new BotError(
				'unavailable',
				'Unsupported bot state version; use a compatible Terminay Server',
			);
		this.current = loadCanonicalStateSync(path, 'bots', {
			validate: state,
		}) ?? {
			version: 2,
			revision: 0,
			ordered: true,
			bots: [],
			triggers: [],
			firings: [],
			environments: {},
		};
		if (prior?.version === 1) {
			writeFileDurablySync(path + '.before-sources-v1', raw!);
			const upgraded = JSON.stringify(this.current);
			// Install a same-state v2 previous copy before upgrading the canonical file.
			// An old decoder can never fall back to a stale v1 previous after upgrade.
			writeFileDurablySync(path + '.previous', upgraded);
			writeFileDurablySync(path, upgraded);
		}
	}
	get revision(): number {
		return this.current.revision;
	}
	list(): BotProfile[] {
		return structuredClone(this.current.bots);
	}
	get(id: string): BotProfile {
		const found = this.current.bots.find((b) => b.id === botEnvironmentId(id));
		if (!found) throw new BotError('not_found', 'bot not found');
		return structuredClone(found);
	}
	environmentSettings(id: string): StoredEnvironmentSettings {
		this.get(id);
		return structuredClone(
			this.current.environments[id] ?? {
				idleStopMs: DEFAULT_BOT_IDLE_STOP_MS,
				limits: DEFAULT_BOT_RESOURCE_LIMITS,
				revision: 0,
			},
		);
	}
	setEnvironmentSettings(
		input: BotEnvironmentSetSettings,
	): StoredEnvironmentSettings {
		const patch = parseBotEnvironmentSetSettings(input);
		const previous = this.environmentSettings(patch.botId);
		if (
			patch.expectedRevision !== undefined &&
			patch.expectedRevision !== previous.revision
		)
			throw new BotError('conflict', 'bot environment revision changed');
		const next = {
			idleStopMs:
				patch.idleStopMs === undefined ? previous.idleStopMs : patch.idleStopMs,
			limits: patch.limits ?? previous.limits,
			revision: previous.revision + 1,
		};
		this.commit(this.current.bots, patch.botId, {
			environments: { ...this.current.environments, [patch.botId]: next },
		});
		return structuredClone(next);
	}
	save(
		draft: BotDraft,
		expectedRevision?: number,
		{ deviceSignInChanged = false }: Readonly<{ deviceSignInChanged?: boolean }> = {},
	): BotProfile {
		this.checkRevision(expectedRevision);
		const previous = draft.id ? this.get(draft.id) : undefined;
		const next = profile({
			id: randomBytes(6).toString('hex'),
			// A new bot defaults to a Chara Critter and keeps its initial for character mode.
			avatar: initialOf(String(draft.name ?? '')),
			avatarStyle: 'critter',
			colour: 'blue',
			description: '',
			instructions: '',
			modelId: null,
			signIn: { kind: 'none' },
			approvalMode: 'autonomous',
			investigateFailures: true,
			rememberRules: true,
			terminayMcpAccess: false,
			otherBots: 'none',
			pinnedMemories: [],
			...previous,
			...draft,
			deviceSignInRevision: deviceSignInChanged
				? this.current.revision + 1
				: previous?.deviceSignInRevision,
			createdAt: previous?.createdAt ?? this.now(),
			updatedAt: this.now(),
			...(previous && previous.agentId !== draft.agentId
				? { modelId: null }
				: {}),
		});
		const resetEffort =
			previous &&
			(deviceSignInChanged ||
				previous.agentId !== next.agentId ||
				previous.modelId !== next.modelId ||
				botSignInIdentity(previous.signIn) !== botSignInIdentity(next.signIn));
		const bot =
			next.reasoningEffort &&
			(resetEffort ||
				next.modelId === null ||
				next.modelId === 'default' ||
				next.signIn.kind === 'custom')
				? { ...next, reasoningEffort: null }
				: next;
		if (this.current.bots.some((b) => b.id !== bot.id && b.name === bot.name))
			throw new BotError('conflict', 'a bot with that name already exists');
		// A saved bot keeps its place; only a new bot joins, last (ADR-0181).
		this.commit(
			previous
				? this.current.bots.map((b) => (b.id === bot.id ? bot : b))
				: [...this.current.bots, bot],
			bot.id,
		);
		return structuredClone(bot);
	}
	/**
	 * Puts the bots in the order named. The ids must be exactly the current
	 * bots; no revision is checked, since bookkeeping advances it (ADR-0181).
	 */
	reorder(botIds: readonly string[]): void {
		const byId = new Map(this.current.bots.map((b) => [b.id, b]));
		if (
			botIds.length !== byId.size ||
			new Set(botIds).size !== botIds.length ||
			botIds.some((id) => !byId.has(id))
		)
			throw new BotError(
				'conflict',
				'The bots changed since they were listed; list them again and retry',
			);
		if (botIds.every((id, index) => this.current.bots[index]?.id === id))
			return;
		this.commit(
			botIds.map((id) => byId.get(id)!),
			undefined,
		);
	}
	remove(id: string, expectedRevision?: number): void {
		this.checkRevision(expectedRevision);
		this.get(id);
		this.commit(
			this.current.bots.filter((b) => b.id !== id),
			id,
		);
	}
	triggers(botId?: string): BotTrigger[] {
		return structuredClone(
			this.current.triggers.filter(
				(t) => botId === undefined || t.botId === botId,
			),
		);
	}
	trigger(botId: string, id: string): BotTrigger {
		this.get(botId);
		const found = this.current.triggers.find(
			(t) => t.botId === botId && t.id === id,
		);
		if (!found) throw new BotError('not_found', 'trigger not found');
		return structuredClone(found);
	}
	/** Refuses a trigger that changed since the caller read it (ADR-0153). */
	expectTrigger(botId: string, id: string, expected: number): void {
		if (this.trigger(botId, id).revision !== expected)
			throw new BotError(
				'conflict',
				'Trigger revision changed; re-read it with triggers_get before changing it',
			);
	}
	/** Accepts a write that changes no definition: checks the revision the
	 * caller read and advances it, so a repeat of the request is stale. */
	touchTrigger(botId: string, id: string, expected: number): void {
		this.putTrigger(this.trigger(botId, id), undefined, expected);
	}
	/**
	 * The store owns a trigger's revision. It advances when the definition or
	 * blocker differs, and with every write that names the revision it expects.
	 */
	putTrigger(
		trigger: BotTrigger,
		expectedRevision?: number,
		expectedTriggerRevision?: number,
	): BotTrigger {
		this.checkRevision(expectedRevision);
		this.get(trigger.botId);
		if (expectedTriggerRevision !== undefined)
			this.expectTrigger(trigger.botId, trigger.id, expectedTriggerRevision);
		const previous = this.current.triggers.find((t) => t.id === trigger.id);
		const safe = storedTrigger({
			...trigger,
			revision: previous?.revision ?? 0,
		});
		const advances =
			previous !== undefined &&
			(expectedTriggerRevision !== undefined ||
				triggerSubstance(previous) !== triggerSubstance(safe));
		const next: BotTrigger = advances
			? { ...safe, revision: safe.revision! + 1 }
			: safe;
		if (
			!this.current.triggers.some((t) => t.id === safe.id) &&
			this.triggers(safe.botId).length >= 50
		)
			throw new BotError('resource', 'at most 50 triggers per bot');
		this.commit(this.current.bots, safe.botId, {
			triggers: [
				...this.current.triggers.filter((t) => t.id !== safe.id),
				next,
			],
		});
		return structuredClone(next);
	}
	removeTrigger(
		botId: string,
		id: string,
		expectedRevision?: number,
		expectedTriggerRevision?: number,
	): void {
		this.checkRevision(expectedRevision);
		if (expectedTriggerRevision !== undefined)
			this.expectTrigger(botId, id, expectedTriggerRevision);
		this.trigger(botId, id);
		this.commit(this.current.bots, botId, {
			triggers: this.current.triggers.filter((t) => t.id !== id),
			firings: this.current.firings.filter((f) => f.triggerId !== id),
		});
	}
	firings(botId: string): BotTriggerFiring[] {
		return structuredClone(
			this.current.firings.filter((f) => f.botId === botId),
		);
	}
	putFiring(firing: BotTriggerFiring): void {
		this.trigger(firing.botId, firing.triggerId);
		const safe = storedFiring({
			...firing,
			reason: firingReason(firing.reason),
		});
		const own = [
			...this.current.firings.filter(
				(f) => f.botId === safe.botId && f.id !== safe.id,
			),
			safe,
		]
			.sort(
				(a, b) =>
					Number(['pending', 'running'].includes(b.outcome)) -
						Number(['pending', 'running'].includes(a.outcome)) ||
					b.firedAt - a.firedAt,
			)
			.slice(0, 200);
		this.commit(this.current.bots, safe.botId, {
			firings: [
				...this.current.firings.filter((f) => f.botId !== safe.botId),
				...own,
			],
		});
	}
	private checkRevision(expected?: number): void {
		if (expected !== undefined && expected !== this.revision)
			throw new BotError('conflict', 'bot revision changed');
	}
	private commit(
		bots: BotProfile[],
		/** The bot the write is about; undefined for a reorder. */
		botId: string | undefined,
		patch: Partial<Pick<State, 'triggers' | 'firings' | 'environments'>> = {},
	): void {
		const next: State = {
			...this.current,
			...patch,
			version: 2,
			revision: this.revision + 1,
			ordered: true,
			bots,
		};
		next.environments = Object.fromEntries(
			Object.entries(next.environments).filter(([id]) =>
				bots.some((b) => b.id === id),
			),
		);
		next.triggers = next.triggers.filter((t) =>
			bots.some((b) => b.id === t.botId),
		);
		next.firings = next.firings.filter((f) =>
			next.triggers.some((t) => t.id === f.triggerId),
		);
		writeFileDurablySync(this.path, JSON.stringify(next), {
			keepPrevious: true,
		});
		this.current = next;
		if (botId === undefined)
			this.emit('reordered', { revision: next.revision });
		else this.emit('changed', { botId, revision: next.revision });
	}
}
