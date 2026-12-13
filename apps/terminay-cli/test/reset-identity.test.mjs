import assert from 'node:assert/strict';
import {
	chmod,
	link,
	mkdir,
	mkdtemp,
	readFile,
	rm,
	stat,
	symlink,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';

import {
	AccountLookupError,
	accountIdentity,
	restoreStateOwnership,
	StateOwnershipError,
} from '../dist/asAccount.js';
import { runResetIdentity } from '../dist/commands/uninstall.js';
import { createFakeBin } from './fake-bin.mjs';

// #1071: on a system install `daemon reset-identity` runs as root, but the
// files the server rewrites live in the run-as account's data root and the
// service reads them as that account. The sub-command must be spawned as
// record.runAs, as the pairing commands reach the server as that account,
// or it leaves root:root 0600 files the service cannot load.

const OPTIONS = { allowDowngrade: false, purge: false, yes: true, wait: true };
const ACCOUNT = Object.freeze({
	uid: 1500,
	gid: 1501,
	home: '/var/lib/terminay',
});

function pipe() {
	const input = new PassThrough();
	input.isTTY = false;
	return { input, output: new PassThrough() };
}

/**
 * A system install whose server binary is a stub that records who ran it, so
 * a direct, undropped spawn is visible even when the test is not root.
 */
async function withInstall(run) {
	const saved = {
		XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR,
		TERMINAY_EXPOSE: process.env.TERMINAY_EXPOSE,
	};
	process.env.XDG_RUNTIME_DIR = '/run/user/0';
	process.env.TERMINAY_EXPOSE = 'direct';
	saved.LANG = process.env.LANG;
	saved.NODE_OPTIONS = process.env.NODE_OPTIONS;
	process.env.LANG = 'en_GB.UTF-8';
	process.env.NODE_OPTIONS = '--require /root/hook.js';
	const root = await mkdtemp(join(tmpdir(), 'terminay-reset-'));
	const currentLink = join(root, 'current');
	const ranDirectly = join(root, 'ran-directly');
	await mkdir(join(currentLink, 'bin'), { recursive: true });
	const server = join(currentLink, 'bin', 'terminay-server');
	await writeFile(server, `#!/bin/sh\nid -u > '${ranDirectly}'\n`);
	await chmod(server, 0o755);
	const calls = [];
	const context = {
		layout: { scope: 'system', currentLink },
		record: { runAs: 'terminay', dataRoot: '/var/lib/terminay' },
		systemd: {
			stop: async () => calls.push('stop'),
			start: async () => calls.push('start'),
		},
		write: () => undefined,
	};
	const launches = [];
	const exec = async (file, args, options) => {
		launches.push({ file, args, options });
		return { stdout: '', stderr: '' };
	};
	try {
		await run({ context, calls, launches, exec, server, ranDirectly });
	} finally {
		for (const [name, value] of Object.entries(saved))
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		await rm(root, { recursive: true, force: true });
	}
}

async function directRun(path) {
	return readFile(path, 'utf8').then(
		(uid) => `ran directly as uid ${uid.trim()}`,
		() => 'not run directly',
	);
}

// @covers daemon-cli: Identity reset runs as the run-as account
test('reset-identity run as root is spawned as the run-as account', async () => {
	await withInstall(
		async ({ context, calls, launches, exec, server, ranDirectly }) => {
			const restored = [];
			await runResetIdentity(OPTIONS, context, pipe(), {
				isRoot: true,
				exec,
				account: async (name) => {
					assert.equal(name, 'terminay');
					return ACCOUNT;
				},
				restoreOwnership: async (dataRoot, identity) => {
					// After the stop, before the rotation reads the device record.
					assert.deepEqual(calls, ['stop']);
					assert.equal(launches.length, 0);
					restored.push([dataRoot, identity]);
				},
			});
			assert.equal(
				await directRun(ranDirectly),
				'not run directly',
				'reset-identity must not be spawned without a privilege drop',
			);
			assert.equal(
				launches.length,
				1,
				'reset-identity was spawned as record.runAs',
			);
			const [launch] = launches;
			assert.equal(launch.file, server);
			assert.deepEqual(launch.args, ['reset-identity']);
			assert.equal(launch.options.uid, ACCOUNT.uid);
			assert.equal(launch.options.gid, ACCOUNT.gid);
			assert.equal(launch.options.env.TERMINAY_DATA_ROOT, '/var/lib/terminay');
			assert.equal(launch.options.env.HOME, ACCOUNT.home);
			assert.equal(launch.options.env.USER, 'terminay');
			assert.equal(launch.options.env.LOGNAME, 'terminay');
			// Root's working directory and its own variables stay behind.
			assert.equal(launch.options.cwd, '/var/lib/terminay');
			assert.equal(launch.options.env.XDG_RUNTIME_DIR, undefined);
			assert.equal(launch.options.env.TERMINAY_EXPOSE, undefined);
			assert.equal(launch.options.env.PATH, process.env.PATH);
			assert.equal(launch.options.env.LANG, 'en_GB.UTF-8');
			assert.equal(launch.options.env.NODE_OPTIONS, undefined);
			assert.deepEqual(restored, [['/var/lib/terminay', ACCOUNT]]);
			assert.deepEqual(calls, ['stop', 'start']);
		},
	);
});

for (const [label, isRoot, runAs] of [
	['run as the account itself', false, 'terminay'],
	['of an install that runs as root', true, 'root'],
]) {
	test(`reset-identity ${label} needs no drop`, async () => {
		await withInstall(async ({ context, launches, exec, ranDirectly }) => {
			context.record.runAs = runAs;
			await runResetIdentity(OPTIONS, context, pipe(), {
				isRoot,
				exec,
				account: async () => assert.fail('no account lookup without a drop'),
				restoreOwnership: async () => assert.fail('no chown without a drop'),
			});
			assert.equal(await directRun(ranDirectly), 'not run directly');
			assert.equal(launches.length, 1);
			assert.equal(launches[0].options.uid, undefined);
			assert.equal(launches[0].options.gid, undefined);
			assert.equal(launches[0].options.cwd, undefined);
			assert.equal(
				launches[0].options.env.TERMINAY_DATA_ROOT,
				'/var/lib/terminay',
			);
		});
	});
}

// @covers daemon-cli: Identity reset runs as the run-as account
test('reset-identity leaves the service running when the account cannot be resolved', async () => {
	await withInstall(async ({ context, calls, launches, exec, ranDirectly }) => {
		await assert.rejects(
			() =>
				runResetIdentity(OPTIONS, context, pipe(), {
					isRoot: true,
					exec,
					account: async () => {
						throw new Error('no such user: terminay');
					},
				}),
			/terminay/u,
		);
		assert.equal(await directRun(ranDirectly), 'not run directly');
		assert.deepEqual(launches, []);
		assert.deepEqual(
			calls,
			[],
			'the service is not stopped before the account is known',
		);
	});
});

test('the account identity is its passwd uid and home and its own group', async () => {
	const fake = await createFakeBin();
	const path = process.env.PATH;
	process.env.PATH = fake.env().PATH;
	try {
		fake.install(
			'getent',
			[
				'[ "$2" = "--" ] || exit 9',
				'case "$1:$3" in',
				'  passwd:terminay) echo "terminay:x:1500:100::/var/lib/terminay:/bin/bash";;',
				'  group:terminay) echo "terminay:x:1501:";;',
				'  passwd:partial) echo "partial:x::100::/home/partial:/bin/sh";;',
				'  group:partial) echo "partial:x:1502:";;',
				'  passwd:negative) echo "negative:x:-1:100::/home/negative:/bin/sh";;',
				'  group:negative) echo "negative:x:1503:";;',
				'  passwd:rooted) echo "rooted:x:0:0::/root:/bin/sh";;',
				'  group:rooted) echo "rooted:x:0:";;',
				'  passwd:nogroup) echo "nogroup:x:1504:100::/home/nogroup:/bin/sh";;',
				'  passwd:rootgroup) echo "rootgroup:x:1505:0::/home/rootgroup:/bin/sh";;',
				'  group:rootgroup) echo "rootgroup:x:0:";;',
				'  passwd:huge) echo "huge:x:4294967295:100::/home/huge:/bin/sh";;',
				'  group:huge) echo "huge:x:1506:";;',
				'  passwd:relative) echo "relative:x:1507:100::home/relative:/bin/sh";;',
				'  group:relative) echo "relative:x:1507:";;',
				'  passwd:other) echo "someone:x:1508:100::/home/other:/bin/sh";;',
				'  group:other) echo "other:x:1508:";;',
				'  *) exit 2;;',
				'esac',
			].join('\n'),
		);
		// The gid is the group named after the account, as the unit's Group=.
		assert.deepEqual({ ...(await accountIdentity('terminay')) }, ACCOUNT);
		for (const name of [
			'partial',
			'negative',
			'rooted',
			'nogroup',
			'rootgroup',
			'huge',
			'relative',
			'other',
			'missing',
		])
			await assert.rejects(
				() => accountIdentity(name),
				(error) =>
					error instanceof AccountLookupError && error.message.includes(name),
				name,
			);
	} finally {
		process.env.PATH = path;
		await fake.close();
	}
});

test('a failed repair starts the service again and says so', async () => {
	await withInstall(async ({ context, calls }) => {
		await assert.rejects(
			() =>
				runResetIdentity(OPTIONS, context, pipe(), {
					isRoot: true,
					account: async () => ACCOUNT,
					restoreOwnership: async () => {
						throw new Error('Refusing to repair a link');
					},
					exec: async () => assert.fail('no rotation after a failed repair'),
				}),
			/Refusing to repair a link\. The service was started again, unchanged\./u,
		);
		assert.deepEqual(calls, ['stop', 'start']);
	});
});

// @covers daemon-cli: Identity reset repairs root-owned server state
test('only root-owned single-link state files are given back, never through a link', async () => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-state-'));
	const me = { uid: process.getuid(), gid: process.getgid(), home: root };
	try {
		const devices = join(root, 'remote-devices.v1.json');
		await writeFile(devices, '[]', { mode: 0o600 });
		// The test is not root, so "root" is this uid: the file is repaired
		// through its descriptor and stays a plain file.
		await restoreStateOwnership(root, me, me.uid);
		assert.equal((await stat(devices)).uid, me.uid);
		// A file someone else owns is left alone; a missing one is skipped.
		await restoreStateOwnership(root, me, me.uid + 1);

		const outside = join(root, 'outside');
		await writeFile(outside, 'secret');
		const hostKey = join(root, 'remote-host-key.v1.json');
		await symlink(outside, hostKey);
		await assert.rejects(
			() => restoreStateOwnership(root, me, me.uid),
			(error) =>
				error instanceof StateOwnershipError &&
				/is a link/u.test(error.message),
		);
		await rm(hostKey);

		await link(outside, hostKey);
		await assert.rejects(
			() => restoreStateOwnership(root, me, me.uid),
			(error) =>
				error instanceof StateOwnershipError &&
				/single link/u.test(error.message),
		);
		await rm(hostKey);

		await mkdir(join(root, 'push-enrolments.v1.json'));
		await assert.rejects(
			() => restoreStateOwnership(root, me, me.uid),
			(error) =>
				error instanceof StateOwnershipError &&
				/regular file/u.test(error.message),
		);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

// @covers daemon-cli: Identity reset repairs root-owned server state
test('a failed rotation leaves the service stopped so no revoked device reconnects', async () => {
	await withInstall(async ({ context, calls }) => {
		await assert.rejects(
			() =>
				runResetIdentity(OPTIONS, context, pipe(), {
					isRoot: true,
					account: async () => ACCOUNT,
					restoreOwnership: async () => undefined,
					exec: async () => {
						throw new Error('Command failed: terminay-server reset-identity');
					},
				}),
			/The identity reset failed: .*The service is left stopped/u,
		);
		assert.deepEqual(calls, ['stop']);
	});
});

test('a failed repair whose restart also fails says to start the service', async () => {
	await withInstall(async ({ context, calls }) => {
		context.systemd.start = async () => {
			calls.push('start');
			throw new Error('start refused');
		};
		await assert.rejects(
			() =>
				runResetIdentity(OPTIONS, context, pipe(), {
					isRoot: true,
					account: async () => ACCOUNT,
					restoreOwnership: async () => {
						throw new Error('Refusing to repair a link');
					},
				}),
			/could not be started again; start it with `terminay daemon start`/u,
		);
		assert.deepEqual(calls, ['stop', 'start']);
	});
});
