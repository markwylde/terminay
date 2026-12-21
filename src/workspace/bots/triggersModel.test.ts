import assert from 'node:assert/strict';
import test from 'node:test';
import {
	attentionOf,
	describeCondition,
	distinctUpcoming,
	emptyTriggerForm,
	formFromTrigger,
	formToDraft,
	keepingThread,
	groupByDay,
	lastFirings,
	nextFirings,
	sortedTriggers,
	statusOf,
} from './triggersModel.ts';

const withHealth = (state: string | undefined, enabled = true) => ({
	enabled,
	health: state ? ({ state } as never) : undefined,
});

test('a trigger that is off shows a neutral Disabled whatever its health', () => {
	assert.deepEqual(statusOf(withHealth('healthy', false), true), {
		label: 'Disabled',
		tone: 'idle',
	});
});

test('a switched-on trigger on a disabled bot shows a neutral Disabled', () => {
	assert.deepEqual(statusOf(withHealth('healthy'), false), {
		label: 'Disabled',
		tone: 'idle',
	});
});

// @covers bot-triggers: Trigger status pill agrees with the switches
test('an active trigger never shows Disabled, even if health says so', () => {
	assert.deepEqual(statusOf(withHealth('disabled'), true), {
		label: 'Waiting',
		tone: 'done',
	});
	assert.deepEqual(statusOf(withHealth(undefined), true), {
		label: 'Ready',
		tone: 'done',
	});
});

test('other states keep their labels and tones', () => {
	assert.deepEqual(statusOf(withHealth('failed'), true), {
		label: 'Failed',
		tone: 'need',
	});
	assert.deepEqual(statusOf(withHealth('blocked'), true), {
		label: 'Blocked',
		tone: 'need',
	});
	assert.deepEqual(statusOf(withHealth('retrying'), true), {
		label: 'Retrying',
		tone: 'work',
	});
	assert.deepEqual(statusOf(withHealth('healthy'), true), {
		label: 'Healthy',
		tone: 'done',
	});
	assert.deepEqual(
		statusOf({ ...withHealth('healthy'), unsupported: 'Unknown source' }, true),
		{ label: 'Unsupported', tone: 'need' },
	);
});

const NOW = new Date(2026, 10, 2, 8, 0).getTime();

// @covers bot-triggers: Schedule triggers
test('a weekday cron is described in plain words', () => {
	const text = describeCondition({ kind: 'cron', cron: '0 9 * * 1-5' });
	assert.match(text, /weekday/i);
	assert.match(text, /9/);
});

test('intervals read in hours when whole, else minutes', () => {
	assert.equal(
		describeCondition({ kind: 'every', intervalMs: 6 * 3_600_000 }),
		'Every 6 hours',
	);
	assert.equal(
		describeCondition({ kind: 'every', intervalMs: 90 * 60_000 }),
		'Every 90 minutes',
	);
	assert.equal(
		describeCondition({ kind: 'event', event: 'agent.needsInput' }),
		'Unsupported project event; choose a source',
	);
});

test('an interval under 1 minute is refused, naming the minimum', () => {
	const form = {
		...emptyTriggerForm(NOW),
		name: 'Poll',
		prompt: 'Check',
		kind: 'every' as const,
		every: '0.5',
		everyUnit: 'minutes' as const,
	};
	const result = formToDraft(form);
	assert.equal(result.ok, false);
	assert.match(result.ok ? '' : result.problem, /1 minute/);
	assert.equal(formToDraft({ ...form, every: '5' }).ok, true);
});

test('an empty prompt is refused, naming the prompt', () => {
	const result = formToDraft({ ...emptyTriggerForm(NOW), name: 'x' });
	assert.equal(result.ok, false);
	assert.match(result.ok ? '' : result.problem, /prompt/i);
});

test('a trigger round-trips through the form', () => {
	const trigger = {
		id: 't1',
		botId: 'b',
		name: 'Nightly',
		enabled: false,
		prompt: 'Summarise failures',
		condition: { kind: 'every' as const, intervalMs: 3 * 3_600_000, anchor: 0 },
		evaluatedThrough: 0,
		missedCount: 0,
		missedLatest: null,
	};
	const result = formToDraft(formFromTrigger(trigger, NOW));
	assert.deepEqual(result, {
		ok: true,
		draft: {
			name: 'Nightly',
			enabled: false,
			prompt: 'Summarise failures',
			recovery: 'skip',
			condition: { kind: 'every', intervalMs: 3 * 3_600_000 },
			startupRetries: 3,
			onNeedsHuman: 'pause',
		},
	});
});

