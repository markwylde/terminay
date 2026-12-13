import assert from 'node:assert/strict';
import test from 'node:test';
import {BotTurnQueue} from '../dist/botService/index.js';
const botId='abc123def456';
const item=(id,kind='chat')=>({botId,sessionId:id,origin:kind==='chat'?{kind}:{kind:'trigger',triggerId:id,triggerName:id,fireTime:0},prompt:id});
function fixture(){const runs=[],ends=new Map(),cancelled=[];const q=new BotTurnQueue({run:async i=>{runs.push(i);await new Promise((resolve,reject)=>ends.set(i.sessionId,{resolve,reject}));},suspend:async()=>assert.fail('No idle execution retention'),cancelled:i=>cancelled.push(i),changed(){},failure(){}});return {q,runs,ends,cancelled};}
const flush=()=>new Promise(r=>setImmediate(r));
// @covers bot-message-log: Shared resources and admission
// @covers terminay-bots: Bounded concurrent execution admission
test('four work executions leave one reserved user-message slot that is returned when a work slot frees',async()=>{const {q,runs,ends}=fixture();for(let n=0;n<4;n++)q.enqueue(item(`work${n}`,'trigger'));q.enqueue(item('waiting','trigger'));q.enqueue(item('correction'));assert.equal(runs.length,5);assert.equal(runs[4].coordinationOnly,true);ends.get('work0').resolve();await flush();assert.equal(runs[4].coordinationOnly,false,'the reserve execution moves into the freed work slot');assert.equal(runs.length,5,'the waiting trigger never takes the reserve');q.enqueue(item('second-correction'));assert.equal(runs.length,6);assert.equal(runs[5].sessionId,'second-correction');assert.equal(runs[5].coordinationOnly,true);ends.get('work1').resolve();await flush();assert.equal(runs[5].coordinationOnly,false);assert.equal(runs.length,6,'the trigger waits for an ordinary slot');ends.get('work2').resolve();await flush();assert.equal(runs[6].sessionId,'waiting');assert.equal(runs[6].coordinationOnly,false);for(const end of ends.values())end.resolve();await flush();});
test('waiting admission is bounded, copied, cancellable and trigger disable scoped',async()=>{const {q,cancelled,ends}=fixture();for(let n=0;n<5;n++)q.enqueue(item(`active${n}`));const input=item('waiting');q.enqueue(input);input.prompt='mutated';assert.equal(q.list(botId)[0].prompt,'waiting');assert.throws(()=>q.enqueue(item('waiting')),/full or blocked/);for(let n=0;n<19;n++)q.enqueue(item(`queued${n}`));assert.throws(()=>q.enqueue(item('overflow')),/full or blocked/);q.cancel(botId,q.list(botId)[0].id);assert.equal(cancelled.length,1);await q.block(botId);assert.equal(q.list(botId).length,0);for(const end of ends.values())end.resolve();await flush();});
test('a failure other than cleanup blocks admission at once until reconciliation resets the lane',async()=>{const {q,ends}=fixture();q.enqueue(item('bad'));ends.get('bad').reject(new Error('cleanup failed'));await flush();assert.throws(()=>q.enqueue(item('new')),/blocked/);assert.throws(()=>q.unblock(botId),/reconciled/);q.unblock(botId,true);q.enqueue(item('new'));ends.get('new').resolve();await flush();});
test('replacement reserves freed admission for the correction before unrelated queued work',async()=>{const {q,runs,ends}=fixture();for(let n=0;n<4;n++)q.enqueue(item(`work${n}`,'trigger'));q.enqueue(item('waiting','trigger'));q.enqueue(item('correction'));const release=q.reservePromotion(botId,'correction','work0');ends.get('work0').resolve();await flush();assert.equal(runs.length,5);assert.equal(q.promote(botId,'correction','work0'),true);release();assert.equal(runs.length,5);ends.get('correction').resolve();await flush();assert.equal(runs.at(-1).sessionId,'waiting');for(const end of ends.values())end.resolve();await flush();});
function counted() {
	const runs = [],
		ends = new Map(),
		cancelled = [],
		failures = [];
	const q = new BotTurnQueue({
		run: async (i) => {
			runs.push(i);
			return await new Promise((resolve, reject) =>
				ends.set(i.sessionId, { resolve, reject }),
			);
		},
		suspend: async () => {},
		cancelled: (i, reason) => cancelled.push({ id: i.sessionId, reason }),
		changed() {},
		failure: async (i, f) => failures.push({ id: i.sessionId, ...f }),
	});
	const failed = { cleanup: 'failed', error: new Error('kill timed out') };
	const ok = { cleanup: 'ok' };
	return { q, runs, ends, cancelled, failures, failed, ok };
}
test('two cleanup failures keep admitting and a confirmed cleanup resets the count', async () => {
	const r = counted();
	for (const id of ['a', 'b']) {
		r.q.enqueue(item(id));
		r.ends.get(id).resolve(r.failed);
		await flush();
	}
	assert.deepEqual(
		r.failures.map((f) => [f.id, f.cleanup, f.blocked]),
		[
			['a', true, false],
			['b', true, false],
		],
	);
	r.q.enqueue(item('c'));
	r.ends.get('c').resolve(r.ok);
	await flush();
	for (const id of ['d', 'e']) {
		r.q.enqueue(item(id));
		r.ends.get(id).resolve(r.failed);
		await flush();
	}
	r.q.enqueue(item('f'));
	assert.equal(r.runs.at(-1).sessionId, 'f');
	assert.ok(r.failures.every((f) => !f.blocked));
	r.ends.get('f').resolve(r.ok);
	await flush();
});
// @covers terminay-bots: Stopping a turn and closing an agent
test('the third consecutive cleanup failure blocks, cancels waiting work and needs reconciliation', async () => {
	const r = counted();
	for (const id of ['a', 'b', 'c', 'd', 'w1', 'w2', 'waiting'])
		r.q.enqueue(item(id, 'trigger'));
	for (const id of ['a', 'b', 'c']) {
		r.ends.get(id).resolve(r.failed);
		await flush();
	}
	assert.deepEqual(
		r.failures.map((f) => f.blocked),
		[false, false, true],
	);
	assert.ok(r.cancelled.some((c) => c.id === 'waiting'));
	assert.throws(() => r.q.enqueue(item('new')), /blocked/);
	assert.throws(() => r.q.unblock(botId), /reconciled/);
	// d, w1 and w2 started before the block; their confirmed cleanup must not unblock.
	for (const id of ['d', 'w1', 'w2']) r.ends.get(id).resolve(r.ok);
	await flush();
	assert.throws(() => r.q.enqueue(item('new')), /blocked/);
	r.q.unblock(botId, true);
	for (const id of ['x', 'y']) {
		r.q.enqueue(item(id));
		r.ends.get(id).resolve(r.failed);
		await flush();
	}
	r.q.enqueue(item('z'));
	assert.equal(r.runs.at(-1).sessionId, 'z');
	r.ends.get('z').resolve(r.ok);
	await flush();
});
test('consecutive means finish order across concurrent executions', async () => {
	const r = counted();
	for (const id of ['a', 'b', 'c']) r.q.enqueue(item(id, 'trigger'));
	r.ends.get('b').resolve(r.failed);
	await flush();
	r.ends.get('c').resolve(r.failed);
	await flush();
	r.ends.get('a').resolve(r.ok);
	await flush();
	for (const id of ['d', 'e']) {
		r.q.enqueue(item(id));
		r.ends.get(id).resolve(r.failed);
		await flush();
	}
	r.q.enqueue(item('f'));
	assert.ok(r.failures.every((f) => !f.blocked));
	r.ends.get('f').resolve(r.ok);
	await flush();
});
test('a failure hook that rejects does not wedge the lane', async (t) => {
	const logged = [];
	t.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
	const runs = [],
		ends = new Map();
	const q = new BotTurnQueue({
		run: async (i) => {
			runs.push(i);
			return await new Promise((resolve) => ends.set(i.sessionId, resolve));
		},
		suspend: async () => {},
		cancelled() {},
		changed() {},
		failure: async () => {
			throw new Error('store unavailable');
		},
	});
	q.enqueue(item('a'));
	ends.get('a')({ cleanup: 'failed', error: new Error('x') });
	await flush();
	await flush();
	assert.ok(logged.some((l) => l.includes('bot failure hook failed')));
	q.enqueue(item('b'));
	assert.equal(runs.at(-1).sessionId, 'b');
	ends.get('b')({ cleanup: 'ok' });
	await flush();
});
// ADR-0152: the remember slot.
const remembering = (id) => ({
	botId,
	sessionId: id,
	origin: { kind: 'remember', messageId: 'a'.repeat(24) },
	prompt: id,
});
const checkIn = (id) => ({
	botId,
	sessionId: id,
	origin: { kind: 'check-in', watchedSessionId: 'w'.repeat(24), runningMinutes: 15 },
	prompt: id,
});
// @covers terminay-bots: Bounded concurrent execution admission
test('a remember pass runs in its own slot while four work, one coordination and one check-in run', async () => {
	const { q, runs, ends } = fixture();
	for (let n = 0; n < 4; n++) q.enqueue(item(`work${n}`, 'trigger'));
	q.enqueue(item('correction'));
	q.enqueue(checkIn('check'));
	q.enqueue(item('waiting-trigger', 'trigger'));
	q.enqueue(remembering('remember'));
	const pass = runs.find((r) => r.sessionId === 'remember');
	assert.ok(pass, 'the remember pass starts at once');
	assert.equal(pass.coordinationOnly, false);
	assert.equal(runs.find((r) => r.sessionId === 'correction').coordinationOnly, true);
	assert.ok(!runs.some((r) => r.sessionId === 'waiting-trigger'));
	// It takes no work capacity and is not listed as ordinary waiting work.
	assert.deepEqual(q.list(botId).map((i) => i.sessionId), ['waiting-trigger']);
	assert.deepEqual(q.remembering(botId), []);
	for (const end of ends.values()) end.resolve();
	await flush();
	for (const end of ends.values()) end.resolve();
	await flush();
});
test('remember passes run one after another, in order, and never take or give up another slot', async () => {
	const { q, runs, ends } = fixture();
	for (const id of ['r1', 'r2', 'r3']) q.enqueue(remembering(id));
	assert.deepEqual(runs.map((r) => r.sessionId), ['r1']);
	assert.deepEqual(q.remembering(botId).map((i) => i.sessionId), ['r2', 'r3']);
	// A freed work slot never pulls a waiting remember pass into it, and a
	// running pass is never promoted.
	q.enqueue(item('work'));
	assert.equal(q.promote(botId, 'r1'), true);
	assert.deepEqual(runs.map((r) => r.sessionId), ['r1', 'work']);
	ends.get('work').resolve();
	await flush();
	assert.deepEqual(runs.map((r) => r.sessionId), ['r1', 'work']);
	ends.get('r1').resolve();
	await flush();
	assert.deepEqual(runs.map((r) => r.sessionId), ['r1', 'work', 'r2']);
	ends.get('r2').resolve();
	await flush();
	assert.deepEqual(runs.map((r) => r.sessionId), ['r1', 'work', 'r2', 'r3']);
	ends.get('r3').resolve();
	await flush();
});
test('activity reports the active remember execution apart from work, and never as a work slot', async () => {
	const runs = [],
		ends = new Map(),
		reports = [];
	const q = new BotTurnQueue({
		run: async (i) => {
			runs.push(i);
			await new Promise((resolve) => ends.set(i.sessionId, resolve));
		},
		suspend: async () => {},
		cancelled() {},
		changed: (...a) => reports.push(a.slice(1)),
		failure() {},
	});
	q.enqueue(item('reply'));
	q.enqueue(remembering('r1'));
	q.enqueue(remembering('r2'));
	// Running, queued, and the remember executions among the running.
	assert.deepEqual(reports.at(-1), [2, 1, 1]);
	ends.get('reply')();
	await flush();
	assert.deepEqual(reports.at(-1), [1, 1, 1]);
	ends.get('r1')();
	await flush();
	assert.deepEqual(reports.at(-1), [1, 0, 1]);
	ends.get('r2')();
	await flush();
	assert.deepEqual(reports.at(-1), [0, 0, 0]);
	for (const [running, , remember] of reports) assert.ok(remember <= running);
});
test('ten remember passes may wait, the eleventh is skipped, and none counts toward the twenty', async () => {
	const { q, runs, ends, cancelled } = fixture();
	q.enqueue(remembering('running'));
	for (let n = 0; n < 10; n++) q.enqueue(remembering(`waiting${n}`));
	assert.throws(() => q.enqueue(remembering('eleventh')), /Remember queue is full/);
	assert.equal(q.remembering(botId).length, 10);
	// Ordinary admission still has all twenty waiting places.
	for (let n = 0; n < 5; n++) q.enqueue(item(`active${n}`));
	for (let n = 0; n < 20; n++) q.enqueue(item(`queued${n}`));
	assert.throws(() => q.enqueue(item('overflow')), /full or blocked/);
	q.cancelRemember(botId, 'Remember rules was turned off.');
	assert.equal(q.remembering(botId).length, 0);
	assert.equal(cancelled.length, 10);
	assert.ok(cancelled.every((c) => c.origin.kind === 'remember'));
	assert.equal(q.list(botId).length, 20);
	assert.equal(runs.filter((r) => r.origin.kind === 'remember').length, 1);
	for (const end of ends.values()) end.resolve();
	await flush();
	for (const end of ends.values()) end.resolve();
	await flush();
});
test('a remember pass whose cleanup fails counts toward the blocking threshold like any other', async () => {
	const r = counted();
	for (const id of ['a', 'b']) {
		r.q.enqueue(item(id));
		r.ends.get(id).resolve(r.failed);
		await flush();
	}
	r.q.enqueue(remembering('pass'));
	r.q.enqueue(remembering('next-pass'));
	r.ends.get('pass').resolve(r.failed);
	await flush();
	assert.deepEqual(
		r.failures.map((f) => [f.id, f.blocked]),
		[
			['a', false],
			['b', false],
			['pass', true],
		],
	);
	assert.equal(r.q.blocked(botId), true);
	assert.ok(r.cancelled.some((c) => c.id === 'next-pass'));
	assert.deepEqual(r.q.uncleaned(botId).sort(), ['a', 'b', 'pass']);
	assert.throws(() => r.q.enqueue(item('new')), /blocked/);
	assert.throws(() => r.q.enqueue(remembering('later')), /blocked/);
});
