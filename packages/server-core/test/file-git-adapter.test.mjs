import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
	lstat,
	mkdir,
	mkdtemp,
	readFile,
	realpath,
	rm,
	stat,
	symlink,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import {
	CanonicalProjectPathResolver,
	FILE_GIT_OPERATIONS,
	GitService,
	NodeGitCommandRunner,
	ServerFileGitAdapter,
} from '../dist/index.js';

// The file viewer's Git diff, mutation revision and sparse save, as every
// server host registers them (ADR-0192).

const toPathStat = (value) => ({
	isDirectory: value.isDirectory(),
	isFile: value.isFile(),
	isSymbolicLink: value.isSymbolicLink(),
	size: value.size,
});
const storage = {
	realpath: (path) => realpath(path),
	stat: async (path) => toPathStat(await stat(path)),
	lstat: async (path) => toPathStat(await lstat(path)),
};

async function fixture(t) {
	const base = await realpath(
		await mkdtemp(join(tmpdir(), 'terminay-file-git-')),
	);
	t.after(() => rm(base, { recursive: true, force: true }));
	const roots = { a: join(base, 'a'), b: join(base, 'b') };
	await mkdir(roots.a);
	await mkdir(roots.b);
	await writeFile(join(roots.a, 'file.txt'), 'one\ntwo\n');
	await writeFile(join(roots.b, 'other.txt'), 'other\n');
	const diffs = [];
	const adapter = new ServerFileGitAdapter({
		projects: new Map(
			Object.entries(roots).map(([id, root]) => [
				`project-${id}`,
				{
					projectId: `project-${id}`,
					resolver: new CanonicalProjectPathResolver(root, storage),
				},
			]),
		),
		// One linked folder of project-a, whose root is roots.b.
		folderScope: async (projectId, folderId) => {
			if (projectId !== 'project-a' || folderId !== 'folder-b')
				throw new Error('folder is unknown');
			return {
				projectId,
				resolver: new CanonicalProjectPathResolver(roots.b, storage),
			};
		},
		git: {
			async diff(request) {
				diffs.push(request);
				return {
					state: 'ready',
					patch: '@@ -1 +1 @@\n',
					hunks: [{}],
					binary: false,
					bounded: false,
				};
			},
			async worktrees() {
				return { worktrees: [] };
			},
		},
	});
	return { roots, diffs, ...adapter.operations() };
}

function request(operation, payload, { scope = 'admin', claims } = {}) {
	return {
		envelope: { operation, payload },
		body: new Uint8Array(),
		context: {
			connectionId: 'connection-1',
			clientId: 'client-1',
			authScope: scope,
			...(claims === undefined ? {} : { claims }),
			signal: new AbortController().signal,
		},
	};
}

const diffJson = (answer) => JSON.parse(new TextDecoder().decode(answer.body));

// @covers file-viewer: Server-generated diff contract
test('the diff answers for a file in the named project', async (t) => {
	const { queries, diffs } = await fixture(t);
	const answer = await queries[FILE_GIT_OPERATIONS.gitDiff](
		request(
			FILE_GIT_OPERATIONS.gitDiff,
			{ projectId: 'project-a', path: 'file.txt' },
			{ scope: 'read', claims: { projectId: 'project-a' } },
		),
	);
	assert.equal(diffJson(answer).isTracked, true);
	assert.deepEqual(diffs, [
		{ projectId: 'project-a', path: 'file.txt', checkTracking: true },
	]);
});

