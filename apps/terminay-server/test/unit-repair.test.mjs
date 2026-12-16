import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
	detectPrivateTmp,
	helperBusy,
	ownSystemUnit,
	unitFilesOf,
	unitLacksIsolation,
	requestUnitRepairIfNeeded,
	UPGRADE_HELPER_WAIT_MS,
} from '../dist/unitRepair.js';

const fixture = (name) =>
	readFile(new URL(`fixtures/mountinfo/${name}`, import.meta.url), 'utf8');

// @covers daemon-cli: A server started under a private temporary directory requests its own repair
test('a /tmp bound from a systemd private directory is detected, and a host /tmp is not', async () => {
	assert.equal(detectPrivateTmp(await fixture('private-tmp.txt')), true);
	assert.equal(detectPrivateTmp(await fixture('shared-tmp.txt')), false);
	// No /tmp mount of its own: the root file system's /tmp is the host's.
	assert.equal(
		detectPrivateTmp('24 1 259:2 / / rw,relatime shared:1 - ext4 /dev/sda1 rw\n'),
		false,
	);
	// Only the last mount at /tmp is visible.
	const shadowed = `${await fixture('private-tmp.txt')}900 812 0:50 / /tmp rw - tmpfs tmpfs rw\n`;
	assert.equal(detectPrivateTmp(shadowed), false);
	// A private directory mounted somewhere else is not /tmp.
	assert.equal(
		detectPrivateTmp(
			'50 24 259:2 /tmp/systemd-private-x-other.service-y/tmp /srv/scratch rw - ext4 /dev/sda1 rw\n',
		),
		false,
	);
});

