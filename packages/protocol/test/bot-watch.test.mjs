import assert from 'node:assert/strict';
import test from 'node:test';
import { BOT_WATCH_EMPTY_ENDS, keepBotWatch } from '../dist/index.js';

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

/** A watch whose opens the test resolves, ends and changes by hand. */
function watches() {
	const opened = [];
	const open = (changed, ended) =>
		new Promise((resolve, reject) => {
			opened.push({ changed, ended, resolve, reject, stops: 0 });
		});
	const resolve = (i) =>
		opened[i].resolve(() => {
			opened[i].stops++;
		});
	return { opened, open, resolve };
}

// @covers bot-environment: An ended Files watch is watched again
test('an end that arrives before the watch opens is followed by one new watch and no stale refresh', async () => {
	const w = watches();
	let changes = 0;
	const stop = keepBotWatch(w.open, () => changes++);
	w.opened[0].ended();
	w.opened[0].ended();
	w.resolve(0);
	await settle();
	assert.equal(w.opened.length, 2, 'one new watch, not two');
	assert.equal(w.opened[0].stops, 1, 'the ended watch is released');
	assert.equal(changes, 0, 'nothing refreshes until the new watch opens');
	w.opened[0].changed();
	assert.equal(changes, 0, 'a superseded watch reports nothing');
	w.resolve(1);
	await settle();
	assert.equal(changes, 1, 'the new watch refreshes once open');
	stop();
	assert.equal(w.opened[1].stops, 1, 'stop releases the live watch');
});

// @covers bot-environment: A Files watch stops being watched again when it cannot stay up
test('the fifth end that arrives before its watch opens stops without a refresh', async () => {
	const w = watches();
	let changes = 0;
	keepBotWatch(w.open, () => changes++);
	for (let i = 0; i < BOT_WATCH_EMPTY_ENDS; i++) {
		w.opened[i].ended();
		w.resolve(i);
		await settle();
	}
	assert.equal(w.opened.length, BOT_WATCH_EMPTY_ENDS);
	assert.equal(changes, 0);
});

test('only a failed first watch is reported as failed', async () => {
	const w = watches();
	const failures = [];
	keepBotWatch(
		w.open,
		() => undefined,
		(e) => failures.push(e),
	);
	w.opened[0].reject(new Error('first'));
	await settle();
	assert.deepEqual(
		failures.map((e) => e.message),
		['first'],
	);
	const again = watches();
	const later = [];
	keepBotWatch(
		again.open,
		() => undefined,
		(e) => later.push(e),
	);
	again.resolve(0);
	await settle();
	again.opened[0].ended();
	again.opened[1].reject(new Error('again'));
	await settle();
	assert.deepEqual(later, [], 'a failed re-watch stops quietly');
	const stopped = watches();
	const none = [];
	const stop = keepBotWatch(
		stopped.open,
		() => undefined,
		(e) => none.push(e),
	);
	stop();
	stopped.opened[0].reject(new Error('after stop'));
	await settle();
	assert.deepEqual(none, []);
});

test('a throwing listener never ends the watch', async () => {
	const w = watches();
	let changes = 0;
	keepBotWatch(w.open, () => {
		changes++;
		throw new Error('listener failed');
	});
	w.resolve(0);
	await settle();
	w.opened[0].changed();
	w.opened[0].ended();
	w.resolve(1);
	await settle();
	w.opened[1].changed();
	assert.equal(changes, 3);
	assert.equal(w.opened.length, 2);
});
