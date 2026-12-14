import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

/** An in-process files helper whose replies and watch events the test sends
 * itself, so a burst arrives in one stdout chunk, as a `git checkout` makes
 * it. It answers `watch`, `cancel` and `list`; `requests` records them all. */
export function fakeFilesHelper() {
	const child = new EventEmitter();
	child.stdout = new PassThrough();
	child.stderr = new PassThrough();
	child.stdin = new PassThrough();
	child.killed = false;
	child.kill = () => {
		if (child.killed) return;
		child.killed = true;
		queueMicrotask(() => child.emit('close'));
	};
	const requests = [];
	const send = (...messages) =>
		child.stdout.write(messages.map((m) => `${JSON.stringify(m)}\n`).join(''));
	const helper = {
		child,
		requests,
		send,
		refuseWatch: false,
		onRequest: undefined,
	};
	let buffer = '';
	child.stdin.on('data', (chunk) => {
		buffer += chunk.toString();
		let end = buffer.indexOf('\n');
		while (end >= 0) {
			const m = JSON.parse(buffer.slice(0, end));
			buffer = buffer.slice(end + 1);
			requests.push(m);
			if (helper.onRequest?.(m)) {
				/* the test answers */
			} else if (m.op === 'watch')
				send(
					helper.refuseWatch
						? { id: m.id, error: 'not-found' }
						: { id: m.id, ok: true },
				);
			else if (m.op === 'list')
				send({ id: m.id, entries: [], truncated: false });
			else if (m.op === 'cancel') send({ id: m.id, ok: true });
			end = buffer.indexOf('\n');
		}
	});
	queueMicrotask(() => send({ ready: true }));
	/** The ids of the watch requests sent so far, oldest first. */
	helper.watches = () =>
		requests.filter((m) => m.op === 'watch').map((m) => m.id);
	return helper;
}
