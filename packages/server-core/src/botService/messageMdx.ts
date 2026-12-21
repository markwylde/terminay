/**
 * A bot message's MDX (bot-live-messages, ADR-0229).
 *
 * The server checks and compiles it, and never runs it: a client runs the
 * compiled code in a sandboxed frame that has no network. Compiling here is
 * what lets a bot hear of a mistake when it posts, with its line.
 */

import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { BOT_MESSAGE_MDX_BYTES } from '@terminay/protocol';
import type { MdxAnswer } from './messageMdxWorker.js';
import { BotError } from './store.js';

const CACHED = 32;
/** The longest one message may take to compile; most take a few milliseconds. */
const DEADLINE_MS = 5_000;
/** All control characters but tab and line feed. */
const CONTROL = new RegExp('[\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f]', 'u');

const refuse = (reason: string): BotError => new BotError('validation', reason);

/** MDX as a bot may store it: its size and characters, not its meaning. */
export function messageMdx(value: unknown): string {
	if (typeof value !== 'string' || !value.trim())
		throw refuse('mdx must be MDX text that is not blank');
	if (CONTROL.test(value))
		throw refuse(
			'mdx may hold no control character other than a tab or line break',
		);
	if (Buffer.byteLength(value) > BOT_MESSAGE_MDX_BYTES)
		throw refuse(`mdx is over ${BOT_MESSAGE_MDX_BYTES} bytes`);
	return value;
}

/**
 * The thread's file: beside this one, or beside Desktop's bundle, whose build
 * has an entry of the same name. A packaged app runs it from its unpacked files.
 */
function workerFile(): string {
	const name = './messageMdxWorker.js';
	return fileURLToPath(new URL(name, import.meta.url)).replace(
		/app\.asar(?=[\\/])/u,
		'app.asar.unpacked',
	);
}

/**
 * Compiles off the server's own thread, one message at a time and within a
 * deadline, and keeps the results for the messages read most recently.
 */
export class MessageMdxCompiler {
	private readonly cache = new Map<string, string>();
	private worker: Worker | undefined;
	private last: Promise<unknown> = Promise.resolve();

	constructor(private readonly deadlineMs = DEADLINE_MS) {}

	compile(source: string): Promise<string> {
		const key = createHash('sha256').update(source).digest('hex');
		const next = this.last.then(async () => {
			const code = this.cache.get(key) ?? (await this.run(source));
			this.cache.delete(key);
			this.cache.set(key, code);
			if (this.cache.size > CACHED)
				this.cache.delete(this.cache.keys().next().value!);
			return code;
		});
		this.last = next.catch(() => undefined);
		return next;
	}

	private run(source: string): Promise<string> {
		return new Promise((resolve, reject) => {
			this.worker ??= new Worker(workerFile(), {
				resourceLimits: { maxOldGenerationSizeMb: 256 },
			});
			const worker = this.worker;
			const settle = (work: () => void): void => {
				clearTimeout(timer);
				worker.off('message', answered).off('error', failed).off('exit', ended);
				// It never keeps the server's process alive between messages.
				worker.unref();
				work();
			};
			/** The thread is no use any more; the next message starts another. */
			const abandon = (error: Error): void =>
				settle(() => {
					this.worker = undefined;
					worker.on('error', () => undefined);
					void worker.terminate();
					reject(error);
				});
			const answered = (answer: MdxAnswer): void =>
				settle(() =>
					'code' in answer
						? resolve(answer.code)
						: reject(refuse(answer.refused)),
				);
			const failed = (error: Error & { code?: string }): void =>
				abandon(
					error.code === 'ERR_WORKER_OUT_OF_MEMORY'
						? refuse('mdx takes too much memory to compile; make it simpler')
						: error,
				);
			const ended = (): void =>
				abandon(new Error('The MDX compiler stopped unexpectedly'));
			const timer = setTimeout(
				() => abandon(refuse('mdx takes too long to compile; make it simpler')),
				this.deadlineMs,
			);
			worker.ref();
			worker.on('message', answered).on('error', failed).on('exit', ended);
			worker.postMessage(source);
		});
	}
}
