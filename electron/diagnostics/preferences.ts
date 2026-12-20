import { rmSync } from 'node:fs';
import path from 'node:path';

const PREFERENCES_FILENAME = 'diagnostics-preferences.v1.json';

/** Delete the device preference Desktop once kept: a server's switch governs
 * its collector now (ADR-0224). Harmless when there is none. */
export function removeDiagnosticsPreferences(userDataDirectory: string): void {
	try {
		rmSync(path.join(userDataDirectory, PREFERENCES_FILENAME), { force: true });
	} catch {
		// Nothing reads the file, so one that cannot be removed is only litter.
	}
}
