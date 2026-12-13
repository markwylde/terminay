import assert from 'node:assert/strict';
import {
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BotStore } from '../dist/botService/index.js';

// @covers terminay-bots: Bots are server-owned and workspace-wide
test('5.1 profiles survive restart, names are unique and revisions conflict without touching an engine', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-store-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const path = join(root, 'bots.json');
	const store = new BotStore(path);
	const bot = store.save({
		name: 'Bird',
		agentId: 'fake.agent',
		signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
	});
	assert.equal(bot.modelId, null);
	assert.equal(bot.approvalMode, 'autonomous');
	assert.deepEqual(new BotStore(path).list(), [bot]);
	assert.throws(
		() => store.save({ name: 'Bird', agentId: 'fake.agent' }),
		/already exists/,
	);
	assert.throws(
		() => store.save({ ...bot, name: 'Other' }, 0),
		/revision changed/,
	);
	for (const draft of [
		{ name: 'x'.repeat(41) },
		{ description: 'x'.repeat(201) },
		{ instructions: '🦜'.repeat(8193) },
		{ avatar: 'two' },
		{ signIn: { kind: 'token', environmentVariable: 'bad-name' } },
	])
		assert.throws(() => store.save({ ...bot, ...draft }));
	store.save({ ...bot, modelId: 'selected' });
	assert.equal(
		store.save({ ...bot, agentId: 'other.agent', modelId: 'selected' }).modelId,
		null,
	);
	assert.equal(JSON.parse(readFileSync(path, 'utf8')).revision, 3);
});
test('a stored turn limit is ignored on load and dropped on save', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-turn-limit-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const path = join(root, 'bots.json');
	const store = new BotStore(path);
	const bot = store.save({ name: 'Bird', agentId: 'fake.agent' });
	const stored = JSON.parse(readFileSync(path, 'utf8'));
	stored.bots[0].maxTurnMs = 1_800_000;
	writeFileSync(path, JSON.stringify(stored));
	const loaded = new BotStore(path);
	assert.equal('maxTurnMs' in loaded.get(bot.id), false);
	const saved = loaded.save({ ...loaded.get(bot.id), maxTurnMs: 5 });
	assert.equal('maxTurnMs' in saved, false);
	assert.equal(
		'maxTurnMs' in JSON.parse(readFileSync(path, 'utf8')).bots[0],
		false,
	);
});
test('5.1 corrupt canonical file is preserved and a previous committed copy restored', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-corrupt-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const path = join(root, 'bots.json');
	const store = new BotStore(path);
	const bot = store.save({ name: 'Bird', agentId: 'fake.agent' });
	store.save({ ...bot, name: 'Sway' });
	writeFileSync(path, '\0'.repeat(100));
	assert.equal(new BotStore(path).get(bot.id).name, 'Bird');
	assert.equal(
		readdirSync(root).filter((n) => n.includes('.corrupt-')).length,
		1,
	);
	const broken = join(root, 'unrecoverable.json');
	writeFileSync(broken, 'broken');
	assert.throws(
		() => new BotStore(broken),
		(e) => e.code === 'state_unreadable',
	);
	assert.equal(readFileSync(broken, 'utf8'), 'broken');
});

test('source upgrade preserves profiles and schedules and refuses future canonical versions', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-upgrade-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const path = join(root, 'bots.json');
	const first = new BotStore(path);
	const bot = first.save({ name: 'Upgrade', agentId: 'fake.agent' });
	const legacy = JSON.parse(readFileSync(path, 'utf8'));
	legacy.version = 1;
	delete legacy.bots[0].enabled;
	writeFileSync(path, JSON.stringify(legacy));
	const upgraded = new BotStore(path);
	assert.equal(upgraded.get(bot.id).enabled, true);
	assert.equal(JSON.parse(readFileSync(path, 'utf8')).version, 2);
	assert.equal(
		JSON.parse(readFileSync(path + '.before-sources-v1', 'utf8')).version,
		1,
	);
	assert.deepEqual(new BotStore(path).list(), upgraded.list());
	const future = { ...JSON.parse(readFileSync(path, 'utf8')), version: 999 };
	const raw = JSON.stringify(future);
	writeFileSync(path, raw);
	assert.throws(() => new BotStore(path), /version/);
	assert.equal(readFileSync(path, 'utf8'), raw);
});

test('Investigate failures defaults on, round-trips an explicit value and rejects a non-boolean', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-store-investigate-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const path = join(root, 'bots.json');
	const store = new BotStore(path);
	const bot = store.save({ name: 'Bird', agentId: 'fake.agent' });
	assert.equal(bot.investigateFailures, true);
	store.save({ ...store.get(bot.id), investigateFailures: false });
	assert.equal(new BotStore(path).get(bot.id).investigateFailures, false);
	// A profile written before the setting existed reads as on.
	const raw = JSON.parse(readFileSync(path, 'utf8'));
	for (const b of raw.bots) delete b.investigateFailures;
	writeFileSync(path, JSON.stringify(raw));
	assert.equal(new BotStore(path).get(bot.id).investigateFailures, true);
	assert.throws(() =>
		store.save({ ...store.get(bot.id), investigateFailures: 'yes' }),
	);
});

