import assert from 'node:assert/strict';
import test from 'node:test';
import { FileSession } from '../../../packages/server-core/dist/index.js';
import {
	DocumentationAutosaveController,
	type DocumentationAutosaveSession,
	type DocumentationAutosaveState,
} from './DocumentationAutosaveController.ts';

class FakeTimers {
	private nextId = 1;
	private nowMs = 0;
	private readonly pending = new Map<number, { due: number; callback: () => void }>();

	readonly setTimeoutFn = (callback: () => void, ms: number): number => {
		const id = this.nextId++;
		this.pending.set(id, { due: this.nowMs + ms, callback });
		return id;
	};

	readonly clearTimeoutFn = (id: number): void => {
		this.pending.delete(id);
	};

	tick(ms: number): void {
		this.nowMs += ms;
		for (const [id, timer] of [...this.pending]) {
			if (timer.due > this.nowMs) continue;
			this.pending.delete(id);
			timer.callback();
		}
	}
}
async function settle(): Promise<void> {
	for (let index = 0; index < 10; index += 1) await Promise.resolve();
}


function session(
	edit: DocumentationAutosaveSession['edit'],
	save: DocumentationAutosaveSession['save'] = async () => {},
): DocumentationAutosaveSession {
	return { edit, save };
}

/**
 * A server file session as the panel sees it: it refuses an edit or save at
 * a revision that is not its current one, and the adapter around it edits and
 * saves at the revisions it last learned, as the panel's adapter does.
 */
class ServerSession {
	draftRevision = 0;
	diskRevision = 0;
	known = { draftRevision: 0, diskRevision: 0 };
	readonly calls: string[] = [];

	/** Another writer of the panel (its explicit save, Reload, a reopened
	 * panel's open) moved the revisions and told the panel's session. */
	moveOutside(draft: number, disk: number): void {
		this.draftRevision = draft;
		this.diskRevision = disk;
		this.known = { draftRevision: draft, diskRevision: disk };
	}

	readonly adapter: DocumentationAutosaveSession = {
		edit: async (text) => {
			this.calls.push(`edit:${text}:${this.known.draftRevision}`);
			if (this.known.draftRevision !== this.draftRevision)
				throw new Error('draft revision is stale');
			this.draftRevision += 1;
			this.known = { draftRevision: this.draftRevision, diskRevision: this.diskRevision };
		},
		save: async () => {
			this.calls.push(`save:${this.known.draftRevision}:${this.known.diskRevision}`);
			if (this.known.diskRevision !== this.diskRevision)
				throw new Error('disk revision is stale');
			this.diskRevision += 1;
			this.known = { draftRevision: this.draftRevision, diskRevision: this.diskRevision };
		},
	};
}

const immediate = {
	delayMs: 0,
	setTimeoutFn: (callback: () => void) => {
		callback();
		return 1;
	},
	clearTimeoutFn() {},
};

// @covers documentation-sidebar-and-editor: Documentation autosave debounce
test('autosave stores the newest text, ignores initial normalization, and debounce-resets', async () => {
	const timers = new FakeTimers();
	const edits: string[] = [];
	const states: DocumentationAutosaveState[] = [];
	const controller = new DocumentationAutosaveController(
		session(async (text) => {
			edits.push(text);
		}),
		(state) => states.push(state),
		timers,
	);
	controller.changed('# Hello', true);
	assert.deepEqual(states, []);
	controller.changed('# Hello 1');
	controller.changed('# Hello 12');
	timers.tick(999);
	assert.deepEqual(edits, []);
	timers.tick(1);
	await settle();
	assert.deepEqual(edits, ['# Hello 12']);
	controller.dispose();
});

// @covers documentation-sidebar-and-editor: Documentation autosave debounce
test('autosave edits then saves through the session at its current revisions', async () => {
	const server = new ServerSession();
	server.moveOutside(2, 4);
	const controller = new DocumentationAutosaveController(server.adapter, () => {}, immediate);
	controller.changed('next');
	await settle();
	assert.deepEqual(server.calls, ['edit:next:2', 'save:3:4']);
	controller.dispose();
});

// @covers documentation-sidebar-and-editor: Save serialization
test('one pipeline runs at a time and a newer pending text saves immediately after', async () => {
	const timers = new FakeTimers();
	let release!: () => void;
	const edits: string[] = [];
	const states: DocumentationAutosaveState[] = [];
	const controller = new DocumentationAutosaveController(
		session(async (text) => {
			edits.push(text);
			if (edits.length === 1) await new Promise<void>((resolve) => { release = resolve; });
		}),
		(state) => states.push(state),
		timers,
	);
	controller.changed('one');
	timers.tick(1000);
	await Promise.resolve();
	controller.changed('two');
	assert.equal(edits.length, 1);
	release();
	await settle();
	assert.deepEqual(edits, ['one', 'two']);
	assert.equal(states.includes('dirty'), true);
	controller.dispose();
});