// @covers file-viewer: Server-generated diff contract
test('the file diff distinguishes untracked, unchanged, staged and bounded files', async (t) => {
	const root = await realpath(
		await mkdtemp(join(tmpdir(), 'terminay-file-tracking-')),
	);
	const runner = new NodeGitCommandRunner();
	let lookupFailure;
	const git = new GitService({
		limits: { maxDiffBytes: 1024 },
		runner: {
			run(args, cwd, options) {
				return args[0] === 'ls-files' && lookupFailure !== undefined
					? Promise.resolve(lookupFailure)
					: runner.run(args, cwd, options);
			},
		},
	});
	t.after(async () => {
		git.close();
		await rm(root, { recursive: true, force: true });
	});
	const exec = promisify(execFile);
	const runGit = (...args) => exec('git', args, { cwd: root });
	await runGit('init', '-b', 'main');
	await runGit('config', 'user.email', 'test@example.invalid');
	await runGit('config', 'user.name', 'Terminay Test');
	await writeFile(join(root, 'tracked.ts'), 'export const tracked = true;\n');
	await writeFile(join(root, 'large.ts'), 'export const before = true;\n');
	await writeFile(join(root, 'i.ts'), 'export const i = true;\n');
	await writeFile(join(root, 'd.ts'), 'export const d = true;\n');
	await runGit('add', '--', 'tracked.ts', 'large.ts', 'i.ts', 'd.ts');
	await runGit('commit', '-m', 'initial');
	await writeFile(join(root, 'new.ts'), 'export const untracked = true;\n');
	await writeFile(join(root, '[id].ts'), 'export const id = true;\n');
	await writeFile(join(root, 'staged.ts'), 'export const staged = true;\n');
	await runGit('add', '--', 'staged.ts');
	await writeFile(join(root, 'large.ts'), 'export const after = true;\n'.repeat(200));

	const projectId = 'project';
	await git.bindProject(projectId, root);
	const adapter = new ServerFileGitAdapter({
		projects: new Map([
			[projectId, {
				projectId,
				resolver: new CanonicalProjectPathResolver(root, storage),
			}],
		]),
		git,
	});
	const operation = FILE_GIT_OPERATIONS.gitDiff;
	const query = adapter.operations().queries[operation];
	const diff = async (path) =>
		diffJson(await query(request(operation, { projectId, path })));

	await t.test('an unchanged tracked file still matches HEAD', async () => {
		const result = await diff('tracked.ts');
		assert.equal(result.isTracked, true);
		assert.equal(result.hasDiff, false);
		assert.deepEqual(result.hunks, []);
	});
	await t.test('a staged addition has a diff', async () => {
		const result = await diff('staged.ts');
		assert.equal(result.isTracked, true);
		assert.equal(result.hasDiff, true);
		assert.equal(result.hunks[0].lines[0].type, 'add');
		assert.equal(result.hunks[0].lines[0].value, 'export const staged = true;');
	});
	await t.test('a bounded diff remains available as too large', async () => {
		const result = await diff('large.ts');
		assert.equal(result.isTracked, true);
		assert.equal(result.tooLarge, true);
	});
	await t.test('an untracked file in a repository does not match HEAD', async () => {
		assert.equal((await runGit('status', '--short', '--', 'new.ts')).stdout.trim(), '?? new.ts');
		const result = await diff('new.ts');
		assert.equal(result.gitAvailable, true);
		assert.equal(result.hasDiff, false);
		assert.deepEqual(result.hunks, []);
		assert.equal(result.tooLarge, false);
		assert.equal(result.isTracked, false);
	});
	await t.test('a bracketed untracked path beside tracked files stays untracked', async () => {
		const result = await diff('[id].ts');
		assert.equal(result.isTracked, false);
		assert.deepEqual(result.hunks, []);
	});
	await t.test('failed and truncated tracking lookups fail the query', async () => {
		lookupFailure = { exitCode: 128, truncated: false, stdout: '', stderr: 'index unavailable' };
		await assert.rejects(() => diff('new.ts'), { code: 'command-error' });
		lookupFailure = { exitCode: null, truncated: true, stdout: '', stderr: '' };
		await assert.rejects(() => diff('new.ts'), { code: 'output-too-large' });
	});
	await t.test('a Git diff without a tracking request skips the lookup', async () => {
		const result = await git.diff({ projectId, path: 'tracked.ts' });
		assert.equal(result.state, 'ready');
		assert.equal(result.patch, '');
		assert.equal(result.isTracked, undefined);
	});
});

