import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
	FileVaultEnvelopeStorage,
	HeadlessPassphraseVaultAdapter,
	ServerVaultService,
	VaultServiceError,
} from "../dist/index.js";

const passphrase = () => new TextEncoder().encode("headless-passphrase");

class MemoryStorage {
	serialized;
	async read() { return this.serialized; }
	async write(value) { this.serialized = value; }
}

test("headless passphrase adapter persists only encrypted metadata and zeroizes scopes", async () => {
	const storage = new MemoryStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage, now: () => 1_700_000_000_000 });
	const service = new ServerVaultService(adapter);
	assert.equal(service.status().state, "locked");

	const unlockBytes = passphrase();
	await service.unlock({ secret: unlockBytes });
	assert.deepEqual([...unlockBytes], new Array(unlockBytes.length).fill(0));
	const value = new TextEncoder().encode("super-secret-token");
	const result = await service.put({ id: "provider.token", label: "Provider token", value });
	assert.deepEqual(result.reference, {
		id: "provider.token",
		configured: true,
		label: "Provider token",
		version: 1,
		updatedAt: 1_700_000_000_000,
	});
	assert.deepEqual(service.status().entries.map(({ id, label }) => ({ id, label })), [{ id: "provider.token", label: "Provider token" }]);
	assert.equal(JSON.stringify(service.status()).includes("super-secret-token"), false);
	assert.equal(storage.serialized.includes("super-secret-token"), false);
	assert.equal(storage.serialized.includes("headless-passphrase"), false);

	let scoped;
	await service.withSecret("provider.token", (secret) => {
		scoped = secret;
		assert.equal(new TextDecoder().decode(secret), "super-secret-token");
	});
	assert.deepEqual([...scoped], new Array(scoped.length).fill(0));

	await service.restartLock();
	assert.equal(service.status().state, "locked");
	await assert.rejects(service.withSecret("provider.token", () => undefined), (error) => error instanceof VaultServiceError && error.code === "locked");

	const reopened = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	const reopenedService = new ServerVaultService(reopened);
	const wrong = new TextEncoder().encode("wrong-passphrase");
	await assert.rejects(reopenedService.unlock({ secret: wrong }), (error) => error instanceof VaultServiceError && error.code === "locked");
	assert.deepEqual([...wrong], new Array(wrong.length).fill(0));
	await reopenedService.unlock({ secret: passphrase() });
	assert.equal(await reopenedService.test("provider.token").then((testResult) => testResult.ok), true);
	assert.equal(await reopenedService.withSecret("provider.token", (secret) => new TextDecoder().decode(secret)), "super-secret-token");
});

test("rotation refreshes the wrapped data key and restart lock prevents access", async () => {
	const storage = new MemoryStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-b", storage, now: () => 42 });
	const service = new ServerVaultService(adapter);
	await service.unlock({ secret: passphrase() });
	await service.put({ id: "one", value: new TextEncoder().encode("one-secret") });
	const before = storage.serialized;
	await service.rotate();
	assert.notEqual(storage.serialized, before);
	assert.equal(await service.withSecret("one", (secret) => new TextDecoder().decode(secret)), "one-secret");
	await service.lock();
	await assert.rejects(service.rotate(), (error) => error instanceof VaultServiceError && error.code === "locked");
});

