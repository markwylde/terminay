import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';

import {
	assertRootForSystemScope,
	DEDICATED_ACCOUNT,
	dedicatedLoginShell,
	ELEVATED_ENV,
	ensureLoginShell,
	isRefusingShell,
	elevatedArguments,
	elevateThroughSudo,
	invokingUser,
	prepareDataRoot,
	ScopeError,
	selectRunAs,
	selectScope,
	shellQuote,
} from '../dist/account.js';
import { createFakeBin } from './fake-bin.mjs';

/** A stdin the prompt believes is a terminal, scripted with answers. */
function terminal(...answers) {
	const input = new PassThrough();
	input.isTTY = true;
	const written = [];
	const output = new PassThrough();
	output.on('data', (chunk) => written.push(chunk.toString()));
	queueMicrotask(() => {
		for (const answer of answers) input.write(`${answer}\n`);
	});
	return { streams: { input, output }, written };
}

function pipe() {
	const input = new PassThrough();
	input.isTTY = false;
	return { streams: { input, output: new PassThrough() } };
}

// @covers daemon-cli: Install scope selection
test('a terminal is asked for the scope, with system preselected', async () => {
	const { streams, written } = terminal('');
	assert.equal(await selectScope({ streams }), 'system');
	const prompt = written.join('');
	assert.match(prompt, /System-wide service/u);
	assert.match(prompt, /\[default\]/u);
	assert.ok(
		prompt.indexOf('System-wide') < prompt.indexOf('User service'),
		'system must be offered first',
	);
});

test('a terminal can choose the user scope by number or by name', async () => {
	assert.equal(await selectScope({ streams: terminal('2').streams }), 'user');
	assert.equal(
		await selectScope({ streams: terminal('user').streams }),
		'user',
	);
});

test('a flag skips the prompt entirely', async () => {
	assert.equal(
		await selectScope({ requested: 'user', streams: terminal().streams }),
		'user',
	);
	assert.equal(
		await selectScope({ requested: 'system', streams: pipe().streams }),
		'system',
	);
});

test('without a terminal the scope must be given as a flag', async () => {
	await assert.rejects(
		() => selectScope({ streams: pipe().streams }),
		(error) =>
			error instanceof ScopeError &&
			/--system/u.test(error.message) &&
			/--user/u.test(error.message),
	);
});

// @covers daemon-cli: Install scope selection
test('a system install by a non-root user is refused and told how to re-run', () => {
	assert.doesNotThrow(() =>
		assertRootForSystemScope('terminay daemon install', 0),
	);
	assert.throws(
		() => assertRootForSystemScope('terminay daemon install', 1000),
		(error) =>
			error instanceof ScopeError &&
			/sudo terminay daemon install/u.test(error.message),
	);
});

// @covers daemon-cli: Run-as account for system scope
test('the dedicated account is preselected and created when it is absent', async () => {
	const fake = await createFakeBin();
	// `id -u terminay` fails, so the account does not exist yet.
	fake.install('id', 'exit 1');
	fake.install('useradd', '');
	fake.install('getent', '');
	const originalPath = process.env.PATH;
	process.env.PATH = `${fake.directory}:${originalPath}`;
	try {
		const { streams, written } = terminal('');
		const selection = await selectRunAs({ scope: 'system', streams });
		assert.equal(selection.runAs, DEDICATED_ACCOUNT);
		assert.equal(selection.home, '/var/lib/terminay');
		assert.match(
			written.join(''),
			/whose files, keys, and agents a paired device can reach/u,
		);
		assert.ok(
			fake
				.invocations()
				.some((line) =>
					line.startsWith('useradd --system --home-dir /var/lib/terminay'),
				),
			'expected the dedicated system account to be created',
		);
		const useradd = fake.invocations().find((line) => line.startsWith('useradd'));
		assert.match(useradd, / --shell \/bin\/(bash|sh) terminay$/u);
		assert.doesNotMatch(useradd, /nologin/u);
	} finally {
		process.env.PATH = originalPath;
		await fake.close();
	}
});

test('an existing dedicated account is reused rather than recreated', async () => {
	const fake = await createFakeBin();
	fake.install('id', '');
	fake.install('useradd', 'exit 9');
	const originalPath = process.env.PATH;
	process.env.PATH = `${fake.directory}:${originalPath}`;
	try {
		const selection = await selectRunAs({
			scope: 'system',
			streams: terminal('').streams,
		});
		assert.equal(selection.runAs, DEDICATED_ACCOUNT);
		assert.ok(
			!fake.invocations().some((line) => line.startsWith('useradd')),
			'useradd must not run for an existing account',
		);
	} finally {
		process.env.PATH = originalPath;
		await fake.close();
	}
});

test('--run-as names an existing login user and takes its home as the project root', async () => {
	const fake = await createFakeBin();
	fake.install('id', '');
	fake.install('getent', 'echo "ada:x:1000:1000:Ada:/home/ada:/bin/bash"');
	const originalPath = process.env.PATH;
	process.env.PATH = `${fake.directory}:${originalPath}`;
	try {
		const selection = await selectRunAs({ scope: 'system', requested: 'ada' });
		assert.equal(selection.runAs, 'ada');
		assert.equal(selection.home, '/home/ada');
	} finally {
		process.env.PATH = originalPath;
		await fake.close();
	}
});