// @covers terminay-bots: Bot profile
test("Other bots defaults to Can't see them, round-trips each level and rejects anything else", (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-store-inspect-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const path = join(root, 'bots.json');
	const store = new BotStore(path);
	const bot = store.save({ name: 'Bird', agentId: 'fake.agent' });
	assert.equal(bot.otherBots, 'none');
	for (const level of ['read', 'post', 'none']) {
		store.save({ ...store.get(bot.id), otherBots: level });
		assert.equal(new BotStore(path).get(bot.id).otherBots, level);
	}
	const raw = JSON.parse(readFileSync(path, 'utf8'));
	for (const b of raw.bots) delete b.otherBots;
	writeFileSync(path, JSON.stringify(raw));
	assert.equal(new BotStore(path).get(bot.id).otherBots, 'none');
	for (const level of ['yes', true, 1])
		assert.throws(() => store.save({ ...store.get(bot.id), otherBots: level }));
});

test('a profile saved with Inspect other bots on loads as Can read them and saves only the level', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-store-legacy-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const path = join(root, 'bots.json');
	const store = new BotStore(path);
	const on = store.save({ name: 'On', agentId: 'fake.agent' });
	const off = store.save({ name: 'Off', agentId: 'fake.agent' });
	const raw = JSON.parse(readFileSync(path, 'utf8'));
	for (const b of raw.bots) {
		delete b.otherBots;
		b.inspectOtherBots = b.id === on.id;
	}
	writeFileSync(path, JSON.stringify(raw));
	const loaded = new BotStore(path);
	assert.equal(loaded.get(on.id).otherBots, 'read');
	assert.equal(loaded.get(off.id).otherBots, 'none');
	loaded.save({ ...loaded.get(on.id), name: 'On again' });
	const written = JSON.parse(readFileSync(path, 'utf8')).bots.find(
		(b) => b.id === on.id,
	);
	assert.equal(written.otherBots, 'read');
	assert.equal('inspectOtherBots' in written, false);
});

test('Terminay MCP access defaults off, round-trips an explicit value and rejects a non-boolean', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-store-mcp-access-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const path = join(root, 'bots.json');
	const store = new BotStore(path);
	const bot = store.save({ name: 'Bird', agentId: 'fake.agent' });
	assert.equal(bot.terminayMcpAccess, false);
	store.save({ ...store.get(bot.id), terminayMcpAccess: true });
	assert.equal(new BotStore(path).get(bot.id).terminayMcpAccess, true);
	// A profile written before the setting existed reads as off.
	const raw = JSON.parse(readFileSync(path, 'utf8'));
	for (const b of raw.bots) delete b.terminayMcpAccess;
	writeFileSync(path, JSON.stringify(raw));
	assert.equal(new BotStore(path).get(bot.id).terminayMcpAccess, false);
	assert.throws(() =>
		store.save({ ...store.get(bot.id), terminayMcpAccess: 'yes' }),
	);
});

// @covers terminay-bots: Bot profile
test('Avatar style defaults to critter for new and existing bots, round-trips character and rejects unknown styles', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-store-avatar-style-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const path = join(root, 'bots.json');
	const store = new BotStore(path);
	const bot = store.save({ name: 'Bird', agentId: 'fake.agent' });
	assert.equal(bot.avatarStyle, 'critter');
	store.save({
		...store.get(bot.id),
		avatarStyle: 'character',
		avatar: '🦜',
		colour: '#f5a97c',
	});
	const savedChar = new BotStore(path).get(bot.id);
	assert.equal(savedChar.avatarStyle, 'character');
	assert.equal(savedChar.avatar, '🦜');
	assert.equal(savedChar.colour, '#f5a97c');
	// Switching back to critter tolerates an empty avatar string.
	const backToCritter = store.save({
		...store.get(bot.id),
		avatarStyle: 'critter',
		avatar: '',
	});
	assert.equal(backToCritter.avatarStyle, 'critter');
	assert.equal(backToCritter.avatar, 'B');
	// A profile saved before avatarStyle existed reads as critter.
	const raw = JSON.parse(readFileSync(path, 'utf8'));
	for (const b of raw.bots) {
		delete b.avatarStyle;
		b.avatar = 'C';
	}
	writeFileSync(path, JSON.stringify(raw));
	assert.equal(new BotStore(path).get(bot.id).avatarStyle, 'critter');
	assert.throws(() =>
		store.save({ ...store.get(bot.id), avatarStyle: 'mecha' }),
	);
});

// @covers terminay-bots: Bot profile
test('Remember rules defaults on, round-trips an explicit value and rejects a non-boolean', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-store-remember-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const path = join(root, 'bots.json');
	const store = new BotStore(path);
	const bot = store.save({ name: 'Bird', agentId: 'fake.agent' });
	assert.equal(bot.rememberRules, true);
	store.save({ ...store.get(bot.id), rememberRules: false });
	assert.equal(new BotStore(path).get(bot.id).rememberRules, false);
	// A profile written before the setting existed reads as on.
	const raw = JSON.parse(readFileSync(path, 'utf8'));
	for (const b of raw.bots) delete b.rememberRules;
	writeFileSync(path, JSON.stringify(raw));
	assert.equal(new BotStore(path).get(bot.id).rememberRules, true);
	assert.throws(
		() => store.save({ ...store.get(bot.id), rememberRules: 'yes' }),
		/Remember rules/,
	);
});

