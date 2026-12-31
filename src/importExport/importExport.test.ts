import assert from 'node:assert/strict';
import test from 'node:test';
import {
	BundleError,
	bundleSnapshot,
	decodeBundle,
	encodeBundle,
	withDependencies,
} from './bundle.ts';
import {
	type ImportExportClients,
	itemDisplayName,
	PORTABLE_SETTINGS_CATEGORIES,
	readColumn,
	reviewWarnings,
	settingsCategoriesToPortable,
	settingsCategoryKeys,
	templateToPortable,
	validatePortable,
	writeItem,
} from './kinds.ts';
import {
	buildMatrix,
	type CellState,
	cellText,
	defaultSourceId,
	filterRows,
	type MatrixColumn,
	retainSelection,
	reviewStillValid,
} from './matrix.ts';
import { fingerprint, itemKey, nextFreeName, type PortableItem } from './model.ts';
import { applyPlan, buildPlan, type Decision, planIsDecided } from './plan.ts';
import { terminalSettingsCategories } from '../terminalSettings.ts';

// ---------------------------------------------------------------------------
// A fake server holding every kind, with revision guards like the real one.

type Macro = {
	id: string;
	title: string;
	description: string;
	category: string;
	fields: Record<string, unknown>[];
	steps: Record<string, unknown>[];
};
type Template = {
	id: string;
	name: string;
	description: string;
	category: string;
	openingPrompt: string;
	steps: { id: string; title: string; prompt: string; icon: string; after?: string[] }[];
};
type Profile = {
	id: string;
	name: string;
	target: unknown;
	args: string[];
	startupMode: string;
	environment: Record<string, string | null>;
};
type Automation = {
	id: string;
	name: string;
	enabled: boolean;
	trigger: unknown;
	action: Record<string, unknown>;
	settings: Record<string, unknown>;
};

class Conflict extends Error {
	readonly code = 'conflict';
}

function fakeServer(
	init: Partial<{
		macros: Macro[];
		categories: string[];
		templates: Template[];
		profiles: Profile[];
		automations: Automation[];
		settings: Record<string, unknown>;
		/** System and discovered catalogue entries, which are never rows. */
		builtInProfiles: { id: string; name: string; kind: 'system' | 'discovered'; availability?: { available: boolean; reason?: string } }[];
	}> = {},
) {
	const state = {
		macroRevision: 1,
		macros: init.macros ?? [],
		categories: init.categories ?? [],
		templateRevision: 1,
		templates: init.templates ?? [],
		templateCategories: [] as string[],
		settingsRevision: 1,
		profiles: init.profiles ?? [],
		automationRevision: 1,
		automations: init.automations ?? [],
		settings: init.settings ?? {},
		writes: 0,
		failMacroTitle: undefined as string | undefined,
	};
	const check = (expected: number | undefined, actual: number) => {
		if (expected !== undefined && expected !== actual) throw new Conflict('stale');
	};
	const macroState = () => ({
		revision: state.macroRevision,
		categories: [...state.categories],
		macros: structuredClone(state.macros),
	});
	const templateState = () => ({
		revision: state.templateRevision,
		categories: [...state.templateCategories],
		templates: structuredClone(state.templates),
	});
	const catalogue = () => ({
		settingsRevision: state.settingsRevision,
		entries: [
			...(init.builtInProfiles ?? []),
			...state.profiles.map((profile) => ({ id: profile.id, name: profile.name, kind: 'custom' })),
		],
	});
	let profileCounter = 0;
	let automationCounter = 0;
	const clients: ImportExportClients = {
		macros: {
			get: async () => macroState(),
			async upsert(macro, options) {
				check(options.expectedRevision, state.macroRevision);
				const value = macro as Macro;
				if (value.title === state.failMacroTitle) throw new Error('macro refused');
				state.macros = [...state.macros.filter((m) => m.id !== value.id), value];
				state.macroRevision += 1;
				state.writes += 1;
				return macroState();
			},
			async replace(macros, options) {
				check(options.expectedRevision, state.macroRevision);
				state.macros = macros as Macro[];
				if (options.categories) state.categories = [...options.categories];
				state.macroRevision += 1;
				state.writes += 1;
				return macroState();
			},
		},
		workflows: {
			templates: async () => templateState(),
			async upsertTemplate(template, options) {
				check(options.expectedRevision, state.templateRevision);
				const value = template as unknown as Template & { steps: { title: string; prompt: string; icon: string; id?: string }[] };
				// As the server does (ADR-0128): the ids a request gives only name
				// steps for `after`, and a step without `after` waits on the one above.
				const given = value.steps as { id?: string; after?: string[] }[];
				const stored = {
					...value,
					steps: value.steps.map((step, i) => ({
						...step,
						id: `s${i}`,
						after:
							given[i].after?.map((name) => `s${given.findIndex((other) => other.id === name)}`) ??
							(i === 0 ? [] : [`s${i - 1}`]),
					})),
				};
				state.templates = [...state.templates.filter((t) => t.id !== value.id), stored];
				state.templateRevision += 1;
				state.writes += 1;
				return templateState();
			},
			async reorderTemplates(_ids, categories, options) {
				check(options.expectedRevision, state.templateRevision);
				if (categories) state.templateCategories = [...categories];
				state.templateRevision += 1;
				return templateState();
			},
		},
		shellProfiles: {
			catalogue: async () => catalogue(),
			detail: async (id) => structuredClone(state.profiles.find((profile) => profile.id === id)!),
			async create(profile, options) {
				check(options.expectedRevision, state.settingsRevision);
				profileCounter += 1;
				state.profiles.push({ ...(profile as unknown as Profile), id: `profile:new${profileCounter}` });
				state.settingsRevision += 1;
				state.writes += 1;
				return catalogue();
			},
			async update(profile, options) {
				check(options.expectedRevision, state.settingsRevision);
				const value = profile as unknown as Profile;
				state.profiles = state.profiles.map((p) => (p.id === value.id ? value : p));
				state.settingsRevision += 1;
				state.writes += 1;
				return catalogue();
			},
			validate: async (profile) => {
				const target = (profile as unknown as Profile).target as { executable?: string };
				return target.executable === '/missing'
					? { valid: false, issues: [{ message: 'shell not found' }] }
					: { valid: true, issues: [] };
			},
		},
		automations: {
			get: async () => ({ revision: state.automationRevision, automations: structuredClone(state.automations) }),
			async upsert(automation, options) {
				check(options.expectedRevision, state.automationRevision);
				const value = automation as unknown as Automation;
				const id = value.id ?? `auto-${++automationCounter}`;
				state.automations = [...state.automations.filter((a) => a.id !== id), { ...value, id }];
				state.automationRevision += 1;
				state.writes += 1;
				return { revision: state.automationRevision, automations: structuredClone(state.automations) };
			},
		},
		settings: {
			get: async () => ({ revision: state.settingsRevision, settings: structuredClone(state.settings), secretReferences: {} }),
			async update(patch, options) {
				check(options.expectedRevision, state.settingsRevision);
				const merge = (into: Record<string, unknown>, from: Record<string, unknown>) => {
					for (const [key, value] of Object.entries(from)) {
						if (value && typeof value === 'object' && !Array.isArray(value)) {
							into[key] = into[key] && typeof into[key] === 'object' ? into[key] : {};
							merge(into[key] as Record<string, unknown>, value as Record<string, unknown>);
						} else into[key] = value;
					}
				};
				merge(state.settings, patch as unknown as Record<string, unknown>);
				state.settingsRevision += 1;
				state.writes += 1;
				return { revision: state.settingsRevision };
			},
		},
	};
	return { state, clients };
}

const macro = (id: string, title: string, content = 'make build', category = ''): Macro => ({
	id,
	title,
	description: '',
	category,
	fields: [],
	steps: [{ id: `${id}-s1`, type: 'type', content }],
});

const template = (id: string, name: string, steps: string[]): Template => ({
	id,
	name,
	description: '',
	category: '',
	openingPrompt: '',
	steps: steps.map((title, i) => ({ id: `${id}-${i}`, title, prompt: '', icon: '' })),
});

