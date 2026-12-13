import { useSyncExternalStore } from 'react';
import { releaseSavedFile } from '../host/nativeActions';
import {
	createSavedFileNotifications,
	type SavedFileNotice,
} from './savedFileNotifications';

/** This window's saved files (ADR-0203). */
export const savedFileNotifications =
	createSavedFileNotifications(releaseSavedFile);

export function useSavedFileNotifications(): readonly SavedFileNotice[] {
	return useSyncExternalStore(
		savedFileNotifications.subscribe,
		savedFileNotifications.list,
		savedFileNotifications.list,
	);
}
