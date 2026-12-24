import assert from 'node:assert/strict';
import test from 'node:test';
import { formatSize } from '@terminay/design-system';
import type {
	BotEngineReason,
	BotEngineStatus,
	BotEnvironmentOverview,
	BotProfile,
	BotSessionRecord,
	BotSessionSummary,
} from '@terminay/protocol';
import {
	acceptChatFiles,
	activeFirst,
	attachmentContentFits,
	attachmentPreviewKind,
	attachmentView,
	type BotEntry,
	backgroundWaitView,
	botActivity,
	botAgentRemember,
	botAvatarStyle,
	botEntries,
	botStatusLabel,
	chatFileKind,
	chatImageAsks,
	chatImageChoice,
	chatImageMayAnimate,
	engineChoiceNeeded,
	engineNeedsAttention,
	engineProblem,
	engineReasonText,
	engineStatus,
	filterCounts,
	foregroundSessions,
	formatPlaybackTime,
	hasTerminayMcpAccess,
	initials,
	investigatesFailures,
	isActiveSession,
	isRememberSession,
	listedBots,
	needsYou,
	newerCopy,
	recentSessions,
	recoveryNotice,
	remembersRules,
	retainRecentSessions,
	SESSION_ORIGIN_CHIPS,
	SESSION_ORIGIN_FILTER_LABELS,
	sessionOriginLabel,
	sessionTitle,
	shortAge,
	signInChoice,
	startupSummary,
	visibleBots,
	withPreviousUsage,
} from './botsModel.ts';
import type { ServerBots } from './useServerBots.ts';

const bot = (id: string, name: string): BotProfile => ({
	id,
	name,
	avatar: '',
	colour: '#7cc4f5',
	description: `${name} helps`,
	instructions: '',
	agentId: 'com.terminay.builtin-agents/codex',
	modelId: null,
	signIn: { kind: 'device' },
	approvalMode: 'ask',
	pinnedMemories: [],
	createdAt: 0,
	updatedAt: 0,
});

const session = (
	id: string,
	state: BotSessionRecord['state'],
	extra: Partial<BotSessionRecord> = {},
): BotSessionRecord => ({
	id,
	botId: 'b',
	origin: { kind: 'chat' },
	snapshot: {
		agentId: 'a',
		modelId: null,
		signIn: { kind: 'none' },
		approvalMode: 'ask',
		instructions: '',
		context: '',
	},
	state,
	startedAt: 100,
	endedAt: null,
	durationMs: 0,
	open: true,
	acpSessionId: null,
	canLoad: true,
	segments: 1,
	transcriptBytes: 0,
	truncated: false,
	runnerOutput: '',
	permission: null,
	permissions: [],
	queuedMessage: null,
	firing: null,
	reason: null,
	recoveryMayHaveLostUpdates: false,
	...extra,
});

const entry = (
	name: string,
	sessions: BotSessionSummary[],
	environment: BotEntry['environment'] = 'running',
): BotEntry => ({
	serverId: 'local',
	serverLabel: 'Local',
	bot: bot(name.toLowerCase().padEnd(12, 'x').slice(0, 12), name),
	sessions,
	environment,
});

test('activity: needs you outranks working, which outranks queued and stopped', () => {
	assert.equal(
		botActivity(
			[session('1', 'running'), session('2', 'needs-you')],
			'running',
		),
		'needs-you',
	);
	assert.equal(botActivity([session('1', 'running')], 'running'), 'working');
	assert.equal(botActivity([session('1', 'queued')], 'stopped'), 'queued');
	assert.equal(botActivity([session('1', 'completed')], 'stopped'), 'stopped');
	assert.equal(botActivity([], 'not-created'), 'stopped');
	assert.equal(botActivity([session('1', 'completed')], 'running'), 'idle');
});

test('a pending permission counts as needing the user', () => {
	const asking = session('1', 'running', {
		permission: {
			id: 'p',
			options: [],
			toolCall: { title: 'git push origin main' },
		},
	});
	assert.equal(botActivity([asking], 'running'), 'needs-you');
	const [item] = needsYou([entry('Site', [asking])]);
	assert.equal(item?.summary, 'Wants to run: git push origin main');
	assert.equal(item?.sessionId, '1');
});

test('filters and search narrow the fleet, and counts match each filter', () => {
	const fleet = [
		entry('Bird', [session('1', 'running')]),
		entry('Sway', [], 'stopped'),
		entry('Gauge', [session('2', 'needs-you')]),
		entry('Frame', []),
	];
	const names = (filter: Parameters<typeof visibleBots>[1], search = '') =>
		visibleBots(fleet, filter, search).map((e) => e.bot.name);
	// The fleet's own order, which is each server's bot order.
	assert.deepEqual(names('all'), ['Bird', 'Sway', 'Gauge', 'Frame']);
	assert.deepEqual(names('working'), ['Bird']);
	assert.deepEqual(names('needs-you'), ['Gauge']);
	assert.deepEqual(names('stopped'), ['Sway']);
	assert.deepEqual(names('all', 'gau'), ['Gauge']);
	assert.deepEqual(names('all', 'LOCAL'), ['Bird', 'Sway', 'Gauge', 'Frame']);
	// Several statuses leave a bot that matches any; none leaves every bot.
	assert.deepEqual(names(['working', 'stopped']), ['Bird', 'Sway']);
	assert.deepEqual(names([]), ['Bird', 'Sway', 'Gauge', 'Frame']);
	assert.deepEqual(names(['needs-you'], 'bird'), []);
	assert.deepEqual(filterCounts(fleet), {
		all: 4,
		working: 1,
		'needs-you': 1,
		stopped: 1,
	});
});

