import assert from 'node:assert/strict';
import {
	chmod,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	readlink,
	rename,
	rm,
	stat,
	symlink,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { invokingUser } from '../dist/account.js';
import { parseCommandLine } from '../dist/args.js';
import { runInstall } from '../dist/commands/install.js';
import { runStart, runStatus, runStop } from '../dist/commands/lifecycle.js';
import { runResetIdentity, runUninstall } from '../dist/commands/uninstall.js';
import { runUpgrade, UpgradeError } from '../dist/commands/upgrade.js';
import { NotInstalledError, resolveContext } from '../dist/context.js';
import { desktopSetupHelperInstalled } from '../dist/desktopHelper.js';
import { upgradeHelperInstalled } from '../dist/helper.js';
import { activeVersion, installedVersions } from '../dist/install.js';
import {
	installLayout,
	readInstallRecord,
	versionDirectory,
} from '../dist/layout.js';
import { readUpgradeOutcome } from '../dist/outcome.js';
import { createSystemd } from '../dist/systemd.js';
import { parseEnvironmentFile, unitMatchesRelease } from '../dist/unit.js';
import { fakeAppArmorHost, loads } from './apparmor-fixture.mjs';
import { createFakeBin } from './fake-bin.mjs';
import {
	startFakeApprovalSocket,
	startFakeHealthServer,
} from './fake-server.mjs';
import { startReleaseFixture } from './release-fixture.mjs';

const OPTIONS = { allowDowngrade: false, purge: false, yes: false, wait: true };

function pipe() {
	const input = new PassThrough();
	input.isTTY = false;
	return { input, output: new PassThrough() };
}

/**
 * A whole machine, faked: a temporary home for the install prefix, stub
 * systemd tools on PATH, a local signed release server, and a health endpoint
 * that answers ready.
 */
async function withMachine(options, run) {
	const home = await mkdtemp(join(tmpdir(), 'terminay-machine-'));
	const fake = await createFakeBin();
	// A machine with nothing installed yet: `is-active` answers "inactive" by
	// exiting non-zero, as the real tool does. A test that wants a running
	// service reinstalls this stub.
	fake.install(
		'systemctl',
		'case " $* " in *" is-active "*) echo inactive; exit 3;; esac',
	);
	fake.install('journalctl', 'echo "no log lines"');
	fake.install('loginctl', '');
	fake.install('getent', `echo "ada:x:1000:1000:Ada:${home}:/bin/bash"`);
	fake.install('id', `echo ${process.getuid()}`);
	const releases = await startReleaseFixture({
		directory: home,
		releases: options.releases,
	});
	const health = await startFakeHealthServer(
		options.health ?? [{ status: 'ok', ready: true, version: '4.1.1' }],
	);
	const lines = [];
	try {
		await run({
			home,
			fake,
			releases,
			health,
			lines,
			write: (line) => lines.push(line),
			env: fake.env(),
			layout: installLayout('user', home),
			installDependencies: {
				home,
				streams: pipe(),
				env: fake.env(),
				write: (line) => lines.push(line),
				apiBase: releases.origin,
				webBase: releases.origin,
				architecture: 'x64',
				serverId: 'test-box',
				releasePublicKeyPem: releases.publicPem,
				// Nothing listens on the install-time health port in these tests,
				// so the wait is kept short rather than burning the full deadline.
				readinessTimeoutMs: 300,
			},
		});
	} finally {
		for (const { socket, dataRoot } of openSockets.splice(0)) {
			await socket.close();
			await rm(dataRoot, { recursive: true, force: true });
		}
		await health.close();
		await releases.close();
		await fake.close();
		await rm(home, { recursive: true, force: true });
	}
}

/** Fake approval sockets started for a machine, closed with it. */
const openSockets = [];

/**
 * The health port is fixed in the record, so it is pointed at the fixture.
 *
 * Ready means usable, so a server whose health answers also needs a socket
 * that answers status and a terminal probe. The data root under the temporary
 * home is too deep for a Unix socket path on macOS, so the record's data root
 * is pointed at a short directory holding a fake one.
 */
async function pointHealthAtFixture(
	layout,
	port,
	probe = { ok: true, shell: '/bin/sh' },
	statusExtra = {},
) {
	const recordPath = layout.recordPath;
	const record = JSON.parse(await readFile(recordPath, 'utf8'));
	const dataRoot = await mkdtemp(join(tmpdir(), 'tsock-'));
	const socket = await startFakeApprovalSocket(dataRoot, (request) =>
		request.op === 'status'
			? {
					ok: true,
					status: {
						ready: true,
						version: 'fake',
						exposeModes: [],
						...statusExtra,
					},
				}
			: request.op === 'probe-terminal'
				? { ok: true, terminal: probe }
				: { ok: false, error: 'not faked' },
	);
	openSockets.push({ socket, dataRoot });
	await writeFile(
		recordPath,
		`${JSON.stringify({ ...record, healthPort: port, dataRoot }, null, 2)}\n`,
	);
}

// @covers daemon-cli: Download cleanup
test('install resolves, verifies, unpacks, writes the unit, and starts the service', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
					publishedAt: '2026-09-08T00:00:00Z',
				},
			],
		},
		async ({ home, fake, lines, layout, installDependencies }) => {
			const result = await runInstall(
				undefined,
				{
					...OPTIONS,
					scope: 'user',
					directOrigin: 'https://box.example.test:8443',
				},
				installDependencies,
			);

			assert.equal(result.version, '4.1.1');
			assert.equal(result.channel, 'tag');
			assert.equal(result.revision, 'a'.repeat(40));

			// The version landed under versions/ and current points at it.
			assert.deepEqual(await installedVersions(layout), ['4.1.1']);
			assert.equal(await activeVersion(layout), '4.1.1');
			assert.equal(await readlink(layout.currentLink), 'versions/4.1.1');

			// The unit exists, is reached through current, and was enabled.
			const unit = await readFile(layout.unitPath, 'utf8');
			assert.match(unit, /ExecStart=.*\/current\/bin\/terminay-server/u);
			const invocations = fake.invocations();
			assert.ok(invocations.includes('systemctl --user daemon-reload'));
			assert.ok(
				invocations.includes(
					'systemctl --user enable --now terminay-server.service',
				),
			);
			assert.ok(
				invocations.some((line) => line.startsWith('loginctl enable-linger')),
				'a user service must linger',
			);

			// The environment file is readable only by the service account.
			assert.equal((await stat(layout.environmentFile)).mode & 0o777, 0o640);
			const environment = parseEnvironmentFile(
				await readFile(layout.environmentFile, 'utf8'),
			);
			assert.equal(environment.TERMINAY_SERVER_ID, 'test-box');
			assert.equal(environment.TERMINAY_EXPOSE, 'hosted,direct');
			assert.equal(
				environment.TERMINAY_DIRECT_ORIGIN,
				'https://box.example.test:8443',
			);

			const record = await readInstallRecord(layout);
			assert.equal(record.channel, 'tag');
			assert.equal(record.version, '4.1.1');
			// A user-scope service always runs as whoever invoked it. `USER` is
			// absent in a container, so the passwd database is the authority.
			assert.equal(record.runAs, invokingUser());

			// The downloaded archive is not left lying around.
			assert.equal(
				await stat(join(layout.prefix, '.downloads')).catch(() => undefined),
				undefined,
			);

			const output = lines.join('\n');
			assert.match(output, /Checksum and signature verified\./u);
			assert.match(output, /direct URL {3}https:\/\/box\.example\.test:8443/u);
			assert.match(output, /terminay daemon qr-code/u);
			assert.ok(home.length > 0);
		},
	);
});

test('an archive signed by another key is refused and nothing is installed', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ layout, installDependencies }) => {
			await assert.rejects(
				// Verified against the CLI's real embedded key, which did not sign
				// this fixture.
				() =>
					runInstall(
						undefined,
						{
							...OPTIONS,
							scope: 'user',
							directOrigin: 'https://box.example.test:8443',
						},
						{ ...installDependencies, releasePublicKeyPem: undefined },
					),
				/not signed by the Terminay release key/u,
			);
			assert.deepEqual(await installedVersions(layout), []);
			assert.equal(
				await readFile(layout.unitPath, 'utf8').catch(() => undefined),
				undefined,
				'no unit may be written',
			);
		},
	);
});

// @covers daemon-cli: Archive verification
// @covers daemon-cli: Download cleanup
test('an archive that fails verification is deleted from disk', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ layout, installDependencies }) => {
			await assert.rejects(
				() =>
					runInstall(
						undefined,
						{
							...OPTIONS,
							scope: 'user',
							directOrigin: 'https://box.example.test:8443',
						},
						{ ...installDependencies, releasePublicKeyPem: undefined },
					),
				/not signed by the Terminay release key/u,
			);
			const downloads = join(layout.prefix, '.downloads');
			assert.deepEqual(
				await readdir(downloads).catch(() => []),
				[],
				'the rejected archive must not stay on disk to be resumed',
			);
		},
	);
});

// @covers daemon-cli: Download cleanup
test('an archive whose checksum sidecar cannot be fetched is deleted from disk', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
					withoutSidecar: true,
				},
			],
		},
		async ({ layout, installDependencies }) => {
			await assert.rejects(
				() =>
					runInstall(
						undefined,
						{
							...OPTIONS,
							scope: 'user',
							directOrigin: 'https://box.example.test:8443',
						},
						installDependencies,
					),
				/status 404/u,
			);
			assert.deepEqual(await installedVersions(layout), []);
			assert.deepEqual(
				await readdir(join(layout.prefix, '.downloads')).catch(() => []),
				[],
				'the archive must not stay on disk when its sidecar is missing',
			);
		},
	);
});

// @covers daemon-cli: Download cleanup
test('an archive that fails to unpack is deleted from disk', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					// Signed and checksummed, but its manifest names another release.
					manifestVersion: '9.9.9',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ layout, installDependencies }) => {
			await assert.rejects(() =>
				runInstall(
					undefined,
					{
						...OPTIONS,
						scope: 'user',
						directOrigin: 'https://box.example.test:8443',
					},
					installDependencies,
				),
			);
			assert.deepEqual(await installedVersions(layout), []);
			assert.deepEqual(
				await readdir(join(layout.prefix, '.downloads')).catch(() => []),
				[],
				'the archive that failed to unpack must not stay on disk',
			);
		},
	);
});

// @covers daemon-cli: Service unit and configuration
test('a reinstall keeps the server id devices are paired with', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ layout, installDependencies }) => {
			await runInstall(
				undefined,
				{
					...OPTIONS,
					scope: 'user',
					directOrigin: 'https://box.example.test:8443',
				},
				installDependencies,
			);
			await writeFile(
				layout.environmentFile,
				(await readFile(layout.environmentFile, 'utf8')).replace(
					'TERMINAY_SERVER_ID=test-box',
					'TERMINAY_SERVER_ID=already-paired',
				),
			);
			await runInstall(
				undefined,
				{
					...OPTIONS,
					scope: 'user',
					directOrigin: 'https://box.example.test:8443',
				},
				{ ...installDependencies, serverId: 'a-different-id' },
			);
			const environment = parseEnvironmentFile(
				await readFile(layout.environmentFile, 'utf8'),
			);
			assert.equal(environment.TERMINAY_SERVER_ID, 'already-paired');
		},
	);
});

test('direct exposure with no derivable origin fails rather than advertising a wrong one', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ installDependencies }) => {
			// `--expose hosted` needs no direct origin at all.
			const result = await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			assert.equal(result.directOrigin, undefined);
		},
	);
});

// @covers daemon-cli: Upgrade and rollback
test('upgrade follows the tag channel, stages beside, switches, and retains one previous', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.0',
					version: '4.1.0',
					revision: 'a'.repeat(40),
					publishedAt: '2026-09-01T00:00:00Z',
				},
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'b'.repeat(40),
					latest: true,
					publishedAt: '2026-09-08T00:00:00Z',
				},
			],
		},
		async ({ health, fake, layout, installDependencies, write }) => {
			await runInstall(
				'v4.1.0',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);

			const context = {
				layout,
				record: await readInstallRecord(layout),
				systemd: createSystemd({ scope: 'user', env: fake.env() }),
				write,
			};
			const result = await runUpgrade(undefined, OPTIONS, context, {
				apiBase: installDependencies.apiBase,
				webBase: installDependencies.webBase,
				architecture: 'x64',
				releasePublicKeyPem: installDependencies.releasePublicKeyPem,
				readinessTimeoutMs: 5_000,
			});

			assert.equal(result.from, '4.1.0');
			assert.equal(result.to, '4.1.1');
			assert.equal(await activeVersion(layout), '4.1.1');
			assert.deepEqual(
				await installedVersions(layout),
				['4.1.0', '4.1.1'],
				'one previous version is kept',
			);
			assert.equal((await readInstallRecord(layout)).version, '4.1.1');
		},
	);
});

// @covers daemon-cli: Upgrade and rollback
test('upgrade refuses a downgrade unless it is asked for', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.0',
					version: '4.1.0',
					revision: 'a'.repeat(40),
					publishedAt: '2026-09-01T00:00:00Z',
				},
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'b'.repeat(40),
					latest: true,
					publishedAt: '2026-09-08T00:00:00Z',
				},
			],
		},
		async ({ health, fake, layout, installDependencies, write }) => {
			await runInstall(
				'v4.1.1',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const dependencies = {
				apiBase: installDependencies.apiBase,
				webBase: installDependencies.webBase,
				architecture: 'x64',
				releasePublicKeyPem: installDependencies.releasePublicKeyPem,
				readinessTimeoutMs: 5_000,
			};
			const context = {
				layout,
				record: await readInstallRecord(layout),
				systemd: createSystemd({ scope: 'user', env: fake.env() }),
				write,
			};

			await assert.rejects(
				() => runUpgrade('v4.1.0', OPTIONS, context, dependencies),
				(error) =>
					error instanceof UpgradeError &&
					error.message.includes('4.1.1') &&
					error.message.includes('4.1.0'),
			);
			assert.equal(
				await activeVersion(layout),
				'4.1.1',
				'a refused downgrade must not move current',
			);

			const allowed = await runUpgrade(
				'v4.1.0',
				{ ...OPTIONS, allowDowngrade: true },
				context,
				dependencies,
			);
			assert.equal(allowed.to, '4.1.0');
			assert.equal(await activeVersion(layout), '4.1.0');
		},
	);
});

test('an upgrade already on the newest version does nothing', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ health, fake, layout, installDependencies, write }) => {
			await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const context = {
				layout,
				record: await readInstallRecord(layout),
				systemd: createSystemd({ scope: 'user', env: fake.env() }),
				write,
			};
			const result = await runUpgrade(undefined, OPTIONS, context, {
				apiBase: installDependencies.apiBase,
				webBase: installDependencies.webBase,
				architecture: 'x64',
				releasePublicKeyPem: installDependencies.releasePublicKeyPem,
			});
			assert.equal(result.upToDate, true);
		},
	);
});

