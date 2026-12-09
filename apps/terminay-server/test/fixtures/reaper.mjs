// The reaper behind standalone-server.mjs. A test process starts one, in its
// own process group so a signal to the test's group does not reach it, and
// tells it on stdin, one JSON object per line, which server process groups
// and temporary roots are live:
//   {"add":"group","pid":123}   {"remove":"group","pid":123}
//   {"add":"root","path":"/tmp/x"}   {"remove":"root","path":"/tmp/x"}
// When stdin ends — the test process has exited, however it exited, SIGKILL
// included — it kills every group still live and removes every root still
// listed, then exits.
import { chmodSync, lstatSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const groups = new Set();
const roots = new Set();

function makeWritable(path) {
	let stat;
	try {
		stat = lstatSync(path);
	} catch {
		return;
	}
	if (!stat.isDirectory()) return;
	try {
		chmodSync(path, 0o700);
	} catch {
		/* not ours to change */
	}
	let entries = [];
	try {
		entries = readdirSync(path);
	} catch {
		return;
	}
	for (const entry of entries) makeWritable(join(path, entry));
}

function reap() {
	for (const pid of groups) {
		try {
			process.kill(-pid, 'SIGKILL');
		} catch {
			/* already gone */
		}
	}
	for (const root of roots) {
		try {
			makeWritable(root);
			rmSync(root, {
				recursive: true,
				force: true,
				maxRetries: 5,
				retryDelay: 200,
			});
		} catch {
			/* nothing more can be done */
		}
	}
	process.exit(0);
}

let pending = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
	pending += chunk;
	let end = pending.indexOf('\n');
	while (end >= 0) {
		const line = pending.slice(0, end);
		pending = pending.slice(end + 1);
		end = pending.indexOf('\n');
		let message;
		try {
			message = JSON.parse(line);
		} catch {
			continue;
		}
		if (
			message.add === 'group' &&
			Number.isSafeInteger(message.pid) &&
			message.pid > 1
		)
			groups.add(message.pid);
		else if (message.remove === 'group') groups.delete(message.pid);
		else if (message.add === 'root' && typeof message.path === 'string')
			roots.add(message.path);
		else if (message.remove === 'root') roots.delete(message.path);
	}
});
process.stdin.on('end', reap);
process.stdin.on('error', reap);
// The test's group may be signalled as a whole; the reaper is not in it, but
// a stray signal must not stop it before it has reaped.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
	process.on(signal, () => undefined);