const names = (store) => store.list().map((bot) => bot.name);

// @covers terminay-bots: Bot order
test('bot order: new bots go last and edits, enabling and deleting keep places', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-order-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const path = join(root, 'bots.json');
	const store = new BotStore(path);
	const ada = store.save({ name: 'Ada', agentId: 'fake.agent' });
	store.save({ name: 'Bea', agentId: 'fake.agent' });
	const cal = store.save({ name: 'Cal', agentId: 'fake.agent' });
	store.save({ ...ada, name: 'Zed' });
	assert.deepEqual(names(store), ['Zed', 'Bea', 'Cal']);
	store.save({ ...store.get(ada.id), enabled: false });
	assert.deepEqual(names(store), ['Zed', 'Bea', 'Cal']);
	store.setEnvironmentSettings({ botId: ada.id, idleStopMs: null });
	assert.deepEqual(names(store), ['Zed', 'Bea', 'Cal']);
	store.save({ name: 'Dot', agentId: 'fake.agent' });
	assert.deepEqual(names(store), ['Zed', 'Bea', 'Cal', 'Dot']);
	store.remove(store.list()[1].id);
	assert.deepEqual(names(store), ['Zed', 'Cal', 'Dot']);
	assert.deepEqual(names(new BotStore(path)), ['Zed', 'Cal', 'Dot']);
	assert.equal(cal.name, 'Cal');
});

// @covers terminay-bots: Reordering bots
test('bot order: a reorder is stored, announced and survives a restart', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-reorder-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const path = join(root, 'bots.json');
	const store = new BotStore(path);
	const [ada, bea, cal] = ['Ada', 'Bea', 'Cal'].map((name) =>
		store.save({ name, agentId: 'fake.agent' }),
	);
	const events = [];
	store.on('reordered', (event) => events.push(event));
	const before = store.revision;
	store.reorder([cal.id, ada.id, bea.id]);
	assert.deepEqual(names(store), ['Cal', 'Ada', 'Bea']);
	assert.deepEqual(events, [{ revision: before + 1 }]);
	assert.deepEqual(names(new BotStore(path)), ['Cal', 'Ada', 'Bea']);
	// Editing after a reorder keeps the new place.
	store.save({ ...store.get(ada.id), description: 'first mate' });
	assert.deepEqual(names(store), ['Cal', 'Ada', 'Bea']);
});

test('bot order: an unchanged order writes nothing and announces nothing', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-reorder-noop-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const path = join(root, 'bots.json');
	const store = new BotStore(path);
	const ids = ['Ada', 'Bea'].map(
		(name) => store.save({ name, agentId: 'fake.agent' }).id,
	);
	const raw = readFileSync(path, 'utf8');
	const events = [];
	store.on('reordered', (event) => events.push(event));
	store.reorder(ids);
	assert.equal(readFileSync(path, 'utf8'), raw);
	assert.deepEqual(events, []);
});

// @covers terminay-bots: Refused reorders
test('bot order: a reorder that is not exactly the current bots is refused', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-reorder-refused-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const store = new BotStore(join(root, 'bots.json'));
	const [ada, bea, cal] = ['Ada', 'Bea', 'Cal'].map((name) =>
		store.save({ name, agentId: 'fake.agent' }),
	);
	for (const ids of [
		[cal.id, ada.id],
		[cal.id, ada.id, ada.id],
		[cal.id, ada.id, bea.id, 'aaaaaaaaaaaa'],
		[cal.id, ada.id, 'aaaaaaaaaaaa'],
	])
		assert.throws(
			() => store.reorder(ids),
			(error) => error.code === 'conflict',
		);
	assert.deepEqual(names(store), ['Ada', 'Bea', 'Cal']);
});

test('bot order: a file without the order marker is shown by name once', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-order-upgrade-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const path = join(root, 'bots.json');
	const store = new BotStore(path);
	for (const name of ['bea', 'Cal', 'Ada'])
		store.save({ name, agentId: 'fake.agent' });
	for (const version of [2, 1]) {
		const stored = JSON.parse(readFileSync(path, 'utf8'));
		delete stored.ordered;
		stored.version = version;
		stored.bots = [stored.bots[1], stored.bots[2], stored.bots[0]];
		writeFileSync(path, JSON.stringify(stored));
		const upgraded = new BotStore(path);
		assert.deepEqual(names(upgraded), ['Ada', 'bea', 'Cal']);
		const [ada, bea, cal] = upgraded.list();
		upgraded.reorder([cal.id, ada.id, bea.id]);
		assert.equal(JSON.parse(readFileSync(path, 'utf8')).ordered, true);
		assert.deepEqual(names(new BotStore(path)), ['Cal', 'Ada', 'bea']);
	}
});