// @covers daemon-cli: Upgrade and rollback
test('an upgrade that never becomes ready rolls back to the version that worked', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.0',
					version: '4.1.0',
					revision: 'a'.repeat(40),
					publishedAt: '2026-09-01T00:00:00Z',
				},
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'b'.repeat(40),
					latest: true,
					publishedAt: '2026-09-08T00:00:00Z',
				},
			],
		},
		async ({ health, fake, layout, installDependencies, write, lines }) => {
			await runInstall(
				'v4.1.0',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const context = {
				layout,
				record: await readInstallRecord(layout),
				systemd: createSystemd({ scope: 'user', env: fake.env() }),
				write,
			};

			// No health server answers on this port, so readiness never arrives.
			await pointHealthAtFixture(layout, 1);
			context.record = await readInstallRecord(layout);

			await assert.rejects(
				() =>
					runUpgrade(undefined, OPTIONS, context, {
						apiBase: installDependencies.apiBase,
						webBase: installDependencies.webBase,
						architecture: 'x64',
						releasePublicKeyPem: installDependencies.releasePublicKeyPem,
						readinessTimeoutMs: 200,
					}),
				(error) =>
					error instanceof UpgradeError &&
					/did not become ready/u.test(error.message),
			);

			assert.equal(
				await activeVersion(layout),
				'4.1.0',
				'current must point back at the working version',
			);
			assert.equal(
				(await readInstallRecord(layout)).version,
				'4.1.0',
				'the record must not claim the failed version',
			);
			assert.match(lines.join('\n'), /Rolling back/u);
		},
	);
});

const ROLLBACK_RELEASES = [
	{
		tag: 'v4.1.0',
		version: '4.1.0',
		revision: 'a'.repeat(40),
		publishedAt: '2026-09-01T00:00:00Z',
	},
	{
		tag: 'v4.1.1',
		version: '4.1.1',
		revision: 'b'.repeat(40),
		latest: true,
		publishedAt: '2026-09-08T00:00:00Z',
		// The new release shares /tmp, so its unit is rewritten and reloaded
		// between the stop and the start.
		sharedTmpSafe: true,
	},
];

/**
 * Installs 4.1.0, then upgrades to 4.1.1 with systemd wrapped: `afterStop`
 * runs once, right after the upgrade's stop, and `reload` may fail a reload.
 * Resolves to the upgrade's error, the ordered systemd calls, and the layout.
 */
async function upgradeFailingAfterStop({ afterStop, reload }) {
	let outcome;
	await withMachine(
		{ releases: ROLLBACK_RELEASES },
		async ({ health, fake, layout, installDependencies, write, lines }) => {
			await runInstall(
				'v4.1.0',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const unitBefore = await readFile(layout.unitPath, 'utf8');
			const systemd = createSystemd({ scope: 'user', env: fake.env() });
			const calls = [];
			const context = {
				layout,
				record: await readInstallRecord(layout),
				systemd: {
					...systemd,
					stop: async () => {
						const first = !calls.includes('stop');
						calls.push('stop');
						await systemd.stop();
						if (first) await afterStop?.(layout);
					},
					start: async () => {
						calls.push(`start ${await activeVersion(layout)}`);
						return systemd.start();
					},
					daemonReload: async () => {
						calls.push('daemon-reload');
						await reload?.({ calls, layout });
						return systemd.daemonReload();
					},
				},
				write,
			};
			let error;
			await runUpgrade(undefined, OPTIONS, context, {
				apiBase: installDependencies.apiBase,
				webBase: installDependencies.webBase,
				architecture: 'x64',
				releasePublicKeyPem: installDependencies.releasePublicKeyPem,
				readinessTimeoutMs: 300,
			}).catch((caught) => {
				error = caught;
			});
			outcome = {
				error,
				calls,
				lines,
				unitBefore,
				unitAfter: await readFile(layout.unitPath, 'utf8'),
				active: await activeVersion(layout),
				record: await readInstallRecord(layout),
				result: await readUpgradeOutcome(layout.resultPath),
			};
		},
	);
	return outcome;
}

/** Fails the first reload after the stop, as a full disk or a refused reload would. */
function failFirstReloadAfterStop(also) {
	return async ({ calls, layout }) => {
		if (calls.includes('stop') && !calls.includes('reload failed')) {
			calls.push('reload failed');
			await also?.(layout);
			throw new Error('Failed to reload daemon: No space left on /home/ada');
		}
	};
}

// @covers daemon-cli: Rollback after the unit is stopped
test('a failure between the stop and the start rolls back and starts the version that worked', async () => {
	const { error, calls, unitBefore, unitAfter, active, record, result } =
		await upgradeFailingAfterStop({ reload: failFirstReloadAfterStop() });

	assert.ok(error instanceof UpgradeError, String(error));
	assert.ok(calls.includes('reload failed'), calls.join(', '));
	assert.equal(
		active,
		'4.1.0',
		'current must point back at the working version',
	);
	assert.equal(
		unitAfter,
		unitBefore,
		'the unit must be the one 4.1.0 ran under',
	);
	assert.ok(unitMatchesRelease(unitAfter, false));
	assert.equal(
		calls.at(-1),
		'start 4.1.0',
		`the previous version must be started again: ${calls.join(', ')}`,
	);
	assert.equal(record.version, '4.1.0');
	assert.equal(result.outcome, 'rolled-back');
	assert.equal(result.from, '4.1.0');
	assert.equal(result.to, '4.1.1');
	assert.match(result.reason, /while reloading the service manager/u);
	assert.match(result.reason, /4\.1\.0 was restored and is running again/u);
	// The raw error, with its path and account, stays out of the record.
	assert.doesNotMatch(result.reason, /No space left|\/home\/ada/u);
});

// @covers daemon-cli: Rollback after the unit is stopped
test('a switch that fails after the stop starts the version current still names', async () => {
	const { error, calls, active, result } = await upgradeFailingAfterStop({
		// A directory where the switch writes its temporary link: the rename
		// that moves `current` never happens, forward or back.
		afterStop: async (layout) => {
			await mkdir(join(`${layout.currentLink}.tmp`, 'blocked'), {
				recursive: true,
			});
		},
	});

	assert.ok(error instanceof UpgradeError, String(error));
	assert.equal(active, '4.1.0');
	assert.equal(calls.at(-1), 'start 4.1.0', calls.join(', '));
	assert.equal(result.outcome, 'rolled-back');
	assert.equal(result.from, '4.1.0');
	assert.equal(result.to, '4.1.1');
	assert.match(result.reason, /while switching to it/u);
	assert.doesNotMatch(result.reason, /EISDIR|EEXIST|current\.tmp/u);
});

// @covers daemon-cli: Rollback after the unit is stopped
test('a unit rewrite that fails after the stop keeps the previous unit whole and rolls back', async () => {
	const { error, calls, unitBefore, unitAfter, active, result } =
		await upgradeFailingAfterStop({
			// A directory where the unit's temporary file goes: the write
			// fails, and the unit it would have replaced stays as it was.
			afterStop: async (layout) => {
				await mkdir(join(`${layout.unitPath}.tmp`, 'blocked'), {
					recursive: true,
				});
			},
		});

	assert.ok(error instanceof UpgradeError, String(error));
	assert.equal(unitAfter, unitBefore);
	assert.equal(active, '4.1.0');
	assert.equal(calls.at(-1), 'start 4.1.0', calls.join(', '));
	assert.equal(result.outcome, 'rolled-back');
	assert.match(result.reason, /while rewriting the service unit/u);
	assert.doesNotMatch(result.reason, /EISDIR|unit\.tmp|\.service/u);
});

// @covers daemon-cli: Rollback never starts the previous version under the new unit
test('a rollback that cannot put the unit back leaves the service stopped', async () => {
	const { error, calls, result } = await upgradeFailingAfterStop({
		// The reload fails, and so does writing the previous unit back.
		reload: failFirstReloadAfterStop(async (layout) => {
			await mkdir(join(`${layout.unitPath}.tmp`, 'blocked'), {
				recursive: true,
			});
		}),
	});

	assert.ok(error instanceof UpgradeError, String(error));
	const afterStop = calls.slice(calls.indexOf('stop'));
	assert.ok(
		!afterStop.some((call) => call.startsWith('start')),
		`nothing may be started: ${calls.join(', ')}`,
	);
	assert.equal(result.outcome, 'failed');
	assert.equal(result.from, '4.1.0');
	assert.equal(result.to, '4.1.1');
	assert.match(result.reason, /left stopped/u);
	assert.doesNotMatch(result.reason, /No space left|\/home\/ada|EISDIR/u);
});

// @covers daemon-cli: Rollback never starts the previous version under the new unit
test('a rollback that cannot switch current back leaves the service stopped', async () => {
	const { error, calls, active, result } = await upgradeFailingAfterStop({
		// `current` already names 4.1.1 when the reload fails; then the switch
		// back cannot be made, so starting would run the release that failed.
		reload: failFirstReloadAfterStop(async (layout) => {
			await mkdir(join(`${layout.currentLink}.tmp`, 'blocked'), {
				recursive: true,
			});
		}),
	});

	assert.ok(error instanceof UpgradeError, String(error));
	assert.equal(active, '4.1.1');
	const afterStop = calls.slice(calls.indexOf('stop'));
	assert.ok(
		!afterStop.some((call) => call.startsWith('start')),
		`nothing may be started: ${calls.join(', ')}`,
	);
	assert.equal(result.outcome, 'failed');
	assert.equal(result.to, '4.1.1');
	assert.match(result.reason, /switching back to 4\.1\.0 failed/u);
});

// @covers daemon-cli: Rollback never starts the previous version under the new unit
test('a rollback whose reload fails after a failed forward reload leaves the service stopped', async () => {
	const { error, calls, result } = await upgradeFailingAfterStop({
		// A reload that reports failure (a D-Bus timeout) may still have loaded
		// the new unit, so the restore reload must succeed before any start.
		reload: async ({ calls }) => {
			if (calls.includes('stop')) throw new Error('Connection timed out');
		},
	});

	assert.ok(error instanceof UpgradeError, String(error));
	const afterStop = calls.slice(calls.indexOf('stop'));
	assert.ok(
		!afterStop.some((call) => call.startsWith('start')),
		`nothing may be started: ${calls.join(', ')}`,
	);
	assert.equal(result.outcome, 'failed');
	assert.equal(result.from, '4.1.0');
	assert.equal(result.to, '4.1.1');
	assert.match(result.reason, /left stopped/u);
	assert.doesNotMatch(result.reason, /Connection timed out/u);
});

test('a source install has no channel to follow and says so', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ fake, layout, installDependencies, write }) => {
			await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			const record = {
				...(await readInstallRecord(layout)),
				channel: 'source',
			};
			const context = {
				layout,
				record,
				systemd: createSystemd({ scope: 'user', env: fake.env() }),
				write,
			};
			await assert.rejects(
				() => runUpgrade(undefined, OPTIONS, context, {}),
				(error) =>
					error instanceof UpgradeError &&
					/no channel to follow/u.test(error.message),
			);
		},
	);
});

// @covers daemon-cli: Lifecycle commands
test('start waits for readiness and stop stops the unit', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ health, fake, layout, installDependencies, write }) => {
			await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const context = {
				layout,
				record: await readInstallRecord(layout),
				systemd: createSystemd({ scope: 'user', env: fake.env() }),
				write,
			};

			assert.equal(await runStart(context), true);
			await runStop(context);
			const invocations = fake.invocations();
			assert.ok(
				invocations.includes('systemctl --user start terminay-server.service'),
			);
			assert.ok(
				invocations.includes('systemctl --user stop terminay-server.service'),
			);
		},
	);
});

// @covers daemon-cli: Lifecycle commands
test('status reports the unit, version, channel, readiness, and exposure — and nothing else', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ health, fake, layout, installDependencies, lines, write }) => {
			await runInstall(
				undefined,
				{
					...OPTIONS,
					scope: 'user',
					directOrigin: 'https://box.example.test:8443',
				},
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			lines.length = 0;

			const context = {
				layout,
				record: await readInstallRecord(layout),
				systemd: createSystemd({ scope: 'user', env: fake.env() }),
				write,
			};
			const report = await runStatus(context);

			assert.equal(report.version, '4.1.1');
			assert.equal(report.channel, 'tag');
			assert.equal(report.ready, true);
			assert.deepEqual([...report.exposure], ['hosted', 'direct']);

			const output = lines.join('\n');
			// No path, project, workspace, device, or key appears in the report.
			assert.doesNotMatch(
				output,
				/\/home\/|\/var\/lib|\.local\/share/u,
				'status must not print filesystem paths',
			);
			assert.doesNotMatch(
				output,
				/passphrase|token|deviceId|device key|host key/iu,
			);
			assert.ok(
				!output.includes(context.record.runAs),
				'status must not name the run-as account',
			);
		},
	);
});

// @covers daemon-cli: Uninstall
test('uninstall removes the service and versions but keeps the data root', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ fake, layout, installDependencies, write }) => {
			await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			const record = await readInstallRecord(layout);
			const context = {
				layout,
				record,
				systemd: createSystemd({ scope: 'user', env: fake.env() }),
				write,
			};

			const result = await runUninstall(OPTIONS, context, pipe());
			assert.equal(result.removedDataRoot, false);
			assert.equal(
				await readFile(layout.unitPath, 'utf8').catch(() => undefined),
				undefined,
			);
			assert.deepEqual(await installedVersions(layout), []);
			assert.equal(await readInstallRecord(layout), undefined);
			assert.ok(
				(await stat(record.dataRoot)).isDirectory(),
				'the data root must survive',
			);
			assert.ok(
				fake
					.invocations()
					.includes('systemctl --user disable terminay-server.service'),
			);
		},
	);
});

// @covers daemon-cli: Uninstall ends terminal sessions
test('uninstall ends terminal sessions after stopping the service and before removing the server', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ home, fake, layout, installDependencies, write }) => {
			await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			const record = await readInstallRecord(layout);
			const serverLog = join(home, 'server-invocations.log');
			const systemd = createSystemd({ scope: 'user', env: fake.env() });
			// Record what the fixture server is asked to do, and when systemd was
			// asked to stop, in one ordered list.
			const order = [];
			const context = {
				layout,
				record,
				systemd: {
					...systemd,
					stop: async () => {
						order.push('stop');
						return systemd.stop();
					},
					disable: async () => {
						order.push(
							...(await readFile(serverLog, 'utf8').catch(() => ''))
								.split('\n')
								.filter(Boolean)
								.map((line) => `server ${line}`),
						);
						order.push('disable');
						return systemd.disable();
					},
				},
				write,
			};

			const previous = process.env.TERMINAY_FIXTURE_SERVER_LOG;
			process.env.TERMINAY_FIXTURE_SERVER_LOG = serverLog;
			try {
				await runUninstall(OPTIONS, context, pipe());
			} finally {
				if (previous === undefined)
					delete process.env.TERMINAY_FIXTURE_SERVER_LOG;
				else process.env.TERMINAY_FIXTURE_SERVER_LOG = previous;
			}

			// A stopped server no longer holds the sessions, so they can be ended;
			// and it is ended while the server binary still exists to do it.
			assert.deepEqual(order, ['stop', 'server end-sessions', 'disable']);
			assert.deepEqual(await installedVersions(layout), []);
		},
	);
});

