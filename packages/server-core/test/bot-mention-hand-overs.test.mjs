import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BotMentionHandOvers } from '../dist/botService/mentions.js';

// The ordered hand-over from a host bot to the bots a message mentions
// (bot-mentions), driven by a fake host. No deadlines (ADR-0178).

const HOST = 'host00000000';
const A = { botId: 'aaaa00000000', name: 'Ada' };
const B = { botId: 'bbbb00000000', name: 'Bo' };
const C = { botId: 'cccc00000000', name: 'Cy' };
const MSG = 'a'.repeat(24);
const MSG2 = 'b'.repeat(24);

function fakeHost() {
	const sessions = new Map();
	const h = {
		sessions,
		dispatches: new Map(),
		unreachableBots: new Map(),
		failStart: new Set(),
		/** Executions whose reply is in the thread. */
		replies: new Set(),
		started: [],
		notices: [],
		session: (id) => sessions.get(id),
		dispatch: (_host, messageId) => h.dispatches.get(messageId),
		unreachable: (botId) => h.unreachableBots.get(botId) ?? null,
		replied: (_host, _thread, ids) => ids.some((id) => h.replies.has(id)),
		start: async (botId, origin, reservedId) => {
			if (h.failStart.has(botId))
				throw Object.assign(new Error('Bot execution queue is full'), {
					code: 'busy',
				});
			h.started.push({ botId, origin, reservedId });
			sessions.set(reservedId, { id: reservedId, botId, state: 'running' });
		},
		notice: async (hostId, threadId, text) => {
			h.notices.push({ hostId, threadId, text });
		},
		error: (e) => {
			throw e;
		},
	};
	return h;
}
function setup(t, root = mkdtempSync(join(tmpdir(), 'bot-mentions-'))) {
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const host = fakeHost();
	const handOvers = new BotMentionHandOvers(root, host);
	const end = async (id, state = 'completed') => {
		const record = { ...host.sessions.get(id), state };
		host.sessions.set(id, record);
		handOvers.ended(record);
		await handOvers.poke(HOST);
	};
	const hostRuns = async (
		messageId = MSG,
		id = 'host-exec-' + messageId.slice(0, 4),
	) => {
		host.sessions.set(id, { id, botId: HOST, state: 'running' });
		host.dispatches.set(messageId, { state: 'started', executionId: id });
		await handOvers.poke(HOST);
		return id;
	};
	return { root, host, handOvers, end, hostRuns };
}

// @covers bot-mentions: Mentioned bots run after the host, one at a time
test('the host goes first, then each mentioned bot in order, one after another', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.host.dispatches.set(MSG, { state: 'pending' });
	s.handOvers.start(HOST, MSG, MSG, [A, B], []);
	await s.handOvers.poke(HOST);
	assert.deepEqual(
		s.host.started,
		[],
		'nothing starts while the host is pending',
	);
	assert.deepEqual(s.handOvers.waiting(HOST, MSG), [A.botId, B.botId]);
	const hostId = await s.hostRuns();
	assert.deepEqual(s.host.started, [], 'nothing starts while the host runs');
	assert.equal(s.handOvers.holding(hostId).threadId, MSG);
	await s.end(hostId);
	assert.deepEqual(
		s.host.started.map((x) => x.botId),
		[A.botId],
	);
	assert.deepEqual(s.host.started[0].origin, {
		kind: 'mention',
		hostBotId: HOST,
		messageId: MSG,
		threadId: MSG,
	});
	assert.deepEqual(s.handOvers.waiting(HOST, MSG), [B.botId]);
	await s.end(s.host.started[0].reservedId, 'failed');
	assert.deepEqual(
		s.host.started.map((x) => x.botId),
		[A.botId, B.botId],
		'a failed execution still hands over',
	);
	await s.end(s.host.started[1].reservedId);
	assert.deepEqual(s.handOvers.waiting(HOST, MSG), []);
	assert.equal(s.host.notices.length, 0);
});

