// A standalone-server test that never finishes cleanly: it starts a server
// the way the standalone tests do, says where, and then either hangs until its
// runner's --test-timeout fails it and --test-force-exit ends the process, or
// (TERMINAY_FORCE_EXITED_MODE=exit) ends the process itself before any
// after-hook runs. standalone-force-exit-cleanup.test.mjs runs it.
import { existsSync } from 'node:fs';
import { mkdtemp, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { processesUnder } from './leftover-processes.mjs';
import {
	standaloneStartArgs,
	startStandaloneServer,
} from './standalone-server.mjs';

const DISPLAY_SERVERS = ['Xtigervnc', 'Xvnc'];
const hasDisplayServer = (process.env.PATH ?? '')
	.split(delimiter)
	.some((directory) =>
		DISPLAY_SERVERS.some((name) => existsSync(join(directory, name))),
	);

test('a standalone test that never finishes cleanly', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-force-exited-'));
	const server = await startStandaloneServer(t, {
		root,
		args: standaloneStartArgs({ serverId: 'force-exited', root }),
	});
	// On a host that has the desktop programs, wait for the desktop to start,
	// so what could be left behind includes it.
	const deadline = Date.now() + 20_000;
	while (
		hasDisplayServer &&
		Date.now() < deadline &&
		!(await processesUnder(root)).some((process) =>
			/Xtigervnc|Xvnc/u.test(process.command),
		)
	)
		await new Promise((resolve) => setTimeout(resolve, 250));
	// Written whole, then renamed, so the outer test never reads half of it.
	const stateFile = process.env.TERMINAY_FORCE_EXITED_STATE;
	await writeFile(
		`${stateFile}.tmp`,
		JSON.stringify({
			root,
			pid: server.child.pid,
			testPid: process.pid,
			hasDisplayServer,
			processes: await processesUnder(root),
		}),
	);
	await rename(`${stateFile}.tmp`, stateFile);
	if (process.env.TERMINAY_FORCE_EXITED_MODE === 'exit') process.exit(1);
	await new Promise(() => {});
});
