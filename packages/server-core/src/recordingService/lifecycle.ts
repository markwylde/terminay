import type { RecordingLifecycle } from './types.js';

/**
 * The recording state a terminal exit implies. A terminal the host ended, or
 * one that could not be reattached, was cut short and is `interrupted`.
 */
export function recordingLifecycleForExitReason(
	reason: string,
): Exclude<RecordingLifecycle, 'recording'> {
	if (reason === 'spawn_error') return 'failed';
	return reason === 'shutdown' || reason === 'interrupted'
		? 'interrupted'
		: 'completed';
}
