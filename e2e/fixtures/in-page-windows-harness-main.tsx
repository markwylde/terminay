import { DesignRoot } from '@terminay/design-system';
import '@terminay/design-system/styles.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { InPageWindow } from '../../src/shared/inPageWindow/InPageWindow';
import {
	SettingsListColumn,
	SettingsListSections,
	type SettingsNarrowStage,
	SharedSettingsRouteBody,
} from '../../src/shared/SharedSettingsRouteBody';
import '../../src/settings.css';

type WindowName = 'settings' | 'performance-log' | 'settings-columns' | 'settings-connecting';
type DialogName = 'about' | 'edit-tab';

/** The Settings default size in the connected browser workspace. */
const SETTINGS_DEFAULT_SIZE = { width: 1480, height: 820 };

const ITEMS = ['Deploy', 'Update OS', 'Say hello'];

/** The real Settings shell with a collection category, for column geometry. */
function SettingsColumns() {
	const [selected, setSelected] = useState('Deploy');
	return (
		<SharedSettingsRouteBody
			query=""
			categories={[
				{ id: 'appearance', label: 'Appearance' },
				{ id: 'macros', label: 'Macros', count: ITEMS.length },
			]}
			activeCategoryId="macros"
			status="Saved"
			onQueryChange={() => undefined}
			onCategorySelect={() => undefined}
			listColumn={
				<SettingsListColumn title="Macros">
					<SettingsListSections
						label="Macros"
						selectedId={selected}
						onSelect={setSelected}
						sections={[{ id: 'all', label: '', items: ITEMS.map((id) => ({ id, label: id, status: 'Saved' })) }]}
					/>
				</SettingsListColumn>
			}
			detailTitle={selected}
		>
			<p>{selected} script</p>
		</SharedSettingsRouteBody>
	);
}

/**
 * Settings as a phone opens it while its server is still connecting: on its
 * list of categories, which has none yet.
 */
function SettingsConnecting() {
	const [stage, setStage] = useState<SettingsNarrowStage>('sidebar');
	return (
		<SharedSettingsRouteBody
			query=""
			categories={[]}
			activeCategoryId="appearance"
			status=""
			onQueryChange={() => undefined}
			onCategorySelect={() => undefined}
			detailTitle="Connecting"
			stage={stage}
			onStageChange={setStage}
		>
			<p>Connecting to the server</p>
		</SharedSettingsRouteBody>
	);
}

/** A management window with stand-in content and a dialog of its own. */
function ManagementWindow({
	front,
	id,
	onClose,
}: Readonly<{ front: number; id: 'settings' | 'performance-log'; onClose: () => void }>) {
	const [pairing, setPairing] = useState(false);
	return (
		<InPageWindow
			front={front}
			kind={{ resizable: true, id, defaultSize: { width: 900, height: 600 } }}
			name={id}
			title={id === 'settings' ? 'Settings' : 'Performance log'}
			onClose={onClose}
		>
			<div className="harness-content">
				<input aria-label={`Search ${id}`} />
				<select aria-label="Theme" defaultValue="dark">
					<option value="dark">Dark</option>
					<option value="light">Light</option>
				</select>
				<button type="button" data-open-pairing onClick={() => setPairing(true)}>
					Pair
				</button>
				{pairing ? (
					<InPageWindow
						kind={{ resizable: false, width: 400 }}
						name="remote-pairing"
						title="Pair device"
						onClose={() => setPairing(false)}
					>
						<p className="harness-content">One-time pairing link</p>
					</InPageWindow>
				) : null}
			</div>
		</InPageWindow>
	);
}

/**
 * The real window frame around stand-in content, one opener per kind. The
 * management windows open side by side, as they do in the workspace; a dialog
 * is one at a time.
 */
function Harness() {
	const [windows, setWindows] = useState<Partial<Record<WindowName, number>>>({});
	const [dialog, setDialog] = useState<DialogName | null>(null);
	const [presses, setPresses] = useState(0);
	const openWindow = (name: WindowName) =>
		setWindows((current) => ({ ...current, [name]: name in current ? (current[name] ?? 0) + 1 : 0 }));
	const closeWindow = (name: WindowName) =>
		setWindows((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== name)));
	return (
		<main>
			{(['settings', 'performance-log', 'settings-columns', 'settings-connecting'] as const).map((name) => (
				<button key={name} type="button" data-open={name} onClick={() => openWindow(name)}>
					{name}
				</button>
			))}
			{(['about', 'edit-tab'] as const).map((name) => (
				<button key={name} type="button" data-open={name} onClick={() => setDialog(name)}>
					{name}
				</button>
			))}
			<button type="button" data-workspace-control onClick={() => setPresses((count) => count + 1)}>
				workspace {presses}
			</button>
			<input aria-label="Workspace field" data-workspace-field />
			{windows['settings-columns'] === undefined ? null : (
				<InPageWindow
					front={windows['settings-columns']}
					kind={{ resizable: true, id: 'settings', defaultSize: SETTINGS_DEFAULT_SIZE }}
					name="settings-columns"
					title="Settings"
					pageHeader={{ back: 'Workspace' }}
					onClose={() => closeWindow('settings-columns')}
				>
					<SettingsColumns />
				</InPageWindow>
			)}
			{windows['settings-connecting'] === undefined ? null : (
				<InPageWindow
					front={windows['settings-connecting']}
					kind={{ resizable: true, id: 'settings', defaultSize: SETTINGS_DEFAULT_SIZE }}
					name="settings-connecting"
					title="Settings"
					pageHeader={{ back: 'Workspace' }}
					onClose={() => closeWindow('settings-connecting')}
				>
					<SettingsConnecting />
				</InPageWindow>
			)}
			{(['settings', 'performance-log'] as const).map((id) =>
				windows[id] === undefined ? null : (
					<ManagementWindow key={id} front={windows[id] ?? 0} id={id} onClose={() => closeWindow(id)} />
				),
			)}
			{dialog === 'about' ? (
				<InPageWindow kind={{ resizable: false, width: 440 }} name="about" title="About Terminay" onClose={() => setDialog(null)}>
					<iframe
						className="harness-about"
						sandbox="allow-popups allow-popups-to-escape-sandbox"
						srcDoc="<body style='margin:0;background:#0d1117;color:#fff'>About</body>"
						title="About Terminay"
					/>
				</InPageWindow>
			) : null}
			{dialog === 'edit-tab' ? (
				<InPageWindow kind={{ resizable: false, width: 680 }} name="edit-tab" title="Edit terminal tab" onClose={() => setDialog(null)}>
					<form className="harness-content harness-tall">
						<input aria-label="Name" autoFocus defaultValue="Terminal 2" />
					</form>
				</InPageWindow>
			) : null}
		</main>
	);
}

createRoot(document.getElementById('root') as HTMLElement).render(
	<DesignRoot>
		<Harness />
	</DesignRoot>,
);
