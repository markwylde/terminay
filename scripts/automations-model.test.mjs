import assert from 'node:assert/strict';
import test from 'node:test';
import {
	actionKindsFor,
	combinationProblem,
	cronForPresetKind,
	describeRunOutcome,
	describeTrigger,
	emptyAutomationForm,
	formatTimeOfDay,
	formContent,
	formFromAutomation,
	formToDraft,
	groupSpaceTerminals,
	latestRuns,
	nextRunAt,
	overviewOutcome,
	parseTimeOfDay,
	presetForCron,
	previewSchedule,
	prunableRuns,
	pruneDays,
	refusalMessage,
	selectAutomationServer,
} from '../src/workspace/automations/automationsModel.ts';

/**
 * The Automations section's rules, apart from React: which server it shows,
 * how triggers and outcomes read, and how the editor's form becomes a draft.
 */

const WITH = ['workspace.v1', 'automations.v1'];
const WITHOUT = ['workspace.v1'];

test('one server serving automations needs no selector', () => {
	const selection = selectAutomationServer(
		[{ serverId: 'local', label: 'Local', usable: true, capabilities: WITH }],
		undefined,
		'local',
	);
	assert.equal(selection.showsSelector, false);
	assert.equal(selection.selected?.serverId, 'local');
});

test('another per-server section chooses the same way, by its own capability', () => {
	const recording = (capabilities) =>
		capabilities?.includes('recording.v1') === true;
	const candidates = [
		{ serverId: 'local', label: 'Local', usable: true, capabilities: WITH },
		{
			serverId: 'box',
			label: 'Build box',
			usable: true,
			capabilities: ['workspace.v1', 'recording.v1'],
		},
	];
	const selection = selectAutomationServer(
		candidates,
		undefined,
		'local',
		recording,
	);
	assert.equal(selection.showsSelector, false);
	assert.equal(selection.selected?.serverId, 'box');
	assert.deepEqual(
		selection.unsupported.map((choice) => choice.serverId),
		['local'],
	);
});

test('several servers serving automations offer a selector, defaulting to the working server', () => {
	const candidates = [
		{ serverId: 'local', label: 'Local', usable: true, capabilities: WITH },
		{ serverId: 'box', label: 'Build box', usable: true, capabilities: WITH },
		{ serverId: 'old', label: 'Old', usable: true, capabilities: WITHOUT },
		{ serverId: 'gone', label: 'Gone', usable: false, capabilities: WITH },
	];
	const byDefault = selectAutomationServer(candidates, undefined, 'box');
	assert.equal(byDefault.showsSelector, true);
	assert.deepEqual(
		byDefault.choices.map((choice) => choice.serverId),
		['local', 'box'],
	);
	assert.equal(byDefault.selected?.serverId, 'box');
	assert.deepEqual(
		byDefault.unsupported.map((choice) => choice.serverId),
		['old'],
	);
	// A person's choice wins; a choice that cannot serve automations does not.
	assert.equal(
		selectAutomationServer(candidates, 'local', 'box').selected?.serverId,
		'local',
	);
	assert.equal(
		selectAutomationServer(candidates, 'old', 'box').selected?.serverId,
		'box',
	);
	// Working in a server without automations falls back to one that has them.
	assert.equal(
		selectAutomationServer(candidates, undefined, 'old').selected?.serverId,
		'local',
	);
});

test('no server serving automations selects nothing and names why', () => {
	const selection = selectAutomationServer(
		[{ serverId: 'old', label: 'Old', usable: true, capabilities: WITHOUT }],
		undefined,
		'old',
	);
	assert.equal(selection.selected, undefined);
	assert.equal(selection.showsSelector, false);
	assert.deepEqual(selection.unsupported, [{ serverId: 'old', label: 'Old' }]);
});

test('triggers read in plain words', () => {
	assert.equal(
		describeTrigger({ kind: 'schedule', cron: '0 * * * *' }),
		'Every hour, on the hour',
	);
	assert.equal(
		describeTrigger({ kind: 'event', event: 'agent.needsInput' }),
		'When an agent needs input',
	);
	assert.equal(
		describeTrigger({ kind: 'schedule', cron: 'nonsense' }),
		'On schedule nonsense',
	);
});