test('upcoming firings interleave in time order, grouped by day', () => {
	const hour = 3_600_000;
	const upcoming = [
		{ triggerId: 'daily', triggerName: 'Daily', at: NOW + 25 * hour },
		{ triggerId: 'hourly', triggerName: 'Hourly', at: NOW + hour },
		{ triggerId: 'hourly', triggerName: 'Hourly', at: NOW + 2 * hour },
		{ triggerId: 'daily', triggerName: 'Daily', at: NOW + 3 * hour },
	];
	const groups = groupByDay(upcoming);
	assert.equal(groups.length, 2);
	assert.deepEqual(
		groups[0]?.firings.map((f) => f.at),
		[NOW + hour, NOW + 2 * hour, NOW + 3 * hour],
	);
	assert.equal(nextFirings(upcoming).get('daily'), NOW + 3 * hour);
});

test('the last firing per trigger is the newest', () => {
	const base = {
		botId: 'b',
		triggerName: 'T',
		origin: 'trigger' as const,
		sessionId: null,
		reason: null,
	};
	const latest = lastFirings([
		{ ...base, id: '1', triggerId: 'a', firedAt: 1, outcome: 'completed' },
		{ ...base, id: '2', triggerId: 'a', firedAt: 5, outcome: 'failed' },
		{ ...base, id: '3', triggerId: 'b', firedAt: 3, outcome: 'skipped' },
	]);
	assert.equal(latest.get('a')?.outcome, 'failed');
	assert.equal(latest.get('b')?.outcome, 'skipped');
});

// @covers bot-triggers: Triggers tab
test('upcoming shows each trigger once at its next firing, marking repeats', () => {
	const minute = (n: number) => NOW + n * 60_000;
	const list = distinctUpcoming([
		{ triggerId: 'pr', triggerName: 'Greet PRs', at: minute(2) },
		{ triggerId: 'pr', triggerName: 'Greet PRs', at: minute(1) },
		{ triggerId: 'daily', triggerName: 'Daily digest', at: minute(90) },
		{ triggerId: 'pr', triggerName: 'Greet PRs', at: minute(3) },
	]);
	assert.deepEqual(
		list.map((f) => [f.triggerId, f.at, f.repeats]),
		[
			['pr', minute(1), true],
			['daily', minute(90), false],
		],
	);
});

test('a trigger waiting for the user shows Needs you, unless it is disabled', () => {
	const blocker = {
		id: 'b'.repeat(24),
		reason: 'Login refused',
		action: 'Add the password',
		sessionId: 's'.repeat(24),
		at: 1,
		notice: 'posted' as const,
	};
	assert.deepEqual(statusOf({ ...withHealth('healthy'), blocker }, true), {
		label: 'Needs you',
		tone: 'need',
	});
	assert.equal(
		statusOf({ ...withHealth('healthy', false), blocker }, true).label,
		'Disabled',
	);
	assert.equal(
		statusOf({ ...withHealth('healthy'), blocker }, false).label,
		'Disabled',
	);
});

test('failure settings default to 3 and pause, and round-trip through the form', () => {
	const form = emptyTriggerForm(0);
	assert.equal(form.startupRetries, 3);
	assert.equal(form.onNeedsHuman, 'pause');
	const draft = formToDraft({
		...form,
		name: 'Tickets',
		prompt: 'Check',
		kind: 'every',
		every: '5',
		startupRetries: 0,
		onNeedsHuman: 'keep-running',
	});
	assert.ok(draft.ok);
	assert.equal(draft.draft.startupRetries, 0);
	assert.equal(draft.draft.onNeedsHuman, 'keep-running');
	const back = formFromTrigger(
		{
			...draft.draft,
			id: 't'.repeat(24),
			botId: 'b'.repeat(12),
			condition: { kind: 'every', intervalMs: 300000, anchor: 0 },
			evaluatedThrough: 0,
			missedCount: 0,
			missedLatest: null,
		},
		0,
	);
	assert.equal(back.startupRetries, 0);
	assert.equal(back.onNeedsHuman, 'keep-running');
});