test('uninstall still completes when the installed server cannot end sessions', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ fake, layout, installDependencies, write, lines }) => {
			await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			const record = await readInstallRecord(layout);
			// A server from before the command existed, or one that is broken.
			await rm(layout.currentLink, { force: true });
			const context = {
				layout,
				record,
				systemd: createSystemd({ scope: 'user', env: fake.env() }),
				write,
			};
			const result = await runUninstall(OPTIONS, context, pipe());
			assert.equal(result.removedVersions, true);
			assert.equal(await readInstallRecord(layout), undefined);
			assert.ok(
				lines.some((line) =>
					/Could not end running terminal sessions/u.test(line),
				),
				'the operator must be told sessions may still be running',
			);
		},
	);
});

// @covers daemon-cli: Service restarts and upgrades keep terminal sessions
test('upgrade repairs a unit written before terminals outlived the server, before it stops it', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.0',
					version: '4.1.0',
					revision: 'a'.repeat(40),
					publishedAt: '2026-09-01T00:00:00Z',
				},
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'b'.repeat(40),
					latest: true,
					publishedAt: '2026-09-08T00:00:00Z',
				},
			],
		},
		async ({ health, fake, layout, installDependencies, write, lines }) => {
			await runInstall(
				'v4.1.0',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);

			// The unit as an earlier release wrote it: stopping it ends the whole
			// control group, and with it every held shell.
			const installed = await readFile(layout.unitPath, 'utf8');
			assert.match(installed, /^KillMode=process$/mu);
			await writeFile(
				layout.unitPath,
				installed.replace('KillMode=process\n', ''),
			);
			const before = fake.invocations().length;

			await runUpgrade(
				undefined,
				OPTIONS,
				{
					layout,
					record: await readInstallRecord(layout),
					systemd: createSystemd({ scope: 'user', env: fake.env() }),
					write,
				},
				{
					apiBase: installDependencies.apiBase,
					webBase: installDependencies.webBase,
					architecture: 'x64',
					releasePublicKeyPem: installDependencies.releasePublicKeyPem,
					readinessTimeoutMs: 5_000,
				},
			);

			assert.match(
				await readFile(layout.unitPath, 'utf8'),
				/^KillSignal=SIGTERM\nKillMode=process$/mu,
			);
			const calls = fake.invocations().slice(before);
			const reload = calls.indexOf('systemctl --user daemon-reload');
			const stop = calls.indexOf(
				'systemctl --user stop terminay-server.service',
			);
			assert.ok(reload >= 0, 'systemd must be told the unit changed');
			assert.ok(
				stop > reload,
				'the stop must already honour the new kill mode',
			);
			assert.ok(
				lines.some((line) =>
					/terminals keep running across restarts/u.test(line),
				),
			);
			assert.equal(await activeVersion(layout), '4.1.1');
		},
	);
});

test('upgrade leaves a unit that already names a kill mode alone', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.0',
					version: '4.1.0',
					revision: 'a'.repeat(40),
					publishedAt: '2026-09-01T00:00:00Z',
				},
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'b'.repeat(40),
					latest: true,
					publishedAt: '2026-09-08T00:00:00Z',
				},
			],
		},
		async ({ health, fake, layout, installDependencies, write }) => {
			await runInstall(
				'v4.1.0',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const unit = await readFile(layout.unitPath, 'utf8');
			const before = fake.invocations().length;

			await runUpgrade(
				undefined,
				OPTIONS,
				{
					layout,
					record: await readInstallRecord(layout),
					systemd: createSystemd({ scope: 'user', env: fake.env() }),
					write,
				},
				{
					apiBase: installDependencies.apiBase,
					webBase: installDependencies.webBase,
					architecture: 'x64',
					releasePublicKeyPem: installDependencies.releasePublicKeyPem,
					readinessTimeoutMs: 5_000,
				},
			);

			assert.equal(await readFile(layout.unitPath, 'utf8'), unit);
			assert.equal(
				fake
					.invocations()
					.slice(before)
					.includes('systemctl --user daemon-reload'),
				false,
				'an unchanged unit needs no reload',
			);
		},
	);
});

// @covers daemon-cli: Uninstall
test('--purge without a terminal needs --yes, and removes the data root with it', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ fake, layout, installDependencies, write }) => {
			await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			const record = await readInstallRecord(layout);
			const context = {
				layout,
				record,
				systemd: createSystemd({ scope: 'user', env: fake.env() }),
				write,
			};

			await assert.rejects(
				() => runUninstall({ ...OPTIONS, purge: true }, context, pipe()),
				/needs --yes/u,
			);
			assert.ok(
				(await stat(record.dataRoot)).isDirectory(),
				'a refused purge must not remove anything',
			);

			const result = await runUninstall(
				{ ...OPTIONS, purge: true, yes: true },
				context,
				pipe(),
			);
			assert.equal(result.removedDataRoot, true);
			assert.equal(
				await stat(record.dataRoot).catch(() => undefined),
				undefined,
			);
		},
	);
});

// @covers daemon-cli: Identity reset
test('reset-identity refuses to unpair every device without confirmation', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ fake, layout, installDependencies, write }) => {
			await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			const context = {
				layout,
				record: await readInstallRecord(layout),
				systemd: createSystemd({ scope: 'user', env: fake.env() }),
				write,
			};
			await assert.rejects(
				() => runResetIdentity(OPTIONS, context, pipe()),
				/needs --yes/u,
			);
		},
	);
});

test('commands run against a machine with nothing installed say so', async () => {
	const home = await mkdtemp(join(tmpdir(), 'terminay-empty-'));
	// A system root of its own, so the host's real install is never read.
	const systemRoot = join(home, 'root');
	try {
		await assert.rejects(
			() => resolveContext({ options: OPTIONS, home, systemRoot }),
			(error) =>
				error instanceof NotInstalledError &&
				/npx terminay daemon install/u.test(error.message),
		);
	} finally {
		await rm(home, { recursive: true, force: true });
	}
});

test('the binary never supplies its own release key', async () => {
	const source = await readFile(
		resolve(new URL('../src/cli.ts', import.meta.url).pathname),
		'utf8',
	);
	assert.doesNotMatch(
		source,
		/releasePublicKeyPem/u,
		'the shipped entry point must verify against the embedded key only',
	);
});

test('install persists the advertised address and names the port to forward', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ layout, installDependencies, lines }) => {
			await runInstall(
				undefined,
				{
					...OPTIONS,
					scope: 'user',
					expose: 'hosted',
					advertiseAddress: '192.168.1.20:51000',
				},
				installDependencies,
			);

			const environment = parseEnvironmentFile(
				await readFile(layout.environmentFile, 'utf8'),
			);
			assert.equal(
				environment.TERMINAY_WEBRTC_ADVERTISE_ADDRESS,
				'192.168.1.20:51000',
			);
			assert.equal(
				(await readInstallRecord(layout)).advertiseAddress,
				'192.168.1.20:51000',
			);

			// Forwarding the port is the one step the CLI cannot take, so it says so.
			const output = lines.join('\n');
			assert.match(output, /advertised {3}192\.168\.1\.20:51000/u);
			assert.match(output, /UDP ports 51000-51003 must reach this machine/u);
			assert.match(output, /-p 51000-51003:51000-51003\/udp/u);
		},
	);
});

test('an install without the flag mentions no advertised address', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ layout, installDependencies, lines }) => {
			await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			const environment = parseEnvironmentFile(
				await readFile(layout.environmentFile, 'utf8'),
			);
			assert.equal(environment.TERMINAY_WEBRTC_ADVERTISE_ADDRESS, undefined);
			assert.equal(
				(await readInstallRecord(layout)).advertiseAddress,
				undefined,
			);
			assert.doesNotMatch(lines.join('\n'), /advertised/u);
		},
	);
});

// @covers daemon-cli: Advertised ICE address flag
test('upgrade keeps the advertised address, and can change or clear it', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.0',
					version: '4.1.0',
					revision: 'a'.repeat(40),
					publishedAt: '2026-09-01T00:00:00Z',
				},
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'b'.repeat(40),
					latest: true,
					publishedAt: '2026-09-08T00:00:00Z',
				},
			],
		},
		async ({ health, fake, layout, installDependencies, write }) => {
			await runInstall(
				'v4.1.0',
				{
					...OPTIONS,
					scope: 'user',
					expose: 'hosted',
					advertiseAddress: '192.168.1.20:51000',
				},
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const dependencies = {
				apiBase: installDependencies.apiBase,
				webBase: installDependencies.webBase,
				architecture: 'x64',
				releasePublicKeyPem: installDependencies.releasePublicKeyPem,
				readinessTimeoutMs: 5_000,
			};
			const context = () =>
				readInstallRecord(layout).then((record) => ({
					layout,
					record,
					systemd: createSystemd({ scope: 'user', env: fake.env() }),
					write,
				}));

			// Absent flag: an upgrade is not the moment to change how a server is
			// reached, so the recorded value carries forward.
			await runUpgrade(undefined, OPTIONS, await context(), dependencies);
			assert.equal(
				(await readInstallRecord(layout)).advertiseAddress,
				'192.168.1.20:51000',
			);
			assert.equal(
				parseEnvironmentFile(await readFile(layout.environmentFile, 'utf8'))
					.TERMINAY_WEBRTC_ADVERTISE_ADDRESS,
				'192.168.1.20:51000',
			);

			// Changing it rewrites the environment file, because that is where the
			// running server reads it from.
			await runUpgrade(
				'v4.1.0',
				{
					...OPTIONS,
					allowDowngrade: true,
					advertiseAddress: '192.168.1.20:52000',
				},
				await context(),
				dependencies,
			);
			assert.equal(
				(await readInstallRecord(layout)).advertiseAddress,
				'192.168.1.20:52000',
			);
			assert.equal(
				parseEnvironmentFile(await readFile(layout.environmentFile, 'utf8'))
					.TERMINAY_WEBRTC_ADVERTISE_ADDRESS,
				'192.168.1.20:52000',
			);

			// Clearing removes it from both.
			await runUpgrade(
				'v4.1.1',
				{ ...OPTIONS, advertiseAddress: '' },
				await context(),
				dependencies,
			);
			assert.equal(
				(await readInstallRecord(layout)).advertiseAddress,
				undefined,
			);
			assert.equal(
				parseEnvironmentFile(await readFile(layout.environmentFile, 'utf8'))
					.TERMINAY_WEBRTC_ADVERTISE_ADDRESS,
				undefined,
			);
		},
	);
});

for (const { action, address, expected, summary, healthSnapshots } of [
	{
		action: 'sets',
		address: '192.168.1.20:52000',
		expected: '192.168.1.20:52000',
		summary: '  advertised   192.168.1.20:52000',
	},
	{
		action: 'clears',
		address: '',
		expected: undefined,
		summary: '  Advertised ICE address cleared.',
		healthSnapshots: [
			{ status: 'ok', ready: true, version: '4.1.1' },
			{ status: 'starting', ready: false, version: '4.1.1' },
		],
	},
]) {
	// @covers daemon-cli: Advertised ICE address flag
	test(`a version-changing upgrade ${action} the running service's advertised address`, async () => {
		await withMachine(
			{ releases: UNSAFE_THEN_SAFE, health: healthSnapshots },
			async ({ health, fake, layout, installDependencies, write, lines }) => {
				await runInstall(
					'v4.1.0',
					{
						...OPTIONS,
						scope: 'user',
						expose: 'hosted',
						advertiseAddress: '192.168.1.20:51000',
					},
					installDependencies,
				);
				await pointHealthAtFixture(layout, health.port);
				const context = upgradeContext(
					layout,
					fake,
					write,
					await readInstallRecord(layout),
				);
				const addressesAtStartup = [];
				const sampleAddress = async () => {
					const environment = parseEnvironmentFile(
						await readFile(layout.environmentFile, 'utf8'),
					);
					addressesAtStartup.push(
						environment.TERMINAY_WEBRTC_ADVERTISE_ADDRESS,
					);
				};
				const { start, restart } = context.systemd;
				context.systemd.start = async () => {
					await sampleAddress();
					return start();
				};
				context.systemd.restart = async () => {
					await sampleAddress();
					return restart();
				};

				const calls = fake.invocations().length;
				lines.length = 0;
				const result = await runUpgrade(
					undefined,
					{ ...OPTIONS, advertiseAddress: address },
					context,
					upgradeDependenciesFor(installDependencies, {
						readinessTimeoutMs: 0,
					}),
				);
				assert.equal(result.upToDate, false);
				assert.equal(result.to, '4.1.1');
				assert.equal(
					(await readInstallRecord(layout)).advertiseAddress,
					expected,
				);
				assert.ok(addressesAtStartup.length > 0);
				assert.equal(
					addressesAtStartup.at(-1),
					expected,
					'the last service startup must read the requested advertised address',
				);
				assert.equal(
					fake
						.invocations()
						.slice(calls)
						.filter((call) => call === RESTART).length,
					1,
				);
				assert.ok(lines.includes(summary));
				assert.equal(
					lines.includes(
						'The service was restarted but has not reported ready yet.',
					),
					healthSnapshots !== undefined,
				);
			},
		);
	});
}