test('the next run is the schedule’s next occurrence, only while enabled', () => {
	const now = Date.UTC(2026, 0, 5, 10, 17);
	const hourly = { enabled: true, trigger: { kind: 'schedule', cron: '0 * * * *' } };
	assert.equal(nextRunAt(hourly, now, 'UTC'), Date.UTC(2026, 0, 5, 11, 0));
	assert.equal(nextRunAt({ ...hourly, enabled: false }, now, 'UTC'), undefined);
	assert.equal(
		nextRunAt(
			{ enabled: true, trigger: { kind: 'event', event: 'agent.finished' } },
			now,
			'UTC',
		),
		undefined,
	);
});

test('the schedule preview describes and lists five runs, or names the invalid field', () => {
	const now = Date.UTC(2026, 0, 5, 10, 17);
	const preview = previewSchedule('0 * * * *', now, 'UTC');
	assert.equal(preview.ok, true);
	assert.equal(preview.description, 'Every hour, on the hour');
	assert.equal(preview.next.length, 5);
	assert.equal(preview.next[0], Date.UTC(2026, 0, 5, 11, 0));
	const refused = previewSchedule('61 * * * *', now, 'UTC');
	assert.equal(refused.ok, false);
	assert.match(refused.error, /minute/i);
	assert.equal(previewSchedule('   ', now, 'UTC').ok, false);
});

// @covers automations: Schedule presets preserve run days
test('editing the preset time preserves every preview date including the weekend', () => {
	const now = Date.UTC(2026, 11, 25, 8);
	for (const cron of ['0 9 1-31 * 1-5', '0 9 1 * 0-6']) {
		const preset = presetForCron(cron);
		assert.equal(preset.kind, 'daily');
		const edited = cronForPresetKind(preset.kind, { ...preset, hour: 10 });
		assert.deepEqual(previewSchedule(edited, now, 'UTC'), {
			ok: true,
			description: 'Every day at 10:00',
			next: [25, 26, 27, 28, 29].map((day) => Date.UTC(2026, 11, day, 10)),
		});
	}
});

test('presets round-trip through their expressions', () => {
	assert.equal(presetForCron('0 * * * *').kind, 'hourly');
	assert.equal(presetForCron('30 9 * * 1-5').kind, 'weekdays');
	assert.equal(presetForCron('5 4 1 * *').kind, 'custom');
	// Switching kinds keeps the chosen time.
	assert.equal(
		cronForPresetKind('weekdays', { kind: 'daily', hour: 7, minute: 45 }),
		'45 7 * * 1-5',
	);
	assert.equal(cronForPresetKind('everyMinute', { kind: 'custom' }), '* * * * *');
});

test('a time of day is read on the 24-hour clock, with or without its colon', () => {
	const read = (text) => {
		const time = parseTimeOfDay(text);
		return time === undefined ? undefined : formatTimeOfDay(time);
	};
	for (const [typed, time] of [
		['09:00', '09:00'],
		['9:05', '09:05'],
		['905', '09:05'],
		['1545', '15:45'],
		[' 15:45 ', '15:45'],
		['00:00', '00:00'],
		['23:59', '23:59'],
	])
		assert.equal(read(typed), time, typed);
	for (const typed of ['', '9', '9:5', '24:00', '12:60', '2500', '09:00 AM', 'noon'])
		assert.equal(read(typed), undefined, typed);
});

// @covers automations: Schedule trigger
test('a time that is not one is refused only while the schedule asks for it', () => {
	const form = { ...emptyAutomationForm(), name: 'Morning report', timeText: '25:00' };
	const refused = {
		ok: false,
		error: 'Write the time as hours and minutes, such as 09:00.',
		field: 'time',
	};
	assert.deepEqual(formToDraft(form), refused);
	// It is said before anything further down the form.
	assert.deepEqual(formToDraft({ ...form, cooldownSeconds: 'soon' }), refused);
	assert.equal(formToDraft({ ...form, timeText: '905' }).ok, true);
	assert.equal(formToDraft({ ...form, triggerKind: 'event' }).ok, true);
	assert.equal(formToDraft({ ...form, cron: '0 * * * *' }).ok, true);
	// A valid time is already in the schedule; only a refused one is an edit.
	const untouched = formContent({ ...form, timeText: undefined });
	assert.equal(formContent({ ...form, timeText: '9:00' }), untouched);
	assert.notEqual(formContent(form), untouched);
});