for (const { name, targetModified, inheritedGlobMode } of [
	{ name: 'an unchanged bracketed filename', targetModified: false },
	{ name: 'an edited bracketed filename', targetModified: true },
	{
		name: 'an edited bracketed filename with inherited Git glob mode',
		targetModified: true,
		inheritedGlobMode: true,
	},
]) {
	// @covers file-viewer: Server-generated diff contract
	test(`the diff isolates ${name}`, async (t) => {
		const root = await realpath(
			await mkdtemp(join(tmpdir(), 'terminay-literal-file-diff-')),
		);
		const service = new GitService();
		t.after(async () => {
			service.close();
			await rm(root, { recursive: true, force: true });
		});
		const exec = promisify(execFile);
		const git = (...args) => exec('git', args, { cwd: root });
		const path = '[id].ts';
		const neighbors = ['i.ts', 'd.ts'];
		const projectId = 'project';

		await git('init', '-b', 'main');
		await git('config', 'user.email', 'test@example.invalid');
		await git('config', 'user.name', 'Terminay Test');
		for (const file of [path, ...neighbors]) {
			await writeFile(join(root, file), 'base\n');
		}
		await git('add', '--all');
		await git('commit', '-m', 'initial');
		for (const file of targetModified ? [path, ...neighbors] : neighbors) {
			await writeFile(join(root, file), `changed ${file}\n`);
		}

		if (inheritedGlobMode) {
			const previous = process.env.GIT_GLOB_PATHSPECS;
			process.env.GIT_GLOB_PATHSPECS = '1';
			t.after(() => {
				if (previous === undefined) delete process.env.GIT_GLOB_PATHSPECS;
				else process.env.GIT_GLOB_PATHSPECS = previous;
			});
		}
		await service.bindProject(projectId, root);
		const adapter = new ServerFileGitAdapter({
			projects: new Map([
				[
					projectId,
					{
						projectId,
						resolver: new CanonicalProjectPathResolver(root, storage),
					},
				],
			]),
			git: service,
		});
		const operation = FILE_GIT_OPERATIONS.gitDiff;
		const query = adapter.operations().queries[operation];
		const result = diffJson(
			await query(
				request(
					operation,
					{ projectId, path },
					{
						scope: 'read',
						claims: { projectId },
					},
				),
			),
		);

		assert.equal(result.isTracked, true);
		assert.equal(result.relativePath, path);
		assert.deepEqual(
			result.hunks.flatMap(({ lines }) =>
				lines.map(({ type, value }) => [type, value]),
			),
			targetModified
				? [
						['delete', 'base'],
						['add', 'changed [id].ts'],
					]
				: [],
		);
		assert.equal(result.hunks.length, targetModified ? 1 : 0);
		assert.equal(result.hasDiff, targetModified);
	});
}

