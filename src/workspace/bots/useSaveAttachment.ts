import { useState } from 'react';
import { saveKeptDownload } from '../../host/nativeActions';
import { savedFileNotifications } from '../useSavedFileNotifications';

/**
 * Saves a message attachment's bytes through the host save (ADR-0130),
 * tracking the in-flight save and its error. On Desktop the save is kept, and
 * a committed one is listed as a saved-file notification whose actions reveal
 * or open the file through the host's token (ADR-0202, ADR-0203).
 */
export function useSaveAttachment(
	name: string,
	download: (() => Promise<{ bytes: Uint8Array }>) | undefined,
) {
	const [busy, setBusy] = useState(false),
		[error, setError] = useState<string>();
	const save = () => {
		if (!download || busy) return;
		setBusy(true);
		setError(undefined);
		void saveKeptDownload({
			filename: name,
			keep: true,
			chunks: async function* () {
				yield (await download()).bytes;
			},
		})
			.then((outcome) => {
				if (outcome.saved && outcome.token !== undefined)
					savedFileNotifications.add({ name, token: outcome.token });
			})
			.catch((cause: unknown) =>
				setError(cause instanceof Error ? cause.message : 'Download failed'),
			)
			.finally(() => setBusy(false));
	};
	return { busy, error, save };
}