// @covers automations: Schedule trigger
test('an incomplete minute draft is refused only while editing an interval', () => {
	const original = { ...emptyAutomationForm(), name: 'Minute interval', cron: '* * * * *' };
	const draft = { ...original, minuteIntervalText: '' };
	const refused = {
		ok: false,
		error: 'Enter a whole number from 1 through 59.',
		field: 'minuteInterval',
	};
	for (const minuteIntervalText of ['', '0', '60', '1.5']) {
		assert.deepEqual(formToDraft({ ...draft, minuteIntervalText }), refused);
	}
	assert.deepEqual(formToDraft({ ...draft, cron: '*/15 * * * *' }), refused);
	const corrected = { ...draft, minuteIntervalText: '1' };
	assert.deepEqual(formToDraft(corrected), formToDraft(original));
	assert.equal(formContent(corrected), formContent(original));
	assert.notEqual(formContent(draft), formContent(original));
	assert.equal(formToDraft({ ...draft, cron: '0 9 * * *' }).ok, true);
	assert.equal(formToDraft({ ...draft, triggerKind: 'event' }).ok, true);
});

test('subject actions are offered only for terminal-subject events', () => {
	assert.deepEqual(actionKindsFor({ kind: 'schedule', cron: '* * * * *' }), [
		'runCommand',
		'promptAgent',
	]);
	assert.deepEqual(actionKindsFor({ kind: 'event', event: 'project.opened' }), [
		'runCommand',
		'promptAgent',
	]);
	assert.deepEqual(
		combinationProblem({ kind: 'schedule', cron: '* * * * *' }, 'promptAgent'),
		undefined,
	);
	assert.deepEqual(actionKindsFor({ kind: 'event', event: 'terminal.idle' }), [
		'runCommand',
		'promptAgent',
		'runMacro',
		'writeText',
	]);
	assert.equal(
		combinationProblem({ kind: 'schedule', cron: '* * * * *' }, 'writeText'),
		'Scheduled triggers have no subject terminal.',
	);
	assert.equal(
		combinationProblem({ kind: 'event', event: 'device.connected' }, 'runMacro'),
		'Device events have no subject terminal.',
	);
	assert.equal(
		combinationProblem({ kind: 'event', event: 'agent.finished' }, 'writeText'),
		undefined,
	);
});

// @covers automations: Run outcomes use the shared status words
test('run outcomes read as words with a tone', () => {
	assert.deepEqual(describeRunOutcome({ status: 'running' }), {
		label: 'Working',
		tone: 'running',
	});
	assert.deepEqual(
		describeRunOutcome({ status: 'finished', outcome: 'failed', exitCode: 2 }),
		{ label: 'Failed, exit 2', tone: 'failure' },
	);
	assert.equal(
		describeRunOutcome({
			status: 'finished',
			outcome: 'skipped',
			skipReason: 'previousRunStillRunning',
		}).label,
		'Stopped, skipped: the previous run was still running',
	);
	assert.equal(overviewOutcome({ status: 'finished', outcome: 'succeeded' }), 'success');
	assert.equal(overviewOutcome({ status: 'finished', outcome: 'stopped' }), 'cancelled');
	assert.equal(overviewOutcome({ status: 'running' }), 'running');
});

function run(runId, automationId, startedAt, sessionId) {
	return {
		runId,
		automationId,
		triggerKind: 'schedule',
		firedAt: startedAt,
		startedBy: 'trigger',
		status: 'finished',
		outcome: 'succeeded',
		startedAt,
		suppressedEvents: 0,
		...(sessionId === undefined ? {} : { sessionId }),
	};
}

test('the latest run per automation is the most recently started', () => {
	const latest = latestRuns([
		run('r1', 'a', 10),
		run('r3', 'a', 30),
		run('r2', 'b', 20),
	]);
	assert.equal(latest.get('a')?.runId, 'r3');
	assert.equal(latest.get('b')?.runId, 'r2');
});

test('automation terminals group under their run, newest first, the rest together', () => {
	const terminals = [
		{ panelId: 'p1', sessionId: 's1', title: 'one', status: 'exited' },
		{ panelId: 'p2', sessionId: 's2', title: 'two', status: 'running' },
		{ panelId: 'p3', sessionId: 'mcp', title: 'agent', status: 'running' },
	];
	const groups = groupSpaceTerminals(terminals, [
		run('old', 'a', 10, 's1'),
		run('new', 'a', 20, 's2'),
	]);
	assert.deepEqual(
		groups.map((group) => group.run?.runId ?? 'other'),
		['new', 'old', 'other'],
	);
	assert.deepEqual(
		groups[2].terminals.map((terminal) => terminal.panelId),
		['p3'],
	);
});