test('editing the advertised address leaves the rest of the environment file alone', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.0',
					version: '4.1.0',
					revision: 'a'.repeat(40),
					publishedAt: '2026-09-01T00:00:00Z',
				},
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'b'.repeat(40),
					latest: true,
					publishedAt: '2026-09-08T00:00:00Z',
				},
			],
		},
		async ({ health, fake, layout, installDependencies, write }) => {
			await runInstall(
				'v4.1.0',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);

			// The file is documented as editable, so an upgrade must not discard
			// what an operator put in it.
			await writeFile(
				layout.environmentFile,
				`${await readFile(layout.environmentFile, 'utf8')}TERMINAY_OPERATOR_NOTE=keep-me\n`,
			);

			const calls = fake.invocations().length;
			await runUpgrade(
				undefined,
				{ ...OPTIONS, advertiseAddress: '192.168.1.20:51000' },
				{
					layout,
					record: await readInstallRecord(layout),
					systemd: createSystemd({ scope: 'user', env: fake.env() }),
					write,
				},
				{
					apiBase: installDependencies.apiBase,
					webBase: installDependencies.webBase,
					architecture: 'x64',
					releasePublicKeyPem: installDependencies.releasePublicKeyPem,
					readinessTimeoutMs: 5_000,
				},
			);

			const environment = parseEnvironmentFile(
				await readFile(layout.environmentFile, 'utf8'),
			);
			assert.equal(environment.TERMINAY_OPERATOR_NOTE, 'keep-me');
			assert.equal(
				environment.TERMINAY_WEBRTC_ADVERTISE_ADDRESS,
				'192.168.1.20:51000',
			);
			assert.equal(environment.TERMINAY_SERVER_ID, 'test-box');
			assert.ok(fake.invocations().slice(calls).includes(RESTART));
		},
	);
});

// @covers daemon-cli: Status reports the advertised address
test('status reports the advertised address and still names nothing private', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ health, fake, layout, installDependencies, lines, write }) => {
			await runInstall(
				undefined,
				{
					...OPTIONS,
					scope: 'user',
					expose: 'hosted',
					advertiseAddress: '192.168.1.20:51000',
				},
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			lines.length = 0;

			const context = {
				layout,
				record: await readInstallRecord(layout),
				systemd: createSystemd({ scope: 'user', env: fake.env() }),
				write,
			};
			const report = await runStatus(context);
			assert.equal(report.advertiseAddress, '192.168.1.20:51000');

			const output = lines.join('\n');
			assert.match(output, /advertised {3}192\.168\.1\.20:51000/u);
			assert.doesNotMatch(output, /\/home\/|\/var\/lib|\.local\/share/u);
			assert.ok(!output.includes(context.record.runAs));
		},
	);
});

// @covers daemon-cli: The service environment names the renderer directory the server reads
test('upgrade repairs an install whose environment predates the renderer directory', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.0',
					version: '4.1.0',
					revision: 'a'.repeat(40),
					publishedAt: '2026-09-01T00:00:00Z',
				},
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'b'.repeat(40),
					latest: true,
					publishedAt: '2026-09-08T00:00:00Z',
				},
			],
		},
		async ({ health, fake, layout, installDependencies, write, lines }) => {
			await runInstall(
				'v4.1.0',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);

			// An environment written before this change: the local UI bundle only.
			// Such a server pairs a device and then serves a placeholder, and the
			// symptom gives no hint that an upgrade is the remedy.
			const original = await readFile(layout.environmentFile, 'utf8');
			await writeFile(
				layout.environmentFile,
				original
					.split('\n')
					.filter((line) => !line.startsWith('TERMINAY_UI_RENDERER_DIRECTORY='))
					.join('\n'),
			);
			assert.equal(
				parseEnvironmentFile(await readFile(layout.environmentFile, 'utf8'))
					.TERMINAY_UI_RENDERER_DIRECTORY,
				undefined,
			);

			lines.length = 0;
			await runUpgrade(
				undefined,
				OPTIONS,
				{
					layout,
					record: await readInstallRecord(layout),
					systemd: createSystemd({ scope: 'user', env: fake.env() }),
					write,
				},
				{
					apiBase: installDependencies.apiBase,
					webBase: installDependencies.webBase,
					architecture: 'x64',
					releasePublicKeyPem: installDependencies.releasePublicKeyPem,
					readinessTimeoutMs: 5_000,
				},
			);

			const repaired = parseEnvironmentFile(
				await readFile(layout.environmentFile, 'utf8'),
			);
			assert.equal(
				repaired.TERMINAY_UI_RENDERER_DIRECTORY,
				repaired.TERMINAY_UI_BUNDLE,
				'the upgrade must name the workspace UI the server reads',
			);
			assert.match(lines.join('\n'), /workspace UI directory/u);
		},
	);
});

test('upgrade leaves an already-correct environment alone', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.0',
					version: '4.1.0',
					revision: 'a'.repeat(40),
					publishedAt: '2026-09-01T00:00:00Z',
				},
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'b'.repeat(40),
					latest: true,
					publishedAt: '2026-09-08T00:00:00Z',
				},
			],
		},
		async ({ health, fake, layout, installDependencies, write, lines }) => {
			await runInstall(
				'v4.1.0',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const before = await readFile(layout.environmentFile, 'utf8');

			lines.length = 0;
			await runUpgrade(
				undefined,
				OPTIONS,
				{
					layout,
					record: await readInstallRecord(layout),
					systemd: createSystemd({ scope: 'user', env: fake.env() }),
					write,
				},
				{
					apiBase: installDependencies.apiBase,
					webBase: installDependencies.webBase,
					architecture: 'x64',
					releasePublicKeyPem: installDependencies.releasePublicKeyPem,
					readinessTimeoutMs: 5_000,
				},
			);

			assert.equal(await readFile(layout.environmentFile, 'utf8'), before);
			assert.doesNotMatch(lines.join('\n'), /workspace UI directory/u);
		},
	);
});

test('re-installing over a running service restarts it onto what was just written', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
					publishedAt: '2026-09-08T00:00:00Z',
				},
			],
		},
		async ({ fake, layout, installDependencies }) => {
			await runInstall(
				undefined,
				{
					...OPTIONS,
					scope: 'user',
					advertiseAddress: '192.168.1.20:51000',
				},
				installDependencies,
			);

			// The machine now has a running service. `enable --now` would start a
			// stopped unit and do nothing to this one, leaving the operator reading
			// a new advertised address in this command's output while the process
			// serves the old one.
			fake.install('systemctl', '');
			const before = fake.invocations().length;

			await runInstall(
				undefined,
				{
					...OPTIONS,
					scope: 'user',
					advertiseAddress: '192.168.1.20:52000',
				},
				installDependencies,
			);

			const second = fake.invocations().slice(before);
			assert.ok(
				second.includes('systemctl --user restart terminay-server.service'),
				'a running service must be restarted onto the new configuration',
			);
			assert.equal(
				parseEnvironmentFile(await readFile(layout.environmentFile, 'utf8'))
					.TERMINAY_WEBRTC_ADVERTISE_ADDRESS,
				'192.168.1.20:52000',
			);
		},
	);
});

test('a first install on a machine with no service starts it the usual way', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
					publishedAt: '2026-09-08T00:00:00Z',
				},
			],
		},
		async ({ fake, installDependencies }) => {
			await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user' },
				installDependencies,
			);

			const invocations = fake.invocations();
			assert.ok(
				invocations.includes(
					'systemctl --user enable --now terminay-server.service',
				),
			);
			assert.ok(
				!invocations.includes(
					'systemctl --user restart terminay-server.service',
				),
				'nothing is running yet, so there is nothing to restart',
			);
		},
	);
});

const PUBLIC_HOST_RELEASES = [
	{
		tag: 'v4.1.0',
		version: '4.1.0',
		revision: 'a'.repeat(40),
		publishedAt: '2026-09-01T00:00:00Z',
	},
	{
		tag: 'v4.1.1',
		version: '4.1.1',
		revision: 'b'.repeat(40),
		latest: true,
		publishedAt: '2026-09-08T00:00:00Z',
	},
];

/** How the server is reached, as the service reads it and as the CLI recalls it. */
async function reachability(layout) {
	const environment = parseEnvironmentFile(
		await readFile(layout.environmentFile, 'utf8'),
	);
	const record = await readInstallRecord(layout);
	return {
		environment: {
			publicHost: environment.TERMINAY_PUBLIC_HOST,
			directOrigin: environment.TERMINAY_DIRECT_ORIGIN,
			advertiseAddress: environment.TERMINAY_WEBRTC_ADVERTISE_ADDRESS,
		},
		record: {
			publicHost: record.publicHost,
			directOrigin: record.directOrigin,
			advertiseAddress: record.advertiseAddress,
		},
	};
}

test('one public host configures the direct origin and the advertised address', async () => {
	await withMachine(
		{ releases: PUBLIC_HOST_RELEASES },
		async ({ layout, installDependencies, lines }) => {
			const result = await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', publicHost: '192.168.2.218' },
				installDependencies,
			);
			const expected = {
				publicHost: '192.168.2.218',
				directOrigin: 'https://192.168.2.218:8443',
				advertiseAddress: '192.168.2.218:51000',
			};
			assert.deepEqual(await reachability(layout), {
				environment: expected,
				record: expected,
			});
			assert.equal(result.publicHost, '192.168.2.218');

			// Both derived values are named, and so are the ports to open.
			const output = lines.join('\n');
			assert.match(output, /public host {2}192\.168\.2\.218/u);
			assert.match(output, /direct URL {3}https:\/\/192\.168\.2\.218:8443/u);
			assert.match(output, /advertised {3}192\.168\.2\.218:51000/u);
			assert.match(output, /UDP ports 51000-51003 must reach this machine/u);
			assert.doesNotMatch(output, /routable literal address/u);
		},
	);
});

test('a public host that is a name derives the direct origin only and says what is missing', async () => {
	await withMachine(
		{ releases: PUBLIC_HOST_RELEASES },
		async ({ layout, installDependencies, lines }) => {
			await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', publicHost: 'box.example.com' },
				installDependencies,
			);
			const expected = {
				publicHost: 'box.example.com',
				directOrigin: 'https://box.example.com:8443',
				advertiseAddress: undefined,
			};
			assert.deepEqual(await reachability(layout), {
				environment: expected,
				record: expected,
			});
			const output = lines.join('\n');
			assert.match(output, /direct URL {3}https:\/\/box\.example\.com:8443/u);
			assert.match(
				output,
				/Browsers and phones need a routable literal address/u,
			);
			assert.doesNotMatch(output, /advertised {3}|UDP ports/u);
		},
	);
});

test('a loopback public host derives the direct origin only', async () => {
	await withMachine(
		{ releases: PUBLIC_HOST_RELEASES },
		async ({ layout, installDependencies, lines }) => {
			await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', publicHost: '127.0.0.1' },
				installDependencies,
			);
			const { environment } = await reachability(layout);
			assert.equal(environment.directOrigin, 'https://127.0.0.1:8443');
			assert.equal(environment.advertiseAddress, undefined);
			assert.match(
				lines.join('\n'),
				/Browsers and phones need a routable literal address/u,
			);
		},
	);
});

test('an explicit direct origin or advertised address wins over the one a public host derives', async () => {
	await withMachine(
		{ releases: PUBLIC_HOST_RELEASES },
		async ({ layout, installDependencies }) => {
			await runInstall(
				undefined,
				{
					...OPTIONS,
					scope: 'user',
					publicHost: '192.168.2.218',
					directOrigin: 'https://box.example.com:8443',
				},
				installDependencies,
			);
			const origin = {
				publicHost: '192.168.2.218',
				directOrigin: 'https://box.example.com:8443',
				advertiseAddress: '192.168.2.218:51000',
			};
			assert.deepEqual(await reachability(layout), {
				environment: origin,
				record: origin,
			});

			await runInstall(
				undefined,
				{
					...OPTIONS,
					scope: 'user',
					publicHost: '192.168.2.218',
					advertiseAddress: '203.0.113.7:52000',
				},
				installDependencies,
			);
			const advertised = {
				publicHost: '192.168.2.218',
				directOrigin: 'https://192.168.2.218:8443',
				advertiseAddress: '203.0.113.7:52000',
			};
			assert.deepEqual(await reachability(layout), {
				environment: advertised,
				record: advertised,
			});
		},
	);
});