const automationRunning = (id: string, macroId: string, enabled = true): Automation => ({
	id,
	name: 'Nightly prune',
	enabled,
	trigger: { kind: 'schedule', cron: '0 2 * * *' },
	action: { kind: 'runMacro', macroId, fieldValues: {} },
	settings: { keepTerminalAfterRun: false, recordSession: false, cooldownSeconds: 0 },
});

async function columns(servers: Record<string, ReturnType<typeof fakeServer>>): Promise<MatrixColumn[]> {
	return Promise.all(
		Object.entries(servers).map(async ([id, server]) => ({
			id,
			label: id,
			readOnly: false,
			ready: true,
			snapshot: await readColumn(server.clients),
		})),
	);
}

function cell(rows: ReturnType<typeof buildMatrix>, key: string, column: string) {
	const row = rows.find((r) => r.key === key);
	assert.ok(row, `row ${key}`);
	return row.cells[column].state;
}

// ---------------------------------------------------------------------------

// @covers server-import-export: Items are matched by name and compared by portable content
test('keys fold name case; fingerprints keep content case and ignore ids and key order', () => {
	assert.equal(itemKey('macro', '  Deploy '), itemKey('macro', 'deploy'));
	const a: PortableItem = { kind: 'macro', name: 'x', content: { b: 1, a: 'make Build' } };
	const b: PortableItem = { kind: 'macro', name: 'x', content: { a: 'make Build', b: 1 } };
	const c: PortableItem = { kind: 'macro', name: 'x', content: { a: 'make build', b: 1 } };
	assert.equal(fingerprint(a), fingerprint(b));
	assert.notEqual(fingerprint(a), fingerprint(c));
	assert.equal(nextFreeName('macro', 'Count', new Set([itemKey('macro', 'Count (2)')])), 'Count (3)');
});

// @covers server-import-export: Sync matrix of items across attached servers
test('matrix: present on two of three, same name different content, different ids', async () => {
	const local = fakeServer({
		macros: [macro('m1', 'Deploy staging')],
		templates: [template('t1', 'Count', ['1', '2', '3', '4'])],
	});
	const vms = fakeServer({
		macros: [macro('other-id', 'Deploy staging')],
		templates: [template('t9', 'Count', ['1', '2', '3'])],
	});
	const build = fakeServer();
	const rows = buildMatrix(await columns({ local, vms, build }), 'local');
	assert.equal(cell(rows, 'macro:deploy staging', 'local'), 'present');
	assert.equal(cell(rows, 'macro:deploy staging', 'vms'), 'same');
	assert.equal(cell(rows, 'macro:deploy staging', 'build'), 'missing');
	assert.equal(cell(rows, 'workflowTemplate:count', 'vms'), 'differs');
});

// @covers server-import-export: Duplicate names on one server
test('matrix: content case differs, automation enabled state ignored, duplicates, column states', async () => {
	const local = fakeServer({
		macros: [macro('m1', 'deploy', 'make Build'), macro('c', 'Clean worktrees'), macro('b1', 'Build'), macro('b2', 'build')],
		automations: [automationRunning('a1', 'c', true)],
	});
	const vms = fakeServer({
		macros: [macro('m2', 'Deploy', 'make build'), macro('c2', 'Clean worktrees')],
		automations: [automationRunning('a9', 'c2', false)],
	});
	const cols = await columns({ local, vms });
	cols.push({ id: 'off', label: 'off', readOnly: false, ready: false, phase: 'unreachable' });
	const rows = buildMatrix(cols, 'local');
	assert.equal(cell(rows, 'macro:deploy', 'vms'), 'differs');
	assert.equal(cell(rows, 'automation:nightly prune', 'vms'), 'same');
	assert.equal(cell(rows, 'macro:build', 'local'), 'duplicate');
	assert.equal(rows.find((r) => r.key === 'macro:build')?.sourceItem, undefined);
	assert.equal(cell(rows, 'macro:deploy', 'off'), 'notReady');
});

// @covers server-import-export: Column states for unavailable, unsupported, and denied data
test('matrix: unsupported and denied kinds', async () => {
	const local = fakeServer({ templates: [template('t1', 'Count', ['a'])] });
	const old = fakeServer();
	const { workflows: _w, ...noWorkflows } = old.clients;
	const denied = fakeServer();
	const deniedClients: ImportExportClients = {
		...denied.clients,
		shellProfiles: {
			...denied.clients.shellProfiles!,
			catalogue: async () => {
				throw Object.assign(new Error('no'), { code: 'forbidden' });
			},
		},
	};
	const cols: MatrixColumn[] = [
		{ id: 'local', label: 'local', readOnly: false, ready: true, snapshot: await readColumn(local.clients) },
		{ id: 'old', label: 'old', readOnly: false, ready: true, snapshot: await readColumn(noWorkflows) },
		{ id: 'denied', label: 'denied', readOnly: false, ready: true, snapshot: await readColumn(deniedClients) },
	];
	assert.equal(cols[2].snapshot!.shellProfile.state, 'denied');
	const rows = buildMatrix(cols, 'local');
	assert.equal(cell(rows, 'workflowTemplate:count', 'old'), 'unsupported');
});

// @covers server-import-export: Choosing source, targets, and rows
// @covers server-import-export: Filtering the matrix
// @covers server-import-export: Review is invalidated when connections change
test('filters, default source, selection retention, review validity', async () => {
	const local = fakeServer({ macros: [macro('m1', 'Tail logs'), macro('m2', 'Deploy')] });
	const vms = fakeServer({ macros: [macro('x', 'Tail logs')] });
	const cols = await columns({ local, vms });
	const rows = buildMatrix(cols, 'local');
	const onlyDiff = filterRows(rows, { kinds: new Set(), text: '', onlyDifferences: true }, 'local');
	assert.deepEqual(onlyDiff.map((r) => r.name), ['Deploy']);
	assert.deepEqual(filterRows(rows, { kinds: new Set(['macro']), text: 'tail', onlyDifferences: false }, 'local').map((r) => r.name), ['Tail logs']);
	assert.equal(defaultSourceId(cols, 'vms', 'local'), 'vms');
	assert.equal(defaultSourceId(cols, undefined, 'local'), 'local');
	assert.deepEqual([...retainSelection(new Set(['macro:deploy', 'macro:gone']), rows)], ['macro:deploy']);
	assert.equal(reviewStillValid(cols, 'local', ['vms']), true);
	assert.equal(reviewStillValid([cols[0], { ...cols[1], ready: false }], 'local', ['vms']), false);
});

// @covers server-import-export: Clash choices by kind
// @covers server-import-export: Review resolves every clash explicitly
test('review: clashes need a choice; settings offer only Replace and Skip; up to date writes nothing', async () => {
	const local = fakeServer({
		macros: [macro('m1', 'Deploy', 'v2'), macro('m2', 'Same')],
		settings: { fontSize: 14, fontFamily: 'Mono' },
	});
	const vms = fakeServer({ macros: [macro('x1', 'Deploy', 'v1'), macro('x2', 'Same')], settings: { fontSize: 12 } });
	const cols = await columns({ local, vms });
	const rows = buildMatrix(cols, 'local');
	const appearance = rows.find((r) => r.kind === 'settingsCategory');
	const selected = new Set(['macro:deploy', 'macro:same', ...(appearance ? [appearance.key] : [])]);
	const plan = buildPlan({ sourceId: 'local', source: cols[0].snapshot!, rows, selectedKeys: selected, targets: [{ id: 'vms', snapshot: cols[1].snapshot! }] });
	const nodes = plan.targets[0].nodes;
	const deploy = nodes.find((n) => n.key === 'macro:deploy')!;
	assert.equal(deploy.status, 'clash');
	assert.deepEqual(deploy.choices, ['replace', 'keepBoth', 'skip']);
	assert.equal(nodes.find((n) => n.key === 'macro:same')!.status, 'upToDate');
	const settingsNode = nodes.find((n) => n.kind === 'settingsCategory');
	if (settingsNode) assert.deepEqual(settingsNode.choices, ['replace', 'skip']);
	assert.equal(planIsDecided(plan, new Map(), new Map()), false);
	const decisions = new Map<string, Decision>(nodes.filter((n) => n.status === 'clash').map((n) => [n.id, 'replace']));
	assert.equal(planIsDecided(plan, decisions, new Map()), true);
	const writesBefore = vms.state.writes;
	const results = await applyPlan(plan, decisions, new Map(), () => vms.clients);
	assert.equal(results.find((r) => r.name === 'Same')!.outcome, 'upToDate');
	assert.equal(results.find((r) => r.name === 'Deploy')!.outcome, 'replaced');
	assert.ok(vms.state.macros.some((m) => m.id === 'x1' && (m.steps[0] as { content: string }).content === 'v2'), 'replace keeps the target id');
	assert.ok(vms.state.writes > writesBefore);
});