test('terminals a run opened through MCP group under that run, even after its own terminal closed', () => {
	const terminals = [
		{ panelId: 'p-agent', sessionId: 'agent', title: 'agent', status: 'running' },
		{ panelId: 'p-sub', sessionId: 'sub', title: 'sub-agent', status: 'running' },
		{ panelId: 'p-kept', sessionId: 'kept', title: 'kept', status: 'exited' },
	];
	const groups = groupSpaceTerminals(terminals, [
		// The script's own terminal closed at exit; its opens remain.
		{ ...run('script', 'a', 10), openedSessions: ['agent', 'sub'] },
		run('other', 'b', 20, 'kept'),
	]);
	assert.deepEqual(
		groups.map((group) => [
			group.run?.runId ?? 'other',
			group.terminals.map((terminal) => terminal.sessionId),
		]),
		[
			['other', ['kept']],
			['script', ['agent', 'sub']],
		],
	);
});

test('next runs are computed in the server zone the server names', () => {
	const now = Date.UTC(2026, 0, 15, 12, 0);
	const automation = {
		enabled: true,
		trigger: { kind: 'schedule', cron: '0 9 * * *' },
	};
	// 09:00 in Tokyo (UTC+9) is 00:00 UTC; 09:00 UTC is nine hours later.
	assert.equal(nextRunAt(automation, now, 'Asia/Tokyo'), Date.UTC(2026, 0, 16, 0, 0));
	assert.equal(nextRunAt(automation, now, 'UTC'), Date.UTC(2026, 0, 16, 9, 0));
	const preview = previewSchedule('0 9 * * *', now, 'Asia/Tokyo');
	assert.equal(preview.ok, true);
	assert.equal(preview.next[0], Date.UTC(2026, 0, 16, 0, 0));
});

test('a saved automation becomes a form and back into the same draft', () => {
	const automation = {
		id: 'auto-1',
		name: 'Nightly',
		enabled: true,
		trigger: { kind: 'schedule', cron: '0 9 * * *' },
		action: {
			kind: 'runCommand',
			command: 'echo hi',
			cwd: '/tmp',
			maxDurationSeconds: 1800,
		},
		settings: { keepTerminalAfterRun: true, recordSession: false, cooldownSeconds: 60 },
		evaluatedThrough: 0,
	};
	const result = formToDraft(formFromAutomation(automation));
	assert.equal(result.ok, true);
	assert.deepEqual(result.draft, {
		id: 'auto-1',
		name: 'Nightly',
		enabled: true,
		trigger: { kind: 'schedule', cron: '0 9 * * *' },
		action: {
			kind: 'runCommand',
			command: 'echo hi',
			cwd: '/tmp',
			maxDurationSeconds: 1800,
		},
		settings: { keepTerminalAfterRun: true, recordSession: false, cooldownSeconds: 60 },
	});
	const copy = formFromAutomation(automation, true);
	assert.equal(copy.id, undefined);
	assert.equal(copy.name, 'Nightly copy');
});

// @covers automations: The editor's Save always answers
test('a blank automation name is refused on Name before other fields', () => {
	const form = { ...emptyAutomationForm(), command: 'echo report' };
	const refusal = { ok: false, field: 'name', error: 'Enter a name for this automation.' };
	assert.deepEqual(formToDraft(form), refusal);
	assert.deepEqual(formToDraft({ ...form, name: '  ', timeText: '25:00' }), refusal);
	const corrected = formToDraft({ ...form, name: '  Daily report  ' });
	assert.equal(corrected.ok, true);
	assert.equal(corrected.draft.name, '  Daily report  ');
	assert.equal(corrected.draft.action.command, 'echo report');
});

test('the server judges unsupported trigger and action combinations', () => {
	const form = { ...emptyAutomationForm(), name: 'x', command: 'true' };
	assert.equal(formToDraft({ ...form, maxDurationMinutes: 'soon' }).ok, false);
	assert.equal(formToDraft({ ...form, cooldownSeconds: '-1' }).ok, false);
	// A scheduled text action is sent, so the server's refusal is what is read.
	const draft = formToDraft({ ...form, actionKind: 'writeText', text: 'continue' });
	assert.equal(draft.ok, true);
	assert.deepEqual(draft.draft.action, {
		kind: 'writeText',
		text: 'continue',
		submit: true,
	});
});

