import {
	Bot,
	Columns3,
	Copy,
	File,
	Folder,
	FolderOpen,
	GitBranch,
	House,
	LayoutGrid,
	List,
	ListFilter,
	Pencil,
	Plus,
	Rows3,
	Search as SearchIcon,
	SlidersHorizontal,
	Trash2,
} from 'lucide-react';
import { type ComponentType, useLayoutEffect, useRef, useState } from 'react';
import {
	Actions,
	Avatar,
	Banner,
	Body,
	Progress,
	Button,
	CardGrid,
	CardPart,
	CollectionBar,
	CollectionCount,
	CollectionCard,
	Choice,
	Code,
	ColumnHeads,
	Composer,
	askChoice,
	Confirm,
	DialogActions,
	DisplayMenu,
	FilterMenu,
	type FilterGroup,
	Dark,
	ContextMenu,
	cutPath,
	Diff,
	Divider,
	EmptyState,
	EntityHeader,
	EntityPage,
	Field,
	FilterStrip,
	Form,
	formatAgo,
	formatDate,
	formatDuration,
	formatFull,
	formatSize,
	formatWhen,
	GroupHead,
	Icon,
	IconButton,
	KeyStrip,
	Launch,
	ListDetail,
	Log,
	LostStrip,
	Menu,
	MenuButton,
	Popup,
	type MenuItem,
	Message,
	type Option,
	NOTIFICATION_CATEGORIES,
	NotificationRow,
	type NotificationRowCategory,
	Page,
	PageHeader,
	PlaceRows,
	Placeholder,
	Row,
	Search,
	SearchToggle,
	Section,
	Shortcut,
	SidebarPage,
	SidebarToggle,
	SplitPane,
	Status,
	STATUSES,
	StatusDot,
	type StatusName,
	Switch,
	SwitchRow,
	Table,
	Tabs,
	Text,
	TreeRow,
	useCollectionSearchShortcut,
	useConfirm,
	useContextMenu,
	usePageWide,
	useToast,
	TileActions,
	TileGrid,
	type TileSize,
} from '../src/index.ts';
import { Layer, useOnlyOverlay, useRoot } from '../src/root.tsx';

export type Entry = {
	id: string;
	title: string;
	group: string;
	/** The exported components it shows. */
	components: string[];
	Demo: ComponentType;
	/** False where the rulers would be drawn over something they do not govern. */
	ruled?: boolean;
};

const nothing = () => {};
const places = [
	{ id: 'profile', label: 'Profile', icon: <Icon of={Bot} />, detail: 'Name, model and instructions' },
	{ id: 'environment', label: 'Environment', icon: <Icon of={Folder} />, detail: 'Working, 2 GB' },
	{ id: 'memories', label: 'Memories', icon: <Icon of={File} />, detail: '12 notes' },
	{ id: 'triggers', label: 'Triggers', icon: <Icon of={GitBranch} />, detail: 'Next Today 18:00' },
];
const memories = ['Memory index', 'Station scenes', 'Lofi workflow', 'Daily trigger'];

function EntityDemo() {
	const [place, setPlace] = useState<string | null>('memories');
	const [open, setOpen] = useState<string | null>(null);
	return (
		<EntityPage
			name="Rainy"
			avatar={<Avatar name="Rainy" status="done" />}
			status="Idle"
			actions={<MenuButton icon="more" label="Rainy" items={menuItems} />}
			places={places}
			place={place}
			onPlace={(next) => {
				setPlace(next);
				setOpen(null);
			}}
			onLeave={{ label: 'Bots', onPress: nothing }}
			panes
		>
			{(shown) =>
				shown === 'memories' ? (
					<Memories open={open} setOpen={setOpen} />
				) : (
					<Body>
						<Text>{shown}</Text>
					</Body>
				)
			}
		</EntityPage>
	);
}

function Memories({ open, setOpen }: { open: string | null; setOpen: (name: string | null) => void }) {
	const wide = usePageWide();
	const shown = open ?? (wide ? (memories[0] ?? null) : null);
	return (
		<ListDetail
			list={
				<>
					{wide ? (
						<PageHeader title="Memories" actions={<IconButton icon="add" label="New memory" />} />
					) : null}
					{memories.map((name) => (
						<Row
							key={name}
							title={name}
							detail="Pinned, 13h"
							end="next"
							selected={wide && name === shown}
							onPress={() => setOpen(name)}
						/>
					))}
				</>
			}
			detail={
				shown ? (
					<>
						<PageHeader
							title={shown}
							back={wide ? undefined : { label: 'Memories', onPress: () => setOpen(null) }}
						/>
						<Text reading>
							<p>Scenes rotate every 20 minutes. Each station has its own folder of artwork.</p>
						</Text>
					</>
				) : null
			}
		/>
	);
}

const settings = [
	{ id: 'general', label: 'General', group: 'This device' },
	{ id: 'terminal', label: 'Terminal', group: 'This device' },
	{ id: 'bots', label: 'Bots', group: 'This server', count: 3 },
	{ id: 'remote', label: 'Remote access', group: 'This server' },
];

function SidebarDemo() {
	const [place, setPlace] = useState<string | null>('terminal');
	const [text, setText] = useState('');
	const [size, setSize] = useState('14');
	const [copy, setCopy] = useState(true);
	const found = settings.filter((each) => each.label.toLowerCase().includes(text.toLowerCase()));
	return (
		<SidebarPage
			title="Settings"
			places={found}
			place={place}
			onPlace={setPlace}
			search={
				<Search label="Search Rainy settings" hint="Search settings" value={text} onChange={setText} count={found.length} />
			}
			instead={
				text && found.length === 0
					? { title: 'Search results', content: <EmptyState text="No settings match." /> }
					: undefined
			}
		>
			{() => (
				<Form>
					<Choice
						label="Font size"
						value={size}
						onChange={setSize}
						options={['12', '13', '14', '16'].map((value) => ({ value, label: value }))}
					/>
					<SwitchRow label="Copy on select" checked={copy} onChange={setCopy} />
				</Form>
			)}
		</SidebarPage>
	);
}

function HeadersDemo() {
	const [tab, setTab] = useState('profile');
	return (
		<Page
			header={
				<>
					<EntityHeader
						name="Rainy"
						avatar={<Avatar name="Rainy" status="done" />}
						status="Idle"
						actions={<IconButton icon="search" label="Search" />}
					/>
					<Tabs
						places={places.slice(0, 3).map((each) => (each.id === 'memories' ? { ...each, count: 12 } : each))}
						place={tab}
						onPlace={setTab}
						label="Places"
					/>
				</>
			}
		>
			<PageHeader
				title="Station scenes"
				back={{ label: 'Memories', onPress: nothing }}
				actions={<MenuButton icon="more" label="Memory" items={menuItems} />}
			/>
			<PageHeader title="Bots" actions={<Button kind="primary">New bot</Button>} />
			<PlaceRows places={places} place="profile" onPlace={nothing} />
		</Page>
	);
}