// @covers server-import-export: Portable settings categories
test('settings category Replace writes only that category and converges to same', async () => {
	const keys = settingsCategoryKeys('theme');
	assert.ok(keys.length > 0);
	const build = (value: string) => {
		const settings: Record<string, unknown> = {};
		for (const key of [...keys, 'remoteAccess.exposeOnStartup']) {
			const parts = key.split('.');
			let node = settings;
			for (const p of parts.slice(0, -1)) {
				node[p] ??= {};
				node = node[p] as Record<string, unknown>;
			}
			node[parts[parts.length - 1]] = `${value}:${key}`;
		}
		return settings;
	};
	const local = fakeServer({ settings: build('L') });
	const vms = fakeServer({ settings: build('V') });
	const cols = await columns({ local, vms });
	const rows = buildMatrix(cols, 'local');
	assert.equal(cell(rows, 'settingsCategory:theme', 'vms'), 'differs');
	const plan = buildPlan({ sourceId: 'local', source: cols[0].snapshot!, rows, selectedKeys: new Set(['settingsCategory:theme']), targets: [{ id: 'vms', snapshot: cols[1].snapshot! }] });
	const node = plan.targets[0].nodes[0];
	await applyPlan(plan, new Map([[node.id, 'replace']]), new Map(), () => vms.clients);
	const after = buildMatrix(await columns({ local, vms }), 'local');
	assert.equal(cell(after, 'settingsCategory:theme', 'vms'), 'same');
	assert.equal((vms.state.settings.remoteAccess as Record<string, unknown>).exposeOnStartup, 'V:remoteAccess.exposeOnStartup');
	const portable = settingsCategoriesToPortable({ revision: 1, settings: build('L') });
	assert.ok(portable.items.every((item) => (PORTABLE_SETTINGS_CATEGORIES as readonly string[]).includes(item.name)));
});

// @covers server-import-export: Clash choices by kind
// @covers server-import-export: Copies are written through each target's own operations
test('macros: add with a new category, Keep both naming, conflict is changed since review', async () => {
	const local = fakeServer({ macros: [macro('m1', 'Count', 'new', 'Deploy')], categories: ['Deploy'] });
	const vms = fakeServer({ macros: [macro('x1', 'Count', 'old'), macro('x2', 'Count (2)', 'z')] });
	const cols = await columns({ local, vms });
	const rows = buildMatrix(cols, 'local');
	const plan = buildPlan({ sourceId: 'local', source: cols[0].snapshot!, rows, selectedKeys: new Set(['macro:count']), targets: [{ id: 'vms', snapshot: cols[1].snapshot! }] });
	const node = plan.targets[0].nodes[0];
	const results = await applyPlan(plan, new Map([[node.id, 'keepBoth']]), new Map(), () => vms.clients);
	assert.equal(results[0].outcome, 'added');
	assert.ok(vms.state.macros.some((m) => m.title === 'Count (3)'));
	assert.ok(vms.state.categories.includes('Deploy'));
	assert.ok(vms.state.macros.some((m) => m.id === 'x1' && m.title === 'Count'), 'existing one is unchanged');

	// Another client edits between review and apply.
	const plan2 = buildPlan({ sourceId: 'local', source: cols[0].snapshot!, rows, selectedKeys: new Set(['macro:count']), targets: [{ id: 'vms', snapshot: cols[1].snapshot! }] });
	const stale = await applyPlan(plan2, new Map([[plan2.targets[0].nodes[0].id, 'replace']]), new Map(), () => vms.clients);
	assert.equal(stale[0].outcome, 'changedSinceReview');
});

// @covers server-import-export: Clash choices by kind
test('Keep both reserves the names of selected additions and dependencies', async (t) => {
	for (const selection of ['explicit selection', 'automation dependency']) {
		await t.test(selection, async () => {
			const dependency = selection === 'automation dependency';
			const local = fakeServer({
				macros: [macro('source', 'Build', 'copy me'), macro('reserved', 'Build (2)', 'keep my name')],
				automations: dependency ? [automationRunning('a1', 'reserved')] : [],
			});
			const vms = fakeServer({ macros: [macro('existing', 'Build', 'original')] });
			const [source, target] = await columns({ local, vms });
			const plan = buildPlan({
				sourceId: source.id,
				source: source.snapshot!,
				rows: buildMatrix([source, target], source.id),
				selectedKeys: new Set(['macro:build', dependency ? 'automation:nightly prune' : 'macro:build (2)']),
				targets: [{ id: target.id, snapshot: target.snapshot! }],
			});
			const [clash, addition] = plan.targets[0].nodes;
			assert.equal(addition.name, 'Build (2)');
			assert.equal(addition.status, 'add');
			assert.equal(addition.dependency, dependency);

			const results = await applyPlan(plan, new Map([[clash.id, 'keepBoth']]), new Map(), () => vms.clients);

			assert.deepEqual(results.map((result) => result.outcome), dependency ? ['added', 'added', 'added'] : ['added', 'added']);
			assert.deepEqual(
				vms.state.macros
					.map((item) => [item.title, item.steps[0].content] as const)
					.sort(([left], [right]) => left.localeCompare(right, 'en')),
				[['Build', 'original'], ['Build (2)', 'keep my name'], ['Build (3)', 'copy me']],
			);
			if (dependency) {
				const reserved = vms.state.macros.find((item) => item.title === 'Build (2)');
				assert.equal(vms.state.automations[0].action.macroId, reserved?.id);
			}
		});
	}
});

// @covers server-import-export: Clash choices by kind
test('Keep both reserves normalized names per target and kind', async () => {
	const local = fakeServer({
		macros: [macro('source', 'Build', 'copy me'), macro('reserved', 'build (2)')],
		templates: [template('t1', 'Build (4)', ['test'])],
	});
	const filled = fakeServer({ macros: [macro('x1', 'Build', 'original'), macro('x3', 'Build (3)')] });
	const vms = fakeServer({ macros: [macro('v1', 'Build', 'original')] });
	const [source, ...targets] = await columns({ local, filled, vms });
	const plan = buildPlan({
		sourceId: source.id,
		source: source.snapshot!,
		rows: buildMatrix([source, ...targets], source.id),
		selectedKeys: new Set(['macro:build', 'macro:build (2)', 'workflowTemplate:build (4)']),
		targets: targets.map(({ id, snapshot }) => ({ id, snapshot: snapshot! })),
	});
	const clashes = plan.targets.flatMap(({ nodes }) => nodes.filter((node) => node.status === 'clash'));
	const decisions = new Map(clashes.map((node) => [node.id, 'keepBoth'] as const));
	const clients = new Map([['filled', filled.clients], ['vms', vms.clients]]);
	const results = await applyPlan(plan, decisions, new Map(), (targetId) => clients.get(targetId));

	assert.deepEqual(results.map((result) => result.outcome), Array(6).fill('added'));
	assert.deepEqual(filled.state.macros.map((item) => item.title).sort(), ['Build', 'Build (3)', 'Build (4)', 'build (2)']);
	assert.deepEqual(vms.state.macros.map((item) => item.title).sort(), ['Build', 'Build (3)', 'build (2)']);
	assert.equal(filled.state.templates[0].name, 'Build (4)');
});

