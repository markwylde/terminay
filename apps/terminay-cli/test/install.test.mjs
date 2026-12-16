import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
	chmod,
	lstat,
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
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
	assertDirectOrigin,
	shouldWarnMissingAdvertisedUdp,
} from '../dist/commands/install.js';
import {
	activate,
	activeVersion,
	installArchive,
	installedVersions,
	retain,
	rollback,
} from '../dist/install.js';
import {
	installLayout,
	parseInstallRecord,
	readInstallRecord,
	stagedName,
	writeInstallRecord,
} from '../dist/layout.js';
import { ManifestError, validateUnpackedArchive } from '../dist/manifest.js';
import { buildArchiveFixture } from './archive-fixture.mjs';

test('loopback direct origins warn that signaling does not configure the UDP media route', () => {
	for (const origin of [
		'https://localhost:9443',
		'https://127.0.0.1:9443',
		'https://[::1]:9443',
	]) {
		assert.equal(shouldWarnMissingAdvertisedUdp(origin, undefined), true);
		assert.equal(
			shouldWarnMissingAdvertisedUdp(origin, '192.168.1.20:51000'),
			false,
		);
	}
	assert.equal(
		shouldWarnMissingAdvertisedUdp('https://server.example:9443', undefined),
		false,
	);
	assert.equal(
		shouldWarnMissingAdvertisedUdp('https://localhost:9443', ''),
		true,
	);
	assert.equal(
		shouldWarnMissingAdvertisedUdp('https://localhost:9443', '   '),
		true,
	);
	assert.equal(shouldWarnMissingAdvertisedUdp('not a url', undefined), false);
});

test('direct origins are validated before installation work starts', () => {
	assert.doesNotThrow(() => assertDirectOrigin('https://localhost:9443'));
	assert.doesNotThrow(() => assertDirectOrigin('https://localhost:9443/'));
	for (const value of [
		'not a url',
		'http://localhost:9443',
		'https://user:secret@localhost:9443',
		'https://localhost:9443/v1/',
		'https://localhost:9443/?token=secret',
	]) {
		assert.throws(() => assertDirectOrigin(value), /--direct-origin/u, value);
	}
});

async function withPrefix(run) {
	const home = await mkdtemp(join(tmpdir(), 'terminay-install-'));
	try {
		await run(installLayout('user', home), home);
	} finally {
		await rm(home, { recursive: true, force: true });
	}
}

test('the layout puts every version under versions/ with current as the only pointer', () => {
	const system = installLayout('system');
	assert.equal(system.prefix, '/opt/terminay');
	assert.equal(system.versionsDirectory, '/opt/terminay/versions');
	assert.equal(system.currentLink, '/opt/terminay/current');
	assert.equal(system.environmentFile, '/etc/terminay/server.env');
	assert.equal(system.defaultDataRoot, '/var/lib/terminay');
	assert.equal(system.unitPath, '/etc/systemd/system/terminay-server.service');

	const user = installLayout('user', '/home/ada');
	assert.equal(user.prefix, '/home/ada/.local/share/terminay');
	assert.equal(user.environmentFile, '/home/ada/.config/terminay/server.env');
	assert.equal(user.defaultDataRoot, '/home/ada/.local/share/terminay/data');
	assert.equal(
		user.unitPath,
		'/home/ada/.config/systemd/user/terminay-server.service',
	);
});

// @covers daemon-cli: Install layout
test('a fresh install lands under versions/<version> and current points at it', async () => {
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({ directory: home });
		const installed = await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});
		assert.equal(installed.name, '4.1.1');
		assert.equal(installed.directory, join(layout.versionsDirectory, '4.1.1'));
		assert.equal(installed.manifest.version, '4.1.1');

		await activate(layout, installed.name);
		assert.equal(await activeVersion(layout), '4.1.1');
		assert.equal(await readlink(layout.currentLink), 'versions/4.1.1');
		// Reached through the link, which is what the unit's ExecStart uses.
		assert.ok(
			(await stat(join(layout.currentLink, 'bin/terminay-server'))).isFile(),
		);
	});
});

test('permissions keep the installed tree readable and the launcher executable', async () => {
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({ directory: home });
		const installed = await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});
		assert.equal((await stat(installed.directory)).mode & 0o777, 0o755);
		assert.ok(
			((await stat(join(installed.directory, 'bin/terminay-server'))).mode &
				0o111) !==
				0,
		);
	});
});