test('upgrade keeps the recorded public host, and can be given a new one', async () => {
	await withMachine(
		{ releases: PUBLIC_HOST_RELEASES },
		async ({ health, fake, layout, installDependencies, write, lines }) => {
			await runInstall(
				'v4.1.0',
				{ ...OPTIONS, scope: 'user', publicHost: '192.168.2.218' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const dependencies = {
				apiBase: installDependencies.apiBase,
				webBase: installDependencies.webBase,
				architecture: 'x64',
				releasePublicKeyPem: installDependencies.releasePublicKeyPem,
				readinessTimeoutMs: 5_000,
			};
			const context = () =>
				readInstallRecord(layout).then((record) => ({
					layout,
					record,
					systemd: createSystemd({ scope: 'user', env: fake.env() }),
					write,
				}));
			const restarts = () =>
				fake.invocations().filter((line) => line.includes(' restart ')).length;

			// Absent flag: the host and everything it derived carry forward.
			const before = restarts();
			await runUpgrade(undefined, OPTIONS, await context(), dependencies);
			const kept = {
				publicHost: '192.168.2.218',
				directOrigin: 'https://192.168.2.218:8443',
				advertiseAddress: '192.168.2.218:51000',
			};
			assert.equal((await readInstallRecord(layout)).version, '4.1.1');
			assert.deepEqual(await reachability(layout), {
				environment: kept,
				record: kept,
			});
			assert.equal(restarts(), before, 'nothing changed, so no extra restart');

			// A new host re-derives both, and the service is restarted onto them.
			lines.length = 0;
			await runUpgrade(
				'v4.1.0',
				{ ...OPTIONS, allowDowngrade: true, publicHost: '10.0.0.5' },
				await context(),
				dependencies,
			);
			const moved = {
				publicHost: '10.0.0.5',
				directOrigin: 'https://10.0.0.5:8443',
				advertiseAddress: '10.0.0.5:51000',
			};
			assert.deepEqual(await reachability(layout), {
				environment: moved,
				record: moved,
			});
			assert.equal(restarts(), before + 1);
			const output = lines.join('\n');
			assert.match(output, /public host {2}10\.0\.0\.5/u);
			assert.match(output, /direct URL {3}https:\/\/10\.0\.0\.5:8443/u);
			assert.match(output, /advertised {3}10\.0\.0\.5:51000/u);
			assert.match(output, /UDP ports 51000-51003 must reach this machine/u);

			// An advertised address given beside it wins for that one setting.
			lines.length = 0;
			await runUpgrade(
				'v4.1.1',
				{
					...OPTIONS,
					publicHost: '10.0.0.6',
					advertiseAddress: '203.0.113.7:52000',
				},
				await context(),
				dependencies,
			);
			const explicit = {
				publicHost: '10.0.0.6',
				directOrigin: 'https://10.0.0.6:8443',
				advertiseAddress: '203.0.113.7:52000',
			};
			assert.deepEqual(await reachability(layout), {
				environment: explicit,
				record: explicit,
			});
			assert.equal(restarts(), before + 2);
			assert.ok(lines.includes('  advertised   203.0.113.7:52000'));

			// A name derives the direct origin only and says what is missing.
			lines.length = 0;
			await runUpgrade(
				'v4.1.0',
				{ ...OPTIONS, allowDowngrade: true, publicHost: 'box.example.com' },
				await context(),
				dependencies,
			);
			const named = await reachability(layout);
			assert.equal(named.record.publicHost, 'box.example.com');
			assert.equal(
				named.environment.directOrigin,
				'https://box.example.com:8443',
			);
			assert.match(
				lines.join('\n'),
				/Browsers and phones need a routable literal address/u,
			);

			lines.length = 0;
			await runUpgrade(
				'v4.1.1',
				{ ...OPTIONS, publicHost: '10.0.0.7', advertiseAddress: '' },
				await context(),
				dependencies,
			);
			const cleared = {
				publicHost: '10.0.0.7',
				directOrigin: 'https://10.0.0.7:8443',
				advertiseAddress: undefined,
			};
			assert.deepEqual(await reachability(layout), {
				environment: cleared,
				record: cleared,
			});
			assert.equal(restarts(), before + 4);
			assert.ok(lines.includes('  Advertised ICE address cleared.'));
		},
	);
});

const TWO_TAGS = [
	{
		tag: 'v4.1.0',
		version: '4.1.0',
		revision: 'a'.repeat(40),
		publishedAt: '2026-09-01T00:00:00Z',
	},
	{
		tag: 'v4.1.1',
		version: '4.1.1',
		revision: 'b'.repeat(40),
		latest: true,
		publishedAt: '2026-09-08T00:00:00Z',
	},
];

/**
 * A system-scope install on the faked machine. `/` is relocated under the
 * temporary home, the caller is root as far as the CLI can tell, and the
 * account tools on the process PATH are the stubs.
 */
async function withSystemInstall(run) {
	await withMachine({ releases: TWO_TAGS }, async (machine) => {
		const { home, fake, health, installDependencies } = machine;
		const systemRoot = join(home, 'root');
		fake.install('chown', '');
		const appArmor = fakeAppArmorHost();
		const hostSetups = [];
		const originalPath = process.env.PATH;
		process.env.PATH = `${fake.directory}:${originalPath}`;
		try {
			await runInstall(
				'v4.1.0',
				{ ...OPTIONS, scope: 'system', runAs: 'ada', expose: 'hosted' },
				{ ...installDependencies, systemRoot, uid: 0, appArmor },
			);
			const layout = installLayout('system', home, systemRoot);
			await pointHealthAtFixture(layout, health.port);
			await run({
				...machine,
				layout,
				systemRoot,
				appArmor,
				hostSetups,
				context: async () => ({
					layout,
					record: await readInstallRecord(layout),
					systemd: createSystemd({ scope: 'system', env: fake.env() }),
					write: machine.write,
				}),
				upgradeDependencies: {
					apiBase: installDependencies.apiBase,
					webBase: installDependencies.webBase,
					architecture: 'x64',
					releasePublicKeyPem: installDependencies.releasePublicKeyPem,
					readinessTimeoutMs: 5_000,
					uid: 0,
					env: {},
					appArmor,
					runReleaseHostSetup: async (directory) => {
						hostSetups.push(directory);
					},
				},
			});
		} finally {
			process.env.PATH = originalPath;
		}
	});
}

// @covers daemon-cli: System-scope upgrade helper
test('a system-scope install writes the upgrade helper and arms it', async () => {
	await withSystemInstall(async ({ layout, fake }) => {
		const helper = layout.upgradeHelper;
		assert.equal(await upgradeHelperInstalled(layout), true);
		assert.match(
			await readFile(helper.serviceUnitPath, 'utf8'),
			new RegExp(
				`^ExecStart=${layout.currentLink}/bin/terminay daemon upgrade --system$`,
				'mu',
			),
		);
		assert.match(
			await readFile(helper.pathUnitPath, 'utf8'),
			new RegExp(`^PathChanged=${helper.requestFile}$`, 'mu'),
		);
		// Root-owned units the run-as account cannot write; a request directory
		// that account alone can.
		assert.equal((await stat(helper.pathUnitPath)).mode & 0o777, 0o644);
		assert.equal((await stat(helper.serviceUnitPath)).mode & 0o777, 0o644);
		assert.equal((await stat(helper.requestDirectory)).mode & 0o777, 0o700);
		const calls = fake.invocations();
		assert.ok(calls.some((line) => line.startsWith(`chown ada:ada ${helper.requestDirectory} `)));
		assert.ok(calls.includes('systemctl enable --now terminay-upgrade.path'));
		assert.ok(
			!calls.some((line) => /chown .*systemd\/system/u.test(line)),
			'the units must stay root-owned',
		);
	});
});

test('a user-scope install has no upgrade helper', async () => {
	await withMachine(
		{ releases: TWO_TAGS },
		async ({ fake, layout, installDependencies }) => {
			await runInstall(
				'v4.1.0',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			assert.equal(layout.upgradeHelper, undefined);
			assert.equal(await upgradeHelperInstalled(layout), false);
			assert.ok(
				!fake.invocations().some((line) => /terminay-upgrade/u.test(line)),
			);
		},
	);
});

// @covers daemon-cli: System-scope upgrade helper
test('a system-scope upgrade run as root adds a helper that is missing', async () => {
	await withSystemInstall(
		async ({ layout, fake, context, upgradeDependencies, lines }) => {
			// An install from before the helper existed.
			const helper = layout.upgradeHelper;
			await rm(helper.pathUnitPath);
			await rm(helper.serviceUnitPath);
			await rm(helper.requestDirectory, { recursive: true });
			assert.equal(await upgradeHelperInstalled(layout), false);
			const before = fake.invocations().length;

			const result = await runUpgrade(
				undefined,
				OPTIONS,
				await context(),
				upgradeDependencies,
			);
			assert.equal(result.to, '4.1.1');
			assert.equal(await upgradeHelperInstalled(layout), true);
			assert.equal((await stat(helper.requestDirectory)).mode & 0o777, 0o700);
			assert.ok(
				fake
					.invocations()
					.slice(before)
					.includes('systemctl enable --now terminay-upgrade.path'),
			);
			assert.match(lines.join('\n'), /Installed the upgrade helper/u);
		},
	);
});

test('the helper is added even when there is nothing newer to move to', async () => {
	await withSystemInstall(async ({ layout, context, upgradeDependencies }) => {
		await runUpgrade(undefined, OPTIONS, await context(), upgradeDependencies);
		const helper = layout.upgradeHelper;
		await rm(helper.pathUnitPath);
		await rm(helper.serviceUnitPath);

		// Already on the newest release: the one manual upgrade an older
		// install needs must still leave the helper behind.
		const result = await runUpgrade(
			undefined,
			OPTIONS,
			await context(),
			upgradeDependencies,
		);
		assert.equal(result.upToDate, true);
		assert.equal(await upgradeHelperInstalled(layout), true);
	});
});

test('an upgrade that is not root, or is the helper itself, leaves the helper units alone', async () => {
	await withSystemInstall(
		async ({ layout, fake, context, upgradeDependencies }) => {
			const helper = layout.upgradeHelper;
			await rm(helper.pathUnitPath);
			const untouched = async (dependencies) => {
				const before = fake.invocations().length;
				await runUpgrade(
					undefined,
					OPTIONS,
					await context(),
					dependencies,
				).catch(() => undefined);
				assert.equal(await upgradeHelperInstalled(layout), false);
				assert.ok(
					!fake
						.invocations()
						.slice(before)
						.some((line) => /terminay-upgrade/u.test(line)),
				);
			};
			await untouched({ ...upgradeDependencies, uid: 1000 });
		},
	);

	await withSystemInstall(
		async ({ layout, fake, context, upgradeDependencies }) => {
			// Inside the oneshot the helper's own units are running. The upgrade
			// may still reconcile the desktop helper and restart the server.
			const before = fake.invocations().length;
			const result = await runUpgrade(undefined, OPTIONS, await context(), {
				...upgradeDependencies,
				env: { TERMINAY_UPGRADE_HELPER: '1' },
			});
			assert.equal(result.to, '4.1.1');
			const calls = fake.invocations().slice(before);
			assert.deepEqual(
				calls.filter(
					(line) =>
						line.startsWith('systemctl') &&
						// Only a question, which changes nothing.
						!line.startsWith('systemctl show ') &&
						!line.endsWith('terminay-desktop-setup.path'),
				),
				[
					'systemctl stop terminay-server.service',
					'systemctl start terminay-server.service',
				],
			);
			assert.equal(await upgradeHelperInstalled(layout), true);
		},
	);
});

// @covers daemon-cli: System-scope upgrade helper
test('uninstall removes the helper units and the request directory', async () => {
	await withSystemInstall(async ({ layout, fake, context }) => {
		const helper = layout.upgradeHelper;
		await runUninstall({ ...OPTIONS, yes: true }, await context(), pipe());
		await assert.rejects(() => stat(helper.pathUnitPath));
		await assert.rejects(() => stat(helper.serviceUnitPath));
		await assert.rejects(() => stat(helper.requestDirectory));
		const calls = fake.invocations();
		const disabled = calls.indexOf(
			'systemctl disable --now terminay-upgrade.path',
		);
		assert.ok(disabled >= 0, 'the path unit must be disabled and stopped');
		assert.ok(
			disabled < calls.lastIndexOf('systemctl daemon-reload'),
			'systemd is reloaded after the units are gone',
		);
	});
});

test('a system-scope install leaves the desktop setup helper armed, an upgrade restores it, and uninstall removes it', async () => {
	await withSystemInstall(async ({ layout, fake, context, upgradeDependencies }) => {
		const helper = layout.upgradeHelper;
		assert.equal(await desktopSetupHelperInstalled(layout), true);
		assert.ok(
			fake
				.invocations()
				.includes('systemctl enable --now terminay-desktop-setup.path'),
		);
		assert.match(
			await readFile(helper.desktopServiceUnitPath, 'utf8'),
			/^ExecStart=.*\/current\/bin\/terminay daemon desktop install$/mu,
		);
		// Installing set nothing up: the trigger is there and untouched.
		assert.equal(await readFile(helper.desktopRequestFile, 'utf8'), '');

		// An install made before the helper existed: root's next upgrade adds it.
		await rm(helper.desktopPathUnitPath);
		await rm(helper.desktopServiceUnitPath);
		assert.equal(await desktopSetupHelperInstalled(layout), false);
		await runUpgrade(undefined, OPTIONS, await context(), upgradeDependencies);
		assert.equal(await desktopSetupHelperInstalled(layout), true);

		await runUninstall({ ...OPTIONS, yes: true }, await context(), pipe());
		await assert.rejects(() => stat(helper.desktopPathUnitPath));
		await assert.rejects(() => stat(helper.desktopServiceUnitPath));
		await assert.rejects(() => stat(helper.desktopRequestFile));
		const calls = fake.invocations();
		assert.ok(calls.includes('systemctl disable --now terminay-desktop-setup.path'));
		// The desktop is ended with the terminal sessions, before the helper goes.
		assert.ok(
			calls.findIndex((line) => line.includes('end-sessions')) <
				calls.indexOf('systemctl disable --now terminay-desktop-setup.path'),
		);
	});
});

const PROFILE_LOAD =
	'/usr/sbin/apparmor_parser -r -W /etc/apparmor.d/terminay-bot';

test('a system-scope install writes and loads the bot AppArmor profile before starting', async () => {
	await withSystemInstall(async ({ appArmor, fake }) => {
		assert.deepEqual(loads(appArmor), [PROFILE_LOAD]);
		const file = appArmor.files.get('/etc/apparmor.d/terminay-bot');
		assert.deepEqual([file.uid, file.gid, file.mode], [0, 0, 0o644]);
		assert.ok(
			fake
				.invocations()
				.some((line) => /systemctl enable --now terminay-server/u.test(line)),
		);
	});
});

test('a user-scope install writes no AppArmor profile', async () => {
	await withMachine({ releases: TWO_TAGS }, async ({ installDependencies }) => {
		const appArmor = fakeAppArmorHost();
		await runInstall(
			'v4.1.0',
			{ ...OPTIONS, scope: 'user', expose: 'hosted' },
			{ ...installDependencies, appArmor },
		);
		assert.deepEqual(appArmor.calls, []);
	});
});

test('a root upgrade loads the profile even with nothing to do, and runs the new release host setup', async () => {
	await withSystemInstall(
		async ({ layout, appArmor, hostSetups, context, upgradeDependencies }) => {
			const result = await runUpgrade(
				undefined,
				OPTIONS,
				await context(),
				upgradeDependencies,
			);
			assert.equal(result.to, '4.1.1');
			assert.deepEqual(hostSetups, [
				versionDirectory(layout, await activeVersion(layout)),
			]);
			assert.equal(loads(appArmor).length, 2, 'install, then upgrade');

			const again = await runUpgrade(
				undefined,
				OPTIONS,
				await context(),
				upgradeDependencies,
			);
			assert.equal(again.upToDate, true);
			assert.equal(loads(appArmor).length, 3, 'nothing to do still loads');
			assert.equal(hostSetups.length, 1, 'no switch, no release host setup');
		},
	);
});

// @covers daemon-cli: System install grants the server memory and disk priority
// @covers daemon-cli: Uninstall removes the resource grants
test('a system install, upgrade and uninstall write, keep and remove the resource grants', async () => {
	await withSystemInstall(
		async ({ layout, fake, lines, context, upgradeDependencies }) => {
			const grants = [
				`${layout.unitPath}.d/00-terminay.conf`,
				join(dirname(layout.unitPath), 'system.slice.d/00-terminay.conf'),
			];
			const written = async () =>
				Promise.all(
					grants.map((path) => readFile(path, 'utf8').catch(() => undefined)),
				);
			const installed = await written();
			for (const text of installed) assert.match(text, /^MemoryMin=\d+$/mu);
			const calls = fake.invocations();
			assert.ok(
				calls.indexOf('systemctl daemon-reload') <
					calls.findIndex((call) => /enable --now terminay-server/u.test(call)),
				'systemd has read them before the service starts',
			);

			// An install from before the grants gains them, whatever is newer.
			for (const path of grants) await rm(path);
			await runUpgrade(undefined, OPTIONS, await context(), {
				...upgradeDependencies,
				uid: 1000,
			}).catch(() => undefined);
			assert.deepEqual(
				await written(),
				[undefined, undefined],
				'not without root',
			);
			await runUpgrade(undefined, OPTIONS, await context(), upgradeDependencies);
			assert.deepEqual(await written(), installed);
			assert.ok(lines.some((line) => /Reserved memory/u.test(line)));

			await runUninstall(
				{ ...OPTIONS, purge: false, yes: true },
				await context(),
				undefined,
				fakeAppArmorHost(),
			);
			assert.deepEqual(await written(), [undefined, undefined]);
		},
	);
});

// @covers daemon-cli: Resource grants yield to the operator and never block a command
test('a rollback keeps the resource grants', async () => {
	await withSystemInstall(async ({ layout, context, upgradeDependencies }) => {
		await pointHealthAtFixture(layout, 1);
		await assert.rejects(
			runUpgrade(undefined, OPTIONS, await context(), {
				...upgradeDependencies,
				readinessTimeoutMs: 200,
			}),
			/did not become ready/u,
		);
		assert.equal(await activeVersion(layout), '4.1.0');
		assert.match(
			await readFile(`${layout.unitPath}.d/00-terminay.conf`, 'utf8'),
			/^MemoryMin=/mu,
		);
	});
});

test('a failed release host setup is a warning, and the upgrade completes', async () => {
	await withSystemInstall(async ({ context, upgradeDependencies, lines }) => {
		const result = await runUpgrade(undefined, OPTIONS, await context(), {
			...upgradeDependencies,
			runReleaseHostSetup: async () => {
				throw new Error('timed out');
			},
		});
		assert.equal(result.rolledBack, false);
		assert.equal(result.to, '4.1.1');
		assert.ok(
			lines.some((line) =>
				/host setup did not complete \(timed out\)/u.test(line),
			),
		);
	});
});

test('an upgrade that is not root touches no AppArmor profile', async () => {
	await withSystemInstall(
		async ({ appArmor, hostSetups, context, upgradeDependencies }) => {
			const before = appArmor.calls.length;
			await runUpgrade(undefined, OPTIONS, await context(), {
				...upgradeDependencies,
				uid: 1000,
			}).catch(() => undefined);
			assert.equal(appArmor.calls.length, before);
			assert.deepEqual(hostSetups, []);
		},
	);
});

test('uninstall removes the profile file and never unloads it', async () => {
	await withSystemInstall(async ({ appArmor, context }) => {
		const loaded = loads(appArmor).length;
		await runUninstall(
			{ ...OPTIONS, yes: true },
			await context(),
			pipe(),
			appArmor,
		);
		assert.equal(appArmor.files.has('/etc/apparmor.d/terminay-bot'), false);
		assert.equal(loads(appArmor).length, loaded);
		assert.ok(!appArmor.calls.some((line) => / -R /u.test(line)));
	});
});

// @covers daemon-cli: Every upgrade run is recorded under its run id
test('a successful upgrade records where it moved from and to', async () => {
	await withSystemInstall(async ({ layout, context, upgradeDependencies }) => {
		assert.equal(await readUpgradeOutcome(layout.resultPath), undefined);
		const before = Date.now();
		await runUpgrade(undefined, OPTIONS, await context(), upgradeDependencies);

		const outcome = JSON.parse(await readFile(layout.resultPath, 'utf8'));
		assert.deepEqual(Object.keys(outcome), [
			'schemaVersion',
			'run',
			'runStartedAt',
			'from',
			'to',
			'fromRelease',
			'toRelease',
			'outcome',
			'at',
		]);
		assert.equal(outcome.schemaVersion, 1);
		assert.match(outcome.run, /^[0-9a-f-]{36}$/u);
		assert.equal(outcome.from, '4.1.0');
		assert.equal(outcome.to, '4.1.1');
		assert.equal(outcome.fromRelease.version, '4.1.0');
		assert.equal(outcome.toRelease.version, '4.1.1');
		assert.match(outcome.toRelease.revision, /^[0-9a-f]{40}$/u);
		assert.equal(outcome.outcome, 'succeeded');
		// The run held the install's lock, and let it go.
		await assert.rejects(() => stat(join(layout.prefix, 'upgrade.lock')));
		assert.ok(Date.parse(outcome.at) >= before - 1000);
		// Beside versions/, readable by the account the server runs as, and
		// written whole.
		assert.equal(layout.resultPath, join(layout.prefix, 'upgrade-result.json'));
		assert.equal((await stat(layout.resultPath)).mode & 0o777, 0o644);
		await assert.rejects(() => stat(`${layout.resultPath}.tmp`));
		assert.deepEqual(
			(await readdir(layout.prefix)).filter((name) => name.endsWith('.tmp')),
			[],
		);
	});
});

// @covers daemon-cli: Upgrade runs are serialised on the install
test('a run refused by a held lock changes nothing and records nothing', async () => {
	await withSystemInstall(async ({ layout, context, upgradeDependencies }) => {
		await writeFile(
			join(layout.prefix, 'upgrade.lock'),
			JSON.stringify({ pid: 424242 }),
		);
		await assert.rejects(
			async () =>
				runUpgrade(undefined, OPTIONS, await context(), {
					...upgradeDependencies,
					isRunning: () => true,
				}),
			/another upgrade is running/u,
		);
		assert.equal(await readUpgradeOutcome(layout.resultPath), undefined);
		assert.equal(await activeVersion(layout), '4.1.0');
	});
});

// @covers daemon-cli: Every upgrade run is recorded under its run id
test('a channel that cannot be reached is recorded as a failure that changed nothing', async () => {
	await withSystemInstall(async ({ layout, context, upgradeDependencies }) => {
		await assert.rejects(async () =>
			runUpgrade(undefined, OPTIONS, await context(), {
				...upgradeDependencies,
				// Nothing listens here.
				apiBase: 'http://127.0.0.1:1',
				webBase: 'http://127.0.0.1:1',
			}),
		);
		const outcome = await readUpgradeOutcome(layout.resultPath);
		assert.equal(outcome.outcome, 'failed');
		assert.match(outcome.run, /^[0-9a-f-]{36}$/u);
		assert.match(outcome.reason, /nothing was changed/u);
		assert.equal(await activeVersion(layout), '4.1.0');
		await assert.rejects(() => stat(join(layout.prefix, 'upgrade.lock')));
	});
});

// @covers daemon-cli: Every upgrade run is recorded under its run id
test('a rollback records the attempted version, the restored one, and the reason', async () => {
	await withSystemInstall(async ({ layout, context, upgradeDependencies }) => {
		// No health server answers on this port, so readiness never arrives.
		await pointHealthAtFixture(layout, 1);
		await assert.rejects(
			async () =>
				runUpgrade(undefined, OPTIONS, await context(), {
					...upgradeDependencies,
					readinessTimeoutMs: 200,
				}),
			UpgradeError,
		);
		const outcome = await readUpgradeOutcome(layout.resultPath);
		assert.equal(outcome.from, '4.1.0');
		assert.equal(outcome.to, '4.1.1');
		assert.equal(outcome.outcome, 'rolled-back');
		assert.match(outcome.reason, /did not become ready/u);
		assert.match(outcome.reason, /4\.1\.0 was restored/u);
		assert.equal(await activeVersion(layout), '4.1.0');

		// No secret, account, path, or device belongs in it.
		const raw = await readFile(layout.resultPath, 'utf8');
		assert.doesNotMatch(raw, /\bada\b|dataRoot|\/var\/lib|serverId|test-box/u);
	});
});

test('each attempt replaces the record of the one before', async () => {
	await withSystemInstall(
		async ({ layout, health, context, upgradeDependencies }) => {
			await pointHealthAtFixture(layout, 1);
			await runUpgrade(undefined, OPTIONS, await context(), {
				...upgradeDependencies,
				readinessTimeoutMs: 200,
			}).catch(() => undefined);
			assert.equal(
				(await readUpgradeOutcome(layout.resultPath)).outcome,
				'rolled-back',
			);

			await pointHealthAtFixture(layout, health.port);
			await runUpgrade(
				undefined,
				OPTIONS,
				await context(),
				upgradeDependencies,
			);
			const outcome = await readUpgradeOutcome(layout.resultPath);
			assert.equal(outcome.outcome, 'succeeded');
			assert.equal(outcome.reason, undefined);
		},
	);
});

// @covers daemon-cli: Every upgrade run is recorded under its run id
test('an upgrade with nothing to do records that it changed nothing, and one that cannot be staged says nothing moved', async () => {
	await withSystemInstall(
		async ({ layout, context, upgradeDependencies, releases }) => {
			await runUpgrade(
				undefined,
				OPTIONS,
				await context(),
				upgradeDependencies,
			);
			await rm(layout.resultPath);
			const again = await runUpgrade(
				undefined,
				OPTIONS,
				await context(),
				upgradeDependencies,
			);
			assert.equal(again.upToDate, true);
			// A run that finds nothing to do still ends, under its own run id:
			// a server waiting on it learns so at once (ADR-0125).
			const unchanged = await readUpgradeOutcome(layout.resultPath);
			assert.equal(unchanged.outcome, 'unchanged');
			assert.match(unchanged.run, /^[0-9a-f-]{36}$/u);
			assert.equal(unchanged.to, unchanged.from);
			void releases;
		},
	);

	await withSystemInstall(async ({ layout, context, upgradeDependencies }) => {
		// A release signed by a key this CLI does not trust never reaches disk.
		const { generateKeyPairSync } = await import('node:crypto');
		const other = generateKeyPairSync('ed25519')
			.publicKey.export({ type: 'spki', format: 'pem' })
			.toString();
		await assert.rejects(async () =>
			runUpgrade(undefined, OPTIONS, await context(), {
				...upgradeDependencies,
				releasePublicKeyPem: other,
			}),
		);
		const outcome = await readUpgradeOutcome(layout.resultPath);
		assert.equal(outcome.outcome, 'failed');
		assert.equal(outcome.from, '4.1.0');
		assert.equal(outcome.to, '4.1.1');
		assert.match(outcome.reason, /nothing was changed/u);
		assert.equal(await activeVersion(layout), '4.1.0');
	});
});

// @covers daemon-cli: Advertised ICE address flag
test('an already-current upgrade clears the advertised address without switching releases', async () => {
	await withMachine(
		{ releases: PUBLIC_HOST_RELEASES },
		async ({ health, fake, layout, installDependencies, write, lines }) => {
			await runInstall(
				'v4.1.1',
				{ ...OPTIONS, scope: 'user', publicHost: '192.168.1.20' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const before = await readInstallRecord(layout);
			const active = await activeVersion(layout);
			const calls = fake.invocations().length;
			lines.length = 0;
			const { ref, options } = parseCommandLine([
				'daemon',
				'upgrade',
				'--advertise-address',
				'',
			]);
			const result = await runUpgrade(
				ref,
				options,
				upgradeContext(layout, fake, write, before),
				upgradeDependenciesFor(installDependencies),
			);

			assert.equal(result.upToDate, true);
			const cleared = {
				publicHost: '192.168.1.20',
				directOrigin: 'https://192.168.1.20:8443',
				advertiseAddress: undefined,
			};
			assert.deepEqual(await reachability(layout), {
				environment: cleared,
				record: cleared,
			});
			assert.equal(await activeVersion(layout), active);
			const after = await readInstallRecord(layout);
			assert.equal(Object.hasOwn(after, 'advertiseAddress'), false);
			assert.equal(after.installedAt, before.installedAt);
			assert.equal(
				fake
					.invocations()
					.slice(calls)
					.filter((call) => call === RESTART).length,
				1,
			);
			assert.match(lines.join('\n'), /advertised ICE address.*cleared/iu);
			assert.doesNotMatch(lines.join('\n'), /Nothing to do/u);
		},
	);
});

// @covers daemon-cli: Advertised ICE address flag
test('an already-current upgrade applies the public host after staging the same rolling build', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'main-latest',
					version: '0.0.0',
					assetVersion: 'main',
					channel: 'main',
					revision: 'd'.repeat(40),
					latest: true,
					publishedAt: '2026-10-02T00:00:00Z',
				},
			],
		},
		async ({ health, fake, layout, installDependencies, write, lines }) => {
			await runInstall(
				'main',
				{ ...OPTIONS, scope: 'user', publicHost: '192.168.1.20' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const active = await activeVersion(layout);
			const before = {
				...(await readInstallRecord(layout)),
				publishedAt: '2026-09-08T13:32:38Z',
			};
			await writeFile(layout.recordPath, JSON.stringify(before));
			const calls = fake.invocations().length;
			lines.length = 0;
			const { ref, options } = parseCommandLine([
				'daemon',
				'upgrade',
				'--public-host',
				'10.0.0.9',
			]);
			const result = await runUpgrade(
				ref,
				options,
				upgradeContext(layout, fake, write, before),
				upgradeDependenciesFor(installDependencies),
			);

			assert.equal(result.upToDate, true);
			const moved = {
				publicHost: '10.0.0.9',
				directOrigin: 'https://10.0.0.9:8443',
				advertiseAddress: '10.0.0.9:51000',
			};
			assert.deepEqual(await reachability(layout), {
				environment: moved,
				record: moved,
			});
			assert.equal(await activeVersion(layout), active);
			const after = await readInstallRecord(layout);
			assert.equal(after.publishedAt, '2026-10-02T00:00:00Z');
			assert.equal(after.installedAt, before.installedAt);
			assert.equal(
				fake
					.invocations()
					.slice(calls)
					.filter((call) => call === RESTART).length,
				1,
			);
			assert.match(lines.join('\n'), /public host {2}10\.0\.0\.9/u);
			assert.match(lines.join('\n'), /advertised {3}10\.0\.0\.9:51000/u);
			assert.doesNotMatch(lines.join('\n'), /Nothing to do/u);
		},
	);
});

// @covers daemon-cli: Advertised ICE address flag
test('address flags override derived candidates and share the restart with unit repair', async () => {
	await withMachine(
		{ releases: PUBLIC_HOST_RELEASES },
		async ({
			home,
			health,
			fake,
			layout,
			installDependencies,
			write,
			lines,
		}) => {
			await runInstall(
				'v4.1.1',
				{ ...OPTIONS, scope: 'user', publicHost: '192.168.1.20' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const environmentPath = join(home, 'managed-server.env');
			await rename(layout.environmentFile, environmentPath);
			await chmod(environmentPath, 0o600);
			await symlink(environmentPath, layout.environmentFile);
			const upgrade = async (...flags) => {
				const { ref, options } = parseCommandLine([
					'daemon',
					'upgrade',
					...flags,
				]);
				const record = await readInstallRecord(layout);
				const calls = fake.invocations().length;
				lines.length = 0;
				const result = await runUpgrade(
					ref,
					options,
					upgradeContext(layout, fake, write, record),
					upgradeDependenciesFor(installDependencies),
				);
				assert.equal(result.upToDate, true);
				return fake.invocations().slice(calls);
			};
			const assertAddress = async (publicHost, advertiseAddress) => {
				const reach = {
					publicHost,
					directOrigin: `https://${publicHost}:8443`,
					advertiseAddress,
				};
				assert.deepEqual(await reachability(layout), {
					environment: reach,
					record: reach,
				});
			};

			const noFlags = await upgrade();
			await assertAddress('192.168.1.20', '192.168.1.20:51000');
			assert.ok(!noFlags.includes(RESTART));
			assert.deepEqual(lines, ['Already on 4.1.1. Nothing to do.']);

			const isolated = await withoutIsolation(layout);
			const needsRepair = await readFile(layout.unitPath, 'utf8');
			const beforeReloadFailure = fake.invocations().length;
			fake.install(
				'systemctl',
				'case " $* " in *" daemon-reload "*) exit 1;; esac',
			);
			await assert.rejects(
				upgrade('--advertise-address', '[2001:db8::9]:52000'),
				/systemctl.*daemon-reload/u,
			);
			assert.equal(await readFile(layout.unitPath, 'utf8'), needsRepair);
			assert.deepEqual(fake.invocations().slice(beforeReloadFailure), [RELOAD]);
			fake.install('systemctl');

			const calls = await upgrade('--advertise-address', '[2001:db8::9]:52000');
			await assertAddress('192.168.1.20', '[2001:db8::9]:52000');
			assert.equal(await readlink(layout.environmentFile), environmentPath);
			assert.equal((await stat(environmentPath)).mode & 0o777, 0o600);
			assert.equal(await readFile(layout.unitPath, 'utf8'), isolated);
			assert.equal(calls.filter((call) => call === RESTART).length, 1);
			assert.ok(calls.includes(RELOAD));
			assert.ok(calls.indexOf(RELOAD) < calls.indexOf(RESTART));

			await upgrade('--public-host', 'box.example.com');
			await assertAddress('box.example.com', '[2001:db8::9]:52000');
			assert.ok(lines.includes('  advertised   [2001:db8::9]:52000'));
			assert.match(lines.join('\n'), /need a routable literal address/u);
			await upgrade(
				'--public-host',
				'box.example.com',
				'--advertise-address',
				'10.0.0.8:52000',
			);
			await assertAddress('box.example.com', '10.0.0.8:52000');
			assert.doesNotMatch(lines.join('\n'), /need a routable literal address/u);
			await upgrade(
				'--public-host',
				'10.0.0.9',
				'--advertise-address',
				'10.0.0.8:52000',
			);
			await assertAddress('10.0.0.9', '10.0.0.8:52000');
			await upgrade('--public-host', '10.0.0.7', '--advertise-address', '');
			await assertAddress('10.0.0.7', undefined);
		},
	);
});

test('an address update restores the environment on a record-write failure and requires an existing environment', async () => {
	await withMachine(
		{ releases: PUBLIC_HOST_RELEASES },
		async ({ health, fake, layout, installDependencies, write }) => {
			await runInstall(
				'v4.1.1',
				{ ...OPTIONS, scope: 'user', publicHost: '192.168.1.20' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const environment = await readFile(layout.environmentFile, 'utf8');
			const record = await readInstallRecord(layout);
			const calls = fake.invocations().length;
			await mkdir(`${layout.recordPath}.tmp`);
			await assert.rejects(
				runUpgrade(
					undefined,
					{ ...OPTIONS, publicHost: '10.0.0.9' },
					upgradeContext(layout, fake, write, record),
					upgradeDependenciesFor(installDependencies),
				),
				{ code: 'EISDIR' },
			);
			assert.equal(await readFile(layout.environmentFile, 'utf8'), environment);
			assert.deepEqual(await readInstallRecord(layout), record);
			assert.ok(!fake.invocations().slice(calls).includes(RESTART));

			await rename(layout.environmentFile, `${layout.environmentFile}.saved`);
			await assert.rejects(
				runUpgrade(
					undefined,
					{ ...OPTIONS, publicHost: '10.0.0.9' },
					upgradeContext(layout, fake, write, record),
					upgradeDependenciesFor(installDependencies),
				),
				/Restore the service environment/u,
			);
			await assert.rejects(stat(layout.environmentFile), { code: 'ENOENT' });
			assert.deepEqual(await readInstallRecord(layout), record);
			assert.ok(!fake.invocations().slice(calls).includes(RESTART));
		},
	);
});

for (const { installedTag, releaseOutcome } of [
	{ installedTag: 'v4.1.0', releaseOutcome: 'succeeded' },
	{ installedTag: 'v4.1.1', releaseOutcome: 'failed' },
]) {
	test(`retrying an address update restarts the service after a failed restart from ${installedTag}`, async () => {
		await withMachine(
			{ releases: PUBLIC_HOST_RELEASES },
			async ({ health, fake, layout, installDependencies, write, lines }) => {
				await runInstall(
					installedTag,
					{ ...OPTIONS, scope: 'user', publicHost: '192.168.1.20' },
					installDependencies,
				);
				await pointHealthAtFixture(layout, health.port);
				const upgrade = async () =>
					runUpgrade(
						undefined,
						{ ...OPTIONS, advertiseAddress: '10.0.0.9:52000' },
						upgradeContext(
							layout,
							fake,
							write,
							await readInstallRecord(layout),
						),
						upgradeDependenciesFor(installDependencies),
					);
				fake.install(
					'systemctl',
					'case " $* " in *" restart "*) exit 1;; esac',
				);
				lines.length = 0;
				await assert.rejects(upgrade(), /systemctl.*restart/u);
				assert.doesNotMatch(lines.join('\n'), /advertised {3}/u);
				assert.equal((await readInstallRecord(layout)).version, '4.1.1');
				const { environment, record } = await reachability(layout);
				assert.equal(environment.advertiseAddress, '10.0.0.9:52000');
				assert.deepEqual(record, environment);
				const outcome = await readUpgradeOutcome(layout.resultPath);
				assert.equal(outcome.outcome, releaseOutcome);
				if (releaseOutcome === 'failed')
					assert.match(outcome.reason, /address settings were saved/u);

				fake.install('systemctl');
				const calls = fake.invocations().length;
				assert.equal((await upgrade()).upToDate, true);
				assert.deepEqual(fake.invocations().slice(calls), [RESTART]);
				assert.equal(
					(await readUpgradeOutcome(layout.resultPath)).outcome,
					'unchanged',
				);
			},
		);
	});
}

test('a rolling install is labelled by its commit, and learns when its build was published', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'main-latest',
					version: '0.0.0',
					assetVersion: 'main',
					channel: 'main',
					revision: 'd'.repeat(40),
					latest: true,
					publishedAt: '2026-10-02T00:00:00Z',
				},
			],
		},
		async ({ health, fake, layout, installDependencies, write, lines }) => {
			await runInstall(
				'main',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			// The record of an install made when the release's own, never-moving
			// publication time was what got recorded.
			const record = await readInstallRecord(layout);
			assert.equal(record.publishedAt, '2026-10-02T00:00:00Z');
			await writeFile(
				layout.recordPath,
				JSON.stringify({ ...record, publishedAt: '2026-09-08T13:32:38Z' }),
			);

			const environment = await readFile(layout.environmentFile, 'utf8');
			const calls = fake.invocations().length;
			lines.length = 0;
			const result = await runUpgrade(
				undefined,
				OPTIONS,
				{
					layout,
					record: await readInstallRecord(layout),
					systemd: createSystemd({ scope: 'user', env: fake.env() }),
					write,
				},
				{
					apiBase: installDependencies.apiBase,
					webBase: installDependencies.webBase,
					architecture: 'x64',
					releasePublicKeyPem: installDependencies.releasePublicKeyPem,
				},
			);
			// The same build, so nothing moves — but the record now knows the
			// build's time, and the next check need not download anything.
			assert.equal(result.upToDate, true);
			assert.equal(await readFile(layout.environmentFile, 'utf8'), environment);
			assert.ok(!fake.invocations().slice(calls).includes(RESTART));
			assert.ok(
				lines.includes(`Already running ${record.version}. Nothing to do.`),
			);
			assert.equal(
				(await readInstallRecord(layout)).publishedAt,
				'2026-10-02T00:00:00Z',
			);
			const unchanged = await readUpgradeOutcome(layout.resultPath);
			assert.equal(unchanged.outcome, 'unchanged');
			assert.equal(unchanged.from, 'main-dddddddddddd');
			assert.equal(unchanged.fromRelease.revision, 'd'.repeat(40));
		},
	);
});

const CANARY_RELEASE = {
	tag: 'canary-latest',
	version: '0.0.0',
	assetVersion: 'canary',
	channel: 'canary',
	revision: 'c'.repeat(40),
	publishedAt: '2026-10-03T00:00:00Z',
};
const NIGHTLY_RELEASE = {
	tag: 'main-latest',
	version: '0.0.0',
	assetVersion: 'main',
	channel: 'main',
	revision: 'd'.repeat(40),
	publishedAt: '2026-10-09T00:00:00Z',
};
const TAGGED_RELEASE = {
	tag: 'v4.1.1',
	version: '4.1.1',
	revision: 'a'.repeat(40),
	latest: true,
	publishedAt: '2026-10-10T00:00:00Z',
};

/** A canary install from the machine's release fixture, ready to upgrade. */
async function installCanary({
	health,
	fake,
	layout,
	installDependencies,
	write,
}) {
	await runInstall(
		'canary',
		{ ...OPTIONS, scope: 'user', expose: 'hosted' },
		installDependencies,
	);
	await pointHealthAtFixture(layout, health.port);
	return {
		layout,
		record: await readInstallRecord(layout),
		systemd: createSystemd({ scope: 'user', env: fake.env() }),
		write,
	};
}

test('canary installs the canary prerelease and records the canary channel', async () => {
	await withMachine(
		{ releases: [TAGGED_RELEASE, NIGHTLY_RELEASE, CANARY_RELEASE] },
		async (machine) => {
			await installCanary(machine);
			const record = await readInstallRecord(machine.layout);
			assert.equal(record.channel, 'canary');
			assert.equal(record.revision, 'c'.repeat(40));
			assert.equal(
				await activeVersion(machine.layout),
				`canary-${'c'.repeat(12)}`,
			);
		},
	);
});

test('a canary upgrade with nothing newer on canary installs nothing, whatever nightly and tags hold', async () => {
	await withMachine(
		{ releases: [TAGGED_RELEASE, NIGHTLY_RELEASE, CANARY_RELEASE] },
		async (machine) => {
			const context = await installCanary(machine);
			const result = await runUpgrade(undefined, OPTIONS, context, {
				apiBase: machine.installDependencies.apiBase,
				webBase: machine.installDependencies.webBase,
				architecture: 'x64',
				releasePublicKeyPem: machine.installDependencies.releasePublicKeyPem,
			});
			assert.equal(result.upToDate, true);
			assert.equal(
				await activeVersion(machine.layout),
				`canary-${'c'.repeat(12)}`,
			);
			assert.equal((await readInstallRecord(machine.layout)).channel, 'canary');
		},
	);
});

test('a canary upgrade follows the canary channel to a newer revision', async () => {
	await withMachine(
		{ releases: [TAGGED_RELEASE, NIGHTLY_RELEASE, CANARY_RELEASE] },
		async (machine) => {
			const context = await installCanary(machine);
			// The canary prerelease has since been rebuilt from a later commit.
			const directory = await mkdtemp(join(tmpdir(), 'terminay-canary-next-'));
			const next = await startReleaseFixture({
				directory,
				releases: [
					TAGGED_RELEASE,
					NIGHTLY_RELEASE,
					{
						...CANARY_RELEASE,
						revision: 'e'.repeat(40),
						publishedAt: '2026-10-11T00:00:00Z',
					},
				],
			});
			try {
				const result = await runUpgrade(undefined, OPTIONS, context, {
					apiBase: next.origin,
					webBase: next.origin,
					architecture: 'x64',
					releasePublicKeyPem: next.publicPem,
					readinessTimeoutMs: 5_000,
				});
				assert.notEqual(result.upToDate, true);
				assert.equal(
					await activeVersion(machine.layout),
					`canary-${'e'.repeat(12)}`,
				);
				const record = await readInstallRecord(machine.layout);
				assert.equal(record.channel, 'canary');
				assert.equal(record.revision, 'e'.repeat(40));
			} finally {
				await next.close();
				await rm(directory, { recursive: true, force: true });
			}
		},
	);
});

test('upgrade main moves a canary install to the nightly channel', async () => {
	await withMachine(
		{ releases: [TAGGED_RELEASE, NIGHTLY_RELEASE, CANARY_RELEASE] },
		async (machine) => {
			const context = await installCanary(machine);
			await runUpgrade('main', OPTIONS, context, {
				apiBase: machine.installDependencies.apiBase,
				webBase: machine.installDependencies.webBase,
				architecture: 'x64',
				releasePublicKeyPem: machine.installDependencies.releasePublicKeyPem,
				readinessTimeoutMs: 5_000,
			});
			assert.equal(
				await activeVersion(machine.layout),
				`main-${'d'.repeat(12)}`,
			);
			const record = await readInstallRecord(machine.layout);
			assert.equal(record.channel, 'main');
			assert.equal(record.revision, 'd'.repeat(40));
		},
	);
});

test('start is not ready when health is but terminals cannot start, and says how to fix it', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ health, fake, layout, installDependencies, lines, write }) => {
			await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port, {
				ok: false,
				shell: '/usr/sbin/nologin',
				reason: 'exit',
				exitCode: 1,
				output: 'This account is currently not available.',
			});
			lines.length = 0;
			const context = {
				layout,
				record: await readInstallRecord(layout),
				systemd: createSystemd({ scope: 'user', env: fake.env() }),
				write,
			};
			assert.equal(await runStart(context), false);
			const output = lines.join('\n');
			assert.doesNotMatch(output, /is ready/u);
			assert.match(output, /\/usr\/sbin\/nologin exited with status 1/u);
			assert.match(output, /usermod -s \/bin\/bash/u);
			assert.equal((await runStatus(context)).ready, false);
		},
	);
});