// @covers server-import-export: Item kinds carry only portable content
test('templates: step ids omitted; shell profiles: custom only, validation warning', async () => {
	const local = fakeServer({
		templates: [template('t1', 'Count', ['a', 'b'])],
		profiles: [{ id: 'profile:1', name: 'Fish', target: { kind: 'executable', executable: '/missing' }, args: [], startupMode: 'default', environment: { A: '1' } }],
	});
	const vms = fakeServer();
	const cols = await columns({ local, vms });
	const rows = buildMatrix(cols, 'local');
	const plan = buildPlan({ sourceId: 'local', source: cols[0].snapshot!, rows, selectedKeys: new Set(['workflowTemplate:count', 'shellProfile:fish']), targets: [{ id: 'vms', snapshot: cols[1].snapshot! }] });
	const results = await applyPlan(plan, new Map(), new Map(), () => vms.clients);
	assert.deepEqual(results.map((r) => r.outcome), ['added', 'added']);
	assert.equal(vms.state.templates[0].steps.length, 2);
	assert.equal(vms.state.profiles[0].name, 'Fish');
	const warnings = await reviewWarnings(vms.clients, rows.find((r) => r.kind === 'shellProfile')!.sourceItem!.portable);
	assert.match(warnings.join(' '), /Unavailable/);
});

// @covers server-import-export: Automations arrive disabled with named references
// @covers server-import-export: Dependencies are resolved to reviewed items
test('automations: disabled, dependency added, Keep both binding, failed dependency blocks', async () => {
	const local = fakeServer({ macros: [macro('c', 'Clean worktrees', 'v2')], automations: [automationRunning('a1', 'c', true)] });
	const empty = fakeServer();
	let cols = await columns({ local, empty });
	let rows = buildMatrix(cols, 'local');
	let plan = buildPlan({ sourceId: 'local', source: cols[0].snapshot!, rows, selectedKeys: new Set(['automation:nightly prune']), targets: [{ id: 'empty', snapshot: cols[1].snapshot! }] });
	assert.deepEqual(plan.targets[0].nodes.map((n) => [n.kind, n.dependency]), [['macro', true], ['automation', false]]);
	let results = await applyPlan(plan, new Map(), new Map(), () => empty.clients);
	assert.deepEqual(results.map((r) => r.outcome), ['added', 'added']);
	const newMacro = empty.state.macros[0];
	assert.equal(empty.state.automations[0].enabled, false);
	assert.equal(empty.state.automations[0].action.macroId, newMacro.id);

	// Keep both on a differing dependency binds to the new copy.
	const vms = fakeServer({ macros: [macro('old', 'Clean worktrees', 'v1')] });
	cols = await columns({ local, vms });
	rows = buildMatrix(cols, 'local');
	plan = buildPlan({ sourceId: 'local', source: cols[0].snapshot!, rows, selectedKeys: new Set(['automation:nightly prune', 'macro:clean worktrees']), targets: [{ id: 'vms', snapshot: cols[1].snapshot! }] });
	const dep = plan.targets[0].nodes.find((n) => n.kind === 'macro')!;
	results = await applyPlan(plan, new Map([[dep.id, 'keepBoth']]), new Map(), () => vms.clients);
	const copy = vms.state.macros.find((m) => m.title === 'Clean worktrees (2)')!;
	assert.equal(vms.state.automations[0].action.macroId, copy.id);

	// A failed dependency blocks its automation.
	const failing = fakeServer();
	failing.state.failMacroTitle = 'Clean worktrees';
	cols = await columns({ local, failing });
	rows = buildMatrix(cols, 'local');
	plan = buildPlan({ sourceId: 'local', source: cols[0].snapshot!, rows, selectedKeys: new Set(['automation:nightly prune', 'macro:clean worktrees']), targets: [{ id: 'failing', snapshot: cols[1].snapshot! }] });
	results = await applyPlan(plan, new Map(), new Map(), () => failing.clients);
	assert.deepEqual(results.map((r) => r.outcome), ['failed', 'blockedByDependency']);
	assert.equal(failing.state.automations.length, 0);
});

// @covers server-import-export: Apply reports a result for each item and target
// @covers server-import-export: Copies are written through each target's own operations
test('independent items continue after a failure', async () => {
	const local = fakeServer({ macros: [macro('a', 'Alpha'), macro('b', 'Beta')] });
	const vms = fakeServer();
	vms.state.failMacroTitle = 'Alpha';
	const cols = await columns({ local, vms });
	const rows = buildMatrix(cols, 'local');
	const plan = buildPlan({ sourceId: 'local', source: cols[0].snapshot!, rows, selectedKeys: new Set(['macro:alpha', 'macro:beta']), targets: [{ id: 'vms', snapshot: cols[1].snapshot! }] });
	const results = await applyPlan(plan, new Map(), new Map(), () => vms.clients);
	assert.deepEqual(results.map((r) => [r.name, r.outcome]), [['Alpha', 'failed'], ['Beta', 'added']]);
	assert.match(results[0].message ?? '', /macro refused/);
});

// @covers server-import-export: Duplicate names on one server
test('duplicate target needs a Replace pick', async () => {
	const local = fakeServer({ macros: [macro('m', 'Build', 'new')] });
	const vms = fakeServer({ macros: [macro('d1', 'Build', 'a'), macro('d2', 'build', 'b')] });
	const cols = await columns({ local, vms });
	const rows = buildMatrix(cols, 'local');
	const plan = buildPlan({ sourceId: 'local', source: cols[0].snapshot!, rows, selectedKeys: new Set(['macro:build']), targets: [{ id: 'vms', snapshot: cols[1].snapshot! }] });
	const node = plan.targets[0].nodes[0];
	const decisions = new Map<string, Decision>([[node.id, 'replace']]);
	assert.equal(planIsDecided(plan, decisions, new Map()), false);
	assert.equal(planIsDecided(plan, decisions, new Map([[node.id, 'd2']])), true);
	await applyPlan(plan, decisions, new Map([[node.id, 'd2']]), () => vms.clients);
	assert.equal((vms.state.macros.find((m) => m.id === 'd2')!.steps[0] as { content: string }).content, 'new');
});

// @covers server-import-export: Bundle file export
// @covers server-import-export: Bundle file import
test('bundle: round trip, automation-only export includes its macro, refusals', async () => {
	const local = fakeServer({ macros: [macro('c', 'Clean worktrees'), macro('x', 'Other')], automations: [automationRunning('a1', 'c')] });
	const snapshot = await readColumn(local.clients);
	const all = [...(snapshot.macro.state === 'ok' ? snapshot.macro.items : []), ...(snapshot.automation.state === 'ok' ? snapshot.automation.items : [])];
	const automationOnly = all.filter((item) => item.portable.kind === 'automation');
	const text = encodeBundle(withDependencies(automationOnly, all), 'Local', new Date(0));
	assert.ok(!/"id"|macroId|revision/.test(text), 'no ids or revisions');
	const bundle = decodeBundle(text);
	assert.deepEqual(bundle.items.map((i) => i.name).sort(), ['Clean worktrees', 'Nightly prune']);
	const rows = buildMatrix([
		{ id: 'local', label: 'Local', readOnly: false, ready: true, snapshot },
		{ id: 'file', label: 'file.json', readOnly: true, ready: true, snapshot: bundleSnapshot(bundle) },
	], 'local');
	assert.equal(cell(rows, 'macro:clean worktrees', 'file'), 'same');
	assert.equal(cell(rows, 'automation:nightly prune', 'file'), 'same');

	const good = JSON.parse(text);
	const refuse = (mutate: (b: Record<string, unknown>) => void, pattern: RegExp) => {
		const copy = structuredClone(good);
		mutate(copy);
		assert.throws(() => decodeBundle(JSON.stringify(copy)), (error: unknown) => error instanceof BundleError && pattern.test(error.message));
	};
	refuse((b) => { b.version = 4; }, /version 4/);
	assert.equal(good.version, 1, 'a bundle without built-in references stays version 1');
	refuse((b) => { b.format = 'x'; }, /not an Import/);
	refuse((b) => { (b.items as Record<string, unknown>[])[0].content = { ...(b.items as Record<string, Record<string, unknown>>[])[0].content, id: 'abc' }; }, /server id/);
	refuse((b) => { (b.items as Record<string, unknown>[]).push({ kind: 'bot', name: 'x', content: {} }); }, /unknown kind/);
	refuse((b) => { (b.items as unknown[]).push(structuredClone((b.items as unknown[])[0])); }, /Two items/);
	refuse((b) => { b.items = (b.items as { kind: string }[]).filter((i) => i.kind === 'automation'); }, /not in the bundle/);
	assert.throws(() => decodeBundle('{'), /not valid JSON/);
	assert.throws(() => decodeBundle(' '.repeat(4 * 1024 * 1024 + 1)), /4 MiB/);
});