test('server refusals read as sentences', () => {
	assert.equal(
		refusalMessage(new Error('scheduled triggers have no subject terminal')),
		'Scheduled triggers have no subject terminal.',
	);
	assert.equal(
		refusalMessage(new Error('automation name must be 1-200 printable characters')),
		'Name must be 1-200 printable characters.',
	);
});

test('keep history round-trips through the form, empty meaning off', () => {
	const automation = {
		id: 'a',
		name: 'Hourly',
		enabled: true,
		trigger: { kind: 'schedule', cron: '0 * * * *' },
		action: { kind: 'runCommand', command: 'echo hi', maxDurationSeconds: 3600 },
		settings: { keepTerminalAfterRun: false, recordSession: false, cooldownSeconds: 60, keepHistoryDays: 14 },
		evaluatedThrough: 0,
	};
	const form = formFromAutomation(automation);
	assert.equal(form.keepHistoryDays, '14');
	const kept = formToDraft(form);
	assert.equal(kept.ok, true);
	assert.equal(kept.draft.settings.keepHistoryDays, 14);
	const off = formToDraft({ ...form, keepHistoryDays: ' ' });
	assert.equal(off.ok, true);
	assert.equal('keepHistoryDays' in off.draft.settings, false);
	assert.equal(emptyAutomationForm().keepHistoryDays, '');
	const bad = formToDraft({ ...form, keepHistoryDays: '1.5' });
	assert.deepEqual(bad, {
		ok: false,
		error: 'Keep history must be a whole number of days.',
		field: 'keepHistory',
	});
});

test('the prune preview counts finished runs older than the days entered', () => {
	const day = 86_400_000;
	const now = 100 * day;
	const run = (runId, age, status = 'finished') => ({ runId, automationId: 'a', status, startedAt: now - age * day });
	const runs = [run('r2', 2), run('r10', 10), run('r40', 40), run('live', 50, 'running')];
	assert.deepEqual(prunableRuns(runs, 7, now).map((entry) => entry.runId), ['r10', 'r40']);
	assert.deepEqual(prunableRuns(runs, 0, now).map((entry) => entry.runId), ['r2', 'r10', 'r40']);
	assert.equal(pruneDays('7'), 7);
	assert.equal(pruneDays('0'), 0);
	assert.equal(pruneDays(''), undefined);
	assert.equal(pruneDays('-1'), undefined);
	assert.equal(pruneDays('3651'), undefined);
});

test('pruning 0 days counts a run that started after the section clock', () => {
	const now = 1_000;
	const runs = [{ runId: 'fresh', automationId: 'a', status: 'finished', startedAt: now + 5_000 }];
	assert.equal(prunableRuns(runs, 0, now).length, 1);
});

test('a prompt-agent automation round-trips with its prompt exactly as typed', () => {
	const prompt = '  Say hello.\n\nIt\'s "quoted" $(date)\n';
	const automation = {
		id: 'auto-2',
		name: 'Morning hello',
		enabled: true,
		trigger: { kind: 'schedule', cron: '0 9 * * *' },
		action: {
			kind: 'promptAgent',
			command: 'agent "$PROMPT"',
			prompt,
			shellProfileId: 'zsh',
			maxDurationSeconds: 600,
		},
		settings: { keepTerminalAfterRun: false, recordSession: true, cooldownSeconds: 0 },
		evaluatedThrough: 0,
	};
	const form = formFromAutomation(automation);
	assert.equal(form.actionKind, 'promptAgent');
	assert.equal(form.prompt, prompt);
	assert.equal(form.maxDurationMinutes, '10');
	const result = formToDraft(form);
	assert.equal(result.ok, true);
	assert.deepEqual(result.draft.action, automation.action);
	assert.equal(formToDraft({ ...form, maxDurationMinutes: 'soon' }).ok, false);
	// Switching back to a command drops the prompt from what is saved.
	assert.deepEqual(formToDraft({ ...form, actionKind: 'runCommand' }).draft.action, {
		kind: 'runCommand',
		command: 'agent "$PROMPT"',
		shellProfileId: 'zsh',
		maxDurationSeconds: 600,
	});
});