// @covers bot-mentions: Mentioned bots run after the host, one at a time
test('a host whose dispatch failed hands over at once', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.host.dispatches.set(MSG, { state: 'failed' });
	s.handOvers.start(HOST, MSG, MSG, [A], []);
	await s.handOvers.poke(HOST);
	assert.deepEqual(
		s.host.started.map((x) => x.botId),
		[A.botId],
	);
});

// @covers bot-mentions: Mentioned bots run after the host, one at a time
// @covers bot-mentions: A bot that cannot be reached
test('an unreachable or failing bot is noticed in the thread and the next one is asked', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.host.unreachableBots.set(A.botId, 'it is disabled');
	s.host.failStart.add(B.botId);
	s.handOvers.start(HOST, MSG, 'c'.repeat(24), [A, B, C], []);
	await s.end(await s.hostRuns());
	assert.deepEqual(
		s.host.notices.map((n) => [n.threadId, n.text]),
		[
			['c'.repeat(24), 'Ada could not be reached: it is disabled.'],
			['c'.repeat(24), 'Bo could not be reached: it is busy.'],
		],
	);
	assert.deepEqual(
		s.host.started.map((x) => x.botId),
		[C.botId],
	);
});

// @covers bot-mentions: A bot that cannot be reached
test('mentions past the limit are noticed once the hand-over ends', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.handOvers.start(HOST, MSG, MSG, [A], [B, C]);
	await s.end(await s.hostRuns());
	assert.equal(s.host.notices.length, 0, 'not before the last bot ends');
	await s.end(s.host.started[0].reservedId);
	assert.deepEqual(
		s.host.notices.map((n) => n.text),
		['Bo and Cy were not reached, because the message named too many bots.'],
	);
});

// @covers bot-mentions: Cancelling a hand-over
test('a stopped host asks no one and says so in the thread', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.handOvers.start(HOST, MSG, MSG, [A, B], []);
	const hostId = await s.hostRuns();
	s.handOvers.userStopped(hostId);
	await s.end(hostId, 'cancelled');
	assert.deepEqual(s.host.started, []);
	assert.deepEqual(
		s.host.notices.map((n) => n.text),
		[
			'Ada and Bo were not asked, because you stopped the session they were waiting for.',
		],
	);
	assert.deepEqual(s.handOvers.waiting(HOST, MSG), []);
});

// @covers bot-mentions: Cancelling a hand-over
test('a deleted message, a cleared channel or a deleted host ends its hand-over', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.handOvers.start(HOST, MSG, MSG, [A], []);
	s.handOvers.start(HOST, MSG2, MSG2, [B], []);
	const first = await s.hostRuns(MSG);
	await s.hostRuns(MSG2);
	s.host.dispatches.delete(MSG);
	await s.end(first);
	assert.deepEqual(s.host.started, [], 'the deleted message asks no one');
	assert.deepEqual(s.handOvers.waiting(HOST, MSG), []);
	s.handOvers.clear(HOST);
	assert.deepEqual(s.handOvers.waiting(HOST, MSG2), []);
	s.handOvers.start(HOST, MSG, MSG, [A], []);
	s.handOvers.removeBot(HOST);
	assert.deepEqual(s.handOvers.waiting(HOST, MSG), []);
});

// @covers bot-mentions: Releasing a hand-over early
test('release lets the next bot start while the holder keeps running, once', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.handOvers.start(HOST, MSG, MSG, [A, B], []);
	const hostId = await s.hostRuns();
	assert.equal(await s.handOvers.release('nobody'), false);
	assert.equal(await s.handOvers.release(hostId), true);
	assert.deepEqual(
		s.host.started.map((x) => x.botId),
		[A.botId],
	);
	assert.equal(s.host.sessions.get(hostId).state, 'running');
	assert.equal(
		await s.handOvers.release(hostId),
		false,
		'a second call changes nothing',
	);
	await s.end(hostId);
	assert.deepEqual(
		s.host.started.map((x) => x.botId),
		[A.botId],
		"the host's end does not skip Ada",
	);
});