const grid = '160px 80px';

function RowsDemo() {
	const [pressed, setPressed] = useState('Browse files');
	return (
		<Page header={<PageHeader title="Rows" />}>
			<Body>
				<Section title="Marks">
					<Row title="A dot" mark={<StatusDot status="done" />} end="next" onPress={nothing} />
					<Row title="An icon" mark={<Icon of={Folder} />} end="next" onPress={nothing} />
					<Row title="A trailing value" value="Today 18:00" end="choose" onPress={nothing} />
				</Section>
				<Section title="Selection">
					{['Browse files', 'Open a terminal'].map((title) => (
						<Row
							key={title}
							title={title}
							detail="Press to select"
							selected={pressed === title}
							onPress={() => setPressed(title)}
						/>
					))}
					<Row
						title="Desktop"
						off="The machine is stopped. Start it to open its desktop."
						mark={<Icon of={Bot} />}
						onPress={nothing}
						action={<Button kind="quiet">Start</Button>}
					/>
				</Section>
				<Section title="Columns">
					<ColumnHeads
						title="Name"
						mark
						columns={[{ label: 'Status' }, { label: 'Size', number: true }]}
						grid={grid}
					/>
					{['Nightly build', 'Station check'].map((title, index) => (
						<Row
							key={title}
							title={title}
							mark={<StatusDot status={index ? 'failed' : 'done'} />}
							detail={index ? 'Failed, 14h, 2.1 MB' : 'Done, 13h, 14 KB'}
							columns={[
								{ value: index ? 'Failed, 14h' : 'Done, 13h' },
								{ value: index ? '2.1 MB' : '14 KB', number: true },
							]}
							grid={grid}
						/>
					))}
				</Section>
				<Section title="Nothing to press">
					<Row title="A long title that has to be cut because it will not fit on one line" />
					<Row title="A long title that wraps because it is the content of the row itself" wrap />
				</Section>
			</Body>
		</Page>
	);
}

const listGrid = '140px 96px';

/** A list in a card: headings as wide as the card, and a switch pressed apart from its row. */
function ListCardDemo() {
	const [on, setOn] = useState<Record<string, boolean>>({ 'Nightly build': true, 'Tidy branches': false });
	const [opened, setOpened] = useState('nothing');
	return (
		<Page header={<PageHeader title="Automations" />}>
			<Body>
				{/* The page names the list, so the section does not name it again. */}
				<Section>
					<Form card label="Automations">
						<ColumnHeads
							title="Automation"
							columns={[{ label: 'Last run' }, { label: 'Next run' }]}
							grid={listGrid}
							mark
							end="next"
							action={36}
						/>
						{Object.entries(on).map(([name, checked]) => (
							<Row
								key={name}
								title={name}
								detail={checked ? 'Done · Next Today 18:00' : 'Never run'}
								mark={<Icon of={GitBranch} />}
								columns={[{ value: checked ? 'Done' : 'Never run' }, { value: checked ? 'Today 18:00' : '—' }]}
								grid={listGrid}
								action={
									<Switch
										label={`${name} enabled`}
										checked={checked}
										onChange={(next) => setOn((now) => ({ ...now, [name]: next }))}
									/>
								}
								end="next"
								onPress={() => setOpened(name)}
							/>
						))}
						<CardPart help={`Opened: ${opened}`} />
					</Form>
				</Section>
			</Body>
		</Page>
	);
}

function TreeDemo() {
	const [open, setOpen] = useState(true);
	return (
		<Page header={<PageHeader title="Tree" />}>
			<div role="tree" aria-label="Files">
				<TreeRow level={0} label="src" icon={<Icon of={Folder} />} expanded={open} onToggle={() => setOpen(!open)} />
				{open ? (
					<>
						<TreeRow level={1} label="workspace" icon={<Icon of={Folder} />} expanded={false} onToggle={nothing} />
						<TreeRow level={1} label="App.tsx" icon={<Icon of={File} />} selected onPress={nothing} value="M" />
						{[2, 3, 4, 5, 6].map((level) => (
							<TreeRow key={level} level={level} label={`level ${level}`} icon={<Icon of={File} />} onPress={nothing} />
						))}
					</>
				) : null}
			</div>
		</Page>
	);
}

const viewItems = (view: string, onView: (view: string) => void): MenuItem[] => [
	{ id: 'chat', label: 'Chat', checked: view === 'chat', onSelect: () => onView('chat') },
	{ id: 'configure', label: 'Configure', checked: view === 'configure', onSelect: () => onView('configure') },
	{ id: 'disable', label: 'Disable bot', line: true, onSelect: nothing },
];

const menuItems: MenuItem[] = [
	{ id: 'rename', label: 'Rename', icon: Pencil, shortcut: 'F2', onSelect: nothing },
	{ id: 'copy', label: 'Copy path', icon: Copy, onSelect: nothing },
	{ id: 'delete', label: 'Delete…', icon: Trash2, danger: true, onSelect: nothing },
	{ id: 'branch', label: 'New branch', icon: GitBranch, off: 'There is nothing committed yet.', onSelect: nothing },
];

/** A popup with content of its own, joined to its button like a menu (rule 54). */
function PopupDemo() {
	const [open, setOpen] = useState(false);
	const [join, setJoin] = useState<string | null>(null);
	const button = useRef<HTMLButtonElement>(null);
	const body = useRef<HTMLDivElement>(null);
	return (
		<>
			<Button
				ref={button}
				className="tds-joined"
				aria-haspopup="dialog"
				aria-expanded={open}
				data-open={join ?? undefined}
				onClick={() => setOpen(!open)}
			>
				More status
			</Button>
			<Popup
				open={open}
				onClose={() => setOpen(false)}
				anchor={button}
				title="More status"
				width={260}
				focus={() => body.current}
				onJoin={setJoin}
			>
				<div ref={body} tabIndex={-1}>
					<Row title="Server load" value="CPU 11%" />
					<Row title="Devices" value="2 devices" />
				</div>
			</Popup>
		</>
	);
}

const shells: MenuItem[] = [
	{ id: 'system', label: 'System default', group: 'System default', onSelect: nothing },
	{ id: 'bash', label: 'Bash', detail: "Your account's shell", group: 'Discovered on this server', onSelect: nothing },
	...['dash', 'Zsh', 'fish', 'tcsh', 'ksh'].map((label) => ({
		id: label,
		label,
		detail: 'Found in /etc/shells',
		group: 'Discovered on this server',
		onSelect: nothing,
	})),
	{ id: 'work', label: 'Work', mark: '🛠', group: 'Custom profiles', onSelect: nothing },
];