// @covers file-viewer: Server file surface registration
// @covers file-viewer: Server-generated diff contract
test('the linked folder diff returns hunks for a project opened at a repository subfolder', async (t) => {
	const base = await realpath(
		await mkdtemp(join(tmpdir(), 'terminay-linked-folder-diff-')),
	);
	t.after(() => rm(base, { recursive: true, force: true }));
	const repository = join(base, 'repo');
	const projectRoot = join(repository, 'packages', 'app');
	const worktreesRoot = join(base, 'worktrees');
	const alias = join(base, 'alias');
	const worktreeRoot = join(worktreesRoot, 'linked');
	const projectId = 'project';
	const relativePath = 'packages/app/a.txt';
	const mainOnlyPath = 'packages/app/main-only.ts';
	const linkedOnlyPath = 'packages/app/linked-only.ts';
	const exec = promisify(execFile);
	const git = (...args) => exec('git', args, { cwd: repository });

	await mkdir(projectRoot, { recursive: true });
	await git('init', '-b', 'main');
	await git('config', 'user.email', 'test@example.invalid');
	await git('config', 'user.name', 'Terminay Test');
	await writeFile(join(repository, relativePath), 'base\n');
	await writeFile(join(repository, 'a.txt'), 'root file\n');
	await git('add', '--', relativePath, 'a.txt');
	await git('commit', '-m', 'initial');
	await mkdir(worktreesRoot);
	await symlink(worktreesRoot, alias, 'junction');
	await git('worktree', 'add', '-b', 'linked', join(alias, 'linked'));
	await writeFile(join(worktreeRoot, relativePath), 'linked base\n');
	const linkedGit = (...args) => exec('git', args, { cwd: worktreeRoot });
	await writeFile(join(worktreeRoot, linkedOnlyPath), 'tracked in linked\n');
	await linkedGit('add', '--', linkedOnlyPath);
	await linkedGit('commit', '-am', 'linked base');
	await writeFile(join(repository, linkedOnlyPath), 'untracked in main\n');
	await writeFile(join(repository, mainOnlyPath), 'staged in main\n');
	await git('add', '--', mainOnlyPath);
	await writeFile(join(worktreeRoot, mainOnlyPath), 'untracked in linked\n');
	await writeFile(join(worktreeRoot, 'a.txt'), 'linked root change\n');
	await symlink(
		join(repository, relativePath),
		join(worktreeRoot, 'outside.txt'),
	);
	await writeFile(join(worktreeRoot, relativePath), 'linked change\n');
	await writeFile(join(repository, relativePath), 'project change\n');

	const service = new GitService();
	await service.bindProject(projectId, projectRoot);
	const listing = await service.worktrees(projectId);
	const linked = listing.worktrees.find(({ path }) => path === worktreeRoot);
	assert.ok(linked, 'the linked worktree is listed for the subfolder project');
	const status = await service.status({ projectId, worktreeId: linked.id });
	assert.ok(
		status.entries.some(
			({ path, kind }) => path === relativePath && kind === 'modified',
		),
		'Changes lists the modified linked-folder file',
	);

	const adapter = new ServerFileGitAdapter({
		projects: new Map([
			[
				projectId,
				{
					projectId,
					resolver: new CanonicalProjectPathResolver(projectRoot, storage),
				},
			],
		]),
		folderScope: async (id, folderId) =>
			id === projectId && folderId === 'linked'
				? {
						projectId,
						resolver: new CanonicalProjectPathResolver(worktreeRoot, storage),
					}
				: undefined,
		git: service,
	});
	const operation = FILE_GIT_OPERATIONS.gitDiff;
	const diff = (payload) =>
		adapter.operations().queries[operation](
			request(
				operation,
				{ projectId, ...payload },
				{
					scope: 'read',
					claims: { projectId },
				},
			),
		);
	const normal = diffJson(await diff({ path: 'a.txt' }));
	assert.equal(normal.hasDiff, true);
	assert.equal(
		normal.hunks[0].lines.find(({ type }) => type === 'add')?.value,
		'project change',
	);
	const gitDiff = await service.diff({
		projectId,
		worktreeId: linked.id,
		path: 'a.txt',
	});
	assert.match(gitDiff.patch, /\+linked change/);
	assert.doesNotMatch(gitDiff.patch, /\+linked root change/);
	const missingWorktreeId = await service.diff({
		projectId,
		pathBase: 'worktree',
		path: 'a.txt',
	});
	assert.match(missingWorktreeId.patch, /\+project change/);

	const result = diffJson(
		await diff({ folderId: 'linked', path: relativePath }),
	);
	assert.equal(result.isTracked, true);
	assert.equal(
		result.hasDiff,
		true,
		'the listed linked-folder change has a diff',
	);
	assert.equal(result.hunks.length, 1);
	assert.equal(
		result.hunks[0].lines.find(({ type }) => type === 'add')?.value,
		'linked change',
	);
	assert.equal(
		result.hunks[0].lines.find(({ type }) => type === 'delete')?.value,
		'linked base',
	);

	const rootFile = diffJson(await diff({ folderId: 'linked', path: 'a.txt' }));
	assert.equal(
		rootFile.hunks[0].lines.find(({ type }) => type === 'add')?.value,
		'linked root change',
	);
	const untracked = diffJson(await diff({ folderId: 'linked', path: mainOnlyPath }));
	assert.equal(untracked.hasDiff, false);
	assert.equal(untracked.isTracked, false, 'the main index does not track linked files');
	const unchanged = diffJson(await diff({ folderId: 'linked', path: linkedOnlyPath }));
	assert.equal(unchanged.hasDiff, false);
	assert.equal(unchanged.isTracked, true, 'the linked index tracks the unchanged file');
	for (const path of ['../repo/packages/app/a.txt', 'outside.txt']) {
		await assert.rejects(
			diff({ folderId: 'linked', path }),
			(error) => error.code === 'path_escape',
		);
		await assert.rejects(
			service.diff({
				projectId,
				worktreeId: linked.id,
				pathBase: 'worktree',
				path,
			}),
			(error) => error.code === 'path-escape',
		);
	}
});