// @covers bot-mentions: Editing a message with mentions
test('an edit drops bots not yet asked, adds new ones, and never asks a bot twice', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.handOvers.start(HOST, MSG, MSG, [A, B], []);
	await s.end(await s.hostRuns());
	assert.deepEqual(
		s.host.started.map((x) => x.botId),
		[A.botId],
	);
	s.handOvers.edited(HOST, MSG, [A, C], []);
	await s.handOvers.poke(HOST);
	assert.deepEqual(s.handOvers.waiting(HOST, MSG), [C.botId]);
	await s.end(s.host.started[0].reservedId);
	assert.deepEqual(
		s.host.started.map((x) => x.botId),
		[A.botId, C.botId],
	);
});

// @covers bot-mentions: Hand-overs survive a restart
test('a restart neither repeats a dispatched bot nor skips an undispatched one', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.handOvers.start(HOST, MSG, MSG, [A, B], []);
	await s.end(await s.hostRuns());
	const reservedA = s.host.started[0].reservedId;

	// The server stops; Ada's execution survives the restart (recorded).
	s.handOvers.stop();
	const again = fakeHost();
	again.sessions.set(reservedA, {
		id: reservedA,
		botId: A.botId,
		state: 'running',
	});
	again.dispatches.set(MSG, {
		state: 'started',
		executionId: 'host-exec-aaaa',
	});
	const reloaded = new BotMentionHandOvers(s.root, again);
	await reloaded.poke(HOST);
	assert.deepEqual(again.started, [], 'nothing advances before reconciliation');
	await reloaded.reconcile();
	assert.deepEqual(again.started, [], 'Ada is not started twice');
	assert.deepEqual(reloaded.waiting(HOST, MSG), [B.botId]);
	again.sessions.set(reservedA, {
		id: reservedA,
		botId: A.botId,
		state: 'completed',
	});
	await reloaded.poke(HOST);
	assert.deepEqual(
		again.started.map((x) => x.botId),
		[B.botId],
	);
});

// @covers bot-mentions: Hand-overs survive a restart
test('a reservation whose execution never started is started under the same ID', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.host.start = async () => {
		// The server stops between reserving the ID and creating the record.
		s.handOvers.stop();
		throw new Error('server stopped');
	};
	s.handOvers.start(HOST, MSG, MSG, [A], []);
	await s.end(await s.hostRuns());
	const again = fakeHost();
	again.dispatches.set(MSG, { state: 'started', executionId: 'gone' });
	const reloaded = new BotMentionHandOvers(s.root, again);
	await reloaded.reconcile();
	assert.equal(again.started.length, 1);
	assert.equal(again.started[0].botId, A.botId);
	assert.match(again.started[0].reservedId, /^[a-f0-9]{24}$/);
});

/** Run a started mentioned bot to its end, replying in the thread or not. */
const answer = async (s, index, { reply = true, state = 'completed' } = {}) => {
	const { reservedId } = s.host.started[index];
	if (reply) s.host.replies.add(reservedId);
	await s.end(reservedId, state);
};
const askedBots = (host) => host.started.map((x) => x.botId);

// @covers bot-mentions: The host answers last
test('the host runs once more after every mentioned bot has ended', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	const thread = 'c'.repeat(24);
	s.handOvers.start(HOST, MSG, thread, [A, B], []);
	await s.end(await s.hostRuns());
	await answer(s, 0);
	assert.deepEqual(askedBots(s.host), [A.botId, B.botId], 'not after Ada');
	await answer(s, 1);
	assert.deepEqual(askedBots(s.host), [A.botId, B.botId, HOST]);
	assert.deepEqual(s.host.started[2].origin, {
		kind: 'mention-replies',
		messageId: MSG,
		threadId: thread,
	});
	assert.match(s.host.started[2].reservedId, /^[a-f0-9]{24}$/);
	await s.end(s.host.started[2].reservedId);
	assert.equal(s.host.started.length, 3, 'nothing follows the closing turn');
	assert.deepEqual(s.host.notices, []);
});