const USABLE = {
	usable: true,
	checks: [
		{ name: 'health', ok: true },
		{ name: 'socket', ok: true },
		{ name: 'terminal', ok: true },
	],
	health: { status: 'ok', ready: true },
};

test('an interactive install ends in pairing; a piped one prints the command', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ installDependencies, lines }) => {
			const paired = [];
			const tty = {
				input: Object.assign(new PassThrough(), { isTTY: true }),
				output: new PassThrough(),
			};
			const result = await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				{
					...installDependencies,
					streams: tty,
					verify: async () => USABLE,
					pair: async (context) => {
						paired.push(context.record.runAs);
						lines.push('<pairing>');
					},
				},
			);
			assert.equal(result.ready, true);
			assert.equal(paired.length, 1);
			const output = lines.join('\n');
			assert.ok(
				output.indexOf('installed and running') < output.indexOf('<pairing>'),
			);
			assert.match(output, /Ctrl\+C ends pairing; the server keeps running/u);

			lines.length = 0;
			await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				{
					...installDependencies,
					verify: async () => USABLE,
					pair: async () => paired.push('piped'),
				},
			);
			assert.equal(paired.length, 1);
			assert.match(
				lines.join('\n'),
				/Pair a device with: {2}terminay daemon qr-code/u,
			);
		},
	);
});

