import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Start a test's standalone server with its desktop turned off.
 *
 * A standalone server starts the server desktop whenever the host has the
 * programs for it, and the desktop's holder is built to outlive the server.
 * A test that is killed before its cleanup runs would leave a display server
 * and a whole desktop session running on the developer's machine, and enough
 * of them exhaust the account's inotify instances. Only a test about the
 * desktop starts one. This writes the same record "Turn off" writes.
 */
export async function withoutServerDesktop(dataRoot) {
	await mkdir(dataRoot, { recursive: true });
	await writeFile(join(dataRoot, 'server-desktop-off'), '', { mode: 0o600 });
}