for (const { scenario, title, content } of [
	{ scenario: 'escape-heavy step text', title: 'Multiline', content: 'line\n'.repeat(3000) },
	{ scenario: 'a long macro title', title: 'T'.repeat(201), content: 'go' },
]) {
	// @covers server-import-export: Bundle file import
	test(`bundle: round-trips ${scenario} (#1721)`, async () => {
		const local = fakeServer({ macros: [macro('m', title, content)] });
		const snapshot = await readColumn(local.clients);
		assert.equal(snapshot.macro.state, 'ok');
		const bundle = decodeBundle(encodeBundle(snapshot.macro.items, 'Local', new Date(0)));
		assert.equal(bundle.items.length, 1);
		assert.equal(bundle.items[0].name, title);
		assert.deepEqual(bundle.items[0].content.steps, [{ type: 'type', content }]);
	});
}

// @covers server-import-export: Bundle file import
test('bundle: checks each decoded macro string at the UTF-8 byte limit', async () => {
	const title = '🦉'.repeat(4096);
	const description = `${'界'.repeat(5461)}a`;
	const escapedText = `${'é\n'.repeat(5461)}a`;
	const definition = { ...macro('m', title, escapedText), description };
	definition.steps.push({ id: 'm-s2', type: 'key', key: 'Enter' });
	const local = fakeServer({ macros: [macro('small', 'Small'), definition] });
	const snapshot = await readColumn(local.clients);
	assert.equal(snapshot.macro.state, 'ok');
	const bundle = decodeBundle(encodeBundle(snapshot.macro.items, 'Local', new Date(0)));
	const [small, item] = bundle.items;
	const steps = [{ type: 'type', content: escapedText }, { type: 'key', key: 'Enter' }];
	assert.equal(item.name, title);
	assert.equal(item.content.description, description);
	assert.deepEqual(item.content.steps, steps);

	const refusals = [
		{ item: { ...item, name: `${title}a` }, reason: /macro title is longer than 16384 bytes/ },
		{
			item: { ...item, name: 'Boundary', content: { ...item.content, description: `${description}a` } },
			reason: /description is longer than 16384 bytes/,
		},
		{
			item: {
				...item,
				name: 'Boundary',
				content: { ...item.content, steps: [steps[0], { type: 'key', key: `${title}a` }] },
			},
			reason: /step 2 has text longer than 16384 bytes/,
		},
		{
			item: { ...item, name: 'Boundary', content: { ...item.content, category: 'C'.repeat(65) } },
			reason: /category is longer than 64/,
		},
		{
			item: { kind: 'automation', name: 'A'.repeat(201), content: {} },
			reason: /an item name is longer than 200/,
		},
	];
	for (const { item: invalid, reason } of refusals) {
		assert.throws(
			() => decodeBundle(JSON.stringify({ ...bundle, items: [small, invalid] })),
			{ name: 'BundleError', message: reason },
		);
	}
});

// @covers server-import-export: Bundle file import
test('bundle: keeps the macro step structure bounded', async () => {
	const local = fakeServer({ macros: [macro('m', '🦉'.repeat(201))] });
	const snapshot = await readColumn(local.clients);
	assert.equal(snapshot.macro.state, 'ok');
	const bundle = decodeBundle(encodeBundle(snapshot.macro.items, 'Local', new Date(0)));
	const [item] = bundle.items;

	for (const extra of [{ ['x'.repeat(18_000)]: '' }, { extra: { text: 'x'.repeat(18_000) } }]) {
		const steps = [{ type: 'type', content: 'go', ...extra }];
		const invalid = { ...item, content: { ...item.content, steps } };
		assert.throws(
			() => decodeBundle(JSON.stringify({ ...bundle, items: [invalid] })),
			{ name: 'BundleError', message: `"${'🦉'.repeat(199)}…" step 1 is over its structure size bound` },
		);
	}
});

// @covers server-import-export: Ambiguous dependencies block bundle export
test('bundle: export refuses an automation with duplicate macro names (#1543)', async (t) => {
	const local = fakeServer({
		macros: [macro('first', 'Build', 'make safe'), macro('second', 'Build', 'make other')],
		automations: [automationRunning('a1', 'first')],
	});
	const snapshot = await readColumn(local.clients);
	assert.equal(snapshot.macro.state, 'ok');
	assert.equal(snapshot.automation.state, 'ok');
	const selected = snapshot.automation.items;
	const all = [...snapshot.macro.items, ...selected];
	assert.throws(
		() => {
			const bundle = decodeBundle(encodeBundle(withDependencies(selected, all), 'Local'));
			const bundledMacro = bundle.items.find((item) => item.kind === 'macro');
			t.diagnostic(`Unexpected bundle macro steps: ${JSON.stringify(bundledMacro?.content.steps)}`);
		},
		{ name: 'BundleError', message: /Nightly prune.*[Mm]acro.*Build.*more than one/ },
	);
});

test('validatePortable bounds', () => {
	assert.throws(() => validatePortable({ kind: 'workflowTemplate', name: 'x', content: { description: '', category: '', openingPrompt: '', steps: [] } }), /1 to 50 steps/);
	assert.throws(() => validatePortable({ kind: 'settingsCategory', name: 'remote', content: { values: {} } }), /cannot be copied|not a settings category/);
	assert.throws(() => validatePortable({ kind: 'settingsCategory', name: 'theme', content: { values: { 'remoteAccess.exposeOnStartup': true } } }), /outside its category/);
	assert.throws(() => validatePortable({ kind: 'macro', name: 'x', content: { description: 'a'.repeat(20_000), category: '', fields: [], steps: [] } }), /longer than/);
});

// Issue #1068: an automation that names a system or discovered shell profile.
const automationInShell = (id: string, shellProfileId: string): Automation => ({
	id,
	name: 'Morning standup',
	enabled: true,
	trigger: { kind: 'schedule', cron: '0 9 * * 1-5' },
	action: { kind: 'runCommand', command: 'git pull', shellProfileId },
	settings: { keepTerminalAfterRun: false, recordSession: false, cooldownSeconds: 0 },
});

const customProfile = (id: string, name: string, executable: string): Profile => ({
	id,
	name,
	target: { kind: 'executable', executable },
	args: [],
	startupMode: 'default',
	environment: {},
});

// @covers server-import-export: Ambiguous dependencies block bundle export
test('bundle: a duplicate custom shell profile blocks the entire selection', async () => {
	const local = fakeServer({
		macros: [macro('independent', 'Independent')],
		profiles: [
			customProfile('profile:first', 'Fish', '/usr/bin/fish'),
			customProfile('profile:second', ' fish ', '/usr/local/bin/fish'),
		],
		automations: [automationInShell('a1', 'profile:first')],
	});
	const { macro: macros, shellProfile, automation } = await readColumn(local.clients);
	assert.equal(macros.state, 'ok');
	assert.equal(shellProfile.state, 'ok');
	assert.equal(automation.state, 'ok');
	const selected = [...macros.items, ...automation.items];

	assert.throws(() => withDependencies(selected, [...selected, ...shellProfile.items]), {
		name: 'BundleError',
		message: /Morning standup.*shell profile.*Fish.*more than one/,
	});
});

