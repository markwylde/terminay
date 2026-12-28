import type { SettingsObject } from '../settings/types.js';
import type { RecordingStartOptions, RecordingState } from './types.js';

/**
 * The server's **Record new terminals** setting, read from its own settings.
 * Settings are untyped JSON, so anything but an explicit `true` is off. This
 * is the policy every terminal the server opens for itself follows; give it to
 * `RecordingService` as `defaultRecordNewTerminals` and start through
 * `startIfEnabled`, which reads it when the terminal is created.
 */
export function recordNewTerminalsFrom(
	settings: SettingsObject | undefined,
): boolean {
	const recording = settings?.recording;
	return (
		recording !== null &&
		typeof recording === 'object' &&
		!Array.isArray(recording) &&
		recording.recordNewTerminals === true
	);
}

/** What a host-opened terminal's launch tells its recording. */
export interface HostTerminalRecordingLaunch {
	readonly identity: { readonly sessionId: string; readonly projectId: string };
	readonly cwd: string;
	readonly shellPath: string;
	readonly cols: number;
	readonly rows: number;
}

/**
 * Starts the recording of a terminal the host opens for itself, when the
 * server's **Record new terminals** is on. Call it after the launch resolves
 * and before the PTY spawns, so the cast holds the first output. Input
 * capture is not chosen here: it follows the server's live setting.
 *
 * Returns whether a recording is now active. A recording that cannot start,
 * whether it throws or reports `failed`, never stops the terminal starting.
 */
export function startHostTerminalRecording(
	recordings: {
		startIfEnabled(
			sessionId: string,
			metadata: RecordingStartOptions,
		): RecordingState;
	},
	launch: HostTerminalRecordingLaunch,
	context: {
		readonly serverId: string;
		readonly title?: string;
		readonly project?: {
			readonly name: string;
			readonly root: string;
			readonly color?: string;
		};
	},
): boolean {
	try {
		const state = recordings.startIfEnabled(launch.identity.sessionId, {
			serverId: context.serverId,
			projectId: launch.identity.projectId,
			...(context.title === undefined ? {} : { title: context.title }),
			...(context.project === undefined
				? {}
				: {
						projectName: context.project.name,
						...(context.project.root === ''
							? {}
							: { projectRoot: context.project.root }),
						...(context.project.color === undefined
							? {}
							: { color: context.project.color }),
					}),
			cwd: launch.cwd,
			shell: launch.shellPath,
			cols: launch.cols,
			rows: launch.rows,
		});
		return state.status === 'recording';
	} catch {
		return false;
	}
}
