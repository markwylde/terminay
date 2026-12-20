/** Whether this client may use its microphones, and if not, what stands in the way. */
export type MicrophoneAccess =
	| 'not-granted'
	| 'granted'
	| 'blocked'
	| 'missing'
	| 'in-use'
	| 'failed'
	| 'unreachable';

/** What a refused `getUserMedia` says about access. */
export function accessAfterFailure(error: unknown): MicrophoneAccess {
	const name =
		typeof error === 'object' && error !== null && 'name' in error
			? error.name
			: undefined;
	if (name === 'NotAllowedError' || name === 'SecurityError') return 'blocked';
	if (name === 'NotFoundError') return 'missing';
	if (name === 'NotReadableError') return 'in-use';
	return 'failed';
}

/**
 * Access after listing the devices. A platform names its microphones only to a
 * client with access, so a name is proof of it. Without one, what the request
 * answered stands. When nothing was asked, unnamed microphones mean access was
 * taken away, and an empty list says nothing new.
 */
export function accessAfterListing(
	known: MicrophoneAccess,
	answered: MicrophoneAccess | undefined,
	labels: readonly string[],
): MicrophoneAccess {
	if (labels.some((label) => label.length > 0)) return 'granted';
	if (answered) return answered;
	return known === 'granted' && labels.length > 0 ? 'not-granted' : known;
}

/** Why the Microphone setting is off and how to fix it, or undefined with access. */
export function microphoneOffReason(access: MicrophoneAccess): string | undefined {
	switch (access) {
		case 'granted':
			return undefined;
		case 'not-granted':
			return 'Microphone access has not been granted yet. Allow access to choose a microphone.';
		case 'blocked':
			return 'Microphone access is blocked here. Check your browser and system settings, then press Allow access. Dictation asks for access itself when it starts.';
		case 'missing':
			return 'No microphone was found. Connect one, then press Allow access.';
		case 'in-use':
			return 'The microphone could not be opened. Close other apps that use it, then press Allow access.';
		case 'failed':
			return 'Microphones could not be listed. Press Allow access to try again.';
		case 'unreachable':
			return 'This page cannot reach microphones. Open Terminay over HTTPS in a browser that supports them to choose one.';
	}
}

/** Allow access helps in every state but the one where the page has nobody to ask. */
export const canAskForMicrophone = (access: MicrophoneAccess) =>
	access !== 'granted' && access !== 'unreachable';