test('an archive whose payload does not match its manifest is refused', async () => {
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({ directory: home });
		// Swap the payload for one of exactly the same length, so the digest —
		// not the size — is what has to catch it.
		const original = await readFile(
			join(fixture.root, 'server/dist/cli.js'),
			'utf8',
		);
		const tampered = '// terminay server 9.9.9\n';
		assert.equal(tampered.length, original.length);
		await writeFile(join(fixture.root, 'server/dist/cli.js'), tampered);
		const { execFile } = await import('node:child_process');
		const { promisify } = await import('node:util');
		await promisify(execFile)('tar', [
			'-czf',
			fixture.archivePath,
			'-C',
			home,
			fixture.rootName,
		]);

		await assert.rejects(
			() =>
				installArchive({
					layout,
					archivePath: fixture.archivePath,
					channel: 'tag',
				}),
			(error) =>
				error instanceof ManifestError &&
				/does not match the digest/u.test(error.message),
		);
		assert.deepEqual(
			await installedVersions(layout),
			[],
			'a refused archive must leave nothing installed',
		);
	});
});

test('an archive whose release coordinates differ from what was asked for is refused', async () => {
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({ directory: home });
		await assert.rejects(
			() =>
				installArchive({
					layout,
					archivePath: fixture.archivePath,
					channel: 'tag',
					expected: { architecture: 'arm64' },
				}),
			(error) =>
				error instanceof ManifestError && /architecture/u.test(error.message),
		);
	});
});

test('a manifest listing a symbolic link is refused', async () => {
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({ directory: home });
		const { symlink, rm: remove } = await import('node:fs/promises');
		await remove(join(fixture.root, 'ui-placeholder'));
		await symlink('/etc/shadow', join(fixture.root, 'ui-placeholder'));
		const { execFile } = await import('node:child_process');
		const { promisify } = await import('node:util');
		await promisify(execFile)('tar', [
			'-czf',
			fixture.archivePath,
			'-C',
			home,
			fixture.rootName,
		]);

		await assert.rejects(
			() =>
				installArchive({
					layout,
					archivePath: fixture.archivePath,
					channel: 'tag',
				}),
			(error) =>
				error instanceof ManifestError && /symbolic link/u.test(error.message),
		);
	});
});

test('rolling installs are named for the commit so two builds can coexist', async () => {
	await withPrefix(async (layout, home) => {
		const first = await buildArchiveFixture({
			directory: home,
			version: 'main',
			channel: 'main',
			revision: 'a'.repeat(40),
		});
		const installedFirst = await installArchive({
			layout,
			archivePath: first.archivePath,
			channel: 'main',
		});
		assert.equal(installedFirst.name, `main-${'a'.repeat(12)}`);

		const second = await mkdtemp(join(tmpdir(), 'terminay-rolling-'));
		const next = await buildArchiveFixture({
			directory: second,
			version: 'main',
			channel: 'main',
			revision: 'b'.repeat(40),
		});
		const installedSecond = await installArchive({
			layout,
			archivePath: next.archivePath,
			channel: 'main',
		});
		assert.equal(installedSecond.name, `main-${'b'.repeat(12)}`);
		assert.deepEqual(await installedVersions(layout), [
			`main-${'a'.repeat(12)}`,
			`main-${'b'.repeat(12)}`,
		]);
		await rm(second, { recursive: true, force: true });

		assert.equal(stagedName('tag', '4.1.1', 'f'.repeat(40)), '4.1.1');
	});
});

