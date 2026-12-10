// Open one terminal in the data root's session holder and print its PID.
// Usage: node proof-spawn.mjs <repo> <dataRoot> <sessionId> <shell> [args...]
const [repo, dataRoot, sessionId, shellPath, ...args] = process.argv.slice(2);
const { readHolderRecords, SessionHolderClient } = await import(
	`${repo}/packages/server-core/dist/index.js`
);
const records = readHolderRecords(dataRoot);
if (records.length === 0) throw new Error('no session holder');
const { readFileSync } = await import('node:fs');
const inHolders = (candidate) => {
	try {
		return readFileSync(`/proc/${candidate.pid}/cgroup`, 'utf8').trim().endsWith('/holders');
	} catch {
		return false;
	}
};
const record = records.find(inHolders) ?? records.at(-1);
const client = await SessionHolderClient.connect(record);
const { record: session } = await client.spawn({
	sessionId,
	projectId: 'proof',
	shellPath,
	args,
	cwd: '/tmp',
	env: { PATH: '/usr/bin:/bin', HOME: '/tmp' },
	cols: 80,
	rows: 24,
});
console.log(`${record.pid} ${session.pid}`);
await client.close();
process.exit(0);
