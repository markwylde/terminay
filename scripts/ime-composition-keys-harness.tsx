/**
 * Text fields whose Enter or Escape saves, opens, chooses, clears or closes,
 * rendered on their own for scripts/ime-composition-keys.test.mjs. Every
 * save, open, choice or close is recorded in `window.__events`.
 *
 * The Compact Switcher's folder picker is drawn inside the edge drawer it
 * sits in there, so the drawer's own Escape is exercised too.
 */

import { Choice, DesignRoot, Search } from '@terminay/design-system';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AutomationEditor } from '../src/workspace/automations/AutomationEditor';
import { emptyAutomationForm } from '../src/workspace/automations/automationsModel';
import { CompactEdgeDrawer } from '../src/workspace/CompactEdgeDrawer';
import { FolderPicker } from '../src/workspace/CompactSwitcher';
import { ProjectStartChooserView } from '../src/workspace/ProjectStartChooser';

declare global {
	interface Window {
		__events: string[];
		__scenario: string;
	}
}

window.__events = [];
const record = (event: string) => {
	window.__events.push(event);
};

const folder = (key: string, name: string) => ({
	folderId: key,
	isGeneral: key === 'general',
	isLinked: false,
	key,
	name,
	panels: [],
});

const recent = ['/work/alpha', '/work/beta', '/work/gamma'].map((path) => ({
	path,
	name: path.slice(path.lastIndexOf('/') + 1),
	available: true,
}));

function SearchScenario() {
	const [value, setValue] = useState('');
	return (
		<Search
			label="Search folders"
			value={value}
			onChange={(next) => {
				if (next === '') record('clear');
				setValue(next);
			}}
			// A caller's own keys, such as Escape closing the search when empty.
			onKeyDown={(event) => record(`caller:${event.key}`)}
		/>
	);
}

// A layer behind the search, such as a dialog that closes on Escape.
window.addEventListener('keydown', (event) => {
	if (window.__scenario === 'search') record(`behind:${event.key}`);
});

function Scenario({ name }: Readonly<{ name: string }>) {
	switch (name) {
		case 'automation-editor':
			return (
				<AutomationEditor
					initial={emptyAutomationForm()}
					now={Date.now()}
					onSave={async (draft) => record(`save:${draft.name}`)}
					onCancel={() => record('cancel')}
				/>
			);
		case 'project-start-chooser':
			return (
				<ProjectStartChooserView
					projectId="p1"
					projectTitle="Project"
					projectColor="#7cc4f5"
					isActive
					isCompact={false}
					recent={recent}
					recentError={null}
					error={null}
					busy={false}
					onOpenFolder={() => record('open-folder')}
					onHome={() => record('home')}
					onOpenRecent={(path) => record(`open:${path}`)}
					onForgetRecent={(path) => record(`forget:${path}`)}
				/>
			);
		case 'compact-folder-picker':
			return (
				<CompactEdgeDrawer
					edge="leading"
					label="Switcher"
					onPressOutside={() => record('dismiss')}
				>
					<FolderPicker
						folders={[folder('general', 'General'), folder('docs', 'Docs')]}
						listId="picker"
						onChoose={(chosen) => record(`choose:${chosen.key}`)}
					/>
				</CompactEdgeDrawer>
			);
		case 'search':
			return <SearchScenario />;
		case 'choice':
			return (
				<Choice
					label="Colour"
					value={null}
					options={[
						'Amber',
						'Blue',
						'Cyan',
						'Green',
						'Indigo',
						'Lime',
						'Orange',
						'Pink',
						'Red',
					].map((name) => ({ value: name.toLowerCase(), label: name }))}
					onChange={(value) => record(`pick:${value}`)}
				/>
			);
		default:
			throw new Error(`No scenario named ${name}`);
	}
}

createRoot(document.getElementById('root') as HTMLElement).render(
	<DesignRoot>
		<Scenario name={window.__scenario} />
	</DesignRoot>,
);