test('activation is atomic: current always names a complete version', async () => {
	await withPrefix(async (layout, home) => {
		const first = await buildArchiveFixture({
			directory: home,
			version: '4.1.0',
		});
		await installArchive({
			layout,
			archivePath: first.archivePath,
			channel: 'tag',
		});
		await activate(layout, '4.1.0');

		const second = await mkdtemp(join(tmpdir(), 'terminay-upgrade-'));
		const next = await buildArchiveFixture({
			directory: second,
			version: '4.1.1',
		});

		// Staging the new version must not disturb the running one.
		await installArchive({
			layout,
			archivePath: next.archivePath,
			channel: 'tag',
		});
		assert.equal(
			await activeVersion(layout),
			'4.1.0',
			'staging must not move current',
		);
		assert.ok(
			(await stat(join(layout.currentLink, 'bin/terminay-server'))).isFile(),
		);

		await activate(layout, '4.1.1');
		assert.equal(await activeVersion(layout), '4.1.1');
		assert.equal((await lstat(layout.currentLink)).isSymbolicLink(), true);

		// No temporary link is left behind for a later command to trip over.
		const entries = await readdir(layout.prefix);
		assert.ok(!entries.includes('current.tmp'));

		await rollback(layout, '4.1.0');
		assert.equal(await activeVersion(layout), '4.1.0');
		assert.ok(
			(await stat(join(layout.currentLink, 'bin/terminay-server'))).isFile(),
		);
		await rm(second, { recursive: true, force: true });
	});
});

test('activating a version that is not installed fails without moving current', async () => {
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({ directory: home });
		await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});
		await activate(layout, '4.1.1');
		await assert.rejects(() => activate(layout, '9.9.9'), /not installed/u);
		assert.equal(await activeVersion(layout), '4.1.1');
	});
});

test('retention keeps the active version and one previous', async () => {
	await withPrefix(async (layout, _home) => {
		for (const version of ['4.0.0', '4.1.0', '4.1.1']) {
			const directory = await mkdtemp(join(tmpdir(), 'terminay-retain-'));
			const fixture = await buildArchiveFixture({ directory, version });
			await installArchive({
				layout,
				archivePath: fixture.archivePath,
				channel: 'tag',
			});
			await rm(directory, { recursive: true, force: true });
		}
		await activate(layout, '4.1.1');
		const removed = await retain(layout, ['4.1.1', '4.1.0']);
		assert.deepEqual(removed, ['4.0.0']);
		assert.deepEqual(await installedVersions(layout), ['4.1.0', '4.1.1']);
		assert.equal(await activeVersion(layout), '4.1.1');
	});
});

test('installed versions are never edited: only files outside versions/ change', async () => {
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({ directory: home });
		const installed = await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});
		await activate(layout, installed.name);

		const before = await validateUnpackedArchive(installed.directory);

		await writeInstallRecord(layout, {
			schemaVersion: 1,
			scope: 'user',
			channel: 'tag',
			version: '4.1.1',
			revision: installed.manifest.revision,
			runAs: 'ada',
			dataRoot: layout.defaultDataRoot,
			projectRoot: '/home/ada',
			port: 8443,
			healthPort: 8444,
			expose: 'hosted,direct',
			hostedDomain: 'terminay.com',
			installedAt: new Date().toISOString(),
		});

		// The versioned directory still matches its manifest byte for byte.
		const after = await validateUnpackedArchive(installed.directory);
		assert.deepEqual(after, before);
		const record = await readInstallRecord(layout);
		assert.equal(record.version, '4.1.1');
		assert.equal(record.channel, 'tag');
		assert.ok(layout.recordPath.startsWith(layout.prefix));
		assert.ok(!layout.recordPath.startsWith(layout.versionsDirectory));
	});
});

test('an unreadable install record is refused rather than half-believed', () => {
	assert.throws(
		() => parseInstallRecord({ schemaVersion: 2 }),
		/unsupported schema version/u,
	);
	assert.throws(
		() => parseInstallRecord({ schemaVersion: 1 }),
		/missing scope/u,
	);
	assert.throws(() => parseInstallRecord(null), /not readable/u);
});

test('an archive with no manifest is refused', async () => {
	await withPrefix(async (layout, home) => {
		const { mkdir } = await import('node:fs/promises');
		const rootName = 'terminay-server-0.0.0-linux-x64';
		await mkdir(join(home, rootName, 'bin'), { recursive: true });
		await writeFile(join(home, rootName, 'bin/terminay-server'), '#!/bin/sh\n');
		await chmod(join(home, rootName, 'bin/terminay-server'), 0o755);
		const archivePath = join(home, 'empty.tar.gz');
		const { execFile } = await import('node:child_process');
		const { promisify } = await import('node:util');
		await promisify(execFile)('tar', [
			'-czf',
			archivePath,
			'-C',
			home,
			rootName,
		]);

		await assert.rejects(
			() => installArchive({ layout, archivePath, channel: 'tag' }),
			(error) =>
				error instanceof ManifestError &&
				/artifact-manifest\.json/u.test(error.message),
		);
	});
});

