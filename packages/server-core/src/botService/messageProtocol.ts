import {
	assertJsonValue,
	BOT_BANNER_OPERATIONS as bannerOp,
	type BotBannerState,
	type JsonValue,
	BOT_MESSAGE_OPERATIONS as op,
} from '@terminay/protocol';
import type {
	CommandRequest,
	OperationRegistries,
	QueryRequest,
} from '../types.js';
import { assertBotAuthority } from './authority.js';
import { withActions } from './runtimeInspect.js';
import type { BotService } from './service.js';
import { BotError, object, text } from './store.js';
export function createBotMessageOperations(
	service: BotService,
): OperationRegistries {
	const data = (
		r: QueryRequest | CommandRequest,
	): Record<string, unknown> & { botId: string } => {
		assertBotAuthority(r.context);
		const p = object(r.envelope.payload);
		const botId = text(p.botId, 12, 'bot id');
		service.bots.get(botId);
		return { ...p, botId };
	};
	const json = (v: unknown): JsonValue => {
		assertJsonValue(v);
		return v;
	};
	const count = (value: unknown, name: string): number => {
		if (!Number.isSafeInteger(value) || (value as number) < 1)
			throw new BotError('validation', `Invalid ${name}`);
		return value as number;
	};
	const cursor = (p: Record<string, unknown>) =>
		p.cursor === undefined ? undefined : text(p.cursor, 4096, 'cursor');
	const thread = (p: Record<string, unknown>) =>
		p.threadId === undefined ? undefined : text(p.threadId, 24, 'thread id');
	const queries: OperationRegistries['queries'] = {
		[bannerOp.get]: async (r) => {
			const p = data(r);
			// The cursor first: an event after it is never missed.
			const eventsCursor = service.messages.eventCursor(p.botId);
			const state: BotBannerState = {
				...service.banners.get(p.botId),
				eventsCursor,
			};
			return json(state);
		},
		[op.list]: async (r) => {
			const p = data(r);
			const page = service.messages.list(p.botId, {
				cursor: cursor(p),
				limit: p.limit as number | undefined,
				search: p.search as string | undefined,
				threadId: thread(p),
				// Posts alone, for a client that hides tool calls.
				actions: withActions(p.actions),
			});
			return json({
				...page,
				items: service.withHandOvers(p.botId, page.items),
			});
		},
		[op.search]: async (r) => {
			assertBotAuthority(r.context);
			const p = object(r.envelope.payload);
			if (p.limit !== undefined && typeof p.limit !== 'number')
				throw new BotError('validation', 'Invalid limit');
			return json(
				service.messages.searchAll(
					service.bots.list().map((bot) => bot.id),
					{
						search: text(p.search, 256, 'search'),
						cursor: cursor(p),
						limit: p.limit as number | undefined,
					},
				),
			);
		},
		[op.get]: async (r) => {
			const p = data(r);
			const detail = service.messages.detail(
				p.botId,
				text(p.messageId, 24, 'message id'),
				cursor(p),
			);
			const [message] = service.withHandOvers(p.botId, [detail.message]);
			return json({ ...detail, message });
		},
		[op.mdx]: async (r) => {
			const p = data(r);
			const { source, mdxRevision } = service.messages.mdx(
				p.botId,
				text(p.messageId, 24, 'message id'),
			);
			const code = await service.messageMdx.compile(source);
			assertBotAuthority(r.context);
			return json({ mdxRevision, code });
		},
		[op.events]: async (r) => {
			const p = data(r);
			const result = await service.messages.waitEvents(
				p.botId,
				cursor(p),
				p.limit as number | undefined,
				p.waitMs as number | undefined,
				r.context.signal,
			);
			assertBotAuthority(r.context);
			return json(result);
		},
		[op.attachment]: async (r) => {
			const p = data(r);
			const asset = service.messages.attachment(
				p.botId,
				text(p.attachmentId, 24, 'attachment id'),
			);
			assertBotAuthority(r.context);
			return { result: { mime: asset.mime }, body: asset.bytes };
		},
	};
	const commands: OperationRegistries['commands'] = {
		[op.post]: async (r) => {
			const p = data(r);
			const uploads = p.uploads === undefined ? [] : p.uploads;
			if (!Array.isArray(uploads) || uploads.length > 4)
				throw new BotError('validation', 'At most four files per message');
			const result = await service.postUserMessage(
				p.botId,
				text(p.text, 65536, 'message', uploads.length > 0),
				text(p.key, 128, 'idempotency key'),
				uploads.map((u) => text(u, 24, 'upload token')),
				thread(p),
			);
			assertBotAuthority(r.context);
			// The bot's Terminay tools act on the window that messaged it.
			service.recordViewer(p.botId, {
				clientId: r.context.clientId,
				connectionId: r.context.connectionId,
			});
			return { result: json(result) };
		},
		[op.retry]: async (r) => {
			const p = data(r);
			const result = await service.retryUserMessage(
				p.botId,
				text(p.messageId, 24, 'message id'),
				count(p.revision, 'revision'),
				count(p.attempt, 'attempt'),
			);
			assertBotAuthority(r.context);
			// Like a post, the retried execution acts on the asking window.
			service.recordViewer(p.botId, {
				clientId: r.context.clientId,
				connectionId: r.context.connectionId,
			});
			return { result: json(result) };
		},
		[op.dismiss]: async (r) => {
			const p = data(r);
			return {
				result: json(
					await service.dismissDispatchFailure(
						p.botId,
						text(p.messageId, 24, 'message id'),
						count(p.revision, 'revision'),
						count(p.attempt, 'attempt'),
					),
				),
			};
		},
		[op.upload]: async (r) => {
			const p = data(r);
			const body = r.body;
			if (!(body instanceof Uint8Array))
				throw new BotError('validation', 'A file body is required');
			const result = await service.uploadUserFile(
				p.botId,
				text(p.name, 256, 'file name'),
				body,
			);
			assertBotAuthority(r.context);
			return { result: json(result) };
		},
		[op.edit]: async (r) => {
			const p = data(r);
			const body = await service.redactMessage(
				p.botId,
				text(p.text, 65536, 'message'),
			);
			assertBotAuthority(r.context);
			return {
				result: json(
					await service.editMessage(
						p.botId,
						text(p.messageId, 24, 'message id'),
						p.revision as number,
						body,
					),
				),
			};
		},
		[op.remove]: async (r) => {
			const p = data(r);
			return {
				result: json(
					await service.editMessage(
						p.botId,
						text(p.messageId, 24, 'message id'),
						p.revision as number,
						null,
					),
				),
			};
		},
		[op.acknowledge]: async (r) => {
			const p = data(r);
			const through = p.throughSequence;
			if (!Number.isSafeInteger(through) || (through as number) < 0)
				throw new BotError('validation', 'Invalid sequence');
			return {
				result: json({
					acknowledgedSequence: service.messages.acknowledge(
						p.botId,
						through as number,
					),
				}),
			};
		},
		[bannerOp.act]: async (r) => {
			const p = data(r);
			const result = await service.postBannerAction(p.botId, {
				contentRevision: p.contentRevision,
				actionId: text(p.actionId, 40, 'action id'),
				values: p.values,
				key: text(p.key, 128, 'idempotency key'),
			});
			assertBotAuthority(r.context);
			// Like a post, the execution it starts acts on the asking window.
			service.recordViewer(p.botId, {
				clientId: r.context.clientId,
				connectionId: r.context.connectionId,
			});
			return { result: json(result) };
		},
		[bannerOp.fit]: async (r) => {
			const p = data(r);
			const number = (value: unknown, name: string): number => {
				if (typeof value !== 'number' || !Number.isFinite(value))
					throw new BotError('validation', `Invalid ${name}`);
				return value;
			};
			if (!Number.isSafeInteger(p.contentRevision))
				throw new BotError('validation', 'Invalid content revision');
			service.banners.fit(
				p.botId,
				p.contentRevision as number,
				number(p.width, 'width'),
				number(p.contentHeight, 'content height'),
			);
			return { result: null };
		},
		[op.clear]: async (r) => {
			const p = data(r);
			if (p.confirmed !== true)
				throw new BotError(
					'validation',
					'Clearing messages requires confirmation',
				);
			await service.clearMessages(p.botId);
			return { result: null };
		},
	};
	return {
		policies: Object.fromEntries(
			[...Object.values(op), ...Object.values(bannerOp)].map((name) => [
				name,
				{ scope: 'write' as const },
			]),
		),
		queries,
		commands,
	};
}
