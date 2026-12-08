import { readdir, readFile, readlink } from 'node:fs/promises';

/** Whether `path` is `root` or lies under it. */
function under(path, root) {
	return (
		path === root || path.startsWith(`${root}/`) || path === `${root} (deleted)`
	);
}

/**
 * The live processes that belong to a test's temporary root: started with it
 * in their arguments, running inside it, or carrying it in their environment
 * (a test server's HOME is its root, and the desktop session's daemons inherit
 * that). Linux only: it reads /proc.
 */
export async function processesUnder(root) {
	const found = [];
	for (const entry of await readdir('/proc').catch(() => [])) {
		if (!/^\d+$/u.test(entry)) continue;
		const pid = Number(entry);
		if (pid === process.pid) continue;
		const command = await readFile(`/proc/${pid}/cmdline`, 'utf8')
			.then((text) => text.split('\0').filter(Boolean).join(' '))
			.catch(() => '');
		if (command === '') continue;
		const state = await readFile(`/proc/${pid}/stat`, 'utf8').catch(() => '');
		// A process that has just gone, or a zombie, has already ended; only
		// its parent's bookkeeping is left.
		if (state === '' || /^\d+ \(.*\) Z /su.test(state)) continue;
		const cwd = await readlink(`/proc/${pid}/cwd`).catch(() => '');
		const environment = await readFile(`/proc/${pid}/environ`, 'utf8')
			.then((text) => text.split('\0'))
			.catch(() => []);
		if (
			command.includes(root) ||
			under(cwd.replace(/ \(deleted\)$/u, ''), root) ||
			environment.some((variable) => {
				const value = variable.slice(variable.indexOf('=') + 1);
				return under(value, root);
			})
		)
			found.push({ pid, command });
	}
	return found;
}