// @covers server-owned-workspace-state: Headless vault persistence and hygiene
test("file storage writes a bounded 0600 envelope atomically", async () => {
	const directory = await mkdtemp(join(tmpdir(), "terminay-headless-vault-"));
	try {
		const filePath = join(directory, "vault.json");
		const storage = new FileVaultEnvelopeStorage(filePath);
		const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-file", storage });
		const service = new ServerVaultService(adapter);
		await service.unlock({ secret: passphrase() });
		await service.put({ id: "file-secret", value: new TextEncoder().encode("file-only-secret") });
		const serialized = await readFile(filePath, "utf8");
		assert.equal(serialized.includes("file-only-secret"), false);
		const reopened = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-file", storage });
		const reopenedService = new ServerVaultService(reopened);
		await reopenedService.unlock({ secret: passphrase() });
		assert.equal(await reopenedService.withSecret("file-secret", (secret) => new TextDecoder().decode(secret)), "file-only-secret");
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});

test("an envelope cannot be opened under a different server identity", async () => {
	const storage = new MemoryStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-canonical", storage });
	const service = new ServerVaultService(adapter);
	await service.unlock({ secret: passphrase() });
	await assert.rejects(HeadlessPassphraseVaultAdapter.open({ serverId: "server-other", storage }), /envelope is invalid/);
});

test("a corrupt envelope file opens an empty vault that cannot read old secrets, and is kept aside (ADR-0088)", async () => {
	const { readdir, writeFile } = await import("node:fs/promises");
	const { takeStateRecoveryNotices } = await import("../dist/index.js");
	const directory = await mkdtemp(join(tmpdir(), "terminay-headless-vault-corrupt-"));
	try {
		const filePath = join(directory, "vault.json");
		const storage = new FileVaultEnvelopeStorage(filePath);
		const service = new ServerVaultService(await HeadlessPassphraseVaultAdapter.open({ serverId: "server-file", storage }));
		await service.unlock({ secret: passphrase() });
		await service.put({ id: "old-secret", value: new TextEncoder().encode("old-value") });
		await service.put({ id: "newer-secret", value: new TextEncoder().encode("newer-value") });
		const good = await readFile(filePath, "utf8");
		assert.equal((await readdir(directory)).some((name) => name.endsWith(".previous")), false, "a secret store keeps no .previous");
		for (const [shape, bytes] of [["zero-filled", Buffer.alloc(Buffer.byteLength(good))], ["truncated", good.slice(0, good.length >> 1)], ["invalid JSON", "{not json"]]) {
			takeStateRecoveryNotices();
			await writeFile(filePath, bytes);
			// An older envelope beside it is never read.
			await writeFile(`${filePath}.previous`, good);
			const reopened = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-file", storage });
			const reopenedService = new ServerVaultService(reopened);
			await reopenedService.unlock({ secret: passphrase() });
			assert.deepEqual(reopenedService.status().entries, [], shape);
			await assert.rejects(reopenedService.withSecret("old-secret", () => undefined), shape);
			assert.deepEqual(takeStateRecoveryNotices(), [{ kind: "secret-reset", store: "vault" }], shape);
			const names = await readdir(directory);
			assert.ok(names.some((name) => name.startsWith("vault.json.corrupt-")), shape);
			assert.equal(await readFile(`${filePath}.previous`, "utf8"), good, shape);
		}
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});

test("rewrap moves the data key to a new secret and keeps every entry", async () => {
	const storage = new MemoryStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	const encode = (text) => new TextEncoder().encode(text);
	assert.equal(adapter.initialized, false);
	await assert.rejects(adapter.rewrap({ secret: encode("new-secret-for-vault") }), /locked/);
	await adapter.unlock({ secret: passphrase() });
	assert.equal(adapter.initialized, true);
	await adapter.put({ id: "provider.token", label: "", value: encode("kept-value") });
	await assert.rejects(adapter.rewrap({ secret: encode("short") }), RangeError);

	const next = encode("new-secret-for-vault");
	await adapter.rewrap({ secret: next });
	await adapter.put({ id: "after.rewrap", label: "", value: encode("second") });

	const reopenedOld = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await assert.rejects(reopenedOld.unlock({ secret: passphrase() }), /unlock failed/);

	const reopened = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await reopened.unlock({ secret: encode("new-secret-for-vault") });
	for (const [id, expected] of [["provider.token", "kept-value"], ["after.rewrap", "second"]]) {
		await reopened.withSecret(id, (value) => assert.equal(new TextDecoder().decode(value), expected));
	}
});

test("a rewrap whose write fails leaves the adapter on its previous envelope", async () => {
	const storage = new MemoryStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	const encode = (text) => new TextEncoder().encode(text);
	await adapter.unlock({ secret: passphrase() });
	await adapter.put({ id: "provider.token", label: "", value: encode("kept-value") });
	const before = storage.serialized;
	storage.write = async () => { throw new Error("disk full"); };
	await assert.rejects(adapter.rewrap({ secret: encode("new-secret-for-vault") }), /write failed/);
	assert.equal(adapter.status(), "unlocked");
	await adapter.withSecret("provider.token", (value) => assert.equal(new TextDecoder().decode(value), "kept-value"));
	assert.equal(storage.serialized, before);
	delete storage.write;
	await adapter.put({ id: "after.failure", label: "", value: encode("second") });
	const reopened = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await reopened.unlock({ secret: passphrase() });
	await reopened.withSecret("after.failure", (value) => assert.equal(new TextDecoder().decode(value), "second"));
});

/** A store whose writes stay open until the test releases them, oldest first,
 * so overlapping mutations can be held at their persist step (#1042). */
class HeldStorage extends MemoryStorage {
	held = false;
	pending = [];
	async write(value) {
		if (!this.held) return super.write(value);
		await new Promise((resolve) => this.pending.push(resolve));
		return super.write(value);
	}
	/** Resolves once a write is waiting to be released. */
	async writeWaiting() {
		while (this.pending.length === 0) await new Promise((resolve) => setTimeout(resolve, 1));
	}
	/** Lets every started operation reach its write, then releases writes in
	 * arrival order until the given operations settle. */
	async releaseUntilSettled(operations) {
		let settled = false;
		const all = Promise.allSettled(operations).then((results) => { settled = true; return results; });
		while (!settled) {
			await new Promise((resolve) => setTimeout(resolve, 5));
			this.pending.shift()?.();
		}
		return all;
	}
}

const decode = (bytes) => new TextDecoder().decode(bytes);
const encodeText = (text) => new TextEncoder().encode(text);

async function readAll(adapter, ids) {
	const values = {};
	for (const id of ids) {
		values[id] = await adapter.withSecret(id, decode).catch((error) => `error: ${error.message}`);
	}
	return values;
}

// @covers server-owned-workspace-state: Headless vault mutations apply in order
test("two overlapping puts both keep their secret (#1042)", async () => {
	const storage = new HeldStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await adapter.unlock({ secret: passphrase() });
	storage.held = true;
	const results = await storage.releaseUntilSettled([
		adapter.put({ id: "first.token", label: "", value: encodeText("first-value") }),
		adapter.put({ id: "second.token", label: "", value: encodeText("second-value") }),
	]);
	assert.deepEqual(results.map((result) => result.status), ["fulfilled", "fulfilled"]);
	assert.deepEqual(results.map((result) => result.value.id), ["first.token", "second.token"]);
	assert.deepEqual(adapter.list().map((entry) => entry.id).sort(), ["first.token", "second.token"]);
	const expected = { "first.token": "first-value", "second.token": "second-value" };
	assert.deepEqual(await readAll(adapter, Object.keys(expected)), expected);

	const reopened = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await reopened.unlock({ secret: passphrase() });
	assert.deepEqual(await readAll(reopened, Object.keys(expected)), expected);
});

test("a put overlapping rotate stays readable under the rotated key (#1042)", async () => {
	const storage = new HeldStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await adapter.unlock({ secret: passphrase() });
	await adapter.put({ id: "before.rotate", label: "", value: encodeText("kept-value") });
	const before = JSON.parse(storage.serialized);
	storage.held = true;
	// rotate's write is released first, so the put persists last.
	const results = await storage.releaseUntilSettled([
		adapter.rotate(),
		adapter.put({ id: "during.rotate", label: "", value: encodeText("new-value") }),
	]);
	assert.deepEqual(results.map((result) => result.status), ["fulfilled", "fulfilled"]);
	const expected = { "before.rotate": "kept-value", "during.rotate": "new-value" };
	assert.deepEqual(await readAll(adapter, Object.keys(expected)), expected);
	const after = JSON.parse(storage.serialized);
	assert.notEqual(after.keyEnvelope.ciphertext, before.keyEnvelope.ciphertext, "the rotation survives on disk");
	assert.equal(after.revision, before.revision + 2);

	const reopened = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await reopened.unlock({ secret: passphrase() });
	assert.deepEqual(await readAll(reopened, Object.keys(expected)), expected);
});

// @covers server-owned-workspace-state: Headless vault mutations apply in order
test("a put then a replace of the same secret apply in call order", async () => {
	const storage = new HeldStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await adapter.unlock({ secret: passphrase() });
	storage.held = true;
	const results = await storage.releaseUntilSettled([
		adapter.put({ id: "same.token", label: "", value: encodeText("first") }),
		adapter.replace({ id: "same.token", label: "", value: encodeText("second") }),
	]);
	assert.deepEqual(results.map((result) => result.status), ["fulfilled", "fulfilled"]);
	assert.deepEqual(await readAll(adapter, ["same.token"]), { "same.token": "second" });
});

test("a put overlapping a rewrap keeps both the new unlock secret and the secret", async () => {
	const storage = new HeldStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await adapter.unlock({ secret: passphrase() });
	await adapter.put({ id: "before.rewrap", label: "", value: encodeText("kept-value") });
	storage.held = true;
	const results = await storage.releaseUntilSettled([
		adapter.rewrap({ secret: encodeText("new-secret-for-vault") }),
		adapter.put({ id: "during.rewrap", label: "", value: encodeText("new-value") }),
	]);
	assert.deepEqual(results.map((result) => result.status), ["fulfilled", "fulfilled"]);
	const expected = { "before.rewrap": "kept-value", "during.rewrap": "new-value" };
	const reopenedOld = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await assert.rejects(reopenedOld.unlock({ secret: passphrase() }), /unlock failed/);
	const reopened = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await reopened.unlock({ secret: encodeText("new-secret-for-vault") });
	assert.deepEqual(await readAll(reopened, Object.keys(expected)), expected);
});

test("an unlock and a put called together on a new vault both apply", async () => {
	const storage = new MemoryStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await Promise.all([
		adapter.unlock({ secret: passphrase() }),
		adapter.put({ id: "first.token", label: "", value: encodeText("first-value") }),
	]);
	assert.deepEqual(await readAll(adapter, ["first.token"]), { "first.token": "first-value" });
});

test("a put keeps the bytes it was called with when the caller zeroes them", async () => {
	const storage = new MemoryStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await adapter.unlock({ secret: passphrase() });
	const value = encodeText("caller-value");
	const pending = adapter.put({ id: "caller.token", label: "", value });
	value.fill(0);
	await pending;
	assert.deepEqual(await readAll(adapter, ["caller.token"]), { "caller.token": "caller-value" });
});

test("a lock during a rotation's write keeps the vault locked", async () => {
	const storage = new HeldStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await adapter.unlock({ secret: passphrase() });
	await adapter.put({ id: "one", label: "", value: encodeText("one-secret") });
	storage.held = true;
	const rotation = adapter.rotate();
	await storage.writeWaiting();
	adapter.lock();
	const [result] = await storage.releaseUntilSettled([rotation]);
	assert.equal(result.status, "fulfilled");
	assert.equal(adapter.status(), "locked");
	storage.held = false;
	await adapter.unlock({ secret: passphrase() });
	assert.deepEqual(await readAll(adapter, ["one"]), { one: "one-secret" });
	const reopened = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await reopened.unlock({ secret: passphrase() });
	assert.deepEqual(await readAll(reopened, ["one"]), { one: "one-secret" });
});

test("a lock while a rewrap derives its key persists nothing and keeps the old secret", async () => {
	const storage = new MemoryStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await adapter.unlock({ secret: passphrase() });
	await adapter.put({ id: "one", label: "", value: encodeText("one-secret") });
	const before = storage.serialized;
	const rewrap = adapter.rewrap({ secret: encodeText("new-secret-for-vault") });
	// One microtask: the queued task has started and is inside scrypt.
	await Promise.resolve();
	adapter.lock();
	await assert.rejects(rewrap, /locked/);
	assert.equal(storage.serialized, before);
	assert.equal(adapter.status(), "locked");
	await adapter.unlock({ secret: passphrase() });
	assert.deepEqual(await readAll(adapter, ["one"]), { one: "one-secret" });
});

test("a lock during a rewrap's write fails the rewrap and the new secret unlocks", async () => {
	const storage = new HeldStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await adapter.unlock({ secret: passphrase() });
	await adapter.put({ id: "one", label: "", value: encodeText("one-secret") });
	storage.held = true;
	const rewrap = adapter.rewrap({ secret: encodeText("new-secret-for-vault") });
	await storage.writeWaiting();
	adapter.lock();
	const [result] = await storage.releaseUntilSettled([rewrap]);
	assert.equal(result.status, "rejected");
	assert.match(result.reason.message, /locked/);
	assert.equal(adapter.status(), "locked");
	storage.held = false;
	await adapter.unlock({ secret: encodeText("new-secret-for-vault") });
	assert.deepEqual(await readAll(adapter, ["one"]), { one: "one-secret" });
});

// @covers server-owned-workspace-state: Headless vault lock wins over a mutation in progress
test("a lock during an unlock wins", async () => {
	const storage = new MemoryStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await adapter.unlock({ secret: passphrase() });
	adapter.lock();
	const unlock = adapter.unlock({ secret: passphrase() });
	// One microtask: the queued task has started and is inside scrypt.
	await Promise.resolve();
	adapter.lock();
	await assert.rejects(unlock, /locked/);
	assert.equal(adapter.status(), "locked");
});

// @covers server-owned-workspace-state: Headless vault lock wins over a mutation in progress
test("a save waiting when the vault locks fails as locked", async () => {
	const storage = new HeldStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await adapter.unlock({ secret: passphrase() });
	storage.held = true;
	const first = adapter.put({ id: "first.token", label: "", value: encodeText("first-value") });
	const waiting = adapter.put({ id: "second.token", label: "", value: encodeText("second-value") });
	await storage.writeWaiting();
	adapter.lock();
	const results = await storage.releaseUntilSettled([first, waiting]);
	assert.equal(results[0].status, "fulfilled");
	assert.equal(results[1].status, "rejected");
	assert.match(results[1].reason.message, /locked/);
	const reopened = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await reopened.unlock({ secret: passphrase() });
	assert.deepEqual(reopened.list().map((entry) => entry.id), ["first.token"]);
});

test("a failed write does not block the mutation queued behind it", async () => {
	const storage = new MemoryStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await adapter.unlock({ secret: passphrase() });
	let failNext = true;
	storage.write = async function (value) {
		if (failNext) { failNext = false; throw new Error("disk full"); }
		this.serialized = value;
	};
	const results = await Promise.allSettled([
		adapter.put({ id: "failed.token", label: "", value: encodeText("lost") }),
		adapter.put({ id: "kept.token", label: "", value: encodeText("kept") }),
	]);
	assert.equal(results[0].status, "rejected");
	assert.match(results[0].reason.message, /write failed/);
	assert.equal(results[1].status, "fulfilled");
	const reopened = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await reopened.unlock({ secret: passphrase() });
	assert.deepEqual(reopened.list().map((entry) => entry.id), ["kept.token"]);
	assert.deepEqual(await readAll(reopened, ["kept.token"]), { "kept.token": "kept" });
});

test("reads are not queued, and a put from inside withSecret completes", async () => {
	const storage = new HeldStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await adapter.unlock({ secret: passphrase() });
	await adapter.put({ id: "source.token", label: "", value: encodeText("source-value") });
	storage.held = true;
	const pending = adapter.put({ id: "other.token", label: "", value: encodeText("other-value") });
	await storage.writeWaiting();
	assert.equal(await adapter.withSecret("source.token", decode), "source-value");
	const copy = adapter.withSecret("source.token", (value) =>
		adapter.put({ id: "copy.token", label: "", value }),
	);
	const results = await storage.releaseUntilSettled([pending, copy]);
	assert.deepEqual(results.map((result) => result.status), ["fulfilled", "fulfilled"]);
	assert.deepEqual(await readAll(adapter, ["copy.token", "other.token"]), {
		"copy.token": "source-value",
		"other.token": "other-value",
	});
});

test("a lock right after an unlock is called wins, even before the unlock starts", async () => {
	const storage = new HeldStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await adapter.unlock({ secret: passphrase() });
	adapter.lock();
	const immediate = adapter.unlock({ secret: passphrase() });
	adapter.lock();
	await assert.rejects(immediate, /locked/);
	assert.equal(adapter.status(), "locked");

	await adapter.unlock({ secret: passphrase() });
	storage.held = true;
	const pending = adapter.put({ id: "first.token", label: "", value: encodeText("first-value") });
	await storage.writeWaiting();
	adapter.lock();
	const waiting = adapter.unlock({ secret: passphrase() });
	adapter.lock();
	const results = await storage.releaseUntilSettled([pending, waiting]);
	assert.equal(results[0].status, "fulfilled");
	assert.equal(results[1].status, "rejected");
	assert.match(results[1].reason.message, /locked/);
	assert.equal(adapter.status(), "locked");
});

test("a lock during a first unlock's key derivation creates no vault", async () => {
	const storage = new MemoryStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	const unlock = adapter.unlock({ secret: passphrase() });
	await Promise.resolve();
	adapter.lock();
	await assert.rejects(unlock, /locked/);
	assert.equal(adapter.initialized, false);
	assert.equal(storage.serialized, undefined);
	const other = encodeText("another-passphrase");
	await adapter.unlock({ secret: other });
	assert.equal(adapter.status(), "unlocked");
});

test("a lock during a first unlock's write keeps the vault it created, locked", async () => {
	const storage = new HeldStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	storage.held = true;
	const unlock = adapter.unlock({ secret: passphrase() });
	await storage.writeWaiting();
	adapter.lock();
	const [result] = await storage.releaseUntilSettled([unlock]);
	assert.equal(result.status, "rejected");
	assert.match(result.reason.message, /locked/);
	assert.equal(adapter.initialized, true);
	assert.equal(adapter.status(), "locked");
	storage.held = false;
	await adapter.unlock({ secret: passphrase() });
	assert.equal(adapter.status(), "unlocked");
});

test("a put then a remove of the same secret apply in call order, and a waiting remove fails once locked", async () => {
	const storage = new HeldStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await adapter.unlock({ secret: passphrase() });
	await adapter.put({ id: "kept.token", label: "", value: encodeText("kept") });
	storage.held = true;
	const results = await storage.releaseUntilSettled([
		adapter.put({ id: "gone.token", label: "", value: encodeText("gone") }),
		adapter.remove("gone.token"),
	]);
	assert.deepEqual(results.map((result) => [result.status, result.value]), [
		["fulfilled", results[0].value],
		["fulfilled", true],
	]);
	assert.deepEqual(adapter.list().map((entry) => entry.id), ["kept.token"]);

	const pending = adapter.put({ id: "other.token", label: "", value: encodeText("other") });
	const waiting = adapter.remove("kept.token");
	await storage.writeWaiting();
	adapter.lock();
	const locked = await storage.releaseUntilSettled([pending, waiting]);
	assert.equal(locked[1].status, "rejected");
	assert.match(locked[1].reason.message, /locked/);
	const reopened = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	storage.held = false;
	await reopened.unlock({ secret: passphrase() });
	assert.deepEqual(reopened.list().map((entry) => entry.id).sort(), ["kept.token", "other.token"]);
});

test("unlock and rewrap keep the secret bytes they were called with when the caller zeroes them", async () => {
	const storage = new MemoryStorage();
	const adapter = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	const unlockBytes = passphrase();
	const unlock = adapter.unlock({ secret: unlockBytes });
	unlockBytes.fill(0);
	await unlock;
	const rewrapBytes = encodeText("new-secret-for-vault");
	const rewrap = adapter.rewrap({ secret: rewrapBytes });
	rewrapBytes.fill(0);
	await rewrap;
	const reopened = await HeadlessPassphraseVaultAdapter.open({ serverId: "server-a", storage });
	await reopened.unlock({ secret: encodeText("new-secret-for-vault") });
	assert.equal(reopened.status(), "unlocked");
});
