import { mkdirSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
	loadCanonicalState,
	loadSecretStateSync,
	MacroRepository,
	normalizeMacroState,
	type RemoteRegisteredDevice,
	ServerSettingsRepository,
	writeFileDurably,
	writeFileDurablySync,
	writeSettingsMigrationBackup,
} from '@terminay/server-core';
import {
	EMPTY_SERVER_INVITE_STATE,
	parseServerInviteState,
	RemoteDeviceAuthentication,
	type ServerInviteState,
} from '@terminay/server-core/remote';

/**
 * The standalone server's own settings, macro and paired-device files in its
 * data root, read and replaced as ADR-0088 requires. Settings and macros are
 * canonical: a save keeps the last good copy as `<file>.previous`, and a
 * corrupt file falls back to it or throws StateUnreadableError, which stops
 * startup naming the store. The paired-device list is a revocation store: it
 * keeps no older copy, and a corrupt list is set aside and reads as empty.
 * A read that fails for any reason but absence changes nothing (ADR-0173).
 */

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function writeCanonical(path: string, state: unknown): Promise<void> {
	await mkdir(dirname(path), { recursive: true, mode: 0o700 });
	await writeFileDurably(path, JSON.stringify(state), {
		mode: 0o600,
		keepPrevious: true,
	});
}

export function createStandaloneSettingsRepository(
	dataRoot: string,
): ServerSettingsRepository {
	const path = join(dataRoot, 'settings.v1.json');
	return new ServerSettingsRepository({
		// The repository normalises the content, so only its shape is checked.
		load: () =>
			loadCanonicalState(path, 'server-settings', {
				validate: (value) => (isPlainObject(value) ? value : undefined),
				mode: 0o600,
			}),
		backup: async (source) => {
			await writeSettingsMigrationBackup(path, source);
		},
		commit: (state) => writeCanonical(path, state),
	});
}

export function createStandaloneMacroRepository(
	dataRoot: string,
): MacroRepository {
	const path = join(dataRoot, 'macros.v1.json');
	return new MacroRepository({
		// Macro state is an object; a bare array is the pre-revision list form.
		// Content the repository would refuse (duplicate ids, too many macros)
		// is corrupt too, so it falls back to `.previous` like blank bytes do.
		load: () =>
			loadCanonicalState(path, 'macros', {
				validate: (value) => {
					if (!isPlainObject(value) && !Array.isArray(value)) return undefined;
					normalizeMacroState(value);
					return value;
				},
				mode: 0o600,
			}),
		commit: (state) => writeCanonical(path, state),
	});
}

export interface RemoteDevicePersistence {
	readonly load: () => readonly RemoteRegisteredDevice[];
	readonly save: (records: readonly RemoteRegisteredDevice[]) => void;
}

/** Who the server has invited, and which arrivals nobody has answered for. A
 * corrupt file invites nobody: it is set aside and syncing is off until a
 * user turns it on again. */
export function createServerInvitePersistence(dataRoot: string): {
	readonly load: () => ServerInviteState;
	readonly save: (state: ServerInviteState) => void;
} {
	const file = join(dataRoot, 'remote-invites.v1.json');
	return {
		load: () =>
			loadSecretStateSync<ServerInviteState>(file, 'remote-invites', {
				validate: parseServerInviteState,
			}) ?? EMPTY_SERVER_INVITE_STATE,
		save: (state) => {
			mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
			writeFileDurablySync(file, JSON.stringify(state), { mode: 0o600 });
		},
	};
}

/** The registry a list is checked against; it never admits anyone. */
const RESTORE_CHECK = {
	serverId: 'restore-check',
	sessionOrigin: 'https://restore-check.invalid',
} as const;

/** Device public keys and non-secret metadata are the complete durable remote
 * credential record. Pairing fragments, signatures, and tickets are never
 * serialized. A list that is corrupt, or that the device registry would
 * refuse, admits nobody: it is set aside and every device pairs again. It is
 * never rolled back to an older list, which could re-admit a revoked device. */
export function createRemoteDevicePersistence(
	dataRoot: string,
): RemoteDevicePersistence {
	const file = join(dataRoot, 'remote-devices.v1.json');
	return {
		load: () =>
			loadSecretStateSync<readonly RemoteRegisteredDevice[]>(
				file,
				'remote-devices',
				{
					validate: (value) => {
						if (!Array.isArray(value)) return undefined;
						const devices = value as readonly RemoteRegisteredDevice[];
						new RemoteDeviceAuthentication(RESTORE_CHECK).restore(devices);
						return devices;
					},
				},
			) ?? [],
		save: (records) => {
			mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
			writeFileDurablySync(file, JSON.stringify(records), { mode: 0o600 });
		},
	};
}