/** A menu given its button rather than drawing one, long enough to search (rules 27 and 29). */
function PlainButtonMenuDemo() {
	const [open, setOpen] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	return (
		<>
			<Button ref={button} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
				New terminal with profile
			</Button>
			<Menu open={open} onClose={() => setOpen(false)} anchor={button} label="New terminal with profile" items={shells} />
		</>
	);
}

function MenusDemo() {
	const row = useContextMenu();
	const [view, setView] = useState('chat');
	return (
		<Page
			header={
				<PageHeader title="Menus" actions={<MenuButton icon="more" label="Page" items={menuItems} />} />
			}
		>
			<Actions>
				<MenuButton label="Actions" items={menuItems} />
				<MenuButton label="View" items={viewItems(view, setView)} />
				<PopupDemo />
				<PlainButtonMenuDemo />
			</Actions>
			<div {...row.handlers}>
				<Row title="Right-click or hold me" detail="The same menu, at the pointer" onPress={nothing} selected={row.at !== null} />
			</div>
			<ContextMenu at={row.at} items={menuItems} label="Row" onClose={row.close} />
			<Row title="With its own button" onPress={nothing} action={<MenuButton icon="more" label="Row" items={menuItems} />} />
		</Page>
	);
}

const models: Option[] = ['Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5', 'Fable 5.2'].map((label) => ({
	value: label,
	label,
	group: 'Claude',
}));
for (const label of ['GPT one', 'GPT two', 'GPT three', 'GPT four', 'GPT five'])
	models.push({ value: label, label, group: 'OpenAI' });

function FieldsDemo() {
	const [name, setName] = useState('Rainy');
	const [address, setAddress] = useState('not a url');
	const [notes, setNotes] = useState('Keep the stations tidy.\nAsk before deleting.');
	const [size, setSize] = useState('14');
	const [shell, setShell] = useState('zsh');
	const [model, setModel] = useState('Opus 5.5');
	const [copy, setCopy] = useState(true);
	const [sync, setSync] = useState(false);
	return (
		<Page header={<PageHeader title="Fields" />}>
			<Form>
				<Field label="Name" value={name} onChange={setName} />
				<Field
					label="Address"
					name="address"
					value={address}
					onChange={setAddress}
					error="Start the address with https://"
					retry={nothing}
				/>
				<Field label="Instructions" rows={3} value={notes} onChange={setNotes} help="Read at the start of every session." />
				<Field
					label="Font size"
					value={size}
					onChange={setSize}
					range={{ min: 8, max: 32, step: 1 }}
					help="From 8 to 32 points."
				/>
				<Choice
					label="Shell"
					value={shell}
					onChange={setShell}
					options={[
						{ value: 'zsh', label: 'zsh' },
						{ value: 'bash', label: 'bash' },
						{ value: 'fish', label: 'fish', off: 'Not installed.' },
					]}
				/>
				<Choice label="Model" value={model} onChange={setModel} options={models} />
				<Choice label="Region" value={null} onChange={nothing} options={[]} error="Choose a region." />
				<SwitchRow label="Copy on select" checked={copy} onChange={setCopy} />
				<SwitchRow
					label="Bell"
					checked
					onChange={nothing}
					error="Still on. The server is offline, so it was not turned off."
				/>
				<SwitchRow label="Sync" checked={sync} onChange={setSync} off="Sign in to use this." />
			</Form>
		</Page>
	);
}

function SettingsCardDemo() {
	const [size, setSize] = useState('14');
	const [shell, setShell] = useState('zsh');
	const [name, setName] = useState('Rainy');
	const [notes, setNotes] = useState(
		'Keep the stations tidy.\nAsk before deleting.',
	);
	const [copy, setCopy] = useState(true);
	const [bell, setBell] = useState(false);
	const [find, setFind] = useState('');
	const [key, setKey] = useState('Enter');
	const [asking, setAsking] = useState(false);
	const [language, setLanguage] = useState('en');
	return (
		<Page header={<PageHeader title="Settings card" />}>
			<Section title="Terminal">
				<Form card label="Terminal">
					<SwitchRow
						label="Copy on select"
						detail="Copies what you select as soon as you let go."
						checked={copy}
						onChange={setCopy}
					/>
					<SwitchRow label="Bell" checked={bell} onChange={setBell} />
					<Choice
						label="Shell"
						help="Starts in every new terminal."
						value={shell}
						onChange={setShell}
						options={[
							{ value: 'zsh', label: 'zsh' },
							{ value: 'bash', label: 'bash' },
						]}
					/>
					<Field
						label="Font size"
						value={size}
						onChange={setSize}
						range={{ min: 8, max: 32, step: 1 }}
						help="From 8 to 32 points."
					/>
				</Form>
			</Section>
			<Section title="Dictation">
				<Form card label="Dictation">
					<Choice
						label="Microphone"
						value=""
						onChange={nothing}
						options={[{ value: '', label: 'System default' }]}
						off="Microphone access has not been granted yet. Allow access to choose a microphone."
						action={{ label: 'Allow access', onClick: () => setAsking(true), busy: asking }}
					/>
					<Field
						label="Language"
						value={language}
						onChange={setLanguage}
						help="Leave it empty to detect the language."
						action={{ label: 'Detect', onClick: () => setLanguage('') }}
					/>
				</Form>
			</Section>
			<Section title="Bot">
				<Form card label="Bot">
					<Field
						label="Name"
						value={name}
						onChange={setName}
						help="Shown on its tab."
					/>
					<Field
						label="Instructions"
						rows={3}
						value={notes}
						onChange={setNotes}
						help="Read at the start of every session."
					/>
					<Field label="Notes" rows={2} value={notes} onChange={setNotes} />
					<CardPart label="Launch text" help="Typed into the terminal when it starts.">
						<Code>{'rainy --station lofi'}</Code>
					</CardPart>
					<CardPart label="Then" help="A choice inside a sentence shows only its box.">
						<span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
							Press
							<Choice
								bare
								label="Key to press"
								value={key}
								onChange={setKey}
								options={[
									{ value: 'Enter', label: 'Enter' },
									{ value: 'Tab', label: 'Tab' },
									{ value: 'Escape', label: 'Escape' },
								]}
							/>
						</span>
					</CardPart>
				</Form>
			</Section>
			<Section title="Stations">
				<Form card label="Stations">
					<Search label="Search stations" value={find} onChange={setFind} count={0} />
					<EmptyState text="No stations yet." action={{ label: 'Add station', kind: 'outlined', onPress: nothing }} />
				</Form>
			</Section>
			<Section title="Behaviour">
				<Form card label="Behaviour">
					<SwitchRow
						label="Investigate failures"
						detail="Starts a session to find out why a run failed."
						checked={copy}
						onChange={setCopy}
					/>
					<SwitchRow
						label="Remember rules"
						detail="Keeps each rule you give it."
						checked={!bell}
						onChange={(on) => setBell(!on)}
					/>
				</Form>
			</Section>
			<Section title="Command">
				<Form card label="Command">
					<CardPart label="Runs" help="Typed into its terminal on each run.">
						<Code>{'npm run deploy -- --dry-run'}</Code>
					</CardPart>
				</Form>
			</Section>
			<Section title="Delete">
				<Form card label="Delete">
					<Row
						title="Delete this bot"
						detail="Ends its session and removes its history."
						wrap
						action={
							<Button kind="danger" onClick={nothing}>
								Delete…
							</Button>
						}
					/>
				</Form>
			</Section>
		</Page>
	);
}