test('a refused advertised address leaves the machine untouched', async () => {
	// The refusal happens while the command line is read, before the installer
	// resolves a release or writes a unit. A half-configured machine is worse
	// than no machine, so the ordering is worth an assertion of its own.
	const home = await mkdtemp(join(tmpdir(), 'terminay-refusal-'));
	try {
		const result = spawnSync(
			process.execPath,
			[
				fileURLToPath(new URL('../dist/cli.js', import.meta.url)),
				'daemon',
				'install',
				'--user',
				'--run-as',
				'ada',
				'--advertise-address',
				'127.0.0.1:51000',
			],
			{
				encoding: 'utf8',
				env: {
					...process.env,
					HOME: home,
					XDG_CONFIG_HOME: join(home, '.config'),
				},
			},
		);
		assert.notEqual(result.status, 0);
		assert.match(`${result.stdout}${result.stderr}`, /loopback/u);
		assert.deepEqual(
			await readdir(home),
			[],
			'a refused command must write nothing',
		);
	} finally {
		await rm(home, { recursive: true, force: true });
	}
});

async function inodes(directory) {
	return {
		directory: (await stat(directory)).ino,
		launcher: (await stat(join(directory, 'bin/terminay-server'))).ino,
	};
}

// @covers daemon-cli: Installing a version already present never deletes it in place
test('reinstalling the active version with a matching manifest keeps its directory in place', async () => {
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({ directory: home });
		const first = await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});
		await activate(layout, first.name);
		const before = await inodes(first.directory);

		// Re-running `daemon install`, or a rolling upgrade that resolves to the
		// build already running, installs the same archive over `current`.
		const again = await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});

		assert.equal(again.name, first.name);
		assert.equal(again.directory, first.directory);
		assert.equal(await activeVersion(layout), first.name);
		// The very same directory and files: nothing was removed and recreated
		// under the running server.
		assert.equal(
			(await stat(first.directory)).ino,
			before.directory,
			'the active release directory was removed and replaced',
		);
		assert.equal(
			(await stat(join(layout.currentLink, 'bin/terminay-server'))).ino,
			before.launcher,
			'the running launcher was removed and replaced',
		);
		assert.deepEqual(await readdir(layout.versionsDirectory), [first.name]);
	});
});

// @covers daemon-cli: Installing a version already present never deletes it in place
test('reinstalling an inactive version with a matching manifest keeps it and leaves current alone', async () => {
	await withPrefix(async (layout, home) => {
		const older = await buildArchiveFixture({
			directory: home,
			version: '4.1.0',
		});
		const newer = await buildArchiveFixture({
			directory: home,
			version: '4.1.1',
		});
		const previous = await installArchive({
			layout,
			archivePath: older.archivePath,
			channel: 'tag',
		});
		const active = await installArchive({
			layout,
			archivePath: newer.archivePath,
			channel: 'tag',
		});
		await activate(layout, active.name);
		const before = await inodes(previous.directory);

		await installArchive({
			layout,
			archivePath: older.archivePath,
			channel: 'tag',
		});

		assert.deepEqual(await inodes(previous.directory), before);
		assert.equal(await activeVersion(layout), active.name);
		assert.deepEqual(await installedVersions(layout), ['4.1.0', '4.1.1']);
	});
});

// @covers daemon-cli: Installing a version already present never deletes it in place
test('reinstalling over a damaged copy swaps the verified payload in and leaves no debris', async () => {
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({ directory: home });
		const first = await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});
		await activate(layout, first.name);
		await writeFile(join(first.directory, 'ui-placeholder'), 'tampered\n');

		const again = await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});

		assert.equal(again.directory, first.directory);
		assert.equal(
			await readFile(join(layout.currentLink, 'ui-placeholder'), 'utf8'),
			'ui\n',
		);
		await validateUnpackedArchive(again.directory, {});
		assert.equal((await stat(again.directory)).mode & 0o777, 0o755);
		assert.equal(await activeVersion(layout), first.name);
		// The displaced copy went with the staging directory.
		assert.deepEqual(await readdir(layout.versionsDirectory), [first.name]);
	});
});