test('install does not call a server running whose terminals cannot start', async () => {
	await withMachine(
		{
			releases: [
				{
					tag: 'v4.1.1',
					version: '4.1.1',
					revision: 'a'.repeat(40),
					latest: true,
				},
			],
		},
		async ({ installDependencies, lines }) => {
			const result = await runInstall(
				undefined,
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				{
					...installDependencies,
					verify: async () => ({
						usable: false,
						health: { status: 'ok', ready: true },
						checks: [
							{ name: 'health', ok: true },
							{ name: 'socket', ok: true },
							{
								name: 'terminal',
								ok: false,
								detail: '/usr/sbin/nologin exited with status 1',
								fix: 'give ada a login shell: sudo usermod -s /bin/bash ada',
							},
						],
					}),
					pair: async () =>
						assert.fail('an unusable server is not paired with'),
				},
			);
			assert.equal(result.ready, false);
			const output = lines.join('\n');
			assert.match(output, /installed, but it is not usable yet/u);
			assert.doesNotMatch(output, /and running/u);
			assert.match(
				output,
				/terminal\s+\/usr\/sbin\/nologin exited with status 1/u,
			);
			assert.match(output, /fix: give ada a login shell/u);
		},
	);
});

// ADR-0116: the unit's PrivateTmp follows the release that runs, changes only
// between the stop and the start, and is repaired even when nothing upgrades.