/** A card beside a list: the pane is narrow in a wide page, so each control sits under its label. */
function CardPaneDemo() {
	const [name, setName] = useState('Deploy');
	const [shell, setShell] = useState('zsh');
	const [keys, setKeys] = useState('Ctrl+D');
	const [ask, setAsk] = useState(true);
	const macros = ['Deploy', 'Rebase', 'Tail logs'];
	return (
		<Page panes header={<PageHeader title="Macros" />}>
			<ListDetail
				list={macros.map((each) => (
					<Row key={each} title={each} detail="3 steps" selected={each === 'Deploy'} onPress={nothing} />
				))}
				detail={
					<Section title="Macro">
						<Form card label="Macro">
							<Field label="Name" value={name} onChange={setName} help="Shown in the Command bar." />
							{/* No help: one line with room, and still under its label in a narrow pane. */}
							<Field label="Keys" value={keys} onChange={setKeys} />
							<Choice
								label="Shell"
								help="Runs the macro."
								value={shell}
								onChange={setShell}
								options={[
									{ value: 'zsh', label: 'zsh' },
									{ value: 'bash', label: 'bash' },
								]}
							/>
							<SwitchRow label="Ask first" detail="Shows the text before it is typed." checked={ask} onChange={setAsk} />
							<Row title="Delete macro" detail="It is removed from every device." action={<Button kind="danger">Delete…</Button>} />
						</Form>
					</Section>
				}
			/>
		</Page>
	);
}

function FormDemo() {
	const [name, setName] = useState('');
	const [wrong, setWrong] = useState(false);
	return (
		<Page header={<PageHeader title="New trigger" back={{ label: 'Triggers', onPress: nothing }} />}>
			<Form
				submit="Create trigger"
				onSubmit={() => {
					setWrong(!name);
					return name ? undefined : 'name';
				}}
			>
				<Field
					label="Name"
					name="name"
					value={name}
					onChange={setName}
					error={wrong && !name ? 'Name the trigger so you can find it.' : undefined}
				/>
			</Form>
		</Page>
	);
}

function SearchDemo() {
	const [text, setText] = useState('');
	const [filter, setFilter] = useState('all');
	const found = memories.filter((name) => name.toLowerCase().includes(text.toLowerCase()));
	return (
		<Page header={<PageHeader title="Search" />}>
			<Search label="Search memories" value={text} onChange={setText} count={found.length} />
			<FilterStrip
				label="Show"
				value={filter}
				onChange={setFilter}
				options={[
					{ value: 'all', label: 'All' },
					{ value: 'pinned', label: 'Pinned' },
					{ value: 'mine', label: 'Written by you' },
				]}
			/>
			{found.map((name) => (
				<Row key={name} title={name} mark={<Icon of={File} />} end="next" onPress={nothing} />
			))}
			{found.length === 0 ? (
				<EmptyState text="No memories match." action={{ label: 'Clear search', kind: 'outlined', onPress: () => setText('') }} />
			) : null}
		</Page>
	);
}

function ButtonsDemo() {
	const [view, setView] = useState('chat');
	const [sidebar, setSidebar] = useState(true);
	return (
		<Page
			header={
				<PageHeader
					title="Buttons"
					actions={
						<>
							<IconButton icon="search" label="Search" shortcut="Ctrl+F" />
							<IconButton icon="add" label="New memory" />
							<SidebarToggle open={sidebar} onClick={() => setSidebar(!sidebar)} />
						</>
					}
				/>
			}
		>
			<Actions>
				<Button kind="primary">Create trigger</Button>
				<Button>Run now</Button>
				<Button kind="danger">Delete…</Button>
				<Button kind="quiet">Learn more</Button>
			</Actions>
			<Actions>
				<Button kind="primary" icon={Plus}>
					New bot
				</Button>
				<Button busy>Saving</Button>
				<Button off>Not ready</Button>
				<Button kind="danger-filled">Delete</Button>
			</Actions>
			<Actions>
				<Button pressed={view === 'chat'} onClick={() => setView('chat')}>
					Chat
				</Button>
				<Button pressed={view === 'configure'} onClick={() => setView('configure')}>
					Configure
				</Button>
				<SidebarToggle open={false} />
				<SidebarToggle open side="leading" label="Toggle folders" />
			</Actions>
		</Page>
	);
}

/** Asks from inside the surface, so the question is dark too. */
function DarkDelete() {
	const ask = useConfirm();
	return (
		<Button
			kind="danger"
			onClick={() => void ask({ title: 'Delete Rainy?', body: 'Its memories are deleted with it.', verb: 'Delete' })}
		>
			Delete…
		</Button>
	);
}

/** A screen held dark in a workspace with no light theme, with the menu and question it opens. */
function DarkDemo() {
	const [copy, setCopy] = useState(true);
	const [name, setName] = useState('Nightly report');
	const [view, setView] = useState('chat');
	return (
		<Dark>
			<Page header={<PageHeader title="Dark surface" actions={<MenuButton label="View" items={viewItems(view, setView)} />} />}>
				<Section title="Behaviour">
					<Form card label="Behaviour">
						<SwitchRow label="Copy on select" detail="Selecting text copies it." checked={copy} onChange={setCopy} />
						<Field label="Name" value={name} onChange={setName} />
					</Form>
				</Section>
				<Actions>
					<DarkDelete />
				</Actions>
			</Page>
		</Dark>
	);
}