// @covers documentation-sidebar-and-editor: Save serialization
test('an older completion never marks a newer draft saved', async () => {
	const states: DocumentationAutosaveState[] = [];
	let finishFirst!: () => void;
	const controller = new DocumentationAutosaveController(
		session(async () => {
			if (finishFirst === undefined) {
				await new Promise<void>((resolve) => {
					finishFirst = resolve;
				});
			}
		}),
		(state) => states.push(state),
		immediate,
	);
	controller.changed('old');
	await Promise.resolve();
	controller.changed('new');
	finishFirst();
	await Promise.resolve();
	await Promise.resolve();
	assert.equal(states.at(-1) === 'saved', false);
	controller.dispose();
});

test('conflict stops automatic saving until the user resolves it', async () => {
	const timers = new FakeTimers();
	let calls = 0;
	const states: DocumentationAutosaveState[] = [];
	const controller = new DocumentationAutosaveController(
		session(async () => {
			calls += 1;
			throw new Error('disk revision is stale');
		}),
		(state) => states.push(state),
		timers,
	);
	controller.changed('dirty');
	timers.tick(1000);
	await Promise.resolve();
	await Promise.resolve();
	assert.equal(states.at(-1), 'conflict');
	controller.changed('again');
	timers.tick(1000);
	await Promise.resolve();
	assert.equal(calls, 1);
	controller.resolveConflict('keep-local', true);
	timers.tick(1000);
	await Promise.resolve();
	await Promise.resolve();
	assert.equal(calls, 2);
	controller.dispose();
});

test('unmount cancels timers without closing the shared file session', async () => {
	const timers = new FakeTimers();
	let saved = false;
	const controller = new DocumentationAutosaveController(
		session(async () => {
			saved = true;
		}),
		() => {},
		timers,
	);
	controller.changed('pending');
	controller.dispose();
	timers.tick(1000);
	assert.equal(saved, false);
});

test('autosave uses the real file-session edit and save operations', async () => {
	const files = new Map<string, Uint8Array>([
		['/project/README.md', new TextEncoder().encode('# Hello')],
	]);
	const fileSession = await FileSession.open('/project/README.md', {
		async atomicWrite(path, bytes) {
			files.set(path, bytes);
		},
		async readFile(path) {
			return files.get(path) ?? new Uint8Array();
		},
		async stat() {
			return { isFile: true, size: files.get('/project/README.md')?.byteLength ?? 0 };
		},
	}, { loadInitialBytes: true });
	// The panel's record of the session, advanced by every answer it gets.
	const known = { draftRevision: fileSession.draftRevision, diskRevision: fileSession.diskRevision };
	const controller = new DocumentationAutosaveController(
		{
			async edit(text) {
				const result = fileSession.edit(new TextEncoder().encode(text), known.draftRevision);
				if (!result.ok) throw result.error;
				Object.assign(known, { draftRevision: result.value.draftRevision, diskRevision: result.value.diskRevision });
			},
			async save() {
				const result = await fileSession.save({
					expectedDraftRevision: known.draftRevision,
					expectedDiskRevision: known.diskRevision,
				});
				if (!result.ok) throw result.error;
				Object.assign(known, { draftRevision: result.value.draftRevision, diskRevision: result.value.diskRevision });
			},
		},
		() => {},
		immediate,
	);
	controller.changed('# Hello world');
	assert.equal(await controller.flush(), true);
	assert.equal(new TextDecoder().decode(files.get('/project/README.md')), '# Hello world');
	assert.equal(fileSession.dirty, false);
	controller.dispose();
});

// @covers documentation-sidebar-and-editor: Flush on blur, presentation change, and close
test('flush waits for an edit made while an earlier save was in flight', async () => {
	const timers = new FakeTimers();
	const events: string[] = [];
	const gates: (() => void)[] = [];
	const controller = new DocumentationAutosaveController(
		session(async (text) => {
			await new Promise<void>((resolve) => gates.push(resolve));
			events.push(`saved:${text}`);
		}),
		() => {},
		timers,
	);
	controller.changed('# One');
	timers.tick(1_000);
	await settle();
	controller.changed('# One two');
	const flushing = controller.flush().then((ok) => events.push(`flushed:${ok}`));
	gates.shift()?.();
	await settle();
	gates.shift()?.();
	await flushing;
	// Closing disposes the editor as soon as flush resolves: the newer text
	// must be on disk by then.
	assert.deepEqual(events, ['saved:# One', 'saved:# One two', 'flushed:true']);
	controller.dispose();
});

