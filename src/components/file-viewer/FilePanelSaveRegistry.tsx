import { createContext, type ReactNode, useContext, useEffect } from 'react';

export type FilePanelSaveHandler = () => Promise<boolean>;
/** How a panel saves. An autosaving view is flushed before its panel closes. */
export type FilePanelSaveRegistration = Readonly<{
	save: FilePanelSaveHandler;
	autosaves: boolean;
	/** Whether the draft holds edits that are not on disk. */
	isDirty: () => boolean;
	/** The person chose Discard: these edits are not retained. */
	discard: () => void;
}>;
export type FilePanelSaveRegistry = Readonly<{
	register: (panelId: string, registration: FilePanelSaveRegistration) => () => void;
}>;

const FilePanelSaveRegistryContext = createContext<FilePanelSaveRegistry | null>(null);

export function FilePanelSaveRegistryProvider({ children, registry }: Readonly<{ children: ReactNode; registry: FilePanelSaveRegistry }>) {
	return <FilePanelSaveRegistryContext.Provider value={registry}>{children}</FilePanelSaveRegistryContext.Provider>;
}

export function useFilePanelSaveRegistration(panelId: string, save: FilePanelSaveHandler, autosaves: boolean, isDirty: () => boolean, discard: () => void): void {
	const registry = useContext(FilePanelSaveRegistryContext);
	useEffect(() => registry?.register(panelId, { save, autosaves, isDirty, discard }), [autosaves, discard, isDirty, save, panelId, registry]);
}