/** A place to start (rule 20): one column as wide as the pane, a heading, then cards whose starts are rows. */
function LaunchDemo() {
	const [busy, setBusy] = useState(false);
	return (
		<Dark>
			<Launch title="Start Project 1" aside="On build-server">
				<Section>
					<Form card label="Ways to start">
						<Row
							mark={<Icon of={FolderOpen} />}
							title="Open a folder"
							detail="Choose this project's root folder on the server."
							disabled={busy}
							onPress={() => setBusy(true)}
						/>
						<Row
							mark={<Icon of={House} />}
							title="Home directory"
							detail="Work in the home directory, with no root folder."
							disabled={busy}
							onPress={() => setBusy(true)}
						/>
						<Row mark={<Icon of={Plus} />} title="New terminal" value={<Shortcut keys="⌘T" />} onPress={() => setBusy(false)} />
					</Form>
				</Section>
				<Section title="Recent projects">
					<Form card label="Recent projects">
						{['terminay', 'quackui', 'infrastructure'].map((name) => (
							<Row
								key={name}
								mark={<Icon of={Folder} />}
								title={name}
								detail={`/home/me/Projects/${name}`}
								onPress={nothing}
								action={<Button kind="quiet">Forget</Button>}
							/>
						))}
					</Form>
				</Section>
			</Launch>
		</Dark>
	);
}

/** A product dialog of its own, with three buttons in `DialogActions`: they end on the verb and wrap there. */
function UpdateDialog({ open, onClose }: { open: boolean; onClose: (said: string) => void }) {
	const { narrow } = useRoot();
	useOnlyOverlay(open, () => onClose('Later'));
	if (!open) return null;
	return (
		<Layer>
			<div className="tds-scrim" data-dim="" onPointerDown={() => onClose('Later')} />
			<div
				className="tds-dialog"
				role="dialog"
				aria-modal="true"
				aria-label="Update ready"
				data-wide={narrow ? undefined : ''}
			>
				<h2>Terminay 4.2 is ready</h2>
				<p>Restarting keeps your terminals running.</p>
				<DialogActions>
					<Button onClick={() => onClose('Opened release page')}>Open release page</Button>
					<Button onClick={() => onClose('Later')}>Later</Button>
					<Button kind="primary" onClick={() => onClose('Restarted')}>
						Restart to update
					</Button>
				</DialogActions>
			</div>
		</Layer>
	);
}

function DialogsDemo() {
	const [open, setOpen] = useState(false);
	const [asking, setAsking] = useState(false);
	const [panels, setPanels] = useState('move');
	const [answer, setAnswer] = useState('');
	const [update, setUpdate] = useState(false);
	const ask = useConfirm();
	return (
		<Page header={<PageHeader title="Confirm" />}>
			<Actions>
				<Button kind="danger" onClick={() => setOpen(true)}>
					Delete recording…
				</Button>
				<MenuButton
					label="From a menu"
					items={[
						{
							id: 'delete',
							label: 'Delete bot…',
							danger: true,
							onSelect: async () => {
								const yes = await ask({
									title: 'Delete Rainy?',
									body: 'Its memories and 12 sessions are deleted with it.',
									verb: 'Delete',
								});
								setAnswer(yes ? 'Deleted' : 'Kept');
							},
						},
					]}
				/>
				<Button kind="danger" onClick={() => setAsking(true)}>
					Delete worktree…
				</Button>
				<Button onClick={() => setUpdate(true)}>Update ready…</Button>
				<Button
					onClick={async () => {
						const given = await askChoice({
							title: 'Save changes to notes.txt?',
							body: 'Closing discards the edits you have not saved.',
							verb: 'Save',
							other: 'Discard',
							danger: false,
						});
						setAnswer({ verb: 'Saved', other: 'Discarded', cancel: 'Kept' }[given]);
					}}
				>
					Close unsaved file…
				</Button>
			</Actions>
			<Text>
				<span role="status">{answer}</span>
			</Text>
			<Confirm
				open={asking}
				title="Delete feat/open-path?"
				body="Permanently deletes this folder, with any uncommitted, untracked and unmerged changes."
				verb="Delete"
				onAnswer={(yes) => {
					setAsking(false);
					setAnswer(yes ? `Deleted, panels: ${panels}` : 'Kept');
				}}
			>
				<Choice
					label="Its 2 panels"
					value={panels}
					options={[
						{ value: 'move', label: 'Move to General', detail: 'Terminals keep running.' },
						{ value: 'close', label: 'Close them', detail: 'Stops anything running in them.' },
					]}
					onChange={setPanels}
					help={panels === 'close' ? '1 terminal has a process running. Closing stops it.' : undefined}
				/>
			</Confirm>
			<Confirm
				open={open}
				title="Delete Nightly build, 4m 12s?"
				body="The recording is gone for good."
				verb="Delete"
				onAnswer={(yes) => {
					setOpen(false);
					setAnswer(yes ? 'Deleted' : 'Kept');
				}}
			/>
			<UpdateDialog
				open={update}
				onClose={(said) => {
					setUpdate(false);
					setAnswer(said);
				}}
			/>
		</Page>
	);
}

function ToastButton() {
	const toast = useToast();
	const [gone, setGone] = useState(false);
	const [told, setTold] = useState(false);
	return (
		<Row
			title="Station scenes"
			detail={told ? 'Removed, and the server was told' : gone ? 'Removed, not yet sent' : 'In this list'}
			action={
				<Button
					kind="quiet"
					onClick={() => {
						setGone(true);
						setTold(false);
						toast({
							text: 'Station scenes removed.',
							undo: () => setGone(false),
							done: () => setTold(true),
						});
					}}
				>
					Remove
				</Button>
			}
		/>
	);
}

function ToastDemo() {
	return (
		<Page header={<PageHeader title="Toast" />}>
			<ToastButton />
		</Page>
	);
}

function NotificationsDemo() {
	const [gone, setGone] = useState<string[]>([]);
	const dismiss = (id: string) => () => setGone((now) => [...now, id]);
	return (
		<Page header={<PageHeader title="Notifications" />}>
			{(Object.keys(NOTIFICATION_CATEGORIES) as NotificationRowCategory[])
				.filter((category) => !gone.includes(category))
				.map((category) => (
					<NotificationRow
						key={category}
						category={category}
						headline={NOTIFICATION_CATEGORIES[category].label}
						age="4m"
						source="deploy"
						message="terminay"
						name={category}
						onPress={() => {}}
						onDismiss={dismiss(category)}
					/>
				))}
			{gone.includes('failed') ? null : (
				<NotificationRow
					category="run"
					outcome="failed"
					headline="CI failed"
					age="9m"
					source="deploy"
					message="The smoke tests could not reach api.internal after four attempts, so the release was rolled back and the old one is running again. Nothing needs doing until the network is fixed."
					name="failed run"
					onPress={() => {}}
					onDismiss={dismiss('failed')}
				/>
			)}
			{gone.includes('saved') ? null : (
				<NotificationRow
					category="file"
					headline="File saved"
					age="40m"
					source="rack.html"
					problem="Moved or deleted"
					name="rack.html"
					actions={[{ id: 'reveal', label: 'Show in Finder', onSelect: () => {} }]}
					onDismiss={dismiss('saved')}
				/>
			)}
		</Page>
	);
}