// @covers documentation-sidebar-and-editor: Flush on blur, presentation change, and close
test('flush reports failure when the edit queued behind an in-flight save fails', async () => {
	const timers = new FakeTimers();
	const gates: (() => void)[] = [];
	let calls = 0;
	const controller = new DocumentationAutosaveController(
		session(async (text) => {
			calls += 1;
			await new Promise<void>((resolve) => gates.push(resolve));
			if (calls === 2) throw new Error(`write failed: ${text}`);
		}),
		() => {},
		timers,
	);
	controller.changed('# One');
	timers.tick(1_000);
	await settle();
	controller.changed('# One two');
	const flushing = controller.flush();
	gates.shift()?.();
	await settle();
	gates.shift()?.();
	assert.equal(await flushing, false);
	assert.equal(controller.currentState, 'failed');
	controller.dispose();
});

// @covers documentation-sidebar-and-editor: Autosave follows the file session's revision
test('keeping local edits resumes autosave at the revisions the banner left', async () => {
	const timers = new FakeTimers();
	const server = new ServerSession();
	const states: DocumentationAutosaveState[] = [];
	let refuse = true;
	const adapter: DocumentationAutosaveSession = {
		edit: server.adapter.edit,
		async save() {
			if (refuse) {
				refuse = false;
				throw new Error('the file changed on disk since it was read; reload from disk or keep local edits');
			}
			await server.adapter.save();
		},
	};
	const controller = new DocumentationAutosaveController(adapter, (state) => states.push(state), timers);
	controller.changed('mine');
	timers.tick(1000);
	await settle();
	assert.equal(states.at(-1), 'conflict');
	controller.changed('more');
	// Keep local edits moved the server session to draft 5, disk 2, and the
	// banner recorded that in the panel's session.
	server.moveOutside(5, 2);
	controller.resolveConflict('keep-local', true);
	timers.tick(1000);
	await settle();
	assert.equal(server.calls.at(-2), 'edit:more:5');
	assert.equal(states.at(-1), 'saved');
	controller.dispose();
});

// @covers documentation-sidebar-and-editor: Autosave follows the file session's revision
test('a revision moved outside the autosave is the one its next edit uses', async () => {
	const timers = new FakeTimers();
	const server = new ServerSession();
	const states: DocumentationAutosaveState[] = [];
	const controller = new DocumentationAutosaveController(server.adapter, (state) => states.push(state), timers);
	controller.changed('one');
	timers.tick(1000);
	await settle();
	assert.equal(states.at(-1), 'saved');
	// The panel's explicit save, or the editor opening again on a session the
	// server kept, moved the session on without this controller.
	server.moveOutside(server.draftRevision + 2, server.diskRevision + 1);
	controller.changed('two');
	timers.tick(1000);
	await settle();
	assert.equal(states.at(-1), 'saved');
	assert.deepEqual(server.calls.slice(-2), ['edit:two:3', 'save:4:2']);
	controller.dispose();
});

// @covers documentation-sidebar-and-editor: Autosave follows the file session's revision
test('Retry saves at the revision another writer moved the session to, then autosave resumes', async () => {
	const timers = new FakeTimers();
	const server = new ServerSession();
	const states: DocumentationAutosaveState[] = [];
	const controller = new DocumentationAutosaveController(server.adapter, (state) => states.push(state), timers);
	controller.changed('one');
	timers.tick(1000);
	await settle();
	// Another writer moves the server session without this panel learning it.
	server.draftRevision = 4;
	server.diskRevision = 3;
	controller.changed('two');
	timers.tick(1000);
	await settle();
	assert.equal(states.at(-1), 'conflict');
	// The panel then learns the session's revisions (a fresh open), and the
	// user chooses Retry save.
	server.known = { draftRevision: 4, diskRevision: 3 };
	assert.equal(await controller.flush(), true);
	assert.equal(states.at(-1), 'saved');
	controller.changed('three');
	timers.tick(1000);
	await settle();
	assert.equal(states.at(-1), 'saved');
	assert.deepEqual(server.calls.filter((call) => call.startsWith('edit')), ['edit:one:0', 'edit:two:1', 'edit:two:4', 'edit:three:5']);
	controller.dispose();
});

test('a conflict choice the server refused leaves the conflict and Retry in place', async () => {
	const timers = new FakeTimers();
	let calls = 0;
	const states: DocumentationAutosaveState[] = [];
	const controller = new DocumentationAutosaveController(
		session(async () => {
			calls += 1;
			throw new Error('draft revision is stale');
		}),
		(state) => states.push(state),
		timers,
	);
	controller.changed('mine');
	timers.tick(1000);
	await settle();
	assert.equal(states.at(-1), 'conflict');
	controller.resolveConflict('reload', false);
	timers.tick(1000);
	await settle();
	assert.equal(states.at(-1), 'conflict');
	assert.equal(calls, 1);
	controller.dispose();
});
