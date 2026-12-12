/**
 * A panel's title is part of what a folder publishes about its panels: the
 * compact switcher and the Folders tree name a panel by it. A panel can name
 * itself after it was added, as a desktop tab does once its server's label is
 * known, so every title change has to be published, not only the panel's
 * arrival.
 */

type Disposable = { dispose(): void };

type TitledPanel = Readonly<{
	id: string;
	api: Readonly<{
		onDidTitleChange: (
			listener: (event: { title: string }) => void,
		) => Disposable;
	}>;
}>;

/** The part of Dockview's API this needs. */
export type TitledPanelSource = Readonly<{
	panels: readonly TitledPanel[];
	onDidAddPanel: (listener: (panel: TitledPanel) => void) => Disposable;
	onDidRemovePanel: (listener: (panel: TitledPanel) => void) => Disposable;
}>;

/** Calls `onTitleChange` whenever any panel of `source` is retitled. */
export function followPanelTitles(
	source: TitledPanelSource,
	onTitleChange: (panelId: string) => void,
): Disposable {
	const followed = new Map<string, Disposable>();
	const follow = (panel: TitledPanel) => {
		followed.get(panel.id)?.dispose();
		followed.set(
			panel.id,
			panel.api.onDidTitleChange(() => onTitleChange(panel.id)),
		);
	};
	for (const panel of source.panels) follow(panel);
	const added = source.onDidAddPanel(follow);
	const removed = source.onDidRemovePanel((panel) => {
		followed.get(panel.id)?.dispose();
		followed.delete(panel.id);
	});
	return {
		dispose() {
			added.dispose();
			removed.dispose();
			for (const subscription of followed.values()) subscription.dispose();
			followed.clear();
		},
	};
}
