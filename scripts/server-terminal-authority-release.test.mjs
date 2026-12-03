import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';

/**
 * Desktop's terminal authority holds nothing for a terminal the server has
 * let go (#730): its recent output and host metadata go with the session.
 */

const { ServerTerminalAuthority, TerminalService } = await importAuthority();
const encoder = new TextEncoder();

function createPtyFactory() {
	const ptys = [];
	return {
		ptys,
		spawn() {
			const data = new Set();
			const exits = new Set();
			const pty = {
				pid: 9_000 + ptys.length,
				write() {},
				resize() {},
				kill() {
					pty.exit(143);
				},
				onData(listener) {
					data.add(listener);
					return () => data.delete(listener);
				},
				onExit(listener) {
					exits.add(listener);
					return () => exits.delete(listener);
				},
				emit(text) {
					for (const listener of [...data]) listener(encoder.encode(text));
				},
				exit(exitCode) {
					for (const listener of [...exits])
						listener({ exitCode, signal: null });
				},
			};
			ptys.push(pty);
			return pty;
		},
	};
}

async function embeddedAuthority(t) {
	const root = await realpath(
		await mkdtemp(join(tmpdir(), 'terminay-authority-release-')),
	);
	t.after(() => rm(root, { recursive: true, force: true }));
	const serverId = 'authority-release';
	const pty = createPtyFactory();
	const authority = new ServerTerminalAuthority({
		serverId,
		terminalService: new TerminalService({ serverId, ptyFactory: pty }),
	});
	t.after(() => authority.shutdown());
	return { authority, pty, root };
}

function panelIdFor(authority, sessionId) {
	return Object.values(authority.workspace.state.panels).find(
		(panel) => panel.type === 'terminal' && panel.sessionId === sessionId,
	)?.id;
}

test('an ended terminal keeps its recent output until its panel closes', async (t) => {
	const { authority, pty, root } = await embeddedAuthority(t);
	const session = await authority.create({
		projectId: 'project-a',
		cwd: root,
		cols: 80,
		rows: 24,
	});
	pty.ptys[0].emit('last words\r\n');
	pty.ptys[0].exit(0);
	assert.match(authority.getBuffer(session.id) ?? '', /last words/);

	const panelId = panelIdFor(authority, session.id);
	assert.ok(panelId, 'the terminal has a panel');
	const closed = authority.workspace.apply({
		commandId: 'close-ended-panel',
		command: { type: 'panel.close', panelId },
	});
	assert.equal(closed.ok, true);

	assert.equal(authority.getBuffer(session.id), null);
	assert.equal(authority.service.getSession(session.id), undefined);
});

test('a terminal that cannot be created leaves no recent-output buffer behind', async (t) => {
	const { authority, root } = await embeddedAuthority(t);
	await assert.rejects(
		authority.create({
			projectId: 'project-a',
			sessionId: 'not valid!',
			cwd: root,
			cols: 80,
			rows: 24,
		}),
	);
	assert.equal(authority.getBuffer('not valid!'), null);
});

async function importAuthority() {
	const cacheRoot = join(process.cwd(), 'node_modules', '.cache');
	await mkdir(cacheRoot, { recursive: true });
	const directory = await mkdtemp(
		join(cacheRoot, 'terminay-server-terminal-authority-release-'),
	);
	const outputPath = join(directory, 'authority.mjs');
	try {
		await build({
			absWorkingDir: process.cwd(),
			bundle: true,
			format: 'esm',
			packages: 'external',
			outfile: outputPath,
			platform: 'node',
			stdin: {
				contents: [
					`export { ServerTerminalAuthority } from ${JSON.stringify(new URL('../electron/serverTerminalAuthority.ts', import.meta.url).pathname)}`,
					`export { TerminalService } from ${JSON.stringify(new URL('../packages/server-core/src/terminalService/service.ts', import.meta.url).pathname)}`,
				].join('\n'),
				loader: 'ts',
				resolveDir: process.cwd(),
			},
			target: 'node24',
		});
		return await import(outputPath);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
}
