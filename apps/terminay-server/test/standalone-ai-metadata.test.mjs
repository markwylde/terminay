import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	TerminayAiClient,
	TerminayClient,
	TerminayClientFacade,
	TerminayTerminalClient,
	WebSocketByteTransport,
	WorkspaceClient,
} from '@terminay/client-core';
import { WebSocket } from 'ws';
import {
	removeRootAfter,
	standaloneStartArgs,
	startStandaloneServer,
} from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

// Issue #1054: a standalone server started with --ai-providers runs the
// provider CLI for "Set tab title with AI", and the prompt it sends carries
// the terminal's recent output.

const MARKER = 'standalone-ai-replay-marker-1054';
const TITLE = 'Fake Codex Title';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(read, describe, timeoutMs = 30000) {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const value = await read();
		if (value) return value;
		if (Date.now() > deadline) throw new Error(`timed out: ${describe()}`);
		await sleep(100);
	}
}

// @covers ai-tab-metadata: Identical generation behaviour on every server
// @covers ai-tab-metadata: AI provider execution happens on the server machine
test('the standalone server generates a tab title with a CLI provider from the terminal’s output', {
	timeout: 90000,
	skip: process.platform === 'win32' ? 'POSIX shell scripts' : false,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-ai-metadata-'));
	removeRootAfter(t, root);
	const dataRoot = join(root, 'data');
	await mkdir(dataRoot, { recursive: true });
	const promptFile = join(root, 'codex-prompt.txt');
	const argsFile = join(root, 'codex-args.json');
	// A fake Codex CLI: it records its arguments and the prompt it reads on
	// stdin, and answers with a title.
	const codex = join(root, 'fake-codex.sh');
	await writeFile(
		codex,
		`#!/bin/sh\n"${process.execPath}" -e 'require("fs").writeFileSync(process.argv[1], JSON.stringify(process.argv.slice(2)))' "${argsFile}" "$@"\ncat > "${promptFile}"\nprintf '%s\\n' '${TITLE}'\n`,
	);
	await chmod(codex, 0o755);
	// The default terminal prints a marker and stays running.
	const shell = join(root, 'shell.sh');
	await writeFile(shell, `#!/bin/sh\necho ${MARKER}\nexec sleep 600\n`);
	await chmod(shell, 0o755);
	await writeFile(
		join(dataRoot, 'settings.v1.json'),
		JSON.stringify({
			shell: { program: '/bin/sh', startupMode: 'non-login', extraArgs: shell },
		}),
	);
	await withoutServerDesktop(dataRoot);
	const { ready, stop, stderr } = await startStandaloneServer(t, {
		root,
		args: standaloneStartArgs({ serverId: 'ai-metadata-test', root }),
		env: {
			TERMINAY_AI_PROVIDERS: 'codex',
			TERMINAY_CODEX_COMMAND: codex,
		},
	});
	const token = new URLSearchParams(
		new URL(ready.pairing.pairingUrl).hash.slice(1),
	).get('pairingToken');
	assert.ok(token);
	const client = new TerminayClient({
		transport: new WebSocketByteTransport({
			origin: ready.protocolEndpoint,
			authToken: token,
			WebSocket,
		}),
		clientId: 'ai-metadata-test',
		reconnect: false,
	});
	try {
		await client.connect();
		const workspace = new WorkspaceClient(client);
		let lastSnapshot;
		// The default terminal.
		const target = await until(
			async () => {
				const snapshot = await workspace.snapshot();
				lastSnapshot = snapshot;
				const panel = Object.values(snapshot.panels ?? {}).find(
					(candidate) =>
						candidate?.type === 'terminal' &&
						typeof candidate.sessionId === 'string',
				);
				if (panel === undefined) return undefined;
				return {
					serverId: 'ai-metadata-test',
					projectId: panel.projectId,
					panelId: panel.id,
					sessionId: panel.sessionId,
				};
			},
			() =>
				`a terminal panel in ${JSON.stringify(lastSnapshot).slice(0, 3000)}`,
		);
		// The server has read the marker line from the PTY once the session's
		// output position has passed it.
		const terminals = new TerminayTerminalClient(client);
		await until(
			async () =>
				(await terminals.list(target.projectId)).sessions.find(
					(session) => session.sessionId === target.sessionId,
				)?.outputPosition >=
				MARKER.length + 1,
			() => 'the server read the terminal marker',
		);
		const ai = new TerminayAiClient(new TerminayClientFacade(client));
		let result;
		try {
			result = await ai.generateMetadata({
				requestId: 'ai-metadata-1054',
				target,
				targetType: 'title',
				provider: 'codex',
				model: 'fake-model',
			});
		} catch (error) {
			assert.fail(
				`metadata generation failed: ${error?.code ?? ''} ${error?.message ?? error}\n${stderr()}`,
			);
		}
		assert.equal(result?.text, TITLE, JSON.stringify(result));
		const prompt = await readFile(promptFile, 'utf8');
		assert.ok(
			prompt.includes(MARKER),
			`the provider prompt carries the terminal's output: ${prompt}`,
		);
		assert.ok(!prompt.includes('(no terminal output captured)'), prompt);
		// The CLI runs in the server's own project root.
		const args = JSON.parse(await readFile(argsFile, 'utf8'));
		assert.equal(args[args.indexOf('--cd') + 1], root);
		// The prompt carries terminal output, so it is read from stdin and
		// never appears in the process table.
		assert.equal(args.at(-1), '-');
		assert.ok(!JSON.stringify(args).includes(MARKER), JSON.stringify(args));
		// The canonical title is the generated one.
		await until(
			async () =>
				(await workspace.snapshot()).panels?.[target.panelId]?.title === TITLE,
			() => 'the generated title in workspace state',
		);
	} finally {
		await client.close().catch(() => undefined);
		await stop();
	}
});