function StatusDemo() {
	return (
		<Page header={<PageHeader title="Status" />}>
			{(Object.keys(STATUSES) as StatusName[]).map((status) => (
				<Row key={status} title={STATUSES[status]} detail="4m" mark={<StatusDot status={status} />} />
			))}
			<Row title="In a workspace tab" detail="A solid dot" mark={<StatusDot status="working" solid />} />
			<Text>
				<Status status="working" detail="4m 12s" />
			</Text>
			<Text>
				<Avatar name="Rainy" status="done" />
			</Text>
		</Page>
	);
}

function StatesDemo() {
	return (
		<Page header={<PageHeader title="States" />}>
			<Banner
				mark={<StatusDot status="failed" />}
				title="Cannot reach the container engine."
				detail="Files are safe. Start the engine, then try again."
				action={{ label: 'Try again', onPress: nothing }}
				technical="connect ENOENT /var/run/docker.sock"
				role="alert"
			/>
			<Banner
				mark={<StatusDot status="offline" />}
				title="build-server is offline."
				detail="Showing 12:04. Trying again."
			/>
			<Banner
				title="notes.txt changed on disk while you had unsaved edits."
				action={{ label: 'Reload from disk', onPress: nothing }}
				second={{ label: 'Keep local edits', onPress: nothing }}
				role="alert"
			/>
			<Banner mark={<StatusDot status="done" />} title="Bot image ready" onPress={nothing} onDismiss={nothing} />
			<Banner mark={<StatusDot status="working" />} title="Installing the browser and everything a bot needs to use it on its own desktop" onPress={nothing} />
			<Banner title="Image build failed" onPress={nothing} />
			<Section title="Empty">
				<EmptyState text="No triggers yet." action={{ label: 'New trigger', onPress: nothing }} />
			</Section>
			<Section title="Loading">
				<Placeholder rows={3} two mark waitingFor="Waiting for build-server." />
			</Section>
			<Section title="Progress">
				<Banner
					title="Loading window"
					detail="1.2 MB of 3 MB"
					progress={{ value: 1.2, max: 3, label: 'Loading window' }}
					action={{ label: 'Stop', onPress: nothing }}
				/>
				<Progress value={2} max={3} label="Sending 2 files" />
				<Banner
					mark={<StatusDot status="stopped" />}
					title="Loading stopped"
					detail="1.2 MB of 3 MB arrived."
					action={{ label: 'Load again', onPress: nothing }}
				/>
			</Section>
		</Page>
	);
}

function TerminalDemo() {
	const [size, setSize] = useState(240);
	return (
		<Page header={<PageHeader title="Terminals" />}>
			<div className="ks-terminal">
				{'~/terminay $ npm run build\nbuilt in 4.1s\n~/terminay $ '}
				<LostStrip since="12:04" onRetry={nothing} />
			</div>
			<div className="ks-terminal">
				{'~/terminay $ tail -f build.log\nwaiting for changes\n'}
				<LostStrip since="12:04" detail="The server did not answer." onRetry={nothing} />
			</div>
			<KeyStrip
				keys={['Esc', 'Tab', 'Ctrl', '←', '↑', '↓', '→', 'Home', 'End'].map((label) => ({
					id: label,
					label,
					pressed: label === 'Ctrl' ? true : undefined,
				}))}
				onKey={nothing}
			/>
			<div className="ks-split" style={{ gridTemplateColumns: `${size}px 1px minmax(0, 1fr)` }}>
				<SplitPane focused>
					<div className="ks-terminal">left</div>
				</SplitPane>
				<Divider label="Resize panes" value={size} min={80} max={600} onMove={setSize} />
				<SplitPane>
					<div className="ks-terminal">right</div>
				</SplitPane>
			</div>
		</Page>
	);
}

const firstLines = Array.from({ length: 60 }, (_, index) => `line ${index + 1}`);

function ContentDemo() {
	const [lines, setLines] = useState(firstLines);
	return (
		<Page header={<PageHeader title="Long content" />}>
			<Section title="Code">
				<Code>
					{"const path = '/a/very/long/path/that/keeps/going/until/it/does/not/fit/on/a/phone/screen/at/all.ts';"}
				</Code>
			</Section>
			<Section title="Log">
				<Actions>
					<Button onClick={() => setLines([...lines, `line ${lines.length + 1}`])}>Add a line</Button>
				</Actions>
				<Log label="Build" lines={lines} />
			</Section>
			<Section title="Changes">
				<Diff
					lines={[
						{ kind: 'same', number: 1, text: 'export function edge(width: number) {' },
						{ kind: 'removed', number: 2, text: '  return 20;' },
						{ kind: 'added', number: 2, text: '  return width < 600 ? 16 : 24;' },
						{ kind: 'same', number: 3, text: '}' },
					]}
				/>
			</Section>
			<Section title="Table">
				<Table
					caption="Sessions"
					title="name"
					columns={[
						{ key: 'name', label: 'Name' },
						{ key: 'status', label: 'Status' },
						{ key: 'size', label: 'Size', number: true },
					]}
					rows={[
						{ name: 'Nightly build', status: 'Done', size: '14 KB' },
						{ name: 'Station check', status: 'Failed', size: '2.1 MB' },
					]}
				/>
			</Section>
		</Page>
	);
}

function ChatDemo() {
	const [text, setText] = useState('');
	const [sent, setSent] = useState(['Tidy the stations.']);
	return (
		<Page
			panes
			header={<PageHeader title="Chat" back={{ label: 'Bots', onPress: nothing }} />}
		>
			<div className="tds-body tds-pane">
				{sent.map((message) => (
					<div key={message}>
						<Message mine>{message}</Message>
						<Message>I moved 12 scenes into their station folders.</Message>
					</div>
				))}
			</div>
			<Composer
				label="Message Rainy"
				value={text}
				onChange={setText}
				extras={<IconButton icon="add" label="Attach" />}
				onSend={() => {
					if (text.trim()) setSent([...sent, text]);
					setText('');
				}}
			/>
		</Page>
	);
}

const now = Date.UTC(2026, 10, 30, 12);

