import assert from 'node:assert/strict';
import test from 'node:test';
import {
	BOT_WATCH_EMPTY_ENDS,
	keepBotWatch,
} from '../../protocol/dist/index.js';
import { BotFilesService } from '../dist/botService/index.js';
import { botId, fakeDriver } from './fixtures/bot-driver.mjs';
import { fakeFilesHelper } from './fixtures/bot-files-fake-helper.mjs';

async function fixture(t) {
	const driver = fakeDriver();
	driver.resources.set('image:terminay-bot:local', {});
	const helpers = [];
	driver.stream = () => {
		const helper = fakeFilesHelper();
		helpers.push(helper);
		return helper.child;
	};
	const service = new BotFilesService('server', {
		engine: async () => driver,
		protectedPaths: () => [],
	});
	t.after(() => service.close());
	const view = await service.acquire(botId);
	t.after(() => view.close());
	return { service, view, helper: helpers[0] };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const within = (promise, ms, what) =>
	Promise.race([
		promise,
		new Promise((_, reject) =>
			setTimeout(() => reject(new Error(`${what} within ${ms} ms`)), ms),
		),
	]);
const event = (id) => ({ id, event: { kind: 'changed' } });

// @covers bot-environment: A Files watch survives bursts of changes
test('a burst of file events larger than the flow credit leaves the watch delivering changes', async (t) => {
	const { view, helper } = await fixture(t);
	let changes = 0;
	const stop = await view.watch(['.'], () => changes++);
	const [watch] = helper.watches();
	// Fifty inotify events in one read, far past the five-message credit.
	helper.send(...Array.from({ length: 50 }, () => event(watch)));
	await settle();
	assert.ok(changes >= 1, 'the burst is reported as a change');
	assert.ok(
		changes <= 2,
		`the burst joins into one or two changes, not ${changes}`,
	);
	assert.equal(
		helper.requests.some((m) => m.op === 'cancel' && m.target === watch),
		false,
		'the host does not cancel the watch after the burst',
	);
	// A later change still reaches the caller.
	const before = changes;
	helper.send(event(watch));
	await settle();
	assert.equal(changes, before + 1, 'a change after the burst is delivered');
	stop();
});

test('requests other than watches keep the five-message flow credit', async (t) => {
	const { view, helper } = await fixture(t);
	helper.onRequest = (m) => {
		if (m.op !== 'read') return false;
		helper.send(
			...Array.from({ length: 7 }, () => ({ id: m.id, chunk: 'YQ==' })),
		);
		return true;
	};
	await assert.rejects(async () => {
		for await (const _chunk of view.read('large')) await settle();
	}, /flow credit/);
});

// @covers bot-environment: An ended Files watch is watched again
test('a watch the helper ends is reported to the caller so it can watch again', async (t) => {
	const { view, helper } = await fixture(t);
	let ended;
	const end = new Promise((resolve) => (ended = resolve));
	const stop = await view.watch(['.'], () => undefined, undefined, ended);
	const [watch] = helper.watches();
	helper.send({ id: watch, error: 'watch-ended' });
	await within(end, 2000, 'the watch end is reported');
	stop();
});

// @covers bot-environment: A Files watch stops being watched again when it cannot stay up
test('stopping, aborting, closing the view or the helper stopping is never reported as an end', async (t) => {
	const { view, service } = await fixture(t);
	let endings = 0;
	const ended = () => endings++;
	const stop = await view.watch(['.'], () => undefined, undefined, ended);
	stop();
	const abort = new AbortController();
	await view.watch(['.'], () => undefined, abort.signal, ended);
	abort.abort();
	await view.watch(['.'], () => undefined, undefined, ended);
	await settle();
	await service.closeBot(botId);
	await settle();
	assert.equal(endings, 0);
	const other = await fixture(t);
	await other.view.watch(['.'], () => undefined, undefined, ended);
	other.view.close();
	await settle();
	assert.equal(endings, 0);
});

test('a change listener that throws does not end the watch', async (t) => {
	const { view, helper } = await fixture(t);
	let changes = 0;
	let endings = 0;
	await view.watch(
		['.'],
		() => {
			changes++;
			throw new Error('listener failed');
		},
		undefined,
		() => endings++,
	);
	const [watch] = helper.watches();
	helper.send(event(watch));
	await settle();
	helper.send(event(watch));
	await settle();
	assert.equal(changes, 2);
	assert.equal(endings, 0);
});

// @covers bot-environment: An ended Files watch is watched again
test('the Memories watch watches again after the helper ends it, then reads again', async (t) => {
	const { view, helper } = await fixture(t);
	let changes = 0;
	const stop = keepBotWatch(
		(change, ended) => view.watch(['memories'], change, undefined, ended),
		() => changes++,
	);
	await settle();
	const [first] = helper.watches();
	helper.send({ id: first, error: 'watch-ended' });
	await settle();
	const [, second] = helper.watches();
	assert.ok(second, 'memories are watched again');
	assert.equal(changes, 1, 'memories are read again once watched again');
	helper.send(event(second));
	await settle();
	assert.equal(changes, 2, 'a later memory is reported');
	stop();
	await settle();
	assert.ok(
		helper.requests.some((m) => m.op === 'cancel' && m.target === second),
		'stopping ends the new watch',
	);
});

// @covers bot-environment: A Files watch stops being watched again when it cannot stay up
test('watching again stops after five ends in a row with no change, and a change restarts the count', async (t) => {
	const { view, helper } = await fixture(t);
	const stop = keepBotWatch(
		(change, ended) => view.watch(['memories'], change, undefined, ended),
		() => undefined,
	);
	t.after(stop);
	await settle();
	const endLatest = async () => {
		helper.send({ id: helper.watches().at(-1), error: 'watch-ended' });
		await settle();
	};
	for (let i = 0; i < BOT_WATCH_EMPTY_ENDS - 1; i++) await endLatest();
	assert.equal(helper.watches().length, BOT_WATCH_EMPTY_ENDS);
	helper.send(event(helper.watches().at(-1)));
	await settle();
	for (let i = 0; i < BOT_WATCH_EMPTY_ENDS - 1; i++) await endLatest();
	assert.equal(
		helper.watches().length,
		2 * BOT_WATCH_EMPTY_ENDS - 1,
		'a delivered change restarted the count',
	);
	await endLatest();
	assert.equal(
		helper.watches().length,
		2 * BOT_WATCH_EMPTY_ENDS - 1,
		'the fifth end in a row is not watched again',
	);
});

// @covers bot-environment: A Files watch stops being watched again when it cannot stay up
test('watching again stops when it fails, and a watch opened after stop is closed', async (t) => {
	const { view, helper } = await fixture(t);
	let changes = 0;
	const stop = keepBotWatch(
		(change, ended) => view.watch(['memories'], change, undefined, ended),
		() => changes++,
	);
	t.after(stop);
	await settle();
	helper.refuseWatch = true;
	helper.send({ id: helper.watches()[0], error: 'watch-ended' });
	await settle();
	assert.equal(helper.watches().length, 2, 'one attempt to watch again');
	assert.equal(changes, 0, 'a failed watch reads nothing again');
	helper.refuseWatch = false;
	// Stop while the first watch is still being opened.
	let hold;
	helper.onRequest = (m) => {
		if (m.op !== 'watch') return false;
		hold = m.id;
		return true;
	};
	const late = keepBotWatch(
		(change, ended) => view.watch(['memories'], change, undefined, ended),
		() => undefined,
	);
	await settle();
	late();
	helper.send({ id: hold, ok: true });
	await settle();
	assert.ok(
		helper.requests.some((m) => m.op === 'cancel' && m.target === hold),
		'a watch that opens after stop is closed',
	);
});

// @covers bot-environment: A Files watch survives bursts of changes
test('a burst of memory writes leaves the Memories watch delivering changes', async (t) => {
	const { view, helper } = await fixture(t);
	let changes = 0;
	const stop = keepBotWatch(
		(change, ended) => view.watch(['memories'], change, undefined, ended),
		() => changes++,
	);
	t.after(stop);
	await settle();
	const [watch] = helper.watches();
	helper.send(...Array.from({ length: 40 }, () => event(watch)));
	await settle();
	assert.ok(changes >= 1 && changes <= 2, `burst gave ${changes} changes`);
	const before = changes;
	helper.send(event(watch));
	await settle();
	assert.equal(changes, before + 1, 'a memory written afterwards is reported');
	assert.equal(helper.watches().length, 1, 'the watch never ended');
});
