import assert from 'node:assert/strict';
import test from 'node:test';
import {
	createTerminalActivityReducer,
	TerminalActivityService,
} from '../dist/activity/index.js';

const S = 'session-a';
const busy = { kind: 'foreground', busy: true, processName: 'claude' };
const idleShell = { kind: 'foreground', busy: false, processName: 'zsh' };

/** A reducer whose terminal has a long-running foreground process. */
function unsettled({ signal = busy } = {}) {
	const reducer = createTerminalActivityReducer({ now: () => 0 });
	reducer.register(S, 'project-a', 0);
	reducer.setObservationSettled(false, 0);
	reducer.applySignal(S, signal, { now: 10 });
	return reducer;
}

// @covers terminal-activity-signals: Unknown activity while agent observation is unsettled
test('a quiet foreground process is unknown while observation is unsettled', () => {
	const snapshot = unsettled().get(S);
	assert.equal(snapshot.status, 'idle');
	assert.equal(snapshot.uncertain, true);
	assert.equal(snapshot.foregroundBusy, true);
	assert.equal(snapshot.acknowledged, true);
});

// @covers terminal-activity-signals: Unknown activity while agent observation is unsettled
test('a quiet executing command is unknown while unsettled', () => {
	const reducer = unsettled({
		signal: { kind: 'command', phase: 'executing' },
	});
	assert.equal(reducer.get(S).uncertain, true);
	// An older client reads idle and acknowledged: no green "finished".
	assert.equal(reducer.get(S).acknowledged, true);
});

// @covers terminal-activity-signals: Unknown activity while agent observation is unsettled
test('output makes an unknown terminal working until the window passes', () => {
	for (const signal of [busy, { kind: 'command', phase: 'executing' }]) {
		const reducer = unsettled({ signal });
		reducer.applyRawOutput(S, { now: 5_000 });
		assert.equal(reducer.get(S).status, 'working');
		assert.equal(reducer.get(S).uncertain, undefined);
		assert.ok(reducer.nextDeadline() <= 6_000);
		reducer.tick(6_000);
		assert.equal(reducer.get(S).uncertain, true);
	}
});

// @covers terminal-activity-signals: Unknown activity while agent observation is unsettled
test('progress makes it working, and typing echo and resize redraw do not', () => {
	const reducer = unsettled();
	reducer.applySignal(S, { kind: 'userInput' }, { now: 5_000 });
	reducer.applyRawOutput(S, { now: 5_050 });
	assert.equal(reducer.get(S).uncertain, true);
	reducer.applySignal(S, { kind: 'resize' }, { now: 20_000 });
	reducer.applyRawOutput(S, { now: 20_010 });
	assert.equal(reducer.get(S).uncertain, true);
	reducer.applySignal(S, { kind: 'progress', state: 3 }, { now: 30_000 });
	assert.equal(reducer.get(S).status, 'working');
});

// @covers terminal-activity-signals: Unknown activity while agent observation is unsettled
test('a claimed session that prints after its command ended stays idle', () => {
	const reducer = unsettled({ signal: { kind: 'command', phase: 'executing' } });
	reducer.applySignal(S, { kind: 'command', phase: 'finished', exitCode: 0 }, { now: 5_000 });
	reducer.applyRawOutput(S, { now: 5_100 });
	assert.equal(reducer.get(S).status, 'idle');
	assert.equal(reducer.get(S).uncertain, undefined);
	assert.equal(reducer.get(S).acknowledged, false);
});

// @covers terminal-activity-signals: Unknown activity presentation
test('attention stays visible on an unknown terminal', () => {
	const reducer = unsettled();
	reducer.applySignal(S, { kind: 'bell' }, { now: 5_000 });
	assert.equal(reducer.get(S).uncertain, true);
	assert.equal(reducer.get(S).attention, true);
	assert.equal(reducer.get(S).acknowledged, false);
});

// @covers terminal-activity-signals: Unknown activity while agent observation is unsettled
// @covers terminal-activity-signals: Becoming or ceasing to be unknown reports nothing
test('settling with no agent restores working, and keeps acknowledgement', () => {
	const reducer = unsettled();
	const events = reducer.setObservationSettled(true, 9_000);
	assert.equal(events.length, 1);
	assert.equal(reducer.get(S).status, 'working');
	assert.equal(reducer.get(S).acknowledged, true);
	assert.deepEqual(reducer.setObservationSettled(true, 9_001), []);
});

// @covers terminal-activity-signals: Becoming or ceasing to be unknown reports nothing
test('an agent reported idle then settled is never working in between', () => {
	const reducer = unsettled();
	const seen = [];
	reducer.subscribe((event) => seen.push(event.snapshot));
	reducer.applyProviderActivity(
		S,
		{ provider: 'p', state: 'idle', sequence: 1, agentId: 'a' },
		{ now: 8_000 },
	);
	reducer.setObservationSettled(true, 8_001);
	assert.ok(seen.every((snapshot) => snapshot.status === 'idle'));
	assert.equal(reducer.get(S).uncertain, undefined);
	assert.equal(reducer.get(S).acknowledged, true);
});

// @covers terminal-activity-signals: Unknown activity while agent observation is unsettled
// @covers terminal-activity-signals: Becoming or ceasing to be unknown reports nothing
test('losing a working agent makes its terminal unknown, not finished', () => {
	const reducer = createTerminalActivityReducer({ now: () => 0 });
	reducer.applySignal(S, busy, { now: 1 });
	reducer.applyProviderActivity(
		S,
		{ provider: 'p', state: 'working', sequence: 1, agentId: 'a' },
		{ now: 2 },
	);
	const seen = [];
	reducer.subscribe((event) => seen.push(event.snapshot));
	reducer.setObservationSettled(false, 3);
	reducer.releaseProvider(S, 'p', { now: 4 });
	assert.deepEqual(
		seen.map((s) => [s.status, s.uncertain, s.acknowledged]),
		[['idle', true, true]],
	);
	// The same agent, found again, is heard.
	reducer.applyProviderActivity(
		S,
		{ provider: 'p', state: 'working', sequence: 2, agentId: 'a' },
		{ now: 5 },
	);
	assert.equal(reducer.get(S).status, 'working');
});

// @covers terminal-activity-signals: Unknown activity while agent observation is unsettled
test('the shell returning to the foreground ends unknown', () => {
	const reducer = unsettled();
	reducer.applySignal(S, idleShell, { now: 5_000 });
	assert.equal(reducer.get(S).status, 'idle');
	assert.equal(reducer.get(S).uncertain, undefined);
});

// @covers terminal-activity-signals: Unknown activity while agent observation is unsettled
test('the service schedules the end of the output window by itself', () => {
	let now = 0;
	const timers = [];
	const service = new TerminalActivityService({
		serverId: 's',
		now: () => now,
		setTimeout: (handler, ms) => timers.push({ handler, ms }) - 1,
		clearTimeout: (index) => {
			if (timers[index]) timers[index].handler = () => {};
		},
	});
	const identity = { serverId: 's', projectId: 'p', sessionId: S };
	service.register(identity);
	service.setObservationSettled(false);
	service.ingestSignal(identity, busy);
	now = 5_000;
	service.ingestPtyOutput(identity, 'compiling\r\n');
	assert.equal(service.get(identity).status, 'working');
	now = 6_000;
	timers.at(-1).handler();
	assert.equal(service.get(identity).uncertain, true);
});