// @covers file-viewer: File Git operations honour the connection's authorization
test('a claim for another project, or no claim without admin, is refused', async (t) => {
	const { queries } = await fixture(t);
	const diff = queries[FILE_GIT_OPERATIONS.gitDiff];
	await assert.rejects(
		diff(
			request(
				FILE_GIT_OPERATIONS.gitDiff,
				{ projectId: 'project-b', path: 'other.txt' },
				{ scope: 'read', claims: { projectId: 'project-a' } },
			),
		),
		/outside the authorized project/,
	);
	await assert.rejects(
		diff(
			request(
				FILE_GIT_OPERATIONS.gitDiff,
				{ projectId: 'project-a', path: 'file.txt' },
				{ scope: 'write' },
			),
		),
		/outside the authorized project/,
	);
	await assert.rejects(
		queries[FILE_GIT_OPERATIONS.mutationRevision](
			request(
				FILE_GIT_OPERATIONS.mutationRevision,
				{ projectId: 'project-a', path: 'file.txt' },
				{ scope: 'none' },
			),
		),
		/requires read scope/,
	);
});

test('a path outside the named project, or a directory, is not diffed', async (t) => {
	const { queries, roots } = await fixture(t);
	const diff = queries[FILE_GIT_OPERATIONS.gitDiff];
	await assert.rejects(
		diff(
			request(FILE_GIT_OPERATIONS.gitDiff, {
				projectId: 'project-a',
				path: join(roots.b, 'other.txt'),
			}),
		),
		/outside the connected project/,
	);
	await assert.rejects(
		diff(
			request(FILE_GIT_OPERATIONS.gitDiff, {
				projectId: 'project-a',
				path: roots.a,
			}),
		),
		/not a file/,
	);
});

// @covers file-viewer: File Git operations honour the connection's authorization
test('a sparse save names its project, needs write scope, and lands only in that project', async (t) => {
	const { queries, commands, roots } = await fixture(t);
	const save = commands[FILE_GIT_OPERATIONS.saveSparse];
	const revision = await queries[FILE_GIT_OPERATIONS.mutationRevision](
		request(FILE_GIT_OPERATIONS.mutationRevision, {
			projectId: 'project-a',
			path: 'file.txt',
		}),
	);
	const sparse = {
		edits: [
			{ start: 4, end: 7, dataBase64: Buffer.from('TWO').toString('base64') },
		],
		expectedIno: revision.ino,
		expectedMtimeMs: revision.mtimeMs,
		expectedSize: revision.size,
		path: join(roots.a, 'file.txt'),
		projectRoot: roots.a,
	};
	await assert.rejects(
		save(request(FILE_GIT_OPERATIONS.saveSparse, sparse)),
		/project id is invalid/,
	);
	await assert.rejects(
		save(
			request(
				FILE_GIT_OPERATIONS.saveSparse,
				{ ...sparse, projectId: 'project-a' },
				{ scope: 'read', claims: { projectId: 'project-a' } },
			),
		),
		/requires write scope/,
	);
	await assert.rejects(
		save(
			request(FILE_GIT_OPERATIONS.saveSparse, {
				...sparse,
				projectId: 'project-b',
			}),
		),
		/outside the connected project/,
	);
	await assert.rejects(
		save(
			request(FILE_GIT_OPERATIONS.saveSparse, {
				...sparse,
				projectId: 'project-a',
				expectedSize: 1,
			}),
		),
		/changed on disk/,
	);
	assert.equal(await readFile(join(roots.a, 'file.txt'), 'utf8'), 'one\ntwo\n');
	await save(
		request(
			FILE_GIT_OPERATIONS.saveSparse,
			{ ...sparse, projectId: 'project-a' },
			{ scope: 'write', claims: { projectId: 'project-a' } },
		),
	);
	assert.equal(await readFile(join(roots.a, 'file.txt'), 'utf8'), 'one\nTWO\n');
});