// @covers server-import-export: Ambiguous dependencies block bundle export
test('bundle: unrelated duplicates and matching names across kinds allow export', async () => {
	const local = fakeServer({
		macros: [macro('build', 'Build'), macro('test1', 'Test'), macro('test2', 'Test')],
		profiles: [customProfile('profile:build', 'Build', '/usr/bin/fish')],
		automations: [automationRunning('a1', 'build')],
	});
	const { macro: macros, shellProfile, automation } = await readColumn(local.clients);
	assert.equal(macros.state, 'ok');
	assert.equal(shellProfile.state, 'ok');
	assert.equal(automation.state, 'ok');
	const all = [...macros.items, ...shellProfile.items, ...automation.items];
	const bundle = decodeBundle(encodeBundle(withDependencies(automation.items, all), 'Local'));

	assert.deepEqual(bundle.items.map(({ kind, name }) => [kind, name]), [
		['automation', 'Nightly prune'],
		['macro', 'Build'],
	]);
});

// @covers server-import-export: Built-in shell profile references bind by name on the target
// @covers server-import-export: A bundle records the version its content needs
// @covers server-import-export: An unresolvable built-in shell profile blocks review
test('bundle: an automation in a discovered shell exports, imports and binds by name on the target (#1068)', async () => {
	const local = fakeServer({
		builtInProfiles: [{ id: 'profile:discovered:zsh', name: 'zsh', kind: 'discovered' }],
		profiles: [
			customProfile('profile:first', 'zsh', '/usr/bin/zsh'),
			customProfile('profile:second', 'Zsh', '/usr/local/bin/zsh'),
		],
		automations: [automationInShell('a1', 'profile:discovered:zsh')],
	});
	const snapshot = await readColumn(local.clients);
	assert.equal(snapshot.automation.state, 'ok');
	assert.equal(snapshot.shellProfile.state, 'ok');
	const selected = snapshot.automation.items;
	const all = [...snapshot.shellProfile.items, ...selected];
	assert.equal(selected[0].dangling, false);
	const text = encodeBundle(withDependencies(selected, all), 'Local', new Date(0));
	assert.ok(!/profile:discovered/.test(text), 'no profile ids');
	const bundle = decodeBundle(text);
	assert.equal(bundle.version, 2, 'a built-in reference makes the bundle version 2');
	assert.deepEqual(bundle.items.map((i) => i.name), ['Morning standup']);

	// The target's own discovered zsh has a different id; the copy binds to it.
	const vms = fakeServer({ builtInProfiles: [{ id: 'profile:discovered:other', name: 'zsh', kind: 'discovered' }] });
	const target = await readColumn(vms.clients);
	const cols: MatrixColumn[] = [
		{ id: 'file', label: 'file.json', readOnly: true, ready: true, snapshot: bundleSnapshot(bundle) },
		{ id: 'vms', label: 'vms', readOnly: false, ready: true, snapshot: target },
	];
	const rows = buildMatrix(cols, 'file');
	const plan = buildPlan({ sourceId: 'file', source: cols[0].snapshot!, rows, selectedKeys: new Set(['automation:morning standup']), targets: [{ id: 'vms', snapshot: target }] });
	assert.deepEqual(plan.targets[0].nodes.map((n) => [n.kind, n.status]), [['automation', 'add']]);
	const results = await applyPlan(plan, new Map(), new Map(), () => vms.clients);
	assert.deepEqual(results.map((r) => r.outcome), ['added']);
	assert.equal(vms.state.automations[0].action.shellProfileId, 'profile:discovered:other');

	// A target without that shell blocks the automation in review.
	const bare = fakeServer();
	const bareSnapshot = await readColumn(bare.clients);
	const blocked = buildPlan({ sourceId: 'file', source: cols[0].snapshot!, rows, selectedKeys: new Set(['automation:morning standup']), targets: [{ id: 'bare', snapshot: bareSnapshot }] });
	assert.equal(blocked.targets[0].nodes[0].status, 'blocked');
	assert.match(blocked.targets[0].nodes[0].blockedReason ?? '', /zsh/);
});

// @covers server-import-export: Forbidden fields are structural
test('bundle: user-keyed maps may hold keys named id, revision or cursor (#1068)', async () => {
	const local = fakeServer({
		macros: [{ ...macro('m', 'Deploy'), fields: [{ id: 'f1', name: 'id', label: 'Id', default: '' }] }],
		profiles: [{ id: 'profile:1', name: 'Fish', target: { kind: 'executable', executable: '/usr/bin/fish' }, args: [], startupMode: 'default', environment: { id: '1', revision: '2', cursor: 'block' } }],
		automations: [{ ...automationRunning('a1', 'm'), action: { kind: 'runMacro', macroId: 'm', fieldValues: { id: 'prod', revision: 'v2' } } }],
	});
	const snapshot = await readColumn(local.clients);
	const all = (['macro', 'shellProfile', 'automation'] as const).flatMap((kind) => {
		const data = snapshot[kind];
		return data.state === 'ok' ? data.items : [];
	});
	const bundle = decodeBundle(encodeBundle(all, 'Local', new Date(0)));
	assert.deepEqual(bundle.items.map((i) => i.name).sort(), ['Deploy', 'Fish', 'Nightly prune']);
	// A structural id is still refused.
	assert.throws(() => validatePortable({ kind: 'macro', name: 'x', content: { description: '', category: '', fields: [{ id: 'f', name: 'a' }], steps: [] } }), /server id/);
	assert.throws(() => validatePortable({ kind: 'automation', name: 'x', content: { enabled: false, trigger: { kind: 'manual' }, action: { kind: 'runCommand', command: '', shellProfileId: 'p' }, settings: {} } }), /server id/);
	assert.throws(() => validatePortable({ kind: 'automation', name: 'x', content: { enabled: false, trigger: { kind: 'manual' }, action: { kind: 'runCommand', command: '', shellProfile: 'Fish', builtInShellProfile: 'zsh' }, settings: {} } }), /two shell profiles/);
});