test('needs you lists every waiting session across bots, oldest first', () => {
	const fleet = [
		entry('Bird', [session('late', 'needs-you', { startedAt: 300 })]),
		entry('Gauge', [session('early', 'needs-you', { startedAt: 200 })]),
	];
	assert.deepEqual(
		needsYou(fleet).map((n) => n.sessionId),
		['early', 'late'],
	);
});

test('initials and ages are short enough for a card', () => {
	assert.equal(initials('Site Submitter'), 'SS');
	assert.equal(initials('bird'), 'B');
	assert.equal(initials('  '), '?');
	assert.equal(shortAge(0, 30_000), 'now');
	assert.equal(shortAge(0, 4 * 60_000), '4m');
	assert.equal(shortAge(0, 3 * 3_600_000), '3h');
	assert.equal(shortAge(0, 72 * 3_600_000), '3d ago');
});

test('Investigate failures reads as on unless a profile turns it off', () => {
	assert.equal(investigatesFailures(bot('b', 'Bird')), true);
	assert.equal(
		investigatesFailures({ ...bot('b', 'Bird'), investigateFailures: true }),
		true,
	);
	assert.equal(
		investigatesFailures({ ...bot('b', 'Bird'), investigateFailures: false }),
		false,
	);
	assert.equal(hasTerminayMcpAccess(bot('b', 'Bird')), false);
	assert.equal(
		hasTerminayMcpAccess({ ...bot('b', 'Bird'), terminayMcpAccess: true }),
		true,
	);
	assert.equal(
		hasTerminayMcpAccess({ ...bot('b', 'Bird'), terminayMcpAccess: false }),
		false,
	);
});

test('remember sessions have their own filter, chip, label and title', () => {
	const pass = session('r', 'completed', {
		origin: { kind: 'remember', messageId: 'm'.repeat(24) },
	});
	assert.equal(SESSION_ORIGIN_FILTER_LABELS.remember, 'Remember');
	assert.equal(SESSION_ORIGIN_CHIPS.remember, 'Remember');
	assert.equal(sessionTitle(pass), 'Remember rules');
	assert.equal(sessionOriginLabel(pass.origin), 'Remember rules');
});

test('Remember rules reads as on unless a profile turns it off', () => {
	assert.equal(remembersRules(bot('b', 'Bird')), true);
	assert.equal(
		remembersRules({ ...bot('b', 'Bird'), rememberRules: true }),
		true,
	);
	assert.equal(
		remembersRules({ ...bot('b', 'Bird'), rememberRules: false }),
		false,
	);
});

test('failure investigations have their own filter, chip, label and title', () => {
	assert.deepEqual(Object.keys(SESSION_ORIGIN_FILTER_LABELS), [
		'all',
		'chat',
		'trigger',
		'run-now',
		'failure',
		'check-in',
		'remember',
		'mention',
		'mention-replies',
	]);
	assert.equal(SESSION_ORIGIN_FILTER_LABELS.failure, 'Failure');
	assert.equal(SESSION_ORIGIN_CHIPS.failure, 'Investigate');
	const checkIn = session('c', 'running', {
		origin: {
			kind: 'check-in',
			watchedSessionId: 'w'.repeat(24),
			runningMinutes: 30,
		},
	});
	assert.equal(SESSION_ORIGIN_FILTER_LABELS['check-in'], 'Check-in');
	assert.equal(SESSION_ORIGIN_CHIPS['check-in'], 'Check-in');
	assert.equal(sessionTitle(checkIn), 'Check-in at 30 minutes');
	assert.equal(
		sessionOriginLabel(checkIn.origin),
		'Check-in · after 30 minutes',
	);
	const ref = {
		kind: 'execution' as const,
		sessionId: 's'.repeat(24),
		firingId: null,
		triggerId: 't'.repeat(24),
		triggerName: 'Gitea poll',
		at: 1,
		reason: 'spawn EAGAIN',
	};
	const one = session('i', 'running', {
		origin: { kind: 'failure', failures: [ref], overflow: 0 },
	});
	const many = session('j', 'running', {
		origin: { kind: 'failure', failures: [ref, ref], overflow: 3 },
	});
	assert.equal(sessionOriginLabel(one.origin), 'Investigate failure');
	assert.equal(sessionTitle(one), 'Investigate failure');
	assert.equal(sessionTitle(many), 'Investigate failure (5 failures)');
	const trigger = {
		kind: 'trigger' as const,
		triggerId: 't'.repeat(24),
		triggerName: 'Nightly',
		fireTime: 1,
	};
	assert.equal(sessionOriginLabel(trigger), 'Trigger · Nightly');
	assert.equal(
		sessionOriginLabel({ ...trigger, kind: 'run-now' }),
		'Run now · Nightly',
	);
	assert.equal(sessionOriginLabel({ kind: 'chat' }), 'Chat');
});

test('composer accepts any file: images up to 50 MiB, others up to 5 MiB, four per message', () => {
	const MiB = 1024 * 1024;
	const image = (size = 10) => ({ kind: 'image' as const, size });
	const file = (size = 10) => ({ kind: 'file' as const, size });
	assert.equal(
		acceptChatFiles(0, [image(), file(), file(3 * MiB), image()]).accepted
			.length,
		4,
	);
	const big = acceptChatFiles(0, [image(50 * MiB + 1), file()]);
	assert.equal(big.accepted.length, 1);
	assert.match(big.refusal ?? '', /Images must be 50 MiB/);
	assert.equal(acceptChatFiles(0, [image(50 * MiB)]).refusal, undefined);
	assert.equal(acceptChatFiles(0, [file(5 * MiB)]).refusal, undefined);
	assert.match(
		acceptChatFiles(0, [file(5 * MiB + 1)]).refusal ?? '',
		/Files must be 5 MiB/,
	);
	assert.match(acceptChatFiles(0, [file(0)]).refusal ?? '', /Empty/);
	const fifth = acceptChatFiles(4, [file()]);
	assert.deepEqual(fifth.accepted, []);
	assert.match(fifth.refusal ?? '', /at most 4 files/);
	assert.equal(acceptChatFiles(3, [file(), image()]).accepted.length, 1);
});

