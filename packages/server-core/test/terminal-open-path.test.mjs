import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	resolveSelectedPath,
	selectedPathCandidates,
	TerminalPathGrantRegistry,
	TerminalServiceError,
	FileServiceError,
	CanonicalProjectPathResolver,
} from '../dist/index.js';

async function withTree(run) {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'terminay-open-path-')));
	try {
		await mkdir(join(root, 'project', 'src'), { recursive: true });
		await mkdir(join(root, 'home', 'Downloads'), { recursive: true });
		await mkdir(join(root, 'a b'), { recursive: true });
		await writeFile(join(root, 'project', 'src', 'App.tsx'), 'app');
		await writeFile(join(root, 'home', 'Downloads', 'report.pdf'), 'pdf');
		await writeFile(join(root, 'a b', "Bob's shot.png"), 'png');
		await writeFile(join(root, 'a b', 'shot.png'), 'png');
		await writeFile(join(root, 'project', 'log:3'), 'literal');
		await writeFile(join(root, 'outside.txt'), 'outside');
		await symlink(join(root, 'outside.txt'), join(root, 'project', 'link.txt'));
		await run(root);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
}

const code = (expected) => (error) =>
	error instanceof TerminalServiceError && error.code === expected;

// @covers terminal-workspace: Server resolution of a selected path
test('a selected path resolves the way the shell would name it', async () => {
	await withTree(async (root) => {
		const cwd = join(root, 'project', 'src');
		const home = join(root, 'home');
		const resolve = (text) =>
			resolveSelectedPath({ text, cwd, home, platform: 'linux' });
		assert.equal(await resolve('App.tsx'), join(cwd, 'App.tsx'));
		assert.equal(await resolve(`  '${join(cwd, 'App.tsx')}'  `), join(cwd, 'App.tsx'));
		assert.equal(
			await resolve(`'${root}/a b/Bob'\\''s shot.png'`),
			join(root, 'a b', "Bob's shot.png"),
		);
		assert.equal(await resolve(`${root}/a\\ b/shot.png`), join(root, 'a b', 'shot.png'));
		assert.equal(await resolve(`"${root}/a b/shot.png"`), join(root, 'a b', 'shot.png'));
		// Printed with spaces and no quoting at all.
		assert.equal(await resolve(`${root}/a b/shot.png`), join(root, 'a b', 'shot.png'));
		assert.equal(await resolve('~/Downloads/report.pdf'), join(home, 'Downloads', 'report.pdf'));
		await assert.rejects(resolve('~nobody/Downloads/report.pdf'), code('open_path_not_found'));
	});
});

// @covers terminal-workspace: Server resolution of a selected path
test('a line suffix is dropped only when the whole text names nothing', async () => {
	await withTree(async (root) => {
		const cwd = join(root, 'project');
		const resolve = (text) =>
			resolveSelectedPath({ text, cwd, platform: 'linux' });
		assert.equal(await resolve('src/App.tsx:120:5:'), join(cwd, 'src', 'App.tsx'));
		assert.equal(await resolve('src/App.tsx:12'), join(cwd, 'src', 'App.tsx'));
		assert.equal(await resolve('log:3'), join(cwd, 'log:3'));
	});
});

// @covers terminal-workspace: Server resolution of a selected path
test('symlinks resolve to their canonical target', async () => {
	await withTree(async (root) => {
		assert.equal(
			await resolveSelectedPath({ text: 'link.txt', cwd: join(root, 'project'), platform: 'linux' }),
			join(root, 'outside.txt'),
		);
	});
});

// @covers terminal-workspace: Server resolution of a selected path
test('only a readable regular file is accepted', async () => {
	await withTree(async (root) => {
		const cwd = join(root, 'project');
		const resolve = (text) => resolveSelectedPath({ text, cwd, platform: 'linux' });
		await assert.rejects(resolve('missing.txt'), code('open_path_not_found'));
		await assert.rejects(resolve('src'), code('open_path_not_file'));
		await assert.rejects(resolve(''), code('open_path_invalid'));
		await assert.rejects(resolve('a\nb'), code('open_path_invalid'));
		await assert.rejects(resolve('x'.repeat(4097)), code('open_path_invalid'));
		try {
			execFileSync('mkfifo', [join(cwd, 'pipe')]);
			await assert.rejects(resolve('pipe'), code('open_path_not_file'));
		} catch (error) {
			if (!(error instanceof Error) || !/mkfifo/u.test(String(error))) throw error;
		}
		if (process.getuid?.() !== 0) {
			await writeFile(join(cwd, 'secret.txt'), 'secret');
			await chmod(join(cwd, 'secret.txt'), 0o000);
			await assert.rejects(resolve('secret.txt'), code('open_path_unreadable'));
		}
	});
});

// @covers terminal-workspace: Server resolution of a selected path
test('Windows selections only lose surrounding double quotes', () => {
	assert.deepEqual(selectedPathCandidates('"C:\\a b\\c.txt"', 'win32'), [
		'C:\\a b\\c.txt',
		'"C:\\a b\\c.txt"',
	]);
	assert.deepEqual(selectedPathCandidates('C:\\a\\c.txt', 'win32'), ['C:\\a\\c.txt']);
});

const owner = { clientId: 'client-a', connectionId: 'connection-a' };