// @covers server-import-export: An unresolvable built-in shell profile blocks review
// @covers server-import-export: Review warns about an unavailable built-in shell
// @covers server-import-export: Built-in shell profile references bind by name on the target
test('built-in shell profiles: System default, case folding, duplicates, custom isolation, unreadable (#1068)', async () => {
	const builtInOn = (id: string, name: string, kind: 'system' | 'discovered' = 'discovered') => ({ id, name, kind });
	const local = fakeServer({
		builtInProfiles: [builtInOn('profile:system', 'System default', 'system')],
		automations: [automationInShell('a1', 'profile:system')],
	});
	const plan = async (target: ReturnType<typeof fakeServer>, clients = target.clients) => {
		const cols = await columns({ local });
		const snapshot = await readColumn(clients);
		const rows = buildMatrix([...cols, { id: 't', label: 't', readOnly: false, ready: true, snapshot }], 'local');
		return buildPlan({ sourceId: 'local', source: cols[0].snapshot!, rows, selectedKeys: new Set(['automation:morning standup']), targets: [{ id: 't', snapshot }] });
	};

	// System default binds to the target's own, server to server.
	const other = fakeServer({ builtInProfiles: [builtInOn('profile:system-2', 'system DEFAULT', 'system')] });
	let built = await plan(other);
	assert.equal(built.targets[0].nodes[0].status, 'add');
	await applyPlan(built, new Map(), new Map(), () => other.clients);
	assert.equal(other.state.automations[0].action.shellProfileId, 'profile:system-2');
	assert.equal(other.state.profiles.length, 0, 'no profile is written');

	// Two built-ins with the name block.
	built = await plan(fakeServer({ builtInProfiles: [builtInOn('x1', 'System default', 'system'), builtInOn('x2', 'System default')] }));
	assert.match(built.targets[0].nodes[0].blockedReason ?? '', /More than one shell profile is named "System default"/);

	// A custom profile of the same name never satisfies a built-in reference.
	built = await plan(fakeServer({ profiles: [{ id: 'profile:c', name: 'System default', target: { kind: 'system' }, args: [], startupMode: 'default', environment: {} }] }));
	assert.equal(built.targets[0].nodes[0].status, 'blocked');
	assert.match(built.targets[0].nodes[0].blockedReason ?? '', /"System default" is not on this server/);

	// An unreadable shell-profile column says so.
	const denied = fakeServer();
	built = await plan(denied, {
		...denied.clients,
		shellProfiles: { ...denied.clients.shellProfiles!, catalogue: async () => { throw Object.assign(new Error('no'), { code: 'forbidden' }); } },
	});
	assert.match(built.targets[0].nodes[0].blockedReason ?? '', /cannot be read/);

	// A failed custom detail read leaves built-in profiles bindable.
	const flaky = fakeServer({
		builtInProfiles: [builtInOn('profile:system-3', 'System default', 'system')],
		profiles: [{ id: 'profile:broken', name: 'Broken', target: { kind: 'system' }, args: [], startupMode: 'default', environment: {} }],
	});
	built = await plan(flaky, { ...flaky.clients, shellProfiles: { ...flaky.clients.shellProfiles!, detail: async () => { throw new Error('corrupt'); } } });
	assert.equal(built.targets[0].nodes[0].status, 'add');

	// An unavailable built-in shell binds, and review warns.
	const unavailable = fakeServer({ builtInProfiles: [{ ...builtInOn('profile:system-4', 'System default', 'system'), availability: { available: false, reason: 'No usable system shell was found.' } }] });
	const automation = (await readColumn(local.clients)).automation;
	const warnings = await reviewWarnings(unavailable.clients, automation.state === 'ok' ? automation.items[0].portable : assert.fail('no automation'));
	assert.match(warnings.join(' '), /"System default" is unavailable on this server: No usable system shell was found\.$/);

	// Names fold surrounding space too, and a blocked automation writes nothing.
	const spaced = fakeServer({ builtInProfiles: [builtInOn('profile:system-5', '  System default ', 'system')] });
	assert.equal((await plan(spaced)).targets[0].nodes[0].status, 'add');
	const lacking = fakeServer();
	built = await plan(lacking);
	const outcomes = await applyPlan(built, new Map(), new Map(), () => lacking.clients);
	assert.deepEqual(outcomes.map((r) => r.outcome), ['blockedByDependency']);
	assert.equal(lacking.state.writes, 0);

	// When a custom profile cannot be read, an automation in a custom profile is
	// dangling (never exported without its profile), while one in a built-in is not.
	const source = fakeServer({
		builtInProfiles: [builtInOn('profile:system-6', 'System default', 'system')],
		profiles: [{ id: 'profile:fish', name: 'Fish', target: { kind: 'system' }, args: [], startupMode: 'default', environment: {} }],
		automations: [automationInShell('a3', 'profile:fish'), { ...automationInShell('a4', 'profile:system-6'), name: 'In system' }],
	});
	const broken = await readColumn({ ...source.clients, shellProfiles: { ...source.clients.shellProfiles!, detail: async () => { throw new Error('corrupt'); } } });
	const byName = new Map((broken.automation.state === 'ok' ? broken.automation.items : []).map((item) => [item.portable.name, item]));
	assert.equal(byName.get('Morning standup')?.dangling, true);
	assert.equal(byName.get('In system')?.dangling, false);

	// A custom profile reference still has to travel in the bundle.
	const custom = fakeServer({
		profiles: [{ id: 'profile:fish', name: 'Fish', target: { kind: 'executable', executable: '/usr/bin/fish' }, args: [], startupMode: 'default', environment: {} }],
		automations: [automationInShell('a2', 'profile:fish')],
	});
	const customSnapshot = await readColumn(custom.clients);
	const automations = customSnapshot.automation.state === 'ok' ? customSnapshot.automation.items : [];
	const text = encodeBundle(automations, 'Local', new Date(0));
	assert.equal(JSON.parse(text).version, 1);
	assert.throws(() => decodeBundle(text), /names "Fish", which is not in the bundle/);
});

/** Settings holding a value for every field of the named categories. */
function settingsFor(categories: readonly string[], value: string) {
	const settings: Record<string, unknown> = {};
	for (const key of categories.flatMap((category) => settingsCategoryKeys(category))) {
		const parts = key.split('.');
		let node = settings;
		for (const part of parts.slice(0, -1)) {
			node[part] ??= {};
			node = node[part] as Record<string, unknown>;
		}
		node[parts[parts.length - 1]] = `${value}:${key}`;
	}
	return settings;
}

// @covers server-import-export: Settings categories are shown by their sidebar names
// @covers server-import-export: Filtering the matrix
test('settings categories show the sidebar names, order and filter by them, and keep their ids (#1333)', async () => {
	for (const id of PORTABLE_SETTINGS_CATEGORIES) {
		const sidebar = terminalSettingsCategories.find((category) => category.id === id);
		assert.ok(sidebar, `${id} is a sidebar category`);
		assert.equal(itemDisplayName('settingsCategory', id), sidebar.label);
	}
	assert.equal(itemDisplayName('settingsCategory', 'unheard-of'), 'unheard-of');
	assert.equal(itemDisplayName('macro', 'ai'), 'ai', 'only settings are renamed');

	const categories = ['keyboard', 'scrolling', 'ai'];
	const local = fakeServer({ macros: [macro('m1', 'ai')], settings: settingsFor(categories, 'L') });
	const vms = fakeServer({ settings: settingsFor(categories, 'V') });
	const cols = await columns({ local, vms });
	const rows = buildMatrix(cols, 'local');
	const settingsRows = rows.filter((row) => row.kind === 'settingsCategory');
	assert.deepEqual(settingsRows.map((row) => row.label), ['AI', 'Scrolling', 'Shortcuts']);
	assert.deepEqual(settingsRows.map((row) => row.key), ['settingsCategory:ai', 'settingsCategory:scrolling', 'settingsCategory:keyboard']);

	const filtered = (text: string) =>
		filterRows(rows, { kinds: new Set(), text, onlyDifferences: false }, 'local').map((row) => row.key);
	assert.deepEqual(filtered('shortcuts'), ['settingsCategory:keyboard']);
	assert.deepEqual(filtered('keyboard'), []);

	const plan = buildPlan({
		sourceId: 'local',
		source: cols[0].snapshot!,
		rows,
		selectedKeys: new Set(settingsRows.map((row) => row.key)),
		targets: [{ id: 'vms', snapshot: cols[1].snapshot! }],
	});
	const nodes = plan.targets[0].nodes;
	assert.deepEqual(nodes.map((node) => node.label), ['AI', 'Scrolling', 'Shortcuts']);
	const results = await applyPlan(plan, new Map(nodes.map((node) => [node.id, 'replace'])), new Map(), () => vms.clients);
	assert.deepEqual(results.map((result) => [result.label, result.outcome]), [['AI', 'replaced'], ['Scrolling', 'replaced'], ['Shortcuts', 'replaced']]);

	// A bundle names the category by its id and joins the same row.
	const shortcuts = settingsRows.find((row) => row.label === 'Shortcuts')!;
	const bundle = decodeBundle(encodeBundle([shortcuts.sourceItem!], 'Local', new Date(0)));
	assert.deepEqual(bundle.items.map((item) => item.name), ['keyboard']);
	const withFile = buildMatrix(
		[cols[0], { id: 'file', label: 'setup.json', readOnly: true, ready: true, snapshot: bundleSnapshot(bundle) }],
		'local',
	);
	assert.equal(cell(withFile, 'settingsCategory:keyboard', 'file'), 'same');
});