test('refusals carry file-service codes the dispatcher maps, never internal', async (t) => {
	const { queries, commands, roots } = await fixture(t);
	const codeOf = (promise) =>
		promise.then(
			() => 'ok',
			(error) => error.code,
		);
	const diff = queries[FILE_GIT_OPERATIONS.gitDiff];
	assert.equal(
		await codeOf(
			diff(
				request(
					FILE_GIT_OPERATIONS.gitDiff,
					{ projectId: 'project-a', path: 'file.txt' },
					{ scope: 'none' },
				),
			),
		),
		'path_escape',
	);
	assert.equal(
		await codeOf(
			diff(
				request(FILE_GIT_OPERATIONS.gitDiff, {
					projectId: 'project-a',
					path: roots.a,
				}),
			),
		),
		'not_file',
	);
	assert.equal(
		await codeOf(
			diff(
				request(FILE_GIT_OPERATIONS.gitDiff, {
					projectId: 'project-gone',
					path: 'file.txt',
				}),
			),
		),
		'path_missing',
	);
	assert.equal(
		await codeOf(
			diff(request(FILE_GIT_OPERATIONS.gitDiff, { path: 'file.txt' })),
		),
		'invalid_path',
	);
	assert.equal(
		await codeOf(
			commands[FILE_GIT_OPERATIONS.saveSparse](
				request(FILE_GIT_OPERATIONS.saveSparse, {
					projectId: 'project-a',
					edits: [{ start: 0, end: 1, dataBase64: 'eA==' }],
					expectedIno: 1,
					expectedMtimeMs: 1,
					expectedSize: 1,
					path: join(roots.a, 'file.txt'),
					projectRoot: roots.a,
				}),
			),
		),
		'save_precondition',
	);
});

test('a folder-scoped sparse save lands in the folder root the server resolves', async (t) => {
	const { queries, commands, roots, diffs } = await fixture(t);
	const revision = await queries[FILE_GIT_OPERATIONS.mutationRevision](
		request(FILE_GIT_OPERATIONS.mutationRevision, {
			projectId: 'project-a',
			folderId: 'folder-b',
			path: 'other.txt',
		}),
	);
	const sparse = {
		projectId: 'project-a',
		folderId: 'folder-b',
		edits: [
			{ start: 0, end: 5, dataBase64: Buffer.from('OTHER').toString('base64') },
		],
		expectedIno: revision.ino,
		expectedMtimeMs: revision.mtimeMs,
		expectedSize: revision.size,
		path: join(roots.b, 'other.txt'),
	};
	const save = commands[FILE_GIT_OPERATIONS.saveSparse];
	// The project's own root is not the folder's.
	await assert.rejects(
		save(
			request(FILE_GIT_OPERATIONS.saveSparse, {
				...sparse,
				projectRoot: roots.a,
			}),
		),
		(error) => error.code === 'path_escape',
	);
	await save(
		request(FILE_GIT_OPERATIONS.saveSparse, {
			...sparse,
			projectRoot: roots.b,
		}),
	);
	assert.equal(await readFile(join(roots.b, 'other.txt'), 'utf8'), 'OTHER\n');
	// Only the diff asks Git for the folder's worktree.
	await queries[FILE_GIT_OPERATIONS.gitDiff](
		request(FILE_GIT_OPERATIONS.gitDiff, {
			projectId: 'project-a',
			folderId: 'folder-b',
			path: 'other.txt',
		}),
	);
	assert.deepEqual(diffs.at(-1), {
		projectId: 'project-a',
		path: 'other.txt',
		checkTracking: true,
	});
});

test('a terminal path grant reaches none of the three operations', async (t) => {
	const { queries, commands } = await fixture(t);
	for (const [operation, handler] of [
		...Object.entries(queries),
		...Object.entries(commands),
	])
		await assert.rejects(
			Promise.resolve().then(() =>
				handler(
					request(operation, {
						projectId: 'project-a',
						path: 'file.txt',
						grantId: 'grant-1',
					}),
				),
			),
			(error) => error.code === 'path_escape',
			operation,
		);
});