// @covers daemon-cli: Run-as account for system scope
test('--run-as naming an account that does not exist fails before anything is written', async () => {
	const fake = await createFakeBin();
	fake.install('id', 'exit 1');
	fake.install('useradd', 'exit 9');
	const originalPath = process.env.PATH;
	process.env.PATH = `${fake.directory}:${originalPath}`;
	try {
		await assert.rejects(
			() => selectRunAs({ scope: 'system', requested: 'nobody-here' }),
			(error) =>
				error instanceof ScopeError && /does not exist/u.test(error.message),
		);
		assert.ok(
			!fake.invocations().some((line) => line.startsWith('useradd')),
			'nothing may be created for an unknown user',
		);
	} finally {
		process.env.PATH = originalPath;
		await fake.close();
	}
});

test('an invalid account name is refused without shelling out', async () => {
	await assert.rejects(
		() => selectRunAs({ scope: 'system', requested: 'Ada Lovelace; rm -rf /' }),
		(error) =>
			error instanceof ScopeError &&
			/not a valid account name/u.test(error.message),
	);
});

test('a user-scope install always runs as the invoking account', async () => {
	const fake = await createFakeBin();
	fake.install('getent', 'echo "ada:x:1000:1000:Ada:/home/ada:/bin/bash"');
	const originalPath = process.env.PATH;
	process.env.PATH = `${fake.directory}:${originalPath}`;
	try {
		const selection = await selectRunAs({ scope: 'user', currentUser: 'ada' });
		assert.equal(selection.runAs, 'ada');
		await assert.rejects(
			() =>
				selectRunAs({ scope: 'user', currentUser: 'ada', requested: 'root' }),
			(error) =>
				error instanceof ScopeError &&
				/--run-as cannot be used with a user-scope install/u.test(
					error.message,
				),
		);
	} finally {
		process.env.PATH = originalPath;
		await fake.close();
	}
});

test('the data root is created owner-only', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'terminay-dataroot-'));
	try {
		const dataRoot = join(directory, 'data');
		await prepareDataRoot(dataRoot, 'ada', 'user');
		assert.equal((await stat(dataRoot)).mode & 0o777, 0o700);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});

test('a system-scope data root is handed to the run-as account', async () => {
	const fake = await createFakeBin();
	fake.install('chown', '');
	const directory = await mkdtemp(join(tmpdir(), 'terminay-dataroot-'));
	const originalPath = process.env.PATH;
	process.env.PATH = `${fake.directory}:${originalPath}`;
	try {
		const dataRoot = join(directory, 'data');
		await prepareDataRoot(dataRoot, 'terminay', 'system');
		assert.equal((await stat(dataRoot)).mode & 0o777, 0o700);
		assert.deepEqual(fake.invocations(), [
			`chown -R terminay:terminay ${dataRoot}`,
		]);
	} finally {
		process.env.PATH = originalPath;
		await rm(directory, { recursive: true, force: true });
		await fake.close();
	}
});

test('the invoking user is resolved without USER in the environment', async () => {
	// A systemd user session, a container, a cron job, and `sudo -u` commonly
	// have no USER set, so the passwd database has to be the authority.
	const originalUser = process.env.USER;
	const originalLogname = process.env.LOGNAME;
	process.env.USER = undefined;
	// biome-ignore lint/performance/noDelete: the variable must be absent, not empty.
	delete process.env.USER;
	// biome-ignore lint/performance/noDelete: the variable must be absent, not empty.
	delete process.env.LOGNAME;
	try {
		const resolved = invokingUser();
		assert.equal(typeof resolved, 'string');
		assert.ok(
			resolved.length > 0,
			'a user-scope install must still know who it runs as',
		);

		const fake = await createFakeBin();
		fake.install(
			'getent',
			`echo "${resolved}:x:1000:1000::/home/${resolved}:/bin/sh"`,
		);
		const originalPath = process.env.PATH;
		process.env.PATH = `${fake.directory}:${originalPath}`;
		try {
			const selection = await selectRunAs({ scope: 'user' });
			assert.equal(selection.runAs, resolved);
		} finally {
			process.env.PATH = originalPath;
			await fake.close();
		}
	} finally {
		if (originalUser !== undefined) process.env.USER = originalUser;
		if (originalLogname !== undefined) process.env.LOGNAME = originalLogname;
	}
});

test('an explicit USER still wins, because it is what the operator sees', () => {
	const original = process.env.USER;
	process.env.USER = 'ada';
	try {
		assert.equal(invokingUser(), 'ada');
	} finally {
		if (original === undefined) delete process.env.USER;
		else process.env.USER = original;
	}
});