// @covers bot-mentions: The host answers last
test('the host is not run again when no mentioned bot replied', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.handOvers.start(HOST, MSG, MSG, [A], []);
	await s.end(await s.hostRuns());
	await answer(s, 0, { reply: false });
	assert.deepEqual(askedBots(s.host), [A.botId]);
});

// @covers bot-mentions: The host answers last
test('a bot that replied and failed, or a host that could not start, still gets a closing turn', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.host.dispatches.set(MSG, { state: 'failed' });
	s.handOvers.start(HOST, MSG, MSG, [A], []);
	await s.handOvers.poke(HOST);
	await answer(s, 0, { state: 'failed' });
	assert.deepEqual(askedBots(s.host), [A.botId, HOST]);
});

// @covers bot-mentions: The host answers last
test('the closing turn waits for an execution that was released early', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.handOvers.start(HOST, MSG, MSG, [A], []);
	const hostId = await s.hostRuns();
	await s.handOvers.release(hostId);
	await answer(s, 0);
	assert.deepEqual(askedBots(s.host), [A.botId], 'the host is still running');
	assert.deepEqual(s.handOvers.waiting(HOST, MSG), []);
	assert.equal(s.handOvers.holding(hostId), undefined);
	assert.equal(await s.handOvers.release(hostId), false);
	await s.end(hostId);
	assert.deepEqual(askedBots(s.host), [A.botId, HOST]);
});

// @covers bot-mentions: The host answers last
test('a closing turn that cannot start is recorded in the thread', async (t) => {
	for (const [refuse, why] of [
		[(h) => h.unreachableBots.set(HOST, 'it is disabled'), 'it is disabled'],
		[(h) => h.failStart.add(HOST), 'it is busy'],
	]) {
		const s = setup(t);
		await s.handOvers.reconcile();
		refuse(s.host);
		s.handOvers.start(HOST, MSG, MSG, [A], []);
		await s.end(await s.hostRuns());
		await answer(s, 0);
		assert.deepEqual(askedBots(s.host), [A.botId]);
		assert.deepEqual(
			s.host.notices.map((n) => n.text),
			[`The replies were not handed back to this bot: ${why}.`],
		);
	}
});

// @covers bot-mentions: The host answers last
test('a restart neither loses nor repeats the closing turn', async (t) => {
	for (const created of [false, true]) {
		const s = setup(t);
		await s.handOvers.reconcile();
		s.handOvers.start(HOST, MSG, MSG, [A], []);
		await s.end(await s.hostRuns());
		let reserved;
		s.host.start = async (_bot, _origin, id) => {
			reserved = id;
			s.handOvers.stop();
			throw new Error('server stopped');
		};
		await answer(s, 0);
		assert.ok(reserved);
		const again = fakeHost();
		again.dispatches.set(MSG, { state: 'started', executionId: 'gone' });
		if (created)
			again.sessions.set(reserved, {
				id: reserved,
				botId: HOST,
				state: 'interrupted',
			});
		const reloaded = new BotMentionHandOvers(s.root, again);
		await reloaded.reconcile();
		await reloaded.poke(HOST);
		assert.deepEqual(
			again.started.map((x) => x.reservedId),
			created ? [] : [reserved],
		);
	}
});

// @covers bot-mentions: Cancelling a hand-over
test('stopping any execution the closing turn waits for cancels it', async (t) => {
	for (const stopHost of [false, true]) {
		const s = setup(t);
		await s.handOvers.reconcile();
		s.handOvers.start(HOST, MSG, MSG, [A], [B]);
		const hostId = await s.hostRuns();
		await s.handOvers.release(hostId);
		const guest = s.host.started[0].reservedId;
		s.host.replies.add(guest);
		const stopped = stopHost ? hostId : guest;
		s.handOvers.userStopped(stopped);
		await s.end(stopped, 'stopped');
		await s.end(stopHost ? guest : hostId);
		assert.deepEqual(askedBots(s.host), [A.botId]);
		assert.deepEqual(
			s.host.notices.map((n) => n.text),
			['Bo was not reached, because the message named too many bots.'],
			'only the overflow is recorded',
		);
	}
});