const UNSAFE_THEN_SAFE = [
	{
		tag: 'v4.1.0',
		version: '4.1.0',
		revision: 'a'.repeat(40),
		publishedAt: '2026-09-01T00:00:00Z',
	},
	{
		tag: 'v4.1.1',
		version: '4.1.1',
		revision: 'b'.repeat(40),
		latest: true,
		publishedAt: '2026-09-08T00:00:00Z',
		sharedTmpSafe: true,
	},
];

const RESTART = 'systemctl --user restart terminay-server.service';
const RELOAD = 'systemctl --user daemon-reload';

function upgradeContext(layout, fake, write, record) {
	return {
		layout,
		record,
		systemd: createSystemd({ scope: 'user', env: fake.env() }),
		write,
	};
}

function upgradeDependenciesFor(installDependencies, extra = {}) {
	return {
		apiBase: installDependencies.apiBase,
		webBase: installDependencies.webBase,
		architecture: 'x64',
		releasePublicKeyPem: installDependencies.releasePublicKeyPem,
		readinessTimeoutMs: 5_000,
		...extra,
	};
}

async function breakUnit(layout) {
	const good = await readFile(layout.unitPath, 'utf8');
	await writeFile(
		layout.unitPath,
		good.replace(
			'NoNewPrivileges=true\n',
			'NoNewPrivileges=true\nPrivateTmp=true\n',
		),
	);
	return good;
}

// @covers daemon-cli: The unit's temporary-directory setting follows the active release
test('install writes PrivateTmp only for a release that has not declared it may share /tmp', async () => {
	await withMachine(
		{ releases: UNSAFE_THEN_SAFE },
		async ({ layout, installDependencies }) => {
			await runInstall(
				'v4.1.0',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			assert.match(
				await readFile(layout.unitPath, 'utf8'),
				/^PrivateTmp=true$/mu,
			);
		},
	);
	await withMachine(
		{ releases: UNSAFE_THEN_SAFE },
		async ({ layout, installDependencies }) => {
			await runInstall(
				'v4.1.1',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			assert.doesNotMatch(
				await readFile(layout.unitPath, 'utf8'),
				/^PrivateTmp=/mu,
			);
		},
	);
});

// @covers daemon-cli: The unit's temporary-directory setting follows the active release
test('upgrading to a release that may share /tmp drops PrivateTmp between the stop and the start', async () => {
	await withMachine(
		{ releases: UNSAFE_THEN_SAFE },
		async ({ health, fake, layout, installDependencies, write, lines }) => {
			await runInstall(
				'v4.1.0',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const before = fake.invocations().length;
			await runUpgrade(
				undefined,
				OPTIONS,
				upgradeContext(layout, fake, write, await readInstallRecord(layout)),
				upgradeDependenciesFor(installDependencies),
			);
			assert.doesNotMatch(
				await readFile(layout.unitPath, 'utf8'),
				/^PrivateTmp=/mu,
			);
			const calls = fake.invocations().slice(before);
			const stop = calls.indexOf(
				'systemctl --user stop terminay-server.service',
			);
			const reload = calls.lastIndexOf(RELOAD);
			const start = calls.indexOf(
				'systemctl --user start terminay-server.service',
			);
			assert.ok(stop >= 0 && reload > stop && start > reload, calls.join('\n'));
			assert.ok(lines.some((line) => /keep a working \/tmp/u.test(line)));
			assert.equal(await activeVersion(layout), '4.1.1');
		},
	);
});

// @covers daemon-cli: The unit's temporary-directory setting follows the active release
test('a rollback puts the unit back exactly as it was', async () => {
	await withMachine(
		{ releases: UNSAFE_THEN_SAFE },
		async ({ fake, layout, installDependencies, write }) => {
			await runInstall(
				'v4.1.0',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, 1);
			const unitBefore = await readFile(layout.unitPath, 'utf8');
			await assert.rejects(
				runUpgrade(
					undefined,
					OPTIONS,
					upgradeContext(layout, fake, write, await readInstallRecord(layout)),
					upgradeDependenciesFor(installDependencies, {
						readinessTimeoutMs: 200,
					}),
				),
				/did not become ready/u,
			);
			assert.equal(await activeVersion(layout), '4.1.0');
			assert.equal(await readFile(layout.unitPath, 'utf8'), unitBefore);
		},
	);
});

// @covers daemon-cli: The unit's temporary-directory setting follows the active release
test('a downgrade to a release that has not declared it puts PrivateTmp back', async () => {
	await withMachine(
		{ releases: UNSAFE_THEN_SAFE },
		async ({ health, fake, layout, installDependencies, write }) => {
			await runInstall(
				'v4.1.1',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			assert.doesNotMatch(
				await readFile(layout.unitPath, 'utf8'),
				/^PrivateTmp=/mu,
			);
			await runUpgrade(
				'v4.1.0',
				{ ...OPTIONS, allowDowngrade: true },
				upgradeContext(layout, fake, write, await readInstallRecord(layout)),
				upgradeDependenciesFor(installDependencies),
			);
			assert.equal(await activeVersion(layout), '4.1.0');
			assert.match(
				await readFile(layout.unitPath, 'utf8'),
				/^NoNewPrivileges=true\nPrivateTmp=true$/mu,
			);
		},
	);
});

// @covers daemon-cli: Upgrade repairs the unit even when nothing is upgraded
test('an install already current repairs a faulty unit, restarts once, and records that it changed nothing', async () => {
	await withMachine(
		{ releases: UNSAFE_THEN_SAFE },
		async ({ health, fake, layout, installDependencies, write, lines }) => {
			await runInstall(
				'v4.1.1',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const good = await breakUnit(layout);
			await writeFile(layout.resultPath, '{"kept":true}\n');
			const before = fake.invocations().length;
			const result = await runUpgrade(
				undefined,
				OPTIONS,
				upgradeContext(layout, fake, write, await readInstallRecord(layout)),
				upgradeDependenciesFor(installDependencies),
			);
			assert.equal(result.upToDate, true);
			assert.equal(await readFile(layout.unitPath, 'utf8'), good);
			const calls = fake.invocations().slice(before);
			assert.equal(calls.filter((call) => call === RESTART).length, 1);
			assert.ok(calls.indexOf(RELOAD) < calls.indexOf(RESTART));
			assert.equal(
				(await readUpgradeOutcome(layout.resultPath)).outcome,
				'unchanged',
			);
			assert.ok(lines.some((line) => /keep a working \/tmp/u.test(line)));
		},
	);
});

// @covers daemon-cli: Upgrade repairs the unit even when nothing is upgraded
test('a faulty unit is repaired when the release server cannot be reached, and the failure is still reported', async () => {
	await withMachine(
		{ releases: UNSAFE_THEN_SAFE },
		async ({ health, fake, layout, installDependencies, write }) => {
			await runInstall(
				'v4.1.1',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const good = await breakUnit(layout);
			const before = fake.invocations().length;
			await assert.rejects(
				runUpgrade(
					undefined,
					OPTIONS,
					upgradeContext(layout, fake, write, await readInstallRecord(layout)),
					upgradeDependenciesFor(installDependencies, {
						apiBase: 'http://127.0.0.1:1',
						webBase: 'http://127.0.0.1:1',
					}),
				),
			);
			assert.equal(await readFile(layout.unitPath, 'utf8'), good);
			assert.equal(
				fake
					.invocations()
					.slice(before)
					.filter((call) => call === RESTART).length,
				1,
			);
		},
	);
});

// @covers daemon-cli: Upgrade repairs the unit even when nothing is upgraded
test('a source install with a faulty unit is repaired before it is told it needs a reference', async () => {
	await withMachine(
		{ releases: UNSAFE_THEN_SAFE },
		async ({ health, fake, layout, installDependencies, write }) => {
			await runInstall(
				'v4.1.1',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const good = await breakUnit(layout);
			const record = {
				...(await readInstallRecord(layout)),
				channel: 'source',
			};
			await assert.rejects(
				runUpgrade(
					undefined,
					OPTIONS,
					upgradeContext(layout, fake, write, record),
					{
						readinessTimeoutMs: 5_000,
					},
				),
				(error) =>
					error instanceof UpgradeError &&
					/no channel to follow/u.test(error.message),
			);
			assert.equal(await readFile(layout.unitPath, 'utf8'), good);
		},
	);
});

/** The unit as a release before ADR-0194 wrote it. */
async function withoutIsolation(layout) {
	const isolated = await readFile(layout.unitPath, 'utf8');
	assert.match(isolated, /^OOMPolicy=continue$/mu);
	await writeFile(
		layout.unitPath,
		isolated.replace(/^(OOM|Delegate|CPUWeight).*\n/gmu, ''),
	);
	return isolated;
}

// @covers daemon-cli: Upgrade adds missing isolation directives and keeps an operator's own
test('an install already current gains the isolation directives, restarts once, and says so', async () => {
	await withMachine(
		{ releases: UNSAFE_THEN_SAFE },
		async ({ health, fake, layout, installDependencies, write, lines }) => {
			await runInstall(
				'v4.1.1',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const isolated = await withoutIsolation(layout);
			const before = fake.invocations().length;
			const result = await runUpgrade(
				undefined,
				OPTIONS,
				upgradeContext(layout, fake, write, await readInstallRecord(layout)),
				upgradeDependenciesFor(installDependencies),
			);
			assert.equal(result.upToDate, true);
			assert.equal(await readFile(layout.unitPath, 'utf8'), isolated);
			const calls = fake.invocations().slice(before);
			assert.equal(calls.filter((call) => call === RESTART).length, 1);
			assert.ok(calls.indexOf(RELOAD) < calls.indexOf(RESTART));
			assert.ok(lines.some((line) => /runs out of memory cannot stop the server/u.test(line)));
			assert.ok(!lines.some((line) => /a working \/tmp|a private \/tmp/u.test(line)), 'the /tmp setting was already right');
		},
	);
});

test('an upgrade adds the isolation directives before it stops the unit, and a rollback keeps them', async () => {
	await withMachine(
		{ releases: UNSAFE_THEN_SAFE },
		async ({ fake, layout, installDependencies, write }) => {
			await runInstall(
				'v4.1.0',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, 1);
			const isolated = await withoutIsolation(layout);
			const before = fake.invocations().length;
			await assert.rejects(
				runUpgrade(
					undefined,
					OPTIONS,
					upgradeContext(layout, fake, write, await readInstallRecord(layout)),
					upgradeDependenciesFor(installDependencies, {
						readinessTimeoutMs: 200,
					}),
				),
				/did not become ready/u,
			);
			assert.equal(await activeVersion(layout), '4.1.0');
			// The older release runs unchanged under them.
			assert.equal(await readFile(layout.unitPath, 'utf8'), isolated);
			const calls = fake.invocations().slice(before);
			const stop = calls.indexOf('systemctl --user stop terminay-server.service');
			assert.ok(calls.indexOf(RELOAD) >= 0 && calls.indexOf(RELOAD) < stop);
		},
	);
});

// @covers daemon-cli: Upgrade repairs the unit even when nothing is upgraded
test('a unit that already matches its release is not touched by an upgrade with nothing to do', async () => {
	await withMachine(
		{ releases: UNSAFE_THEN_SAFE },
		async ({ health, fake, layout, installDependencies, write }) => {
			await runInstall(
				'v4.1.1',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			const good = await readFile(layout.unitPath, 'utf8');
			const before = fake.invocations().length;
			await runUpgrade(
				undefined,
				OPTIONS,
				upgradeContext(layout, fake, write, await readInstallRecord(layout)),
				upgradeDependenciesFor(installDependencies),
			);
			assert.equal(await readFile(layout.unitPath, 'utf8'), good);
			const calls = fake.invocations().slice(before);
			assert.equal(calls.includes(RELOAD), false);
			assert.equal(calls.includes(RESTART), false);
		},
	);
});

// @covers daemon-cli: A server started under a private temporary directory requests its own repair
test('status says when the server runs under a private /tmp, and what is being done about it', async () => {
	for (const [unitRepair, expected] of [
		['requested', /^unit {9}repair requested from the upgrade helper/mu],
		['needed', /^unit {9}needs repair: run `terminay daemon upgrade`/mu],
	]) {
		await withMachine(
			{ releases: UNSAFE_THEN_SAFE },
			async ({ health, fake, layout, installDependencies, write, lines }) => {
				await runInstall(
					'v4.1.1',
					{ ...OPTIONS, scope: 'user', expose: 'hosted' },
					installDependencies,
				);
				await pointHealthAtFixture(layout, health.port, undefined, {
					unitRepair,
				});
				lines.length = 0;
				const report = await runStatus(
					upgradeContext(layout, fake, write, await readInstallRecord(layout)),
				);
				assert.equal(report.unitRepair, unitRepair);
				assert.match(lines.join('\n'), expected);
			},
		);
	}
	await withMachine(
		{ releases: UNSAFE_THEN_SAFE },
		async ({ health, fake, layout, installDependencies, write, lines }) => {
			await runInstall(
				'v4.1.1',
				{ ...OPTIONS, scope: 'user', expose: 'hosted' },
				installDependencies,
			);
			await pointHealthAtFixture(layout, health.port);
			lines.length = 0;
			const report = await runStatus(
				upgradeContext(layout, fake, write, await readInstallRecord(layout)),
			);
			assert.equal(report.unitRepair, undefined);
			assert.doesNotMatch(lines.join('\n'), /repair/u);
		},
	);
});