test('a system install re-runs itself through sudo with absolute paths, once', async () => {
	const argv = elevatedArguments({
		argv: ['daemon', 'install', 'main'],
		execPath: '/home/vms/.nvm/versions/node/v26.13.1/bin/node',
		script: '/home/vms/.npm/_npx/abc/node_modules/terminay/dist/cli.js',
	});
	assert.deepEqual(argv, [
		'/home/vms/.nvm/versions/node/v26.13.1/bin/node',
		'/home/vms/.npm/_npx/abc/node_modules/terminay/dist/cli.js',
		'daemon',
		'install',
		'main',
		'--system',
	]);
	// A scope already on the command line is not added twice.
	assert.equal(
		elevatedArguments({ argv: ['daemon', 'install', '--system'], execPath: '/n', script: '/s' })
			.filter((arg) => arg === '--system').length,
		1,
	);

	const tty = { input: Object.assign(new PassThrough(), { isTTY: true }), output: new PassThrough() };
	const calls = [];
	const spawner = async (command, args) => {
		calls.push([command, ...args]);
		return 0;
	};
	assert.equal(await elevateThroughSudo({ arguments: argv, streams: tty, env: {}, spawner }), 0);
	assert.deepEqual(calls, [['sudo', '--', 'env', `${ELEVATED_ENV}=1`, ...argv]]);

	// The re-run never re-runs again.
	assert.equal(
		await elevateThroughSudo({ arguments: argv, streams: tty, env: { [ELEVATED_ENV]: '1' }, spawner }),
		undefined,
	);
	// Without a terminal, sudo could not ask for a password: explain instead.
	const piped = { input: new PassThrough(), output: new PassThrough() };
	assert.equal(await elevateThroughSudo({ arguments: argv, streams: piped, env: {}, spawner }), undefined);
	// No sudo on the machine: explain instead.
	assert.equal(
		await elevateThroughSudo({
			arguments: argv,
			streams: tty,
			env: {},
			spawner: async () => {
				throw Object.assign(new Error('spawn sudo ENOENT'), { code: 'ENOENT' });
			},
		}),
		undefined,
	);
	assert.equal(calls.length, 1);
});

test('the refusal prints a sudo command that works without npx on PATH', () => {
	const command = elevatedArguments({
		argv: ['daemon', 'install', "it's"],
		execPath: '/home/vms/.nvm/bin/node',
		script: '/home/vms/cli.js',
	})
		.map(shellQuote)
		.join(' ');
	assert.throws(
		() => assertRootForSystemScope(command, 1000),
		(error) =>
			error instanceof ScopeError &&
			error.message.includes(
				`sudo /home/vms/.nvm/bin/node /home/vms/cli.js daemon install 'it'\\''s' --system`,
			),
	);
});

test('shells that refuse a login are recognised by name', () => {
	assert.equal(isRefusingShell('/usr/sbin/nologin'), true);
	assert.equal(isRefusingShell('/sbin/nologin'), true);
	assert.equal(isRefusingShell('/bin/false'), true);
	assert.equal(isRefusingShell('/bin/bash'), false);
	assert.equal(isRefusingShell(undefined), false);
	assert.equal(dedicatedLoginShell(() => true), '/bin/bash');
	assert.equal(dedicatedLoginShell(() => false), '/bin/sh');
});

async function withPasswdShell(account, shell, run) {
	const fake = await createFakeBin();
	fake.install('getent', `echo "${account}:x:999:989::/var/lib/terminay:${shell}"`);
	fake.install('usermod', '');
	const originalPath = process.env.PATH;
	process.env.PATH = `${fake.directory}:${originalPath}`;
	try {
		return await run(fake);
	} finally {
		process.env.PATH = originalPath;
		await fake.close();
	}
}

test('the dedicated account is given a login shell when it has none', async () => {
	await withPasswdShell('terminay', '/usr/sbin/nologin', async (fake) => {
		const lines = [];
		await ensureLoginShell({ scope: 'system', runAs: 'terminay', write: (line) => lines.push(line) });
		assert.ok(
			fake.invocations().some((line) => /^usermod -s \/bin\/(bash|sh) terminay$/u.test(line)),
			'expected usermod to set a login shell',
		);
		assert.match(lines.join('\n'), /from \/usr\/sbin\/nologin to \/bin\/(bash|sh)/u);
	});
});

test('an account that already has a shell is left alone', async () => {
	await withPasswdShell('terminay', '/bin/bash', async (fake) => {
		const lines = [];
		await ensureLoginShell({ scope: 'system', runAs: 'terminay', write: (line) => lines.push(line) });
		assert.ok(!fake.invocations().some((line) => line.startsWith('usermod')));
		assert.deepEqual(lines, []);
	});
});

test('a --run-as account without a shell is warned about, never changed', async () => {
	await withPasswdShell('ada', '/usr/sbin/nologin', async (fake) => {
		const lines = [];
		await ensureLoginShell({ scope: 'system', runAs: 'ada', write: (line) => lines.push(line) });
		assert.ok(!fake.invocations().some((line) => line.startsWith('usermod')));
		assert.match(lines.join('\n'), /WARNING: .*ada.*nologin.*usermod -s \/bin\/bash ada/u);
	});
});