// @covers bot-message-log: Large images ask before they are sent
test('an image over 2 MiB asks; over 7 MiB its original cannot be sent', () => {
	const MiB = 1024 * 1024;
	assert.equal(chatImageAsks({ kind: 'image', size: 2 * MiB }), false);
	assert.equal(chatImageAsks({ kind: 'image', size: 2 * MiB + 1 }), true);
	assert.equal(chatImageAsks({ kind: 'file', size: 4 * MiB }), false);
	const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]);
	const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	assert.deepEqual(chatImageChoice(3 * MiB, jpeg), { notes: [] });
	assert.match(chatImageChoice(3 * MiB, png).notes.join(), /first frame/);
	const gif = new TextEncoder().encode('GIF89a');
	assert.match(chatImageChoice(3 * MiB, gif).notes.join(), /first frame/);
	assert.match(chatImageChoice(5 * MiB, jpeg).notes.join(), /Claude/);
	assert.equal(chatImageChoice(7 * MiB, jpeg).originalRefusal, undefined);
	assert.match(
		chatImageChoice(7 * MiB + 1, jpeg).originalRefusal ?? '',
		/over 7 MiB/,
	);
});

test('only an image that may be animated is called animated', () => {
	const ascii = (text: string) => [...new TextEncoder().encode(text)];
	const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
	const chunk = (type: string, size: number) => [
		0,
		0,
		0,
		size,
		...ascii(type),
		...new Array(size + 4).fill(0),
	];
	const png = (...types: string[]) =>
		Uint8Array.from([...signature, ...types.flatMap((t) => chunk(t, 8))]);
	assert.equal(chatImageMayAnimate(png('IHDR', 'acTL', 'IDAT')), true);
	assert.equal(chatImageMayAnimate(png('IHDR', 'IDAT', 'acTL')), false);
	// A chunk past the given bytes: it cannot be ruled out.
	assert.equal(chatImageMayAnimate(png('IHDR', 'iCCP')), true);
	const webp = (flags: number) =>
		Uint8Array.from([...ascii('RIFF....WEBPVP8X'), 10, 0, 0, 0, flags, 0]);
	assert.equal(chatImageMayAnimate(webp(0x02)), true);
	assert.equal(chatImageMayAnimate(webp(0x10)), false);
	assert.equal(chatImageMayAnimate(Uint8Array.from(ascii('GIF89a'))), true);
	assert.equal(
		chatImageMayAnimate(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])),
		false,
	);
});

test('file kind comes from content, never the claimed type or name', () => {
	const png = Uint8Array.from([
		0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
	]);
	const zip = Uint8Array.from([0x50, 0x4b, 0x03, 0x04]);
	assert.equal(chatFileKind(png), 'image');
	assert.equal(chatFileKind(zip), 'file');
	assert.equal(
		chatFileKind(new TextEncoder().encode('<svg onload=x>')),
		'file',
	);
	assert.equal(chatFileKind(new Uint8Array()), 'file');
});

