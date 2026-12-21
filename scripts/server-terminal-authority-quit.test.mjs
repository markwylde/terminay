import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import {
	chmod,
	mkdir,
	mkdtemp,
	realpath,
	rm,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';

/**
 * No terminal process may outlive Desktop's server (#1436). node-pty aborts the
 * application when a process ends while Electron tears Node down, so shutdown
 * has to wait for the processes, not only for the terminals' records.
 *
 * These are real processes behind the real node-pty.
 */

const { ServerTerminalAuthority } = await importAuthority();
const posixOnly = { skip: process.platform === 'win32' };

/** A profile catalogue whose one entry starts the given shell. */
function onlyShellProfile(executable) {
	const definition = {
		id: 'system',
		name: 'System default',
		target: { kind: 'system' },
		args: [],
		startupMode: 'default',
		environment: {},
	};
	const profile = {
		...definition,
		kind: 'system',
		readOnly: true,
		source: 'system',
		availability: { available: true },
		projectReferences: [],
		environmentEntryCount: 0,
		hasEnvironmentOverlay: false,
	};
	return {
		async catalogue() {
			return {
				settingsRevision: 1,
				defaultProfileId: 'system',
				cwdPolicy: 'current',
				entries: [profile],
			};
		},
		async resolveProfile(_id, catalogue) {
			return {
				profile,
				definition,
				settingsRevision: catalogue.settingsRevision,
				target: { kind: 'executable', executable },
			};
		},
	};
}

/** A Desktop authority that runs its own terminals, in a shell like an
 * interactive bash: it ignores SIGTERM and ends on SIGHUP. */
async function desktopAuthority(t) {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'terminay-quit-')));
	t.after(() => rm(root, { recursive: true, force: true }));
	const shellPath = join(root, 'stubborn.sh');
	await writeFile(
		shellPath,
		'#!/bin/sh\ntrap "" TERM\necho > "$0.$$.ready"\nwhile :; do sleep 0.05; done\n',
	);
	await chmod(shellPath, 0o755);
	const authority = new ServerTerminalAuthority({
		serverId: 'authority-quit',
		shellProfiles: onlyShellProfile(shellPath),
	});
	t.after(() => authority.shutdown().catch(() => undefined));
	const open = async () => {
		const { id, pid } = await authority.create({
			projectId: 'project-a',
			cwd: root,
			cols: 80,
			rows: 24,
		});
		// Never leave a shell behind, whatever the test found.
		t.after(() => {
			try {
				process.kill(pid, 'SIGKILL');
			} catch {
				// It has ended.
			}
		});
		// Only signal it once it ignores SIGTERM.
		const deadline = Date.now() + 10_000;
		while (!existsSync(`${shellPath}.${pid}.ready`)) {
			assert.ok(running(pid) && Date.now() < deadline, 'the shell never started');
			await new Promise((resolve) => setTimeout(resolve, 5));
		}
		return { id, pid };
	};
	return { authority, open };
}

function running(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

// @covers settings-shortcuts-and-desktop-integration: Quitting waits for the terminal processes Desktop runs
test('shutdown waits for the process of an open terminal that ignores SIGTERM', posixOnly, async (t) => {
	const { authority, open } = await desktopAuthority(t);
	const { pid } = await open();
	assert.equal(running(pid), true);
	await authority.shutdown();
	assert.equal(running(pid), false);
});

// @covers settings-shortcuts-and-desktop-integration: Quitting waits for the terminal processes Desktop runs
test('shutdown waits for the process of a terminal closed just before', posixOnly, async (t) => {
	const { authority, open } = await desktopAuthority(t);
	const { id, pid } = await open();
	// The terminal's record ends here; its process has not.
	await authority.service.interrupt(id);
	assert.equal(authority.service.getSession(id)?.status, 'interrupted');
	assert.equal(running(pid), true);
	await authority.shutdown();
	assert.equal(running(pid), false);
});

// @covers settings-shortcuts-and-desktop-integration: Quitting waits for the terminal processes Desktop runs
test('shutdown ends terminal processes and still reports a failed server stop', posixOnly, async (t) => {
	const { authority, open } = await desktopAuthority(t);
	const { pid } = await open();
	const stop = authority.composition.shutdown;
	const failure = new Error('the composition did not stop');
	t.mock.method(authority.composition, 'shutdown', async () => {
		await stop();
		throw failure;
	});
	await assert.rejects(authority.shutdown(), failure);
	assert.equal(running(pid), false);
});

async function importAuthority() {
	const cacheRoot = join(process.cwd(), 'node_modules', '.cache');
	await mkdir(cacheRoot, { recursive: true });
	const directory = await mkdtemp(
		join(cacheRoot, 'terminay-server-terminal-authority-quit-'),
	);
	const outputPath = join(directory, 'authority.mjs');
	try {
		await build({
			absWorkingDir: process.cwd(),
			bundle: true,
			format: 'esm',
			packages: 'external',
			outfile: outputPath,
			platform: 'node',
			stdin: {
				contents: [
					`export { ServerTerminalAuthority } from ${JSON.stringify(new URL('../electron/serverTerminalAuthority.ts', import.meta.url).pathname)}`,
				].join('\n'),
				loader: 'ts',
				resolveDir: process.cwd(),
			},
			target: 'node24',
		});
		return await import(outputPath);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
}