// @covers bot-mentions: Cancelling a hand-over
test('stopping an execution that already ended cancels nothing', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.handOvers.start(HOST, MSG, MSG, [A], []);
	const hostId = await s.hostRuns();
	await s.end(hostId);
	s.handOvers.userStopped(hostId);
	await answer(s, 0);
	assert.deepEqual(askedBots(s.host), [A.botId, HOST]);
});

// @covers bot-mentions: Cancelling a hand-over
test('a deleted message, a cleared channel or a deleted host gets no closing turn', async (t) => {
	for (const cancel of [
		(s) => s.host.dispatches.delete(MSG),
		(s) => s.handOvers.clear(HOST),
		(s) => s.handOvers.removeBot(HOST),
	]) {
		const s = setup(t);
		await s.handOvers.reconcile();
		s.handOvers.start(HOST, MSG, MSG, [A], []);
		await s.end(await s.hostRuns());
		cancel(s);
		await answer(s, 0);
		assert.deepEqual(askedBots(s.host), [A.botId]);
		assert.deepEqual(s.host.notices, []);
	}
});

// @covers bot-mentions: Cancelling a hand-over
test('a message deleted while its closing turn starts ends silently', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.handOvers.start(HOST, MSG, MSG, [A], []);
	await s.end(await s.hostRuns());
	s.host.start = async () => {
		s.host.dispatches.delete(MSG);
		throw new Error('Message not found');
	};
	await answer(s, 0);
	assert.deepEqual(s.host.notices, []);
});

// @covers bot-mentions: Editing a message with mentions
test('an edit after the last turn asks no one and keeps the closing turn', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.handOvers.start(HOST, MSG, MSG, [A], []);
	const hostId = await s.hostRuns();
	await s.handOvers.release(hostId);
	await answer(s, 0);
	s.handOvers.edited(HOST, MSG, [C], []);
	await s.end(hostId);
	assert.deepEqual(askedBots(s.host), [A.botId, HOST]);
});

// @covers bot-mentions: The host answers last
test('the closing turn waits for a mentioned bot that released its place', async (t) => {
	const s = setup(t);
	await s.handOvers.reconcile();
	s.handOvers.start(HOST, MSG, MSG, [A, B], []);
	await s.end(await s.hostRuns());
	const ada = s.host.started[0].reservedId;
	await s.handOvers.release(ada);
	await answer(s, 1);
	assert.deepEqual(askedBots(s.host), [A.botId, B.botId], 'Ada still runs');
	await s.end(ada);
	assert.deepEqual(askedBots(s.host), [A.botId, B.botId, HOST]);
});

// @covers bot-mentions: Cancelling a hand-over
test('a host cleared or deleted while a turn is starting records nothing', async (t) => {
	for (const cancel of ['clear', 'removeBot'])
		for (const closing of [false, true])
			for (const refused of [false, true]) {
				const s = setup(t);
				await s.handOvers.reconcile();
				s.handOvers.start(HOST, MSG, MSG, [A, B], [C]);
				const hostId = await s.hostRuns();
				const start = s.host.start;
				const cancelling = async (...args) => {
					s.handOvers[cancel](HOST);
					if (refused) throw new Error('This bot is being deleted.');
					return start(...args);
				};
				if (!closing) s.host.start = cancelling;
				await s.end(hostId);
				if (closing) {
					await answer(s, 0);
					s.host.start = cancelling;
					await answer(s, 1);
				}
				const asked = s.host.started.length;
				await s.handOvers.poke(HOST);
				assert.deepEqual(s.host.notices, []);
				assert.equal(s.host.started.length, asked, 'nothing follows');
				assert.deepEqual(s.handOvers.waiting(HOST, MSG), []);
			}
});