test('only raster images and known video and audio render; the rest are chips', () => {
	for (const mime of ['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
		assert.equal(attachmentView(mime), 'image');
	for (const mime of ['video/mp4', 'video/webm'])
		assert.equal(attachmentView(mime), 'video');
	for (const mime of [
		'audio/mpeg',
		'audio/wav',
		'audio/ogg',
		'audio/flac',
		'audio/mp4',
	])
		assert.equal(attachmentView(mime), 'audio');
	for (const mime of [
		'audio/aac',
		'audio/x-wav',
		'application/octet-stream',
		'text/html',
		'image/svg+xml',
		'video/x-matroska',
		'video/quicktime',
		'',
	])
		assert.equal(attachmentView(mime), 'file');
	assert.equal(formatSize(512), '512 B');
	assert.equal(formatSize(1536), '1.5 KB');
	assert.equal(formatSize(3 * 1024 * 1024), '3 MB');
});

// @covers bot-engine-recovery: Individual bot views expose recovery
test('an environment that needs the user names the bot, the tone and the action', () => {
	const missing = recoveryNotice('Codexia', 'not-created');
	assert.equal(missing?.kind, 'not-created');
	assert.equal(missing?.tone, 'warn');
	assert.equal(missing?.create, 'Create environment');
	assert.equal(missing?.recreate, undefined);
	assert.match(missing?.title ?? '', /^Codexia’s environment is not created$/);

	const failed = recoveryNotice('Codexia', 'failed');
	assert.equal(failed?.tone, 'error');
	assert.equal(failed?.create, 'Try again');
	assert.equal(failed?.recreate, true);

	// Container updates are shown on the Overview from the bot's own
	// container, never here from the shared image's state.
	for (const state of ['running', 'stopped', 'starting', 'building'] as const)
		assert.equal(recoveryNotice('Codexia', state), undefined);
	assert.equal(recoveryNotice('Codexia', undefined), undefined);
});

test('startup attempts read as plain words', () => {
	const attempt = {
		stage: 'adapter-check',
		temporary: true,
		code: 'adapter-timeout',
		at: 0,
		cause: 'slow',
	} as const;
	const time = () => '10:00:30';
	assert.equal(
		startupSummary({ state: 'completed', dispatchedAt: 5, attempts: [] }),
		null,
	);
	assert.equal(
		startupSummary({
			state: 'completed',
			dispatchedAt: 5,
			retryLimit: 3,
			attempts: [attempt],
		}),
		'Started on attempt 2 of 4.',
	);
	assert.equal(
		startupSummary(
			{
				state: 'running',
				dispatchedAt: null,
				retryLimit: 3,
				retryAt: 30_000,
				attempts: [attempt, attempt],
			},
			time,
		),
		'Retrying: attempt 3 of 4 at 10:00:30.',
	);
	assert.equal(
		startupSummary({
			state: 'failed',
			dispatchedAt: null,
			retryLimit: 3,
			attempts: [attempt, attempt, attempt, attempt],
			startupFailure: {
				stage: 'adapter-check',
				temporary: true,
				code: 'adapter-timeout',
			},
		}),
		'Failed after 4 attempts.',
	);
	// A lasting final failure is not in the temporary history.
	assert.equal(
		startupSummary({
			state: 'failed',
			dispatchedAt: null,
			attempts: [attempt],
			startupFailure: {
				stage: 'adapter-check',
				temporary: false,
				code: 'adapter-lasting',
			},
		}),
		'Failed after 2 attempts.',
	);
});

const at = (
	id: string,
	state: BotSessionSummary['state'],
	startedAt: number,
): BotSessionSummary => session(id, state, { startedAt });
const ids = (list: readonly BotSessionSummary[]) => list.map((s) => s.id);

test('queued, running and needs you are active; every other state is not', () => {
	for (const state of ['queued', 'running', 'needs-you'] as const)
		assert.equal(isActiveSession(session(state, state)), true, state);
	for (const state of [
		'suspended',
		'completed',
		'stopped',
		'timed-out',
		'failed',
		'interrupted',
	] as const)
		assert.equal(isActiveSession(session(state, state)), false, state);
});

// @covers terminay-bots: Active sessions pinned in recent sessions
test('recent sessions pin active above inactive, each group newest first', () => {
	const input = [
		at('done-new', 'completed', 500),
		at('run-old', 'running', 100),
		at('fail-mid', 'failed', 400),
		at('queued-new', 'queued', 450),
		at('needs-mid', 'needs-you', 300),
		at('stopped-old', 'stopped', 200),
	];
	const before = ids(input);
	assert.deepEqual(ids(recentSessions(input, 6)), [
		'queued-new',
		'needs-mid',
		'run-old',
		'done-new',
		'fail-mid',
		'stopped-old',
	]);
	assert.deepEqual(ids(input), before, 'input is not mutated');
});

// @covers terminay-bots: Active sessions pinned in recent sessions
test('a suspended session is not pinned', () => {
	assert.deepEqual(
		ids(
			recentSessions(
				[at('paused', 'suspended', 100), at('done', 'completed', 200)],
				6,
			),
		),
		['done', 'paused'],
	);
});

// @covers terminay-bots: Active sessions pinned in recent sessions
test('the cap applies after pinning, so an old active session stays', () => {
	const ended = Array.from({ length: 8 }, (_, i) =>
		at(`done-${i}`, 'completed', 200 + i),
	);
	const shown = recentSessions([...ended, at('run', 'running', 1)], 6);
	assert.equal(shown.length, 6);
	assert.equal(shown[0]?.id, 'run');
	assert.deepEqual(ids(shown.slice(1)), [
		'done-7',
		'done-6',
		'done-5',
		'done-4',
		'done-3',
	]);
});

test('with more active sessions than rows, the newest active are shown', () => {
	const active = Array.from({ length: 8 }, (_, i) =>
		at(`q-${i}`, 'queued', 100 + i),
	);
	const shown = recentSessions([at('done', 'completed', 999), ...active], 6);
	assert.deepEqual(ids(shown), ['q-7', 'q-6', 'q-5', 'q-4', 'q-3', 'q-2']);
});

test('the Sessions list order puts every active session first, each group newest first, keeping all', () => {
	// #957: a working session started before four that are done.
	const input = [
		at('paused', 'suspended', 900),
		at('wait', 'queued', 800),
		at('done-1', 'completed', 700),
		at('done-2', 'completed', 600),
		at('done-3', 'failed', 500),
		at('ask', 'needs-you', 450),
		at('work', 'running', 400),
		{
			...at('remembered', 'running', 250),
			origin: { kind: 'remember', messageId: 'm' },
		} as BotSessionSummary,
		at('done-4', 'stopped', 100),
	];
	const before = ids(input);
	assert.deepEqual(ids(activeFirst(input)), [
		'wait',
		'ask',
		'work',
		'remembered',
		'paused',
		'done-1',
		'done-2',
		'done-3',
		'done-4',
	]);
	assert.deepEqual(ids(input), before, 'input is not mutated');
	assert.notEqual(activeFirst(input), input);
});

test('the session being read follows the later of its two copies', () => {
	const running = session('s', 'running', { transcriptBytes: 100 });
	const longer = { ...running, transcriptBytes: 300 };
	const ended = { ...running, state: 'completed' as const };
	assert.equal(newerCopy(undefined, running), running);
	assert.equal(newerCopy(longer, running), longer, 'more transcript wins');
	assert.equal(newerCopy(running, longer), longer, 'from either side');
	assert.equal(newerCopy(running, ended), ended, 'an ended copy wins');
	assert.equal(newerCopy(ended, longer), ended);
	const same = { ...running };
	assert.equal(newerCopy(same, running), same, 'a tie keeps the live copy');
});

test('retained sessions keep the newest plus older active ones, newest first', () => {
	const ended = Array.from({ length: 25 }, (_, i) =>
		at(`done-${i}`, 'completed', 100 + i),
	);
	const kept = retainRecentSessions(
		[at('needs', 'needs-you', 1), ...ended, at('old-done', 'failed', 2)],
		20,
	);
	assert.equal(kept.length, 21);
	assert.equal(kept.at(-1)?.id, 'needs');
	assert.ok(!kept.some((s) => s.id === 'old-done'));
	for (let i = 1; i < kept.length; i++)
		assert.ok(
			(kept[i - 1]?.startedAt ?? 0) >= (kept[i]?.startedAt ?? 0),
			'newest first',
		);
	assert.equal(
		recentSessions(kept, 6)[0]?.id,
		'needs',
		'the rail pins it first',
	);
});

const overviewAt = (
	state: BotEnvironmentOverview['state'],
	sampledAt: number,
	usageRead: boolean,
	figures: Partial<BotEnvironmentOverview> = {},
): BotEnvironmentOverview => ({
	botId: 'birdbot00001',
	state,
	uptimeMs: 0,
	image: 'terminay-bot:local',
	fingerprint: 'f',
	current: true,
	homeVolume: 'terminay-bot-birdbot00001-home',
	limits: { cpus: 2, memoryBytes: 4 * 1024 ** 3, pids: 512 },
	limitsEnforced: true,
	engineSocket: 'proxy',
	limitsChangePending: false,
	cpuPercent: null,
	memoryBytes: null,
	homeBytes: null,
	sampledAt,
	log: '',
	usageRead,
	...figures,
});

test('a state read keeps the figures on screen with the time they were read', () => {
	const shown = overviewAt('running', 100, true, {
		cpuPercent: 12,
		memoryBytes: 64,
		homeBytes: 2048,
		log: 'up\n',
	});
	const merged = withPreviousUsage(shown, overviewAt('running', 900, false));
	assert.equal(merged.cpuPercent, 12);
	assert.equal(merged.homeBytes, 2048);
	assert.equal(merged.log, 'up\n');
	assert.equal(merged.sampledAt, 100);
	assert.equal(merged.usageRead, true);
});

test('a state read after the machine stops drops CPU and memory but keeps home and log', () => {
	const shown = overviewAt('running', 100, true, {
		cpuPercent: 12,
		memoryBytes: 64,
		homeBytes: 2048,
		log: 'up\n',
	});
	const merged = withPreviousUsage(shown, overviewAt('stopped', 900, false));
	assert.equal(merged.state, 'stopped');
	assert.equal(merged.cpuPercent, null);
	assert.equal(merged.memoryBytes, null);
	assert.equal(merged.homeBytes, 2048);
	assert.equal(merged.sampledAt, 100);
});

test('a state read with nothing read yet is shown as it is', () => {
	const next = overviewAt('running', 900, false);
	assert.equal(withPreviousUsage(undefined, next), next);
	assert.equal(withPreviousUsage(overviewAt('running', 1, false), next), next);
});

test('an older server full response replaces previous measurements even on a state request', () => {
	const previous = overviewAt('running', 100, true, { cpuPercent: 12 });
	const next = {
		...overviewAt('running', 900, true, { cpuPercent: 42 }),
		usageRead: undefined,
	};
	assert.equal(withPreviousUsage(previous, next), next);
});

test('playback time is m:ss, h:mm:ss past an hour, and --:-- while unknown', () => {
	assert.equal(formatPlaybackTime(0), '0:00');
	assert.equal(formatPlaybackTime(7.9), '0:07');
	assert.equal(formatPlaybackTime(184), '3:04');
	assert.equal(formatPlaybackTime(3723), '1:02:03');
	for (const unknown of [undefined, Number.NaN, Number.POSITIVE_INFINITY, -1])
		assert.equal(formatPlaybackTime(unknown), '--:--');
});

test('bot avatar style defaults to critter unless explicitly character', () => {
	assert.equal(botAvatarStyle({}), 'critter');
	assert.equal(botAvatarStyle({ avatarStyle: 'critter' }), 'critter');
	assert.equal(botAvatarStyle({ avatarStyle: 'character' }), 'character');
});

// @covers bot-background-wait: A background wait can be diagnosed
test('a held session says what holds it, what was asked and how it answered', () => {
	const time = (at: number) => `T${at}`;
	assert.equal(backgroundWaitView({ state: 'running' }, time), null);
	const backgroundWait = {
		waitingSince: 1,
		items: [
			{ id: 'a', kind: 'local_bash', description: 'watch CI' },
			{ id: 'b', kind: 'local_agent', description: 'research' },
			{ id: 'c', kind: 'other', description: '' },
		],
		omitted: 2,
		followUps: 0,
		lastActivityAt: 3,
		checks: 2,
		lastCheckAt: 4,
		lastAnswer: 'waiting',
	} as const;
	const live = backgroundWaitView({ state: 'running', backgroundWait }, time);
	assert.equal(live?.waiting, true);
	assert.equal(live?.headline, 'Held open by background work since T1.');
	assert.deepEqual(
		live?.items.map((i) => `${i.kind}: ${i.text}`),
		['Shell or Monitor: watch CI', 'Subagent: research', 'Background task: c'],
	);
	assert.deepEqual(live?.facts, [
		'2 more not listed.',
		'Last activity at T3.',
		'Asked 2 times whether it is done, last at T4.',
		'It last said it is still waiting.',
	]);
	const over = backgroundWaitView(
		{
			state: 'completed',
			backgroundWait: {
				...backgroundWait,
				waitingSince: null,
				items: [],
				omitted: 0,
				followUps: 1,
				checks: 1,
				lastAnswer: 'done',
			},
		},
		time,
	);
	assert.equal(over?.waiting, false);
	assert.equal(over?.headline, 'Waited on background work after a turn ended.');
	assert.deepEqual(over?.facts, [
		'Waiting for a follow-up turn for a finished background task.',
		'Last activity at T3.',
		'Asked once whether it is done, last at T4.',
		'It said it is done.',
	]);
});

const remembering = (
	id: string,
	state: BotSessionRecord['state'],
	startedAt = 900,
	extra: Partial<BotSessionRecord> = {},
): BotSessionRecord =>
	session(id, state, {
		origin: { kind: 'remember', messageId: 'm'.repeat(24) },
		startedAt,
		...extra,
	});

test('only remember executions are remember sessions', () => {
	assert.equal(isRememberSession(remembering('r', 'running')), true);
	assert.equal(isRememberSession(session('c', 'running')), false);
	assert.deepEqual(
		ids(
			foregroundSessions([
				remembering('r', 'running'),
				session('c', 'completed'),
			]),
		),
		['c'],
	);
});

test('a running remember execution leaves the card idle and the dashboard filters unmoved', () => {
	const only = [remembering('r', 'running'), session('c', 'completed')];
	assert.equal(botActivity(only, 'running'), 'idle');
	assert.equal(botActivity([remembering('r', 'queued')], 'running'), 'idle');
	assert.equal(botActivity([remembering('r', 'queued')], 'stopped'), 'stopped');
	const counts = filterCounts([entry('Bird', only)]);
	assert.equal(counts.working, 0);
	assert.equal(counts['needs-you'], 0);
	assert.deepEqual(
		visibleBots([entry('Bird', only)], 'working', '').map((e) => e.bot.name),
		[],
	);
	// A real session still reads as it did.
	assert.equal(
		botActivity([...only, session('w', 'running')], 'running'),
		'working',
	);
});

test('a remember execution never appears in Needs you, even holding a permission', () => {
	const held = remembering('r', 'needs-you', 900, {
		permission: { id: 'p', options: [], toolCall: { title: 'rm -rf /' } },
	});
	assert.deepEqual(needsYou([entry('Bird', [held])]), []);
	assert.equal(botActivity([held], 'running'), 'idle');
	const waiting = session('w', 'needs-you', { startedAt: 50 });
	assert.deepEqual(
		needsYou([entry('Bird', [held, waiting])]).map((i) => i.sessionId),
		['w'],
	);
});

// @covers terminay-bots: Remember executions stay in the background
test('the context rail leaves remember executions out of recent sessions', () => {
	const input = [
		remembering('r-run', 'running', 999),
		remembering('r-done', 'completed', 998),
		at('chat-done', 'completed', 500),
		at('chat-run', 'running', 100),
	];
	assert.deepEqual(ids(recentSessions(input, 6)), ['chat-run', 'chat-done']);
});

test('retained sessions leave remember executions out, so they take no place', () => {
	const passes = Array.from({ length: 30 }, (_, i) =>
		remembering(`r-${i}`, i === 0 ? 'running' : 'completed', 1000 + i),
	);
	const chats = Array.from({ length: 5 }, (_, i) =>
		at(`c-${i}`, 'completed', 100 + i),
	);
	const kept = retainRecentSessions([...passes, ...chats], 20);
	assert.deepEqual(ids(kept), ['c-4', 'c-3', 'c-2', 'c-1', 'c-0']);
	assert.equal(kept[0]?.id, 'c-4', 'the card latest session is a chat');
});

test('an agent reports remember availability, or nothing when malformed', () => {
	assert.deepEqual(botAgentRemember({ available: true }), { available: true });
	assert.deepEqual(
		botAgentRemember({ available: false, reason: 'No tools-off mode.' }),
		{ available: false, reason: 'No tools-off mode.' },
	);
	assert.equal(botAgentRemember({ available: false }), undefined);
	assert.equal(botAgentRemember({ available: 'yes' }), undefined);
	assert.equal(botAgentRemember(null), undefined);
	assert.equal(botAgentRemember(undefined), undefined);
});

// @covers bot-engine-recovery: Individual bot views expose recovery
test('the engine card shows only for a known engine problem, never while loading', () => {
	const image = (
		state: 'missing' | 'building' | 'current' | 'outdated' | 'failed',
	) => ({
		state,
		fingerprint: null,
		builtAt: null,
		error: null,
	});
	const at = (
		status: Parameters<typeof engineNeedsAttention>[0]['status'],
		error?: string,
		busy = false,
	) => engineNeedsAttention({ status, error, busy });
	// Not read yet: nothing to say.
	assert.equal(at(undefined), false);
	// A failed read, or a check the card started, keeps it.
	assert.equal(at(undefined, 'Server unavailable'), true);
	assert.equal(at(undefined, undefined, true), true);
	// What the server says.
	assert.equal(at({ available: false, image: image('missing') }), true);
	assert.equal(at({ available: false, image: image('current') }), true);
	assert.equal(at({ available: true, image: image('missing') }), true);
	assert.equal(at({ available: true, image: image('failed') }), true);
	assert.equal(at({ available: true, image: image('current') }), false);
	assert.equal(at({ available: true, image: image('outdated') }), false);
	assert.equal(at({ available: true, image: image('building') }), false);
});

test('the Bots page names an engine problem only when it knows of one', () => {
	const image = (
		state: 'missing' | 'building' | 'current' | 'outdated' | 'failed',
	) => ({ state, fingerprint: null, builtAt: null, error: null });
	const build = { state: 'failed' } as never;
	const at = (
		status: Parameters<typeof engineProblem>[0]['status'],
		error?: string,
	) => engineProblem({ status, error });
	assert.equal(at(undefined), undefined);
	assert.equal(at(undefined, 'Server unavailable'), 'error');
	assert.equal(
		at({ available: false, image: image('current') }),
		'unavailable',
	);
	assert.equal(at({ available: true, image: image('missing') }), 'missing');
	assert.equal(at({ available: true, image: image('failed') }), 'failed');
	// A failed build with its progress on hand has its own banner.
	assert.equal(
		at({ available: true, image: image('failed'), build }),
		undefined,
	);
	assert.equal(at({ available: true, image: image('building') }), undefined);
	assert.equal(at({ available: true, image: image('outdated') }), undefined);
	assert.equal(at({ available: true, image: image('current') }), undefined);
});

test('the Sign-in card saves only a saved token, and says which way is still in use', () => {
	const ways = [
		{ value: 'device', label: 'Sign in with Claude', ready: false },
		{ value: 'CLAUDE_CODE_OAUTH_TOKEN', label: 'Sign-in token', ready: false },
		{ value: 'ANTHROPIC_API_KEY', label: 'API key', ready: true },
	];
	assert.deepEqual(signInChoice(ways, null, null, 'Claude Code'), {
		save: false,
		hint: 'Claude Code is not signed in. Choose how it signs in.',
	});
	assert.equal(
		signInChoice(
			ways,
			'CLAUDE_CODE_OAUTH_TOKEN',
			'ANTHROPIC_API_KEY',
			'Claude Code',
		).save,
		true,
	);
	assert.deepEqual(
		signInChoice(
			ways,
			'ANTHROPIC_API_KEY',
			'CLAUDE_CODE_OAUTH_TOKEN',
			'Claude Code',
		),
		{
			save: false,
			hint: 'Claude Code still signs in with API key until a value is saved here.',
		},
	);
	// A device sign-in is never chosen from here, even when it is ready.
	assert.deepEqual(
		signInChoice(
			[{ ...ways[0], ready: true }, ...ways.slice(1)],
			'ANTHROPIC_API_KEY',
			'device',
			'Claude Code',
		),
		{
			save: false,
			hint: 'Claude Code still signs in with API key until this sign-in completes.',
		},
	);
	assert.deepEqual(signInChoice(ways, null, 'device', 'Claude Code'), {
		save: false,
		hint: 'Claude Code is not signed in until this sign-in completes.',
	});
	assert.equal(
		signInChoice(ways, 'ANTHROPIC_API_KEY', 'ANTHROPIC_API_KEY', 'Claude Code')
			.save,
		false,
	);
});

// @covers terminay-bots: Bot states use the shared status words
test('a disabled bot is written as turned off, whatever it is doing', () => {
	assert.equal(
		botStatusLabel({ enabled: false }, 'idle'),
		'Stopped, turned off',
	);
	assert.equal(
		botStatusLabel({ enabled: false }, 'working'),
		'Stopped, turned off',
	);
	assert.equal(botStatusLabel({ enabled: true }, 'idle'), 'Idle');
	assert.equal(botStatusLabel({}, 'stopped'), 'Stopped');
	assert.equal(botStatusLabel({ enabled: true }, 'working'), 'Working');
});

// @covers terminay-bots: Bot lists follow the server's order
test('a server that keeps an order lists its bots in it; one that does not, by name', () => {
	const bots = [
		{ id: 'c', name: 'Cal' },
		{ id: 'a', name: 'Ada' },
		{ id: 'b', name: 'Bea' },
	];
	assert.deepEqual(
		listedBots(bots, true).map((b) => b.name),
		['Cal', 'Ada', 'Bea'],
	);
	assert.deepEqual(
		listedBots(bots, false).map((b) => b.name),
		['Ada', 'Bea', 'Cal'],
	);
});

test('a filter hides bots without changing the order of the rest', () => {
	const fleet = [
		entry('Cal', [session('1', 'running')]),
		entry('Ada', [], 'stopped'),
		entry('Bea', [session('2', 'running')]),
	];
	assert.deepEqual(
		visibleBots(fleet, 'working', '').map((e) => e.bot.name),
		['Cal', 'Bea'],
	);
});

// @covers terminay-bots: Bot lists follow the server's order
test("bots from two servers stay together, each in its server's order", () => {
	const server = (
		serverId: string,
		bots: { id: string; name: string }[],
		orderSupported: boolean,
	) =>
		({
			serverId,
			label: serverId,
			orderSupported,
			bots,
			agents: [],
			sessions: new Map(),
			environments: new Map(),
			upcoming: new Map(),
		}) as unknown as ServerBots;
	const servers = new Map([
		[
			'one',
			server(
				'one',
				[
					{ id: 'c', name: 'Cal' },
					{ id: 'a', name: 'Ada' },
				],
				true,
			),
		],
		[
			'two',
			server(
				'two',
				[
					{ id: 'z', name: 'Zed' },
					{ id: 'b', name: 'Bea' },
				],
				false,
			),
		],
	]);
	assert.deepEqual(
		botEntries(servers).map((e) => `${e.serverId}:${e.bot.name}`),
		['one:Cal', 'one:Ada', 'two:Bea', 'two:Zed'],
	);
});

// @covers bot-message-log: Attachment preview kind
test('an attachment previews by sniffed image or by its name, case ignored', () => {
	assert.equal(attachmentPreviewKind('chart.pdf', 'image/png'), 'image');
	assert.equal(
		attachmentPreviewKind('REPORT.PDF', 'application/octet-stream'),
		'pdf',
	);
	assert.equal(
		attachmentPreviewKind('Index.HTML', 'application/octet-stream'),
		'html',
	);
	assert.equal(
		attachmentPreviewKind('page.htm', 'application/octet-stream'),
		'html',
	);
	assert.equal(
		attachmentPreviewKind('page.xhtml', 'application/octet-stream'),
		'html',
	);
	assert.equal(
		attachmentPreviewKind('diagram.svg', 'application/octet-stream'),
		'image',
	);
	for (const name of ['notes.md', 'notes.markdown', 'doc.mdx'])
		assert.equal(
			attachmentPreviewKind(name, 'application/octet-stream'),
			'markdown',
		);
	for (const [name, mime] of [
		['clip.mp4', 'video/mp4'],
		['take.wav', 'audio/wav'],
		['data.json', 'application/octet-stream'],
		['fake.png', 'application/octet-stream'],
		['scan.bmp', 'application/octet-stream'],
		['README', 'application/octet-stream'],
		['song.html', 'audio/mpeg'],
		// Active content is only downloaded.
		['build.js', 'application/octet-stream'],
		['feed.xml', 'application/octet-stream'],
		// A name that is a hidden file, not an extension.
		['.html', 'application/octet-stream'],
		['.pdf', 'application/octet-stream'],
		// Names that are properties of every object name no kind.
		['notes.toString', 'application/octet-stream'],
		['x.constructor', 'application/octet-stream'],
		['x.__proto__', 'application/octet-stream'],
	])
		assert.equal(attachmentPreviewKind(name, mime), undefined, name);
});

test('an attachment preview checks its bytes fit the kind', () => {
	const text = new TextEncoder();
	assert.equal(
		attachmentContentFits(
			'pdf',
			'application/octet-stream',
			text.encode('%PDF-1.7\n'),
		),
		true,
	);
	assert.equal(
		attachmentContentFits(
			'pdf',
			'application/octet-stream',
			new Uint8Array([0x50, 0x4b, 3, 4, 0]),
		),
		false,
	);
	assert.equal(
		attachmentContentFits(
			'html',
			'application/octet-stream',
			text.encode('<p>hé</p>'),
		),
		true,
	);
	assert.equal(
		attachmentContentFits(
			'html',
			'application/octet-stream',
			new Uint8Array([0x3c, 0xff, 0xfe]),
		),
		false,
	);
	assert.equal(
		attachmentContentFits(
			'image',
			'application/octet-stream',
			text.encode('<svg/>'),
		),
		true,
	);
	assert.equal(
		attachmentContentFits('image', 'image/png', new Uint8Array([1])),
		true,
	);
});

const downEngine = (
	reason: BotEngineReason | null,
	patch: Partial<BotEngineStatus> = {},
) => ({ engine: null, reason, pinned: null, candidates: [], ...patch });

const runningEngines = (...addresses: (string | null)[]) =>
	addresses.map((address) => ({
		kind: 'docker' as const,
		address,
		available: true,
		reason: null,
	}));

// @covers terminay-bots: An unavailable engine is explained once
// @covers terminay-bots: The Engine row names what an unavailable engine needs
test('every reason an engine is unavailable has full sentences said once, and a status that is not Offline', () => {
	const statuses: Record<BotEngineReason | 'none', string> = {
		'not-installed': 'needs-you, install an engine',
		'not-running': 'stopped',
		'permission-denied': 'needs-you, allow access',
		'remote-engine': 'needs-you, use a local engine',
		'unsupported-engine-mode': 'needs-you, use a supported engine',
		'unsupported-platform': 'failed, unsupported platform',
		'engine-changed': 'needs-you, confirm the engine',
		none: 'failed',
	};
	for (const [reason, expected] of Object.entries(statuses)) {
		const down = downEngine(
			reason === 'none' ? null : (reason as BotEngineReason),
		);
		const text = engineReasonText(down);
		assert.match(text, /^[A-Z].*\.$/, reason);
		const sentences = text.split(/(?<=\.) /);
		assert.equal(new Set(sentences).size, sentences.length, reason);
		const { status, detail } = engineStatus(down);
		assert.equal(detail ? `${status}, ${detail}` : status, expected, reason);
	}
});

// @covers terminay-bots: An unavailable engine is explained once
test('a choice is asked for only when several engines can be chosen and none is', () => {
	const two = runningEngines('unix:///a.sock', 'unix:///b.sock');
	const choice = downEngine('not-running', { candidates: two });
	assert.equal(engineChoiceNeeded(choice), true);
	assert.match(engineReasonText(choice), /Choose the one bots should use\.$/);
	assert.deepEqual(engineStatus(choice), {
		status: 'needs-you',
		detail: 'choose an engine',
	});
	// One that is up but not in use failed some other way: it is not stopped.
	const one = downEngine('not-running', { candidates: two.slice(1) });
	assert.equal(engineStatus(one).status, 'failed');
	assert.doesNotMatch(engineReasonText(one), /not running|Start it/);
	for (const other of [
		one,
		downEngine('not-running', {
			candidates: two.map((c) => ({ ...c, available: false })),
		}),
		downEngine('not-running', {
			candidates: runningEngines('unix:///a.sock', null),
		}),
		downEngine('not-running', {
			candidates: two,
			pinned: { kind: 'docker', address: 'unix:///c.sock' },
		}),
		downEngine('remote-engine', { candidates: two }),
	])
		assert.equal(engineChoiceNeeded(other), false);
});

// @covers terminay-bots: The Engine row names what an unavailable engine needs
test('a chosen engine whose socket is gone is stopped, not missing', () => {
	const gone = downEngine('not-installed', {
		engine: 'podman',
		pinned: { kind: 'podman', address: 'unix:///run/podman/podman.sock' },
	});
	assert.deepEqual(engineStatus(gone), { status: 'stopped' });
	assert.match(engineReasonText(gone), /not running\. Start it/);
});

// @covers bot-mentions: The host answers last
test("a host's closing turn is named Mention replies, with its own filter", () => {
	const closing = session('c', 'running', {
		origin: {
			kind: 'mention-replies',
			messageId: 'm'.repeat(24),
			threadId: 't'.repeat(24),
		},
	});
	assert.equal(sessionTitle(closing), 'Mention replies');
	assert.equal(sessionOriginLabel(closing.origin), 'Mention replies');
	assert.equal(
		SESSION_ORIGIN_FILTER_LABELS['mention-replies'],
		'Mention replies',
	);
	assert.equal(SESSION_ORIGIN_CHIPS['mention-replies'], 'Replies');
});
