import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const bundleDirectory = await mkdtemp(
	path.join(os.tmpdir(), 'terminay-file-viewer-client-'),
);

await build({
	bundle: true,
	entryPoints: {
		capabilities: 'src/services/fileViewer/capabilities.ts',
		serverFileGateway: 'src/services/fileViewer/serverFileGateway.ts',
		sharedDraftTransition:
			'src/components/file-viewer/modes/sharedDraftTransition.ts',
	},
	format: 'cjs',
	logLevel: 'silent',
	outdir: bundleDirectory,
	platform: 'node',
});

const { createServerFileGateway, toProjectRelativePath } = require(
	path.join(bundleDirectory, 'serverFileGateway.js'),
);
const {
	MAX_MONACO_FILE_BYTES,
	detectFileCapabilities,
	isFileViewerModeAvailable,
	resolveFileViewerEngine,
	resolveFileViewerMode,
} = require(path.join(bundleDirectory, 'capabilities.js'));
const { materializeCanonicalPerformantDraft } = require(
	path.join(bundleDirectory, 'sharedDraftTransition.js'),
);

test.after(async () => {
	await rm(bundleDirectory, { force: true, recursive: true });
});

test('workspace directory listing uses the shared FileViewerClient boundary', async () => {
	const [app, controller] = await Promise.all([
		readFile('src/App.tsx', 'utf8'),
		readFile('src/workspace/useFileExplorerController.ts', 'utf8'),
	]);
	assert.match(
		app,
		/useFileExplorerController\(\{[\s\S]*?fileViewerClient,[\s\S]*?isServerFileViewer:\s*true,/,
	);
	assert.match(
		controller,
		/fileViewerClient\.listFolder\(\s*clientPath\(dirPath\),\s*clientProjectId,/,
	);
	assert.doesNotMatch(controller, /window\.terminay\.listDirectory/);
	assert.match(
		controller,
		/fileViewerClient\.renameEntry\(\s*clientPath\(oldPath\),\s*clientPath\(nextPath\),\s*clientProjectId,/,
	);
	assert.match(
		controller,
		/fileViewerClient\.deleteEntry\(\s*clientPath\(path\),\s*true,\s*clientProjectId,/,
	);
	assert.match(
		controller,
		/fileViewerClient\.createDirectory\(\s*clientPath\(path\),\s*clientProjectId,/,
	);
	assert.match(
		controller,
		/fileViewerClient\.createFile\(\s*clientPath\(path\),\s*new Uint8Array\(\),\s*clientProjectId,/,
	);
	assert.match(app, /fileViewerClient\s*\.searchFolder\(/);
	assert.doesNotMatch(
		controller,
		/window\.terminay\.(?:renameEntry|deleteEntry|mkdir)/,
	);
});

test('connected FilePanel reads use canonical server paths and never preload file reads', async () => {
	const calls = [];
	let watchListener;
	let stoppedWatch;
	const gateway = createServerFileGateway({
		client: {
			async getCapabilities(path, projectId) {
				calls.push(['capabilities', path, projectId]);
				return {
					relativePath: path,
					size: 5,
					mtimeMs: 42,
					previewKind: 'text',
					preferredMode: 'text',
					isBinary: false,
					isLargeFile: false,
					safePreview: true,
					canEditText: true,
					canEditHex: true,
					inspectedBytes: 5,
					inspectionTruncated: false,
				};
			},
			async readContentRange(path, offset, length, projectId) {
				calls.push(['range', path, offset, length, projectId]);
				return {
					bytes: new TextEncoder()
						.encode('hello')
						.slice(offset, offset + length),
					truncated: false,
				};
			},
		},
		observationClient: {
			async startWatch(projectId, resource) {
				calls.push(['watch-start', projectId, resource]);
				return { cursor: 0, projectId, resource, subscriptionId: 'watch-a' };
			},
			async subscribeWatch(_handle, listener) {
				watchListener = listener;
				return () => {};
			},
			async stopWatch(subscriptionId) {
				stoppedWatch = subscriptionId;
			},
		},
		projectId: 'project-a',
		projectRoot: '/workspace/project-a',
	});

	const info = await gateway.getFileInfo(
		'/workspace/project-a/docs/readme.txt',
	);
	const text = await gateway.readFileText(
		'/workspace/project-a/docs/readme.txt',
	);
	const watchEvents = [];
	let watchEventArrived;
	const firstWatchEvent = new Promise((resolve) => {
		watchEventArrived = resolve;
	});
	const removeWatchListener = gateway.onFileWatchEvent((event) => {
		watchEvents.push(event);
		watchEventArrived();
	});
	await gateway.watchFile('/workspace/project-a/docs/readme.txt');
	watchListener({
		kind: 'changed',
		projectId: 'project-a',
		resource: 'docs/readme.txt',
		sequence: 1,
	});
	await firstWatchEvent;
	await gateway.unwatchFile('/workspace/project-a/docs/readme.txt');
	removeWatchListener();
	assert.equal(info.path, '/workspace/project-a/docs/readme.txt');
	assert.equal(info.name, 'readme.txt');
	assert.deepEqual(text, { text: 'hello', byteOrderMark: false });
	assert.deepEqual(calls, [
		['capabilities', 'docs/readme.txt', 'project-a'],
		['capabilities', 'docs/readme.txt', 'project-a'],
		['range', 'docs/readme.txt', 0, 5, 'project-a'],
		['watch-start', 'project-a', 'docs/readme.txt'],
		['capabilities', 'docs/readme.txt', 'project-a'],
	]);
	assert.equal(stoppedWatch, 'watch-a');
	assert.equal(watchEvents[0]?.type, 'updated');
});

test('a server gateway save declares its base and reports a refused save as a conflict', async () => {
	const saves = [];
	const reloads = [];
	let saveResult = { ok: true, value: {} };
	const gateway = createServerFileGateway({
		client: {
			async openFile(relativePath) {
				return { sessionId: `session:${relativePath}`, metadata: { dirty: false, draftRevision: 0 } };
			},
			async editSession() {
				return { ok: true, value: { draftRevision: 1 } };
			},
			async saveSession(sessionId, diskRevision, draftRevision, base) {
				saves.push([sessionId, diskRevision, draftRevision, base]);
				return saveResult;
			},
			async reloadSession(sessionId) {
				reloads.push(sessionId);
				return { ok: true, value: {} };
			},
			async getCapabilities(relativePath) {
				return { relativePath, size: 4, mtimeMs: 7, previewKind: 'text', preferredMode: 'text', isBinary: false, isLargeFile: false, safePreview: true, canEditText: true, canEditHex: true, inspectedBytes: 4, inspectionTruncated: false };
			},
		},
		projectId: 'project-a',
		projectRoot: '/workspace/project-a',
	});
	const file = '/workspace/project-a/notes.txt';
	const base = { mtimeMs: 5, size: 3 };
	await gateway.saveFile(file, { kind: 'text', text: 'next' }, base);
	assert.deepEqual(saves, [['session:notes.txt', undefined, 1, base]]);
	assert.deepEqual(reloads, []);

	saveResult = { ok: false, error: { code: 'save_precondition', message: 'the file changed on disk' } };
	await assert.rejects(
		gateway.saveFile(file, { kind: 'text', text: 'next' }, base),
		(error) => error.name === 'FileSaveConflictError' && error.message === 'the file changed on disk',
	);
	saveResult = { ok: false, error: { code: 'write_failed', message: 'disk full' } };
	await assert.rejects(
		gateway.saveFile(file, { kind: 'text', text: 'next' }, base),
		(error) => error.name === 'Error' && error.message === 'disk full',
	);
	// A disk the server could not check is reported, not shown as a change.
	saveResult = { ok: false, error: { code: 'save_precondition', message: 'the file on disk could not be checked before saving', details: { reason: 'disk_unchecked' } } };
	await assert.rejects(
		gateway.saveFile(file, { kind: 'text', text: 'next' }, base),
		(error) => error.name === 'Error' && /could not be checked/.test(error.message),
	);
	// Every refused save drops the refused draft from the shared server session.
	assert.deepEqual(reloads, ['session:notes.txt', 'session:notes.txt', 'session:notes.txt']);
});

// @covers file-viewer: Encoding handling in ranged text
test('canonical Monaco handoff orders concurrent chunks and preserves split UTF-8 plus sparse overlays', async () => {
	const boundary = 2 * 1024 * 1024;
	const source = new Uint8Array(boundary + 32).fill('a'.charCodeAt(0));
	const snow = new TextEncoder().encode('雪');
	source.set(snow, boundary - 1);
	let active = 0;
	let peakActive = 0;
	const calls = [];
	// Each range is held until the test releases it, so the later chunk can be
	// made to finish first while both are in flight.
	const releases = new Map();
	let bothRequested;
	const bothInFlight = new Promise((resolve) => {
		bothRequested = resolve;
	});
	const materializing = materializeCanonicalPerformantDraft(
		{
			async readContentRange(path, offset, length, projectId, { signal }) {
				active += 1;
				peakActive = Math.max(peakActive, active);
				calls.push([path, offset, length, projectId]);
				await new Promise((resolve, reject) => {
					releases.set(offset, resolve);
					if (releases.size === 2) bothRequested();
					signal.addEventListener('abort', () => reject(signal.reason), {
						once: true,
					});
				});
				active -= 1;
				return { bytes: source.slice(offset, offset + length) };
			},
		},
		'large.txt',
		'project-a',
		source.byteLength,
		[
			{
				dataBase64: Buffer.from('XYZ').toString('base64'),
				start: boundary + 4,
				end: boundary + 7,
			},
		],
		new AbortController().signal,
	);
	await bothInFlight;
	releases.get(boundary)();
	releases.get(0)();
	const draft = await materializing;
	assert.ok(peakActive > 1);
	assert.ok(peakActive <= 2);
	assert.deepEqual(
		calls.map((call) => call[1]),
		[0, boundary],
	);
	assert.match(draft.originalText.slice(boundary - 1, boundary + 2), /^雪/u);
	assert.match(draft.text.slice(boundary - 2, boundary + 8), /雪aaXYZ/u);
	assert.equal(draft.dirty, true);
});

test('canonical Monaco handoff cancels every in-flight range worker', async () => {
	const controller = new AbortController();
	const materializing = materializeCanonicalPerformantDraft(
		{
			readContentRange(_path, _offset, _length, _projectId, { signal }) {
				return new Promise((_resolve, reject) => {
					signal.addEventListener('abort', () => reject(signal.reason), {
						once: true,
					});
				});
			},
		},
		'large.txt',
		'project-a',
		2 * 1024 * 1024,
		[],
		controller.signal,
	);
	controller.abort(new Error('cancelled'));
	await assert.rejects(materializing, /cancelled/u);
	await assert.rejects(
		materializeCanonicalPerformantDraft(
			{ readContentRange: async () => assert.fail('must remain bounded') },
			'too-large.txt',
			'project-a',
			128 * 1024 * 1024 + 1,
			[],
			new AbortController().signal,
		),
		/bounded Monaco materialization limit/u,
	);
	const transition = await readFile(
		'src/components/file-viewer/modes/sharedDraftTransition.ts',
		'utf8',
	);
	assert.match(transition, /const MONACO_RANGE_CONCURRENCY = 2/u);
	assert.match(
		transition,
		/const MONACO_RANGE_BYTES = MAX_FILE_CONTENT_RANGE_BYTES/u,
	);
	assert.equal(Math.ceil((101 * 1024 * 1024) / (2 * 1024 * 1024)), 51);
	const base64RangeBytes = 4 * Math.ceil((2 * 1024 * 1024) / 3);
	assert.ok(base64RangeBytes < 8 * 1024 * 1024 - 64 * 1024 - 14);
	assert.ok(base64RangeBytes * 4 < 16 * 1024 * 1024);
	assert.match(
		transition,
		/operationController\.abort\(error\);\s*await Promise\.allSettled\(pending\);/u,
	);
	assert.match(
		transition,
		/batchStart \+= MONACO_RANGE_CONCURRENCY[\s\S]*?baselineDecoder\.decode\(\)[\s\S]*?projectedDecoder\.decode\(\)/u,
	);
});

// @covers file-viewer: Path validation against project scope
test('connected FilePanel path conversion rejects paths outside the selected project', () => {
	assert.equal(
		toProjectRelativePath(
			'/workspace/project-a',
			'/workspace/project-a/docs/readme.txt',
		),
		'docs/readme.txt',
	);
	assert.equal(
		toProjectRelativePath('/workspace/project-a', 'docs/readme.txt'),
		'docs/readme.txt',
	);
	assert.throws(
		() =>
			toProjectRelativePath(
				'/workspace/project-a',
				'/workspace/other/secret.txt',
			),
		/outside the project root/,
	);
	assert.throws(
		() => toProjectRelativePath('/workspace/project-a', '../secret.txt'),
		/outside the project root/,
	);
});

// @covers file-viewer: Published capability detection
test('server-denied viewer modes are unavailable and resolve to the bounded fallback', () => {
	const capabilities = detectFileCapabilities({
		birthtimeMs: null,
		ctimeMs: null,
		exists: true,
		extension: '.bin',
		ino: 9,
		isBinary: true,
		isDirectory: false,
		isFile: true,
		isLargeFile: false,
		isSymbolicLink: false,
		mimeType: 'application/octet-stream',
		mtimeMs: 30,
		name: 'archive.bin',
		path: '/workspace/archive.bin',
		size: 12,
		viewerCapabilities: {
			canEditHex: true,
			canEditText: false,
			inspectedBytes: 12,
			inspectionTruncated: false,
			isBinary: true,
			isLargeFile: false,
			preferredMode: 'hex',
			previewKind: 'hex',
			relativePath: 'archive.bin',
			safePreview: false,
			size: 12,
		},
	});

	assert.equal(isFileViewerModeAvailable(capabilities, 'hex'), true);
	assert.equal(isFileViewerModeAvailable(capabilities, 'text'), false);
	assert.equal(isFileViewerModeAvailable(capabilities, 'preview'), false);
	assert.equal(resolveFileViewerMode(capabilities, 'text'), 'hex');
	assert.equal(resolveFileViewerMode(capabilities, 'preview'), 'hex');
});

// @covers file-viewer: Text mode engines
test('large text chooser offers Monaco only inside the bounded rich-editor budget', () => {
	const largeText = (size) => ({
		birthtimeMs: null,
		ctimeMs: null,
		exists: true,
		extension: '.txt',
		ino: 10,
		isBinary: false,
		isDirectory: false,
		isFile: true,
		isLargeFile: size > 100 * 1024 * 1024,
		isSymbolicLink: false,
		mimeType: 'text/plain',
		mtimeMs: 40,
		name: 'large.txt',
		path: '/workspace/large.txt',
		size,
	});

	const chooserFile = largeText(100 * 1024 * 1024 + 1);
	const chooserCapabilities = detectFileCapabilities(chooserFile);
	assert.equal(chooserCapabilities.canUseMonaco, true);
	assert.equal(chooserCapabilities.shouldPromptForEngineChoice, true);
	assert.equal(
		resolveFileViewerEngine(chooserFile, chooserCapabilities, 'auto'),
		'auto',
	);

	const rangedFile = largeText(MAX_MONACO_FILE_BYTES + 1);
	const rangedCapabilities = detectFileCapabilities(rangedFile);
	assert.equal(rangedCapabilities.canUseMonaco, false);
	assert.equal(rangedCapabilities.shouldPromptForEngineChoice, false);
	assert.equal(
		resolveFileViewerEngine(rangedFile, rangedCapabilities, 'auto'),
		'performant',
	);
	assert.equal(
		resolveFileViewerEngine(rangedFile, rangedCapabilities, 'monaco'),
		'performant',
	);
});

test('Monaco uses the bundled runtime under the renderer content-security policy', async () => {
	const viewer = await readFile(
		'src/components/file-viewer/modes/TextViewer.tsx',
		'utf8',
	);
	const runtime = await readFile(
		'src/components/file-viewer/monacoRuntime.ts',
		'utf8',
	);
	assert.match(viewer, /from '\.\.\/monacoRuntime'/u);
	assert.doesNotMatch(viewer, /from 'monaco-editor'/u);
	assert.match(runtime, /import \{ loader \} from '@monaco-editor\/react'/u);
	assert.match(runtime, /from 'monaco-editor\/editor\/editor\.api\.js'/u);
	assert.match(runtime, /loader\.config\(\{ monaco \}\)/u);
	assert.match(runtime, /Object\.assign\(window, \{ monaco \}\)/u);
});

test('connected performant text windows stay bounded and cancellable on the canonical client', async () => {
	const viewer = await readFile(
		'src/components/file-viewer/modes/PerformantTextViewer.tsx',
		'utf8',
	);
	assert.match(viewer, /toProjectRelativePath\(projectRoot, filePath\)/u);
	assert.match(
		viewer,
		/getServerTextMetadata\(\s*canonicalFilePath,\s*projectId,/u,
	);
	assert.match(
		viewer,
		/readCanonicalTextPage\(\s*fileViewerClient,\s*canonicalFilePath,\s*projectId,\s*page,/u,
	);
	assert.match(
		viewer,
		/client\.readServerTextLines\(\s*filePath,\s*requestedStartLine,\s*PAGE_LINES,\s*projectId,\s*\{ signal \},?\s*\)/u,
	);
	assert.match(viewer, /if \(result\.windowComplete\) \{\s*return result;/u);
	assert.match(viewer, /if \(signal\.aborted\) \{\s*throw signal\.reason;/u);
	assert.match(
		viewer,
		/attempt < MAX_WINDOW_INDEX_ATTEMPTS[\s\S]*?INDEX_CONTINUATION_DELAY_MS/u,
	);
	assert.match(viewer, /controller\.abort\(\)/u);
	assert.doesNotMatch(viewer, /averageLineBytes|estimatedOffset/u);
	assert.doesNotMatch(viewer, /estimateCanonicalTextMetadata/u);
	assert.doesNotMatch(viewer, /client\.readContentText\(/u);
	assert.doesNotMatch(viewer, /fileViewerClient\.readTextLines\(/u);
	assert.match(viewer, /const reservedPages = new Map<number, symbol>\(\)/u);
	assert.match(
		viewer,
		/for \(const \[page, reservation\] of reservedPages\) \{\s*if \(loadingPagesRef\.current\.get\(page\) === reservation\) \{\s*loadingPagesRef\.current\.delete\(page\);\s*\}\s*\}\s*controller\.abort\(\)/u,
	);
	assert.match(
		viewer,
		/generationRef\.current === generation &&\s*!controller\.signal\.aborted/u,
	);
	assert.match(
		viewer,
		/generationRef\.current !== generation \|\|\s*controller\.signal\.aborted/u,
	);
	assert.ok(
		viewer.indexOf('const nextPage = toTextPage(page, [...result.lines]);') <
			viewer.indexOf('loadedPagesRef.current.add(page);'),
		'an empty or aborted ranged response must not poison the loaded-page cache',
	);
	assert.match(
		viewer,
		/generationRef\.current === generation &&\s*visiblePages\.includes\(page\) &&\s*!loadedPagesRef\.current\.has\(page\) &&\s*!loadingPagesRef\.current\.has\(page\)[\s\S]*?setPageRequestVersion\(\(version\) => version \+ 1\)/u,
	);
	assert.match(viewer, /pageRequestVersion,\s*projectId,/u);
});

test('FilePanel preserves an explicit large-file engine choice and does not throttle canonical watch events', async () => {
	const panel = await readFile(
		'src/components/file-viewer/FilePanel.tsx',
		'utf8',
	);
	assert.match(
		panel,
		/engineRef\.current === 'auto' \? preferredEngine : engineRef\.current/u,
	);
	assert.ok(
		panel.indexOf("engineRef.current = 'monaco';") <
			panel.indexOf("setEngine('monaco');"),
		'the large-file handoff must latch Monaco before its React transition',
	);
	const monacoHandoff = panel.slice(
		panel.indexOf('const handleSwitchToMonaco'),
		panel.indexOf('useEffect(() =>', panel.indexOf('const handleSwitchToMonaco')),
	);
	assert.doesNotMatch(
		monacoHandoff,
		/sparseEditsRef\.current = new Map|setSparseEdits\(new Map/u,
		'the sparse journal remains the bounded save authority after Monaco hydration',
	);
	assert.match(
		panel,
		/acknowledgedWatchRevisionRef\.current = \{\s*mtimeMs: nextInfo\.mtimeMs,\s*path: nextInfo\.path,\s*size: nextInfo\.size,/u,
	);
	assert.match(
		panel,
		/if \(conflictRef\.current\)\s*throw new Error\(\s*'Choose Reload from disk or Keep local edits before saving\.'/u,
	);
	// Keep local edits rebases the draft onto the disk first (it may await),
	// then clears the conflict latch so the next save is allowed.
	const keepLocal = panel.slice(
		panel.indexOf('onKeepLocal={'),
		panel.indexOf('onReload={', panel.indexOf('onKeepLocal={')),
	);
	assert.match(keepLocal, /^onKeepLocal=\{(?:async )?\(\) => \{/u);
	assert.match(
		keepLocal,
		/keptLocalBaseRef\.current = fileSaveBase\(current\)[\s\S]*?conflictRef\.current = false;\s*setConflict\(false\);/u,
		'Keep local edits must rebase onto the disk and then clear the conflict latch',
	);
	// Watch classification lives in resolveFileWatchDisposition: an
	// acknowledged own-save revision is matched before dirtiness is consulted.
	const disposition = await readFile(
		'src/components/file-viewer/fileWatchDisposition.ts',
		'utf8',
	);
	assert.match(
		panel,
		/resolveFileWatchDisposition\(\{\s*acknowledgedRevision: acknowledgedWatchRevisionRef\.current,[\s\S]*?isDirty: isDirtyRef\.current,\s*\}\);\s*if \(disposition === 'acknowledged-write'\) \{\s*acknowledgedWatchRevisionRef\.current = null;\s*return;/u,
		'an acknowledged own-save watch revision must be consumed before conflict classification',
	);
	assert.ok(
		disposition.indexOf("return 'acknowledged-write';") > 0 &&
			disposition.indexOf("return 'acknowledged-write';") <
				disposition.indexOf('options.isDirty'),
		'an acknowledged own-save watch revision must be consumed before conflict classification',
	);
	assert.match(
		panel,
		/onChoose=\{\(choice\) => \{\s*engineRef\.current = choice;\s*setEngine\(choice\)/u,
	);
	assert.match(
		panel,
		/refreshTimeoutId = window\.setTimeout\(\(\) => runRefresh\(true\), 0\)/u,
	);
	assert.doesNotMatch(panel, /elapsedSinceLastRefresh/u);
});

test('active file save dispatch uses the registered live panel handler', async () => {
	const [app, panel] = await Promise.all([
		readFile('src/App.tsx', 'utf8'),
		readFile('src/components/file-viewer/FilePanel.tsx', 'utf8'),
	]);
	assert.match(
		panel,
		/useFilePanelSaveRegistration\(\s*props\.api\.id,\s*readOnly\s*\?\s*saveNothing\s*:\s*mode === 'document'\s*\?\s*saveDocumentationEdits\s*:\s*saveCurrentFile,/u,
	);
	assert.match(app, /filePanelSaveHandlersRef\.current\.get\(activePanel\.id\)\?\.save/u);
	assert.match(app, /await registeredSave\(\)/u);
});

test('connected sparse saves use canonical revision authority', async () => {
	const panel = await readFile(
		'src/components/file-viewer/FilePanel.tsx',
		'utf8',
	);
	assert.match(panel, /await fileGateway\.getMutationRevision\(currentFileInfo\.path\)/u);
	assert.match(panel, /const expectedIno = mutationRevision\.ino/u);
	assert.match(panel, /const expectedMtimeMs = mutationRevision\.mtimeMs/u);
	assert.match(panel, /expectedSize: mutationRevision\.size/u);
	assert.doesNotMatch(panel, /DisconnectedFileCompatibility|disconnectedFilePanelCompatibility/u);
	assert.doesNotMatch(panel, /window\.terminay\b/u);
});

test('connected FolderPanel derives size and refresh state from the server file client', async () => {
	const panel = await readFile(
		'src/components/folder-viewer/FolderPanel.tsx',
		'utf8',
	);
	assert.match(panel, /async function observeServerFolderSize\(/u);
	assert.match(panel, /client\.startFolderSize\(/u);
	assert.match(panel, /client\s*\.subscribeFolderSize\(/u);
	assert.match(panel, /fileObservationClient\.startWatch\(/u);
	assert.match(panel, /fileObservationClient\.subscribeWatch\(/u);
	assert.doesNotMatch(panel, /terminayFileExplorerHost/u);
	assert.doesNotMatch(panel, /DisconnectedFileCompatibility|disconnectedFolderCompatibility/u);
});

test('embedded Desktop composes canonical file observations with the shared journal', async () => {
	const authority = await readFile(
		'electron/serverTerminalAuthority.ts',
		'utf8',
	);
	assert.match(authority, /new ServerFileObservationAdapter\(/u);
	assert.match(authority, /fileObservations,/u);
	assert.match(authority, /eventJournal,/u);
	assert.match(authority, /watchFileSystem\(/u);
	// A watch target is resolved inside the root by the shared server-core
	// helper; a file target watches its contained parent directory (#1019).
	assert.match(authority, /resolveWatchTarget\(\{/u);
	const helper = await readFile(
		'packages/server-core/src/fileService/folderSize.ts',
		'utf8',
	);
	assert.match(
		helper,
		/isDirectory\s*\?\s*target\s*:\s*parentOf\(target,\s*separator\)/u,
	);
	assert.match(authority, /signal\.addEventListener\('abort'/u);
});
