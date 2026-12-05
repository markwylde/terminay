import {
	Dark,
	EmptyState,
	Form,
	Icon,
	Launch,
	Row,
	Section,
	Shortcut,
} from '@terminay/design-system';
import { Plus } from 'lucide-react';
import { createContext, useContext } from 'react';
import './foldersTree.css';

/** What the placeholder says about the folder it stands in for. */
export type EmptyFolderDescription = {
	name: string;
	/** A linked folder's worktree: where a new terminal will start. */
	worktreePath?: string;
	/** Creates a terminal in this folder, and in no other. */
	onNewTerminal: () => void;
	newTerminalShortcutLabel?: string;
};

/**
 * The panel host draws its watermark with no props of its own, so the folder
 * it is empty for reaches the placeholder through context.
 */
export const EmptyFolderContext = createContext<EmptyFolderDescription | null>(
	null,
);

/**
 * What a folder's panel area shows when the folder holds no panels: a launch
 * page, like a new project's and an empty Home, whose one start is New
 * terminal.
 *
 * Closing a folder's last panel closes only that panel: the folder stays
 * selected, the project stays open, and this offers the obvious next step.
 */
export function EmptyFolderPlaceholder() {
	const folder = useContext(EmptyFolderContext);
	if (folder === null) return null;
	return (
		<Dark>
			<div className="folder-empty tds-alone" data-terminay-folder-empty="true">
				{/* The panel tab strip, drawn even with no tabs, so the selected
				    folder's chrome still runs from the sidebar across the pane. */}
				<div className="folder-empty__tab-strip" aria-hidden="true" />
				<Launch title={folder.name} className="folder-empty__page">
					<Section>
						<Form card label={`Start in ${folder.name}`}>
							<EmptyState text="No terminals are open in this folder." />
							<Row
								mark={<Icon of={Plus} />}
								title="New terminal"
								detail={
									folder.worktreePath === undefined ? undefined : (
										<>
											Starts in{' '}
											<code
												className="folder-empty__path"
												title={folder.worktreePath}
											>
												{folder.worktreePath}
											</code>
										</>
									)
								}
								value={
									folder.newTerminalShortcutLabel ? (
										<Shortcut keys={folder.newTerminalShortcutLabel} />
									) : undefined
								}
								{...(folder.newTerminalShortcutLabel
									? {
											pressLabel: `New terminal, ${folder.newTerminalShortcutLabel}`,
										}
									: {})}
								onPress={folder.onNewTerminal}
								pressData={{
									'data-terminay-folder-empty-new-terminal': 'true',
								}}
							/>
						</Form>
					</Section>
				</Launch>
			</div>
		</Dark>
	);
}
