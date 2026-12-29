import assert from 'node:assert/strict';
import test from 'node:test';
import {
	TerminalPresentationCheckpointAuthority,
	TerminalService,
} from '@terminay/server-core';
import {
	createServerTerminalControlAdapter,
	createTerminalControlAdapter,
} from '../dist/index.js';

const pasteStart = '\u001b[200~';
const pasteEnd = '\u001b[201~';
const firstLine =
	'This is a harmless terminal input test. Reply with exactly ENTER-TEST-OK. ';
const longPrompt = (
	firstLine + 'This sentence adds padding. '.repeat(30)
).slice(0, 664);

// Models the observed Codex composer: the raw paste burst outlasts the
// adapter's pause, so an Enter inside that burst adds a newline. An explicit
// bracketed paste ends at its closing marker. The fixture observes complete
// submissions, separately from the writes that delivered them.
function createPasteBurstComposer() {
	const writes = [];
	const submissions = [];
	let draft = '';
	let now = 0;
	let burstUntil = 0;
	let output;
	return {
		writes,
		submissions,
		advance(ms) {
			now += ms;
		},
		enableBracketedPaste() {
			output(Buffer.from('\u001b[?2004h'));
		},
		spawn() {
			return {
				pid: 1815,
				onData(listener) {
					output = listener;
					return () => {};
				},
				onExit: () => () => {},
				kill() {},
				resize() {},
				write(bytes) {
					const input = Buffer.from(bytes).toString('utf8');
					writes.push(input);
					if (input.startsWith(pasteStart) && input.endsWith(pasteEnd)) {
						draft += input.slice(pasteStart.length, -pasteEnd.length);
						burstUntil = now;
					} else if (input === '\r' && now >= burstUntil) {
						submissions.push(draft);
						draft = '';
					} else {
						draft += input === '\r' ? '\n' : input;
						if (input.length >= longPrompt.length) burstUntil = now + 100;
					}
				},
			};
		},
	};
}

for (const [name, prompt] of [
	['single line', longPrompt],
	['literal newline', longPrompt.replace('Reply with', '\nReply with')],
]) {
	// @covers mcp-server: Terminal write boundary
	test(`write_terminal submits a long Codex prompt exactly once (${name})`, async (t) => {
		const composer = createPasteBurstComposer();
		const terminal = new TerminalService({
			serverId: 'codex-submit',
			ptyFactory: composer,
			presentationCheckpoints: new TerminalPresentationCheckpointAuthority(),
		});
		t.after(() => terminal.shutdown());
		await terminal.createSession({
			projectId: 'project',
			sessionId: 'codex',
			shellPath: '/bin/sh',
			cols: 80,
			rows: 24,
		});
		composer.enableBracketedPaste();

		const dispatch = createTerminalControlAdapter({
			adapter: createServerTerminalControlAdapter({
				terminal,
				launchResolver: {},
				inputDelay: async (ms) => composer.advance(ms),
			}),
		});
		const write = (params) =>
			dispatch(
				{
					id: 'submit',
					version: 1,
					op: 'write_terminal',
					params: { terminal: 'codex', ...params },
				},
				{
					terminalSessionId: 'codex',
					projectId: 'project',
					scope: 'write',
					connectionId: 'local',
					requestId: 'submit',
					signal: new AbortController().signal,
				},
			);

		const accepted = await write({ text: prompt, submit: true });
		assert.equal(accepted.submitted, true, JSON.stringify(accepted));
		assert.equal(
			composer.submissions.length,
			1,
			'the prompt must leave the composer after one call',
		);
		assert.equal(composer.submissions[0], prompt);
		assert.deepEqual(composer.writes, [
			`${pasteStart}${prompt}${pasteEnd}`,
			'\r',
		]);
	});
}