// @covers daemon-cli: Installing a version already present never deletes it in place
test('a helper that lost its execute bit counts as damage and is repaired', async () => {
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({
			directory: home,
			extraFiles: { 'bin/spawn-helper': '#!/bin/sh\n' },
			executable: ['bin/spawn-helper'],
		});
		const first = await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});
		await activate(layout, first.name);
		await chmod(join(first.directory, 'bin/spawn-helper'), 0o644);

		await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});

		assert.notEqual(
			(await stat(join(layout.currentLink, 'bin/spawn-helper'))).mode & 0o111,
			0,
		);
		assert.deepEqual(await readdir(layout.versionsDirectory), [first.name]);
	});
});

// @covers daemon-cli: Installing a version already present never deletes it in place
test('an intact copy of a different build under the same name is replaced by the archive', async () => {
	await withPrefix(async (layout, home) => {
		const original = await buildArchiveFixture({ directory: join(home, 'a') });
		const rebuilt = await buildArchiveFixture({
			directory: join(home, 'b'),
			extraFiles: { 'server/dist/extra.js': '// rebuilt\n' },
		});
		const first = await installArchive({
			layout,
			archivePath: original.archivePath,
			channel: 'tag',
		});
		await activate(layout, first.name);

		const again = await installArchive({
			layout,
			archivePath: rebuilt.archivePath,
			channel: 'tag',
		});

		assert.equal(again.directory, first.directory);
		assert.equal(
			await readFile(join(layout.currentLink, 'server/dist/extra.js'), 'utf8'),
			'// rebuilt\n',
		);
		assert.deepEqual(await readdir(layout.versionsDirectory), [first.name]);
	});
});

// @covers daemon-cli: Installing a version already present never deletes it in place
test('when the verified copy cannot be moved in, the displaced copy is put back', async () => {
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({ directory: home });
		const first = await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});
		await activate(layout, first.name);
		await writeFile(join(first.directory, 'ui-placeholder'), 'tampered\n');
		const before = await inodes(first.directory);

		const moves = [];
		await assert.rejects(
			installArchive({
				layout,
				archivePath: fixture.archivePath,
				channel: 'tag',
				rename: async (from, to) => {
					moves.push([from, to]);
					if (to === first.directory && !from.endsWith('.displaced'))
						throw new Error('simulated rename failure');
					await rename(from, to);
				},
			}),
			/simulated rename failure/u,
		);

		assert.equal(moves.length, 3, 'aside, in (fails), back');
		assert.deepEqual(await inodes(first.directory), before);
		assert.equal(await activeVersion(layout), first.name);
		assert.deepEqual(await readdir(layout.versionsDirectory), [first.name]);
	});
});

async function reinstallReplaces(layout, home, damage) {
	const fixture = await buildArchiveFixture({ directory: home });
	const first = await installArchive({
		layout,
		archivePath: fixture.archivePath,
		channel: 'tag',
	});
	await activate(layout, first.name);
	const before = await inodes(first.directory);
	await damage(first.directory);
	await installArchive({
		layout,
		archivePath: fixture.archivePath,
		channel: 'tag',
	});
	const after = await inodes(first.directory);
	assert.notEqual(after.directory, before.directory, 'the copy was kept');
	assert.equal((await stat(first.directory)).mode & 0o777, 0o755);
	await validateUnpackedArchive(first.directory, {});
	assert.deepEqual(await readdir(layout.versionsDirectory), [first.name]);
	return first;
}

// @covers daemon-cli: Installing a version already present never deletes it in place
test('a group- or world-writable or setuid file makes a reinstall replace the copy', async () => {
	for (const mode of [0o775, 0o757, 0o4755]) {
		await withPrefix(async (layout, home) => {
			const first = await reinstallReplaces(layout, home, (directory) =>
				chmod(join(directory, 'bin/terminay-server'), mode),
			);
			assert.equal(
				(await stat(join(first.directory, 'bin/terminay-server'))).mode &
					0o7022,
				0,
			);
		});
	}
});

// @covers daemon-cli: Installing a version already present never deletes it in place
test('a file or directory the service account can no longer read makes a reinstall replace the copy', async () => {
	const previous = process.umask(0o022);
	try {
		await withPrefix((layout, home) =>
			reinstallReplaces(layout, home, (directory) =>
				chmod(join(directory, 'ui-placeholder'), 0o600),
			),
		);
		await withPrefix((layout, home) =>
			reinstallReplaces(layout, home, (directory) =>
				chmod(join(directory, 'server'), 0o700),
			),
		);
	} finally {
		process.umask(previous);
	}
});

