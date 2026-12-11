// Print "<holderPid> <cgroup> <sessionId>:<shellPid> ..." for each holder of a data root.
// Usage: node proof-holders.mjs <repo> <dataRoot>
import { readFileSync } from 'node:fs';
const [repo, dataRoot] = process.argv.slice(2);
const { readHolderRecords, SessionHolderClient } = await import(
	`${repo}/packages/server-core/dist/index.js`
);
for (const record of readHolderRecords(dataRoot)) {
	let cgroup = '?';
	try {
		cgroup = readFileSync(`/proc/${record.pid}/cgroup`, 'utf8').trim().slice(3);
	} catch {
		cgroup = 'gone';
	}
	let sessions = '';
	try {
		const client = await SessionHolderClient.connect(record);
		sessions = (await client.list())
			.map((session) => `${session.sessionId}:${session.pid}`)
			.join(' ');
		await client.close();
	} catch (error) {
		sessions = `unreachable(${error.message})`;
	}
	console.log(`${record.pid} ${cgroup} ${sessions}`);
}
process.exit(0);