// @covers server-import-export: A cell with no copy to compare names where the item is
// @covers server-import-export: Sync matrix of items across attached servers
test('a cell with nothing to compare names its server or file (#1333)', async () => {
	const local = fakeServer({ macros: [macro('m1', 'Both'), macro('b1', 'Build'), macro('b2', 'build')] });
	const vms = fakeServer({ macros: [macro('x1', 'Both'), macro('x2', 'Build'), macro('x3', 'Only vms')] });
	const snapshots = await columns({ local, vms });
	const cols: MatrixColumn[] = [
		{ ...snapshots[0], label: 'Local' },
		snapshots[1],
		{ id: 'file', label: 'setup.json', readOnly: true, ready: true, snapshot: snapshots[1].snapshot! },
	];
	const words = (sourceId: string, key: string) => {
		const row = buildMatrix(cols, sourceId).find((candidate) => candidate.key === key)!;
		return cols.map((column) => cellText(row.cells[column.id].state, column).words);
	};
	assert.deepEqual(words('local', 'macro:both'), ['On Local', 'same', 'same']);
	assert.deepEqual(words('local', 'macro:only vms'), ['missing', 'On vms', 'In setup.json']);
	assert.deepEqual(words('local', 'macro:build'), ['duplicate name', 'On vms', 'In setup.json']);
	assert.deepEqual(words('file', 'macro:both'), ['same', 'same', 'In setup.json']);

	for (const column of cols)
		assert.equal(cellText('present', column).glyph, cellText('same', column).glyph);

	const compared: [CellState, string][] = [
		['same', 'same'],
		['differs', 'differs'],
		['missing', 'missing'],
		['duplicate', 'duplicate name'],
		['unsupported', 'not supported'],
		['denied', 'not permitted'],
		['notReady', 'not ready'],
	];
	for (const [state, expected] of compared) {
		const text = cellText(state, cols[0]);
		assert.equal(text.words, expected);
		assert.ok(text.glyph, `${state} has a glyph`);
	}
});

// A three-step template; `after` names step ids, as a server reports it.
function graphTemplate(id: string, name: string, after: string[][]): Template {
	return {
		id,
		name,
		description: '',
		category: '',
		openingPrompt: '',
		steps: after.map((waits, i) => ({ id: 'abc'[i], title: 'abc'[i], prompt: '', icon: '', after: waits })),
	};
}
const forked = graphTemplate('t1', 'Fork', [[], [], ['a', 'b']]);
const linear = graphTemplate('t1', 'Fork', [[], ['a'], ['b']]);
const afters = (template: Template) => template.steps.map((step) => step.after);

async function write(target: ReturnType<typeof fakeServer>, item: PortableItem, mode: 'add' | 'replace' = 'add') {
	const { revision } = await target.clients.workflows!.templates();
	await writeItem(target.clients, {
		item,
		mode,
		name: item.name,
		...(mode === 'replace' ? { targetId: target.state.templates[0].id } : {}),
		references: new Map(),
		expectedRevision: revision,
	});
}

// @covers server-import-export: Workflow templates keep their step dependencies
test('a template whose third step waits on the first two keeps that graph (#1451)', async () => {
	const target = fakeServer();
	await write(target, templateToPortable(forked));
	assert.deepEqual(
		{
			written: afters(target.state.templates[0]),
			sameAsLinear: fingerprint(templateToPortable(forked)) === fingerprint(templateToPortable(linear)),
		},
		{ written: [[], [], ['s0', 's1']], sameAsLinear: false },
	);
});

// @covers server-import-export: Workflow templates keep their step dependencies
test('templates: only non-default dependencies travel; Replace restores a flattened copy (#1451)', async () => {
	const carried = (template: Template) =>
		(templateToPortable(template).content.steps as { after?: number[] }[]).map((step) => step.after);
	assert.deepEqual(carried(linear), [undefined, undefined, undefined]);
	assert.deepEqual(carried(forked), [undefined, [], [0, 1]]);
	// A default step between others, and a step that skips the one above.
	assert.deepEqual(carried(graphTemplate('t', 'x', [[], ['a'], ['a']])), [undefined, undefined, [0]]);

	const target = fakeServer({ templates: [structuredClone(linear)] });
	const [column] = await columns({ target });
	const source = fakeServer({ templates: [forked] });
	const [sourceColumn] = await columns({ source });
	const rows = buildMatrix([sourceColumn, column], 'source');
	assert.equal(cell(rows, 'workflowTemplate:fork', 'target'), 'differs');
	await write(target, templateToPortable(forked), 'replace');
	assert.deepEqual(afters(target.state.templates[0]), [[], [], ['s0', 's1']]);

	// Only a step something waits on is named; the rest send no id.
	const sent: { id?: string; after?: string[] }[][] = [];
	const workflows = target.clients.workflows!;
	const spy: ImportExportClients = {
		workflows: {
			...workflows,
			upsertTemplate: async (template, options) => {
				sent.push((template as unknown as { steps: { id?: string; after?: string[] }[] }).steps);
				return workflows.upsertTemplate(template, options);
			},
		},
	};
	for (const source of [linear, graphTemplate('t', 'x', [[], ['a'], ['a']])]) {
		const { revision } = await workflows.templates();
		await writeItem(spy, { item: templateToPortable(source), mode: 'add', name: 'x', references: new Map(), expectedRevision: revision });
	}
	assert.deepEqual(
		sent.map((steps) => steps.map((step) => [step.id, step.after])),
		[
			[[undefined, undefined], [undefined, undefined], [undefined, undefined]],
			[['p0', undefined], [undefined, undefined], [undefined, ['p0']]],
		],
	);
});

// @covers server-import-export: A bundle records the version its content needs
// @covers server-import-export: Workflow templates keep their step dependencies
test('bundle: a template graph is version 3 and survives the round trip; linear stays 1 (#1451)', async () => {
	const builtInProfiles = [{ id: 'profile:zsh', name: 'Zsh', kind: 'discovered' as const }];
	const automation: Automation = {
		id: 'a1',
		name: 'Shell',
		enabled: false,
		trigger: { kind: 'manual' },
		action: { kind: 'runCommand', command: 'ls', shellProfileId: 'profile:zsh' },
		settings: {},
	};
	const version = async (template: Template, automations: Automation[] = []) => {
		const [column] = await columns({ local: fakeServer({ templates: [template], automations, builtInProfiles }) });
		const items = ['workflowTemplate', 'automation'].flatMap((kind) => {
			const snapshot = column.snapshot![kind as 'automation'];
			return snapshot.state === 'ok' ? [...snapshot.items] : [];
		});
		return encodeBundle(items, 'Local');
	};
	assert.equal(JSON.parse(await version(linear)).version, 1);
	assert.equal(JSON.parse(await version(forked, [automation])).version, 3);
	const bundle = decodeBundle(await version(forked));
	assert.equal(bundle.version, 3);
	const target = fakeServer();
	await write(target, bundle.items[0]);
	assert.deepEqual(afters(target.state.templates[0]), [[], [], ['s0', 's1']]);
});

// @covers server-import-export: Imported step dependencies are checked
test('validatePortable checks step dependencies and reads them one way (#1451)', () => {
	const item = (after: unknown[]) => ({
		kind: 'workflowTemplate',
		name: 'x',
		content: {
			description: '',
			category: '',
			openingPrompt: '',
			steps: after.map((waits) => ({ title: 's', prompt: '', icon: '', ...(waits === undefined ? {} : { after: waits }) })),
		},
	});
	for (const bad of [[1], [2], [-1], [0.5], ['0'], [0, 0], null, 0])
		assert.throws(() => validatePortable(item([undefined, bad])), /must list different steps above it/);
	assert.equal(
		fingerprint(validatePortable(item([[], [0], [1, 0]]))),
		fingerprint(validatePortable(item([undefined, undefined, [0, 1]]))),
	);
	// 49 default dependencies count: 19 steps waiting on 9 each makes 201.
	const many = (extra: number) =>
		Array.from({ length: 50 }, (_, i) =>
			i >= 10 && i < 10 + extra ? [0, 1, 2, 3, 4, 5, 6, 7, 8] : undefined,
		);
	const atBound = many(18);
	atBound[49] = [0, 1, 2, 3, 4, 5, 6, 7];
	assert.doesNotThrow(() => validatePortable(item(atBound)));
	atBound[49] = [0, 1, 2, 3, 4, 5, 6, 7, 8];
	assert.throws(() => validatePortable(item(atBound)), /more than 200 step dependencies/);
	assert.throws(() => validatePortable(item(many(19))), /more than 200 step dependencies/);
});