// @covers bot-triggers: Gate field in the trigger editor
test('the gate is optional, trimmed, and round-trips through the form', () => {
	const form = emptyTriggerForm(0);
	assert.equal(form.gate, '');
	const base = {
		...form,
		name: 'Docs',
		prompt: 'Sync',
		kind: 'cron' as const,
		cron: '0 0 * * *',
	};
	const none = formToDraft(base);
	assert.ok(none.ok);
	assert.equal('gate' in none.draft, false);
	const blank = formToDraft({ ...base, gate: '   ' });
	assert.ok(blank.ok);
	assert.equal('gate' in blank.draft, false);
	const gated = formToDraft({ ...base, gate: '  ./check-new-pulls.sh ' });
	assert.ok(gated.ok);
	assert.equal(gated.draft.gate, './check-new-pulls.sh');
	const back = formFromTrigger(
		{
			...gated.draft,
			condition: { kind: 'cron', cron: '0 0 * * *' },
			id: 't'.repeat(24),
			botId: 'b'.repeat(12),
			evaluatedThrough: 0,
			missedCount: 0,
			missedLatest: null,
		},
		0,
	);
	assert.equal(back.gate, './check-new-pulls.sh');
});

// @covers bot-triggers: A trigger can name a thread
test('editing a trigger in the form keeps the thread its bot gave it', () => {
	const trigger = {
		name: 'Docs',
		enabled: true,
		prompt: 'Sync',
		condition: { kind: 'cron' as const, cron: '0 0 * * *' },
		threadId: 'a'.repeat(24),
		id: 't'.repeat(24),
		botId: 'b'.repeat(12),
		evaluatedThrough: 0,
		missedCount: 0,
		missedLatest: null,
	};
	const form = formToDraft(formFromTrigger(trigger, 0));
	assert.ok(form.ok);
	assert.equal('threadId' in form.draft, false);
	assert.equal(
		keepingThread(form.draft, trigger).threadId,
		trigger.threadId,
	);
	assert.equal('threadId' in keepingThread(form.draft, {}), false);
});

test('a closed card marks only a trigger that needs attention', () => {
	const ok = { label: 'Waiting', tone: 'done' } as const;
	const quiet = { health: undefined, blocker: undefined, missedCount: 0 };
	assert.equal(attentionOf(quiet, ok), undefined);
	assert.equal(
		attentionOf(quiet, { label: 'Disabled', tone: 'idle' }),
		undefined,
	);
	assert.deepEqual(attentionOf({ ...quiet, missedCount: 2 }, ok), {
		label: '2 missed',
		tone: 'work',
	});
	const retrying = { label: 'Retrying', tone: 'work' } as const;
	assert.deepEqual(
		attentionOf({ ...quiet, missedCount: 2 }, retrying),
		retrying,
	);
	const blocked = {
		...quiet,
		blocker: {} as NonNullable<Parameters<typeof attentionOf>[0]['blocker']>,
	};
	assert.equal(
		attentionOf(blocked, { label: 'Disabled', tone: 'idle' })?.label,
		'Needs you',
	);
});

// @covers bot-triggers: Triggers are listed by name
test('triggers sort by name ignoring case, numbers in order, ties by id', () => {
	const input = [
		{ id: 'b', name: 'nightly' },
		{ id: 'c', name: 'Check 10' },
		{ id: 'd', name: 'Écho' },
		{ id: 'a', name: 'Nightly' },
		{ id: 'e', name: 'check 2' },
		{ id: 'f', name: 'echo' },
	];
	const before = input.map((t) => t.id);
	assert.deepEqual(
		sortedTriggers(input).map((t) => `${t.name}#${t.id}`),
		['check 2#e', 'Check 10#c', 'echo#f', 'Écho#d', 'Nightly#a', 'nightly#b'],
	);
	// The list the server sent is left as it was.
	assert.deepEqual(
		input.map((t) => t.id),
		before,
	);
});
