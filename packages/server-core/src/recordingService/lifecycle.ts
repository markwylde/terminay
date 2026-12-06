import type { RecordingLifecycle } from './types.js';

/**
 * The recording state a terminal exit implies. A terminal the host ended, or
 * one that could not be reattached, was cut short and is `interrupted`; any
 * other exit completed the recording.
 */
export function recordingLifecycleForExitReason(
	reason: string,
): Exclude<RecordingLifecycle, 'recording'> {
	return reason === 'shutdown' || reason === 'interrupted'
		? 'interrupted'
		: 'completed';
}