function FormatDemo() {
	const time = (hours: number) => now + hours * 3_600_000;
	const utc = { now, timeZone: 'UTC' };
	return (
		<Page header={<PageHeader title="Sizes and times" />}>
			<Section title="Sizes">
				<Row title="formatSize" value={[512, 1434, 39_845_888].map(formatSize).join(', ')} />
			</Section>
			<Section title="Times">
				<Row title="formatAgo" value={[-0.005, -0.07, -13, -150, -1200].map((at) => formatAgo(time(at), utc)).join(', ')} />
				<Row title="formatWhen" value={[6, 24, 480].map((at) => formatWhen(time(at), utc)).join(', ')} />
				<Row title="formatDuration" value={[42_000, 252_000, 4_800_000].map(formatDuration).join(', ')} />
				<Row title="formatDate" value={formatDate(time(-10_000), utc)} />
				<Row title="formatFull" value={formatFull(now, utc)} />
				<Row title="cutPath" value={cutPath('/var/lib/projects/terminay/src/App.tsx', 24)} />
			</Section>
		</Page>
	);
}

const fleet: { name: string; status: StatusName; detail: string; next: string }[] = [
	{ name: 'Bird', status: 'working', detail: 'claude · Sonnet', next: 'Today 18:00' },
	{ name: 'Station check', status: 'needs-you', detail: 'codex · GPT', next: 'Mon 09:00' },
	{ name: 'Nightly build', status: 'stopped', detail: 'claude · Opus', next: 'None' },
];

const collectionSorts = [
	{ value: 'name', label: 'Name' },
	{ value: 'recent', label: 'Most recent' },
];

function CollectionDemoActions({
	groups,
	searching,
	onSearch,
	onToggleSearch,
}: {
	groups: FilterGroup[];
	searching: boolean;
	onSearch: () => void;
	onToggleSearch: () => void;
}) {
	const wide = usePageWide();
	const [opened, setOpened] = useState<'More' | 'Filter' | 'Display' | 'Sort' | null>(null);
	const [view, setView] = useState('grid');
	const [sort, setSort] = useState('name');
	const [finished, setFinished] = useState(true);
	const more = useRef<HTMLButtonElement>(null);
	const sortRow = useRef<HTMLButtonElement>(null);
	const returnToSort = useRef(false);
	useCollectionSearchShortcut(more, searching, onSearch, opened !== null);
	useLayoutEffect(() => {
		if (opened === 'Display' && returnToSort.current) {
			returnToSort.current = false;
			sortRow.current?.focus({ preventScroll: true });
		}
	}, [opened]);
	useLayoutEffect(() => {
		if (wide) setOpened(null);
	}, [wide]);

	const views = {
		value: view,
		onChange: setView,
		options: [
			{ value: 'grid', label: 'Grid', icon: LayoutGrid },
			{ value: 'list', label: 'List', icon: List },
			{ value: 'stack', label: 'Stack', icon: Rows3 },
			{ value: 'columns', label: 'Columns', icon: Columns3 },
		],
	};
	const showFinished = <SwitchRow label="Show finished" checked={finished} onChange={setFinished} />;
	if (wide) {
		return (
			<>
				<SearchToggle
					open={searching}
					onToggle={onToggleSearch}
					data={{ 'data-collection-search-trigger': '' }}
				/>
				<FilterMenu groups={groups} />
				<DisplayMenu views={views}>
					<Choice label="Sort" value={sort} onChange={setSort} options={collectionSorts} />
					{showFinished}
				</DisplayMenu>
				<Button kind="primary" icon={Plus}>New bot</Button>
			</>
		);
	}

	const close = () => setOpened(null);
	const fromMore = { anchor: more, onClose: close };
	return (
		<>
			<IconButton icon="add" label="New bot" kind="primary" />
			<IconButton
				ref={more}
				icon="more"
				label="More"
				data-collection-search-trigger=""
				aria-haspopup="menu"
				aria-expanded={opened !== null}
				onClick={() => setOpened(opened ? null : 'More')}
			/>
			<Menu
				open={opened === 'More'}
				onClose={close}
				anchor={more}
				label="More"
				items={[
					{ id: 'search', label: 'Search', icon: SearchIcon, shortcut: '/', onSelect: onSearch },
					{ id: 'filter', label: 'Filter', icon: ListFilter, onSelect: () => setOpened('Filter') },
					{ id: 'display', label: 'Display', icon: SlidersHorizontal, onSelect: () => setOpened('Display') },
				]}
			/>
			{opened === 'Filter' ? <FilterMenu groups={groups} from={fromMore} /> : null}
			{opened === 'Display' ? (
				<DisplayMenu views={views} from={fromMore}>
					<Row
						title="Sort"
						pressRef={sortRow}
						value={collectionSorts.find((option) => option.value === sort)?.label}
						end="choose"
						onPress={() => setOpened('Sort')}
					/>
					{showFinished}
				</DisplayMenu>
			) : null}
			<Menu
				open={opened === 'Sort'}
				onClose={close}
				anchor={more}
				label="Sort"
				items={collectionSorts.map((option) => ({
					id: option.value,
					label: option.label,
					checked: sort === option.value,
					onSelect: () => {
						setSort(option.value);
						returnToSort.current = true;
						setOpened('Display');
					},
				}))}
			/>
		</>
	);
}

function CollectionDemo() {
	const [text, setText] = useState('');
	const [searching, setSearching] = useState(false);
	const search = useRef<HTMLInputElement>(null);
	useLayoutEffect(() => {
		if (searching) search.current?.focus({ preventScroll: true });
	}, [searching]);
	const openSearch = () => {
		setSearching(true);
		search.current?.focus({ preventScroll: true });
	};
	const closeSearch = () => {
		search.current?.closest('.tds-page')
			?.querySelector<HTMLButtonElement>('[data-collection-search-trigger]')
			?.focus({ preventScroll: true });
		setSearching(false);
		setText('');
	};
	const toggleSearch = () => {
		if (searching) closeSearch();
		else openSearch();
	};
	const [tones, setTones] = useState<string[]>([]);
	const [folded, setFolded] = useState(false);
	const toggle = (tone: string) => setTones((now) => (now.includes(tone) ? now.filter((each) => each !== tone) : [...now, tone]));
	const names: Record<string, string> = { 'needs-you': 'Needs you', working: 'Working', stopped: 'Stopped' };
	const shown = fleet.filter((bot) => bot.name.toLowerCase().includes(text.toLowerCase()));
	return (
		<Page
			header={
				<PageHeader
					title="Bots"
					note={<CollectionCount total={shown.length} alert={{ label: '1 needs you', onPress: () => setTones(['needs-you']) }} />}
					actions={
						<CollectionDemoActions
							groups={[{
								id: 'status',
								label: 'Status',
								value: tones,
								onToggle: toggle,
								options: [
									{ value: 'needs-you', label: 'Needs you', count: 1 },
									{ value: 'working', label: 'Working', count: 1 },
									{ value: 'stopped', label: 'Stopped', count: 1 },
								],
							}]}
							searching={searching}
							onSearch={openSearch}
							onToggleSearch={toggleSearch}
						/>
					}
				/>
			}
		>
			<CollectionBar
				search={
					searching || text !== '' ? (
						<Search
							label="Search bots"
							value={text}
							onChange={setText}
							count={shown.length}
							inputRef={search}
							onClose={closeSearch}
							onKeyDown={(event) => {
								if (event.key === 'Escape') {
									event.stopPropagation();
									closeSearch();
								}
							}}
						/>
					) : null
				}
				chips={tones.map((tone) => ({ id: tone, label: names[tone] ?? tone, onRemove: () => toggle(tone) }))}
				onClear={() => setTones([])}
			/>
			<GroupHead
				kind="Server"
				name="This server"
				count={shown.length}
				summary="1 working"
				expanded={!folded}
				onFold={() => setFolded((now) => !now)}
			/>
			{folded ? null : (
				<CardGrid label="Bots">
					{shown.map((bot) => (
						<CollectionCard
							key={bot.name}
							mark={<Icon of={Bot} />}
							title={bot.name}
							detail={[bot.detail, `Next ${bot.next}`]}
							status={<Status status={bot.status} />}
							onPress={nothing}
							controls={<Button>Chat</Button>}
						/>
					))}
				</CardGrid>
			)}
		</Page>
	);
}

