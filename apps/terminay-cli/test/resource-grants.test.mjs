import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { installLayout } from '../dist/layout.js';
import {
	installResourceGrants,
	removeResourceGrants,
	renderServiceGrants,
	renderSliceGrants,
} from '../dist/resourceGrants.js';

const GiB = 1024 ** 3;
const UNIT = '[Service]\nKillSignal=SIGTERM\nKillMode=process\nDelegate=cpu memory pids\nDelegateSubgroup=server\n';

/** A relocated system install with a service unit, and what was asked of systemd. */
async function machine(t, { unit = UNIT, scope = 'system', memoryBytes = 24 * GiB } = {}) {
	const root = await mkdtemp(join(tmpdir(), 'terminay-grants-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const layout = installLayout(scope, join(root, 'home'), join(root, 'root'));
	await mkdir(dirname(layout.unitPath), { recursive: true });
	if (unit !== undefined && unit !== null) await writeFile(layout.unitPath, unit);
	const units = dirname(layout.unitPath);
	const state = { reloads: 0, lines: [], failReload: false, stale: false };
	const systemd = {
		daemonReload: async () => {
			state.reloads += 1;
			if (state.failReload) throw new Error('reload refused');
			state.stale = false;
		},
		needsDaemonReload: async (units) => {
			assert.deepEqual(units, ['terminay-server.service', 'system.slice']);
			return state.stale;
		},
	};
	return {
		layout,
		units,
		state,
		service: join(units, 'terminay-server.service.d/00-terminay.conf'),
		slice: join(units, 'system.slice.d/00-terminay.conf'),
		install: (options = {}) =>
			installResourceGrants({ layout, systemd, uid: 0, memoryBytes, write: (line) => state.lines.push(line), ...options }),
	};
}
const settings = async (path) =>
	(await readFile(path, 'utf8').catch(() => '')).split('\n').filter((line) => line !== '' && !line.startsWith('#'));

// @covers daemon-cli: System install grants the server memory and disk priority
test('root at system scope writes both drop-ins once and reloads systemd', async (t) => {
	const host = await machine(t);
	const umask = process.umask(0o077);
	await host.install().finally(() => process.umask(umask));
	assert.equal((await stat(dirname(host.slice))).mode & 0o777, 0o755, "whatever root's umask");
	assert.deepEqual(await settings(host.service), ['[Service]', 'MemoryLow=1610612736', 'IOWeight=1000', 'Delegate=io']);
	assert.deepEqual(await settings(host.slice), ['[Slice]', 'MemoryLow=1610612736']);
	assert.equal((await stat(host.slice)).mode & 0o777, 0o644);
	assert.deepEqual(await readdir(dirname(host.slice)), ['00-terminay.conf'], 'no temporary file is left');
	assert.equal(host.state.reloads, 1);
	assert.match(host.state.lines.join('\n'), /Reserved memory and disk priority/u);

	await host.install();
	assert.equal(host.state.reloads, 1, 'already right: no reload');
	assert.equal(host.state.lines.length, 1, 'and nothing said');

	const small = await machine(t, { memoryBytes: 2 * GiB });
	await small.install();
	assert.ok((await settings(small.service)).includes('MemoryLow=322122547'));
	assert.ok((await settings(small.slice)).includes('MemoryLow=322122547'));
});

// @covers daemon-cli: System install grants the server memory and disk priority
test('no root, no service unit, or user scope: nothing is written', async (t) => {
	for (const [options, call] of [
		[{}, { uid: 1000 }],
		[{ unit: null }, {}],
		[{ scope: 'user' }, {}],
	]) {
		const host = await machine(t, options);
		const before = await readdir(host.units);
		await host.install(call);
		assert.deepEqual(await readdir(host.units), before);
		assert.equal(host.state.reloads, 0);
		assert.deepEqual(host.state.lines, []);
	}
});

// @covers daemon-cli: Resource grants yield to the operator and never block a command
test('what the operator set is left out, and io is only added to a list that has cpu', () => {
	const service = (unit) => renderServiceGrants(unit, 24 * GiB);
	assert.doesNotMatch(service(`${UNIT}MemoryLow=2G\n`), /^MemoryLow=/mu);
	assert.match(service(`${UNIT}#MemoryLow=2G\n`), /^MemoryLow=/mu, 'a comment sets nothing');
	assert.doesNotMatch(service(`${UNIT}IOWeight=50\n`), /^IOWeight=/mu);
	assert.equal(service('[Service]\nMemoryLow = 2G\n IOWeight\t= 50\n'), '', 'systemd allows spaces around =');
	for (const [delegate, adds] of [
		['Delegate=cpu memory pids', true],
		['Delegate=cpu io memory pids', false],
		['Delegate = cpu memory pids', true],
		['Delegate=cpuset memory', false],
		['Delegate=yes', false],
		['Delegate=no', false],
		['Delegate=cpu memory pids\nDelegate=no', false],
		['Delegate=io\nDelegate=cpu memory pids', false],
		['Delegate=yes\nDelegate=cpu', false],
		['Delegate=io\nDelegate=\nDelegate=cpu memory', true],
		['Delegate=cpu memory pids\nDelegate=memory', true],
		['', false],
	])
		assert.equal(/^Delegate=io$/mu.test(service(`[Service]\n${delegate}\n`)), adds, delegate);
	assert.equal(service('[Service]\nMemoryLow=0\nIOWeight=100\nDelegate=no\n'), '');
	assert.equal(renderSliceGrants('[Slice]\nMemoryLow=1G\n', 24 * GiB), '');
});

// @covers daemon-cli: Resource grants yield to the operator and never block a command
test('a slice file the operator adds later takes our drop-in away', async (t) => {
	const host = await machine(t);
	await host.install();
	await writeFile(join(host.units, 'system.slice'), '[Slice]\nMemoryLow=4G\n');
	await host.install();
	assert.deepEqual(await readdir(host.units), ['system.slice', 'terminay-server.service', 'terminay-server.service.d']);
	assert.equal(host.state.reloads, 2);

	// An empty one is something too.
	await mkdir(dirname(host.slice));
	await writeFile(host.slice, '');
	await host.install();
	assert.equal((await readdir(host.units)).includes('system.slice.d'), false);
});

// @covers daemon-cli: Resource grants yield to the operator and never block a command
test('a unit without delegation is not given a partial one, which would hide it from repair', async (t) => {
	const host = await machine(t, { unit: '[Service]\nKillMode=process\n' });
	await host.install();
	assert.deepEqual(await settings(host.service), ['[Service]', 'MemoryLow=1610612736', 'IOWeight=1000']);
});

// @covers daemon-cli: Resource grants yield to the operator and never block a command
test('a drop-in that cannot be written, or a reload that fails, is a warning', async (t) => {
	const blocked = await machine(t);
	await writeFile(dirname(blocked.service), 'a file where the directory goes');
	await blocked.install();
	assert.match(blocked.state.lines.join('\n'), /^Warning: memory and disk priority/u);
	assert.equal(blocked.state.reloads, 1, 'the slice drop-in that was written is loaded');

	const unloaded = await machine(t);
	unloaded.state.failReload = true;
	await unloaded.install();
	assert.match(unloaded.state.lines.join('\n'), /^Warning: .*reload refused/u);

	// The next run finds the files right, and systemd still without them.
	Object.assign(unloaded.state, { failReload: false, stale: true });
	await unloaded.install();
	assert.equal(unloaded.state.reloads, 2);
});

// @covers daemon-cli: Uninstall removes the resource grants
test('removal takes our files only', async (t) => {
	const host = await machine(t);
	await host.install();
	await writeFile(join(dirname(host.slice), 'mine.conf'), '[Slice]\nCPUWeight=200\n');
	await removeResourceGrants(host.layout, assert.fail);
	assert.deepEqual(await readdir(dirname(host.slice)), ['mine.conf']);
	assert.deepEqual(await readdir(host.units), ['system.slice.d', 'terminay-server.service'], 'our empty directory goes too');
	await removeResourceGrants(host.layout, assert.fail);
});

// @covers daemon-cli: Uninstall removes the resource grants
test('a drop-in that cannot be removed is named, and the other still goes', async (t) => {
	const host = await machine(t);
	await host.install();
	await rm(dirname(host.service), { recursive: true });
	await writeFile(dirname(host.service), 'a file where the directory goes');
	const lines = [];
	await removeResourceGrants(host.layout, (line) => lines.push(line));
	assert.equal(lines.length, 1);
	assert.ok(lines[0].startsWith(`Warning: ${host.service} could not be removed`));
	assert.equal((await readdir(host.units)).includes('system.slice.d'), false);
});