// @covers daemon-cli: Installing a version already present never deletes it in place
test('a version directory with the wrong mode, an extra empty directory, or a link in its place is replaced', async () => {
	await withPrefix((layout, home) =>
		reinstallReplaces(layout, home, (directory) => chmod(directory, 0o700)),
	);
	await withPrefix((layout, home) =>
		reinstallReplaces(layout, home, (directory) =>
			mkdir(join(directory, 'unexpected')),
		),
	);
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({ directory: home });
		const first = await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});
		// An intact copy elsewhere, reached through a link at versions/<name>.
		const elsewhere = join(home, 'elsewhere');
		await rename(first.directory, elsewhere);
		await symlink(elsewhere, first.directory);

		await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});

		assert.ok((await lstat(first.directory)).isDirectory());
		await validateUnpackedArchive(first.directory, {});
		// The link was moved aside and removed, not what it pointed at.
		await validateUnpackedArchive(elsewhere, {});
	});
});

// @covers daemon-cli: Installing a version already present never deletes it in place
test('when the existing copy cannot be moved aside, it stays in place and nothing is left behind', async () => {
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({ directory: home });
		const first = await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});
		await activate(layout, first.name);
		await writeFile(join(first.directory, 'ui-placeholder'), 'tampered\n');
		const before = await inodes(first.directory);

		await assert.rejects(
			installArchive({
				layout,
				archivePath: fixture.archivePath,
				channel: 'tag',
				rename: async () => {
					throw new Error('simulated rename failure');
				},
			}),
			/simulated rename failure/u,
		);

		assert.deepEqual(await inodes(first.directory), before);
		assert.deepEqual(await readdir(layout.versionsDirectory), [first.name]);
	});
});

// @covers daemon-cli: Installing a version already present never deletes it in place
test('an unlisted file added to an installed copy makes a reinstall replace it', async () => {
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({ directory: home });
		const first = await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});
		await activate(layout, first.name);
		await mkdir(join(first.directory, 'server/dist/node_modules/foo'), {
			recursive: true,
		});
		await writeFile(
			join(first.directory, 'server/dist/node_modules/foo/index.js'),
			'// planted\n',
		);

		await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});

		await assert.rejects(
			stat(join(layout.currentLink, 'server/dist/node_modules')),
		);
		assert.deepEqual(await readdir(layout.versionsDirectory), [first.name]);
	});
});

// @covers daemon-cli: Installing a version already present never deletes it in place
test('a symbolic link anywhere inside an installed copy makes a reinstall replace it', async () => {
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({ directory: home });
		const first = await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});
		await activate(layout, first.name);
		// Byte-identical files reached through a link out of the prefix.
		const outside = join(home, 'outside-server');
		await rename(join(first.directory, 'server'), outside);
		await symlink(outside, join(first.directory, 'server'));

		await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});

		assert.ok((await lstat(join(first.directory, 'server'))).isDirectory());
		await validateUnpackedArchive(first.directory, {});
	});
});

// @covers daemon-cli: Installing a version already present never deletes it in place
test('when neither the new copy nor the old one can be moved into place, the old one is kept', async () => {
	await withPrefix(async (layout, home) => {
		const fixture = await buildArchiveFixture({ directory: home });
		const first = await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
		});
		await activate(layout, first.name);
		await writeFile(join(first.directory, 'ui-placeholder'), 'tampered\n');
		const launcher = (await stat(join(first.directory, 'bin/terminay-server')))
			.ino;

		let calls = 0;
		const error = await installArchive({
			layout,
			archivePath: fixture.archivePath,
			channel: 'tag',
			rename: async (from, to) => {
				calls += 1;
				if (calls > 1) throw new Error(`simulated failure ${calls}`);
				await rename(from, to);
			},
		}).then(
			() => assert.fail('the install should have failed'),
			(caught) => caught,
		);

		assert.ok(error instanceof AggregateError);
		assert.match(error.message, /simulated failure 2.*simulated failure 3/u);
		const kept = /it is at (\S+)$/u.exec(error.message)?.[1];
		assert.ok(kept, error.message);
		assert.equal((await stat(join(kept, 'bin/terminay-server'))).ino, launcher);
	});
});