/** A machine under a private /tmp, its helper scripted call by call. */
async function harness(
	t,
	{
		helper = [false],
		requestFile = true,
		mountinfoFile = 'private-tmp.txt',
		cgroup = '0::/user.slice/user-1000.slice/session-1.scope\n',
		show = 'OOMPolicy=continue\nDelegate=yes\n',
	} = {},
) {
	const root = await mkdtemp(join(tmpdir(), 'terminay-unit-repair-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const requestPath = join(root, 'upgrade-request');
	const mountinfo = await fixture(mountinfoFile);
	const shown = [];
	let clock = 1_000_000;
	const events = [];
	const answers = [...helper];
	const diagnostics = [];
	const dependencies = {
		dataRoot: root,
		requestFile: async () => (requestFile ? requestPath : undefined),
		readMountinfo: async () => mountinfo,
		readOwnCgroup: async () => cgroup,
		showUnit: async (unit) => {
			shown.push(unit);
			return show;
		},
		readBootId: async () => 'boot-1\n',
		helperActive: async () => {
			const active = answers.length > 1 ? answers.shift() : answers[0];
			events.push(active ? 'helper-active' : 'helper-inactive');
			return active;
		},
		sleep: async (ms) => {
			events.push(`sleep ${ms}`);
			clock += ms;
		},
		now: () => clock,
		onDiagnostic: (message) => diagnostics.push(message),
	};
	const requested = async () =>
		readFile(requestPath, 'utf8').then(
			(text) => text,
			() => undefined,
		);
	return {
		root,
		requestPath,
		dependencies,
		events,
		diagnostics,
		requested,
		shown,
	};
}

// @covers daemon-cli: A server started under a private temporary directory requests its own repair
test('an idle helper is asked at once, with an owner-only request file', async (t) => {
	const h = await harness(t);
	assert.equal(await requestUnitRepairIfNeeded(h.dependencies), 'requested');
	assert.deepEqual(h.events, ['helper-inactive']);
	assert.equal(await h.requested(), '1000000\n');
	assert.equal((await stat(h.requestPath)).mode & 0o777, 0o600);
	const record = JSON.parse(
		await readFile(join(h.root, 'unit-repair-request.json'), 'utf8'),
	);
	assert.equal(record.bootId, 'boot-1');
});

// @covers daemon-cli: A server started under a private temporary directory requests its own repair
test('a running helper is waited for, and asked only once it has finished', async (t) => {
	const h = await harness(t, { helper: [true, true, true, false] });
	assert.equal(await requestUnitRepairIfNeeded(h.dependencies), 'requested');
	assert.deepEqual(h.events, [
		'helper-active',
		'sleep 1000',
		'helper-active',
		'sleep 2000',
		'helper-active',
		'sleep 4000',
		'helper-inactive',
	]);
	assert.equal(await h.requested(), '1007000\n');
});

test('a helper that never finishes is not asked, and the operator is told what to run', async (t) => {
	const h = await harness(t, { helper: [true] });
	assert.equal(await requestUnitRepairIfNeeded(h.dependencies), 'needed');
	assert.equal(await h.requested(), undefined);
	// Bounded by the helper's own start timeout, with a capped backoff.
	const slept = h.events
		.filter((event) => event.startsWith('sleep '))
		.map((event) => Number(event.slice(6)));
	assert.ok(slept.reduce((sum, ms) => sum + ms, 0) >= UPGRADE_HELPER_WAIT_MS);
	assert.ok(Math.max(...slept) <= 30_000);
	assert.match(h.diagnostics.at(-1), /terminay daemon upgrade/u);
});

// @covers daemon-cli: A server started under a private temporary directory requests its own repair
test('the request is made at most once per boot', async (t) => {
	const h = await harness(t);
	assert.equal(await requestUnitRepairIfNeeded(h.dependencies), 'requested');
	await rm(h.requestPath);
	assert.equal(await requestUnitRepairIfNeeded(h.dependencies), 'needed');
	assert.equal(await h.requested(), undefined);
	assert.match(h.diagnostics.at(-1), /already requested this boot/u);

	// A new boot may ask again.
	assert.equal(
		await requestUnitRepairIfNeeded({
			...h.dependencies,
			readBootId: async () => 'boot-2\n',
		}),
		'requested',
	);
});

// @covers daemon-cli: A server started under a private temporary directory requests its own repair
test('with no helper to ask, as for a user-scope install, the operator is told what to run', async (t) => {
	const h = await harness(t, { requestFile: false });
	assert.equal(await requestUnitRepairIfNeeded(h.dependencies), 'needed');
	assert.deepEqual(h.events, []);
	assert.match(
		h.diagnostics.join('\n'),
		/private \/tmp[\s\S]*run `terminay daemon upgrade`/u,
	);
});

// @covers daemon-cli: A server started under a private temporary directory requests its own repair
test('a server under the host /tmp does nothing', async (t) => {
	const h = await harness(t);
	assert.equal(
		await requestUnitRepairIfNeeded({
			...h.dependencies,
			readMountinfo: () => fixture('shared-tmp.txt'),
		}),
		'not-needed',
	);
	assert.deepEqual(h.events, []);
	assert.deepEqual(h.diagnostics, []);
});

test('a failure while asking is reported, never thrown', async (t) => {
	const h = await harness(t);
	await writeFile(join(h.root, 'blocker'), '');
	assert.equal(
		await requestUnitRepairIfNeeded({
			...h.dependencies,
			dataRoot: join(h.root, 'blocker'),
		}),
		'needed',
	);
	assert.match(h.diagnostics.at(-1), /could not be requested/u);
});

test('a oneshot that is still running counts as busy, as systemctl reports it', () => {
	for (const state of ['active', 'activating\n', 'deactivating', 'reloading', 'refreshing'])
		assert.equal(helperBusy(state), true, state);
	for (const state of ['inactive\n', 'failed', 'unknown', ''])
		assert.equal(helperBusy(state), false, state);
});

const SYSTEM_UNIT_CGROUP = '0::/system.slice/terminay-server.service\n';

test('the server finds its own system unit, and nothing else counts', () => {
	assert.equal(ownSystemUnit(SYSTEM_UNIT_CGROUP), 'terminay-server.service');
	assert.equal(
		ownSystemUnit('0::/system.slice/terminay-server.service/server\n'),
		'terminay-server.service',
	);
	for (const cgroup of [
		'0::/\n',
		'0::/user.slice/user-1000.slice/user@1000.service/app.slice/terminay-server.service\n',
		'0::/system.slice/other.service\n',
		'',
	])
		assert.equal(ownSystemUnit(cgroup), undefined, cgroup);
});

test('a unit that stops on an out-of-memory kill, or keeps its group, lacks isolation', () => {
	assert.equal(unitLacksIsolation('OOMPolicy=stop\nDelegate=no\n'), true);
	assert.equal(unitLacksIsolation('OOMPolicy=continue\nDelegate=no\n'), true);
	assert.equal(unitLacksIsolation('OOMPolicy=stop\nDelegate=yes\n'), true);
	assert.equal(unitLacksIsolation('OOMPolicy=continue\nDelegate=yes\n'), false);
	// A setting the unit's own files name is the operator's choice.
	assert.equal(unitLacksIsolation('OOMPolicy=stop\nDelegate=yes\n', '[Service]\nOOMPolicy=stop\n'), false);
	assert.equal(unitLacksIsolation('OOMPolicy=continue\nDelegate=no\n', 'Delegate=no\n'), false);
	assert.equal(unitLacksIsolation('OOMPolicy=stop\nDelegate=no\n', 'Delegate=no\n'), true, 'the policy is still unset');
	assert.deepEqual(
		unitFilesOf('OOMPolicy=stop\nFragmentPath=/etc/systemd/system/terminay-server.service\nDropInPaths=/etc/a.conf /etc/b.conf\n'),
		['/etc/systemd/system/terminay-server.service', '/etc/a.conf', '/etc/b.conf'],
	);
	assert.deepEqual(unitFilesOf('FragmentPath=\nDropInPaths=\n'), []);
	// An unreadable answer says nothing.
	assert.equal(unitLacksIsolation(''), false);
	assert.equal(unitLacksIsolation('OOMPolicy=stop\n'), false);
});

// @covers server-resource-isolation: A server whose unit lacks isolation asks for it to be repaired
test('a system unit without isolation asks the helper, even with the host /tmp', async (t) => {
	const h = await harness(t, {
		mountinfoFile: 'shared-tmp.txt',
		cgroup: SYSTEM_UNIT_CGROUP,
		show: 'OOMPolicy=stop\nDelegate=no\n',
	});
	assert.equal(await requestUnitRepairIfNeeded(h.dependencies), 'requested');
	assert.deepEqual(h.shown, ['terminay-server.service']);
	assert.notEqual(await h.requested(), undefined);
	assert.match(h.diagnostics.join('\n'), /killed for memory/u);
	assert.doesNotMatch(h.diagnostics.join('\n'), /private \/tmp/u);
	// Once per boot, as for /tmp.
	assert.equal(await requestUnitRepairIfNeeded(h.dependencies), 'needed');
});

// @covers server-resource-isolation: A server whose unit lacks isolation asks for it to be repaired
test('a system unit with isolation, or a server outside it, does nothing', async (t) => {
	const isolated = await harness(t, {
		mountinfoFile: 'shared-tmp.txt',
		cgroup: SYSTEM_UNIT_CGROUP,
	});
	assert.equal(
		await requestUnitRepairIfNeeded(isolated.dependencies),
		'not-needed',
	);
	const userScope = await harness(t, {
		mountinfoFile: 'shared-tmp.txt',
		show: 'OOMPolicy=stop\nDelegate=no\n',
	});
	assert.equal(
		await requestUnitRepairIfNeeded(userScope.dependencies),
		'not-needed',
	);
	assert.deepEqual(userScope.shown, []);
	assert.equal(await userScope.requested(), undefined);
});