// @covers file-viewer: Terminal-path read grants
test('a connection gets one grant per file and project, and only it can use it', async () => {
	await withTree(async (root) => {
		const grants = new TerminalPathGrantRegistry({ serverId: 'server-a' });
		const canonicalPath = join(root, 'outside.txt');
		const first = grants.issue({ projectId: 'p', sessionId: 's', owner, canonicalPath });
		const again = grants.issue({ projectId: 'p', sessionId: 's', owner, canonicalPath });
		assert.equal(again.grantId, first.grantId);
		assert.match(first.grantId, /^grant-[A-Za-z0-9_-]{22}$/u);
		const ok = await grants.authorize({ projectId: 'p', grantId: first.grantId, owner, path: 'outside.txt' });
		assert.equal(ok.directory, root);
		const refused = (error) => error instanceof FileServiceError && error.code === 'path_escape';
		for (const request of [
			{ projectId: 'p', grantId: first.grantId, owner: { ...owner, connectionId: 'connection-b' }, path: 'outside.txt' },
			{ projectId: 'p', grantId: first.grantId, owner: { ...owner, clientId: 'client-b' }, path: 'outside.txt' },
			{ projectId: 'q', grantId: first.grantId, owner, path: 'outside.txt' },
			{ projectId: 'p', grantId: first.grantId, owner, path: 'project' },
			{ projectId: 'p', grantId: first.grantId, owner, path: '../outside.txt' },
			{ projectId: 'p', grantId: 'grant-unknown', owner, path: 'outside.txt' },
		])
			await assert.rejects(grants.authorize(request), refused);
	});
});

// @covers file-viewer: Reads a grant allows
test('a grant whose file is replaced by a symlink no longer reads', async () => {
	await withTree(async (root) => {
		const grants = new TerminalPathGrantRegistry({ serverId: 'server-a' });
		const canonicalPath = join(root, 'outside.txt');
		const grant = grants.issue({ projectId: 'p', sessionId: 's', owner, canonicalPath });
		await rm(canonicalPath);
		await symlink(join(root, 'project', 'src', 'App.tsx'), canonicalPath);
		await assert.rejects(
			grants.authorize({ projectId: 'p', grantId: grant.grantId, owner, path: 'outside.txt' }),
			(error) => error.code === 'path_escape',
		);
	});
});

// @covers file-viewer: Terminal-path read grants
// @covers file-viewer: Releasing terminal-path read grants
test('grants are bounded per connection and released by owner, connection, project and session', async () => {
	let next = 0;
	const grants = new TerminalPathGrantRegistry({
		serverId: 'server-a',
		maxPerConnection: 2,
		createId: () => {
			next += 1;
			return `grant-${next}`;
		},
	});
	const released = [];
	grants.onRelease((grant) => released.push(grant.grantId));
	const issue = (canonicalPath, extra = {}) =>
		grants.issue({ projectId: 'p', sessionId: 's', owner, canonicalPath, ...extra });
	issue('/a');
	issue('/b');
	issue('/c');
	assert.deepEqual(released, ['grant-1']);
	assert.equal(grants.size, 2);
	// Only its owner can release a grant, and releasing twice is harmless.
	assert.equal(grants.release({ ...owner, connectionId: 'connection-b' }, 'p', 'grant-2'), false);
	assert.equal(grants.release(owner, 'q', 'grant-2'), false);
	assert.equal(grants.release(owner, 'p', 'grant-2'), true);
	assert.equal(grants.release(owner, 'p', 'grant-2'), false);
	const other = { clientId: 'client-a', connectionId: 'connection-b' };
	issue('/d', { owner: other });
	grants.releaseConnection('connection-a');
	assert.equal(grants.size, 1);
	issue('/e', { sessionId: 't' });
	grants.releaseSession('p', 't');
	assert.equal(grants.size, 1);
	grants.releaseProject('p');
	assert.equal(grants.size, 0);
});

// @covers terminal-workspace: Server resolution of a selected path
test('a line suffix never hides why the file itself cannot open', async () => {
	await withTree(async (root) => {
		const cwd = join(root, 'project');
		const resolve = (text) => resolveSelectedPath({ text, cwd, platform: 'linux' });
		await assert.rejects(resolve('src:12'), code('open_path_not_file'));
		if (process.getuid?.() !== 0) {
			await writeFile(join(cwd, 'secret.txt'), 'secret');
			await chmod(join(cwd, 'secret.txt'), 0o000);
			await assert.rejects(resolve('secret.txt:12'), code('open_path_unreadable'));
		}
	});
});

// @covers terminal-workspace: Server resolution of a selected path
test('a file directly in a filesystem root resolves inside that root', async () => {
	const storage = {
		realpath: (path) => path,
		stat: (path) => (path === '/' ? { isDirectory: true } : { isFile: true, size: 1 }),
		lstat: () => ({ isSymbolicLink: false }),
	};
	const resolver = new CanonicalProjectPathResolver('/', storage);
	assert.equal(await resolver.resolve('.dockerenv', { requireFile: true }), '/.dockerenv');
	await assert.rejects(
		new CanonicalProjectPathResolver('/project', storage).resolve('/projectx/a.txt'),
		(error) => error instanceof FileServiceError,
	);
});