const TILES: { name: string; size: TileSize }[] = [
	{ name: 'Quick actions', size: 'wide' },
	{ name: 'Workflows', size: 'wide' },
	{ name: 'Agents', size: 'small' },
	{ name: 'Projects', size: 'small' },
	{ name: 'Notifications', size: 'tall' },
	{ name: 'Bots', size: 'small' },
	{ name: 'Pull requests', size: 'wide' },
];

function TilesDemo() {
	return (
		<Page header={<PageHeader title="Home" />}>
			<TileGrid sizes={TILES.map((tile) => tile.size)}>
				{(styles) =>
					TILES.map((tile, index) => (
						<section
							key={tile.name}
							data-tile={tile.size}
							style={{ ...styles[index], minWidth: 0, padding: '12px 16px', background: 'var(--tds-row)' }}
						>
							<p>{tile.name}</p>
							{index === 0 ? (
								<TileActions>
									{['New project', 'New bot', 'New automation', 'Command bar', 'Settings'].map((label) => (
										<Button key={label}>{label}</Button>
									))}
								</TileActions>
							) : null}
						</section>
					))
				}
			</TileGrid>
		</Page>
	);
}

export const entries: Entry[] = [
	{ id: 'entity', title: 'Entity page', group: 'Pages', components: ['EntityPage', 'ListDetail'], Demo: EntityDemo },
	{ id: 'sidebar', title: 'Sidebar page', group: 'Pages', components: ['SidebarPage'], Demo: SidebarDemo },
	{ id: 'headers', title: 'Headers and tabs', group: 'Pages', components: ['Page', 'PageHeader', 'EntityHeader', 'Tabs', 'PlaceRows'], Demo: HeadersDemo },
	{ id: 'form', title: 'Form', group: 'Pages', components: ['Form'], Demo: FormDemo },
	{ id: 'card', title: 'Settings card', group: 'Pages', components: ['Form', 'Section', 'CardPart'], Demo: SettingsCardDemo },
	{ id: 'card-pane', title: 'Settings card beside a list', group: 'Pages', components: ['Form', 'ListDetail'], Demo: CardPaneDemo },
	{ id: 'rows', title: 'Rows', group: 'Lists', components: ['Row', 'Section', 'ColumnHeads', 'Body'], Demo: RowsDemo },
	{ id: 'list-card', title: 'List in a card', group: 'Lists', components: ['Switch', 'Row', 'ColumnHeads'], Demo: ListCardDemo },
	{ id: 'tree', title: 'Tree', group: 'Lists', components: ['TreeRow'], Demo: TreeDemo },
	{ id: 'search', title: 'Search and filters', group: 'Lists', components: ['Search', 'FilterStrip'], Demo: SearchDemo },
	{
		id: 'collection',
		title: 'Collection page',
		group: 'Lists',
		components: ['CollectionBar', 'SearchToggle', 'FilterMenu', 'DisplayMenu', 'CollectionCount', 'ViewSwitch', 'GroupHead', 'CardGrid', 'CollectionCard'],
		Demo: CollectionDemo,
	},
	{ id: 'tiles', title: 'Tiles', group: 'Lists', components: ['TileGrid', 'TileActions'], Demo: TilesDemo },
	{ id: 'buttons', title: 'Buttons', group: 'Controls', components: ['Button', 'IconButton', 'SidebarToggle', 'Actions'], Demo: ButtonsDemo },
	{ id: 'fields', title: 'Fields', group: 'Controls', components: ['Field', 'Choice', 'SwitchRow'], Demo: FieldsDemo },
	{ id: 'menus', title: 'Menus', group: 'Controls', components: ['MenuButton', 'Menu', 'ContextMenu', 'Popup'], Demo: MenusDemo },
	{ id: 'confirm', title: 'Confirm', group: 'Controls', components: ['Confirm', 'ConfirmProvider', 'DesignRoot', 'DialogActions'], Demo: DialogsDemo },
	{ id: 'dark', title: 'Dark surface', group: 'Pages', components: ['Dark'], Demo: DarkDemo },
	{ id: 'launch', title: 'Launch page', group: 'Pages', components: ['Launch', 'Shortcut'], Demo: LaunchDemo },
	{ id: 'toast', title: 'Toast', group: 'Controls', components: [], Demo: ToastDemo },
	{ id: 'notifications', title: 'Notifications', group: 'Lists', components: ['NotificationRow'], Demo: NotificationsDemo },
	{ id: 'status', title: 'Status', group: 'States', components: ['Status', 'StatusDot', 'Avatar', 'Icon'], Demo: StatusDemo },
	{ id: 'states', title: 'Empty, loading, errors', group: 'States', components: ['Banner', 'EmptyState', 'Placeholder', 'Progress'], Demo: StatesDemo },
	{ id: 'terminals', title: 'Terminals', group: 'Content', components: ['LostStrip', 'KeyStrip', 'SplitPane', 'Divider'], Demo: TerminalDemo, ruled: false },
	{ id: 'content', title: 'Long content', group: 'Content', components: ['Code', 'Log', 'Diff', 'Table', 'Text'], Demo: ContentDemo },
	{ id: 'chat', title: 'Chat', group: 'Content', components: ['Message', 'Composer'], Demo: ChatDemo },
	{ id: 'format', title: 'Sizes and times', group: 'Content', components: [], Demo: FormatDemo },
];
