/**
 * Home's tabs.
 *
 * Home presents what it holds the way a project presents its panels: tabs in a
 * strip, that can be opened, closed, reordered, and arranged side by side. It
 * does so in a tab host of its own. A project's host holds server-owned panels
 * and closes them on the server; this one holds views that only this device
 * knows about, so it shares none of that lifecycle (ADR-0040). Closing a Home
 * tab never closes, stops, or deletes what the tab shows.
 *
 * Every tab stays rendered while another is in front, and Home itself, once
 * shown, stays mounted while a project is in front, so a half-written automation is still
 * there when the person comes back to it.
 */

import {
	Banner,
	Confirm,
	Dark,
	EmptyState,
	Form,
	Icon,
	Launch,
	Row,
	Section,
	Shortcut,
} from '@terminay/design-system';
import {
	type DockviewApi,
	DockviewReact,
	type DockviewReadyEvent,
	type IDockviewPanelHeaderProps,
	type IDockviewPanelProps,
} from 'dockview-react';
import {
	Bot,
	CircleDot,
	FileText,
	Film,
	GitPullRequest,
	Monitor,
	Search,
	SquareTerminal,
	Workflow,
	X,
} from 'lucide-react';
import {
	createContext,
	forwardRef,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
} from 'react';
import {
	AutomationDetailPanel,
	AutomationEditorPanel,
	AutomationRunPanel,
	type AutomationsData,
	AutomationsListPanel,
	type AutomationTabHost,
	type AutomationTabTarget,
	AutomationTerminalPanel,
} from './automations/AutomationPanels';
import type { AutomationForm } from './automations/automationsModel';
import { requestBotFocus } from './bots/botFocus';
import {
	type BotAttachmentTabTarget,
	type BotTabHost,
	type BotTabTarget,
	type BotTabView,
	botTabView,
} from './bots/botTabHost';
import {
	HOME_SECTION_ICONS,
	HomeView,
	type HomeViewProps,
	visibleHomeSections,
} from './HomeView';

/** The sections whose content the window composes. */
export type HomeComposedSection = Exclude<
	HomeSection,
	'automations' | 'bots' | 'recordings' | 'whatsNew'
>;

import {
	CompactDrawerEpochContext,
	CompactHomeContext,
} from './compact/CompactHomeContext';
import { HOME_SECTION_LABELS, type HomeSection } from './homeSection.ts';
import {
	defaultHomeTabTitle,
	HOME_TAB_COMPONENT,
	HOME_TAB_TAB_COMPONENT,
	type HomeBotAttachmentTarget,
	type HomeForgeItemTarget,
	type HomeTabDescriptor,
	homeTabId,
	homeTabSection,
	parseHomeTabId,
} from './homeTabs.ts';
import { watchHomeTabRows } from './homeTabStripWatch.ts';
import {
	recallDefaultHomeTab,
	recallHomeLayout,
	rememberHomeLayout,
} from './localViewState.ts';
import {
	RecordingReplayPanel,
	RecordingsListPanel,
	type RecordingTabHost,
} from './recordings/RecordingsPanels';
import { WhatsNewPanel } from './whatsNew/WhatsNewPanel';

type HomeTabParams = Readonly<{
	descriptor: HomeTabDescriptor;
	/** What a new automation starts from. Never restored. */
	form?: Partial<AutomationForm>;
}>;

/** What a pull request or issue tab may do to its tab. */
export type HomeForgeItemHost = Readonly<{
	setTitle: (title: string) => void;
}>;

/** What a message attachment's preview tab can ask of Home. */
export type HomeBotAttachmentHost = Readonly<{
	close: () => void;
	compact: boolean;
}>;

/** A server desktop tab in Home. */
export type HomeServerDesktopTarget = Extract<
	HomeTabDescriptor,
	Readonly<{ kind: 'server-desktop' }>
>;

/** What a server desktop tab knows of its tab, and may do to it. */
export type HomeServerDesktopHost = Readonly<{
	isVisible: boolean;
	/** Home draws no tab strip: the tab must offer its own way out. */
	compact: boolean;
	close: () => void;
	setTitle: (title: string) => void;
}>;

type HomeTabsContextValue = Readonly<{
	automations: AutomationsData;
	commandBarShortcutLabel?: string;
	dirtyIds: ReadonlySet<string>;
	isCompact: boolean;
	/** Whether Home is in front of the window's projects. */
	isActive: boolean;
	forceClose: (id: string, why?: string) => void;
	onOpenCommandBar: () => void;
	/** Open Settings at a category, such as `recording`. */
	onOpenSettings: (categoryId: string) => void;
	openSection: (section: HomeSection) => void;
	openTarget: (target: AutomationTabTarget, from?: string) => void;
	openRecording: (
		target: Readonly<{ serverId: string; recordingId: string }>,
		from?: string,
	) => void;
	openBot: (target: BotTabTarget, from?: string) => void;
	renderSection: (
		section: HomeComposedSection,
		isVisible: boolean,
	) => ReactNode;
	hiddenSections?: ReadonlySet<HomeSection>;
	renderBots: (host: BotTabHost) => ReactNode;
	renderBot: (
		target: Readonly<{ serverId: string; botId: string; view: BotTabView }>,
		host: BotTabHost,
	) => ReactNode;
	renderBotIcon?: (
		target: Readonly<{ serverId: string; botId: string }>,
	) => ReactNode;
	renderForgeItem?: (
		target: HomeForgeItemTarget,
		host: HomeForgeItemHost,
	) => ReactNode;
	renderServerDesktop?: (
		target: HomeServerDesktopTarget,
		host: HomeServerDesktopHost,
	) => ReactNode;
	openAttachment: (target: BotAttachmentTabTarget, from?: string) => void;
	renderBotAttachment?: (
		target: HomeBotAttachmentTarget,
		host: HomeBotAttachmentHost,
	) => ReactNode;
	requestClose: (id: string) => void;
	setDirty: (id: string, dirty: boolean) => void;
}>;

const HomeTabsContext = createContext<HomeTabsContextValue | null>(null);

function useHomeTabs(): HomeTabsContextValue {
	const value = useContext(HomeTabsContext);
	if (value === null) throw new Error('A Home tab was drawn outside Home.');
	return value;
}

function descriptorIcon(descriptor: HomeTabDescriptor): ReactNode {
	switch (descriptor.kind) {
		case 'section':
			return HOME_SECTION_ICONS[descriptor.section];
		case 'automation-terminal':
			return <SquareTerminal size={15} aria-hidden="true" />;
		case 'recording':
			return <Film size={15} aria-hidden="true" />;
		case 'bot':
		case 'bot-settings':
			return <Bot size={15} aria-hidden="true" />;
		case 'bot-attachment':
			return <FileText size={15} aria-hidden="true" />;
		case 'server-desktop':
			return <Monitor size={15} aria-hidden="true" />;
		case 'forge-item':
			return descriptor.itemKind === 'pullRequest' ? (
				<GitPullRequest size={15} aria-hidden="true" />
			) : (
				<CircleDot size={15} aria-hidden="true" />
			);
		default:
			return <Workflow size={15} aria-hidden="true" />;
	}
}

/** The content of one Home tab. */
function HomeTabPanel({ api, params }: IDockviewPanelProps<HomeTabParams>) {
	const home = useHomeTabs();
	const { descriptor } = params;
	const id = api.id;
	const {
		forceClose,
		isCompact,
		onOpenSettings,
		openRecording,
		openSection,
		openTarget,
		requestClose,
		setDirty,
	} = home;
	const host = useMemo<AutomationTabHost>(
		() => ({
			close: (why) => forceClose(id, why),
			compact: isCompact,
			open: (target) => openTarget(target, id),
			requestClose: () => requestClose(id),
			setDirty: (dirty) => setDirty(id, dirty),
			setTitle: (title) => {
				if (api.title !== title) api.setTitle(title);
			},
		}),
		[api, forceClose, id, isCompact, openTarget, requestClose, setDirty],
	);
	const recordingHost = useMemo<RecordingTabHost>(
		() => ({
			close: () => forceClose(id),
			openRecording: (target) => openRecording(target, id),
			showTimeline: () => openSection('recordings'),
			openSettings: onOpenSettings,
			setTitle: host.setTitle,
		}),
		[forceClose, host.setTitle, id, onOpenSettings, openRecording, openSection],
	);
	const data = home.automations;
	const { openAttachment, openBot } = home;
	const [isVisible, setIsVisible] = useState(api.isVisible);
	useEffect(() => {
		setIsVisible(api.isVisible);
		const subscription = api.onDidVisibilityChange((event) =>
			setIsVisible(event.isVisible),
		);
		return () => subscription.dispose();
	}, [api]);
	// On screen only while Home itself is in front: a bot tab behind a
	// project is not being looked at.
	const onScreen = isVisible && home.isActive;
	const botHost = useMemo<BotTabHost>(
		() => ({
			openBot: (target) => openBot(target, id),
			openAttachment: (target) => openAttachment(target, id),
			setTitle: host.setTitle,
			close: (why) => forceClose(id, why),
			isVisible: onScreen,
			compact: isCompact,
		}),
		[
			forceClose,
			host.setTitle,
			id,
			isCompact,
			onScreen,
			openAttachment,
			openBot,
		],
	);

	let content: ReactNode;
	switch (descriptor.kind) {
		case 'section':
			switch (descriptor.section) {
				case 'automations':
					content = <AutomationsListPanel data={data} host={host} />;
					break;
				case 'bots':
					content = home.renderBots(botHost);
					break;
				case 'whatsNew':
					content = <WhatsNewPanel isVisible={onScreen} />;
					break;
				case 'recordings':
					content = (
						<RecordingsListPanel
							data={data}
							host={recordingHost}
							isVisible={isVisible}
						/>
					);
					break;
				default:
					content = home.renderSection(descriptor.section, onScreen);
			}
			break;
		case 'bot':
		case 'bot-settings':
			content = home.renderBot(
				{
					serverId: descriptor.serverId,
					botId: descriptor.botId,
					view: descriptor.kind === 'bot' ? 'chat' : 'settings',
				},
				botHost,
			);
			break;
		case 'recording':
			content = (
				<RecordingReplayPanel
					data={data}
					host={recordingHost}
					serverId={descriptor.serverId}
					recordingId={descriptor.recordingId}
				/>
			);
			break;
		case 'automation':
			content = (
				<AutomationDetailPanel
					data={data}
					host={host}
					serverId={descriptor.serverId}
					automationId={descriptor.automationId}
				/>
			);
			break;
		case 'automation-edit':
			content = (
				<AutomationEditorPanel
					data={data}
					host={host}
					serverId={descriptor.serverId}
					automationId={descriptor.automationId}
				/>
			);
			break;
		case 'automation-new':
			content = (
				<AutomationEditorPanel
					data={data}
					host={host}
					serverId={descriptor.serverId}
					{...(params.form === undefined ? {} : { initialForm: params.form })}
				/>
			);
			break;
		case 'run':
			content = (
				<AutomationRunPanel
					data={data}
					host={host}
					serverId={descriptor.serverId}
					automationId={descriptor.automationId}
					runId={descriptor.runId}
				/>
			);
			break;
		case 'bot-attachment':
			content =
				home.renderBotAttachment?.(descriptor, {
					close: () => forceClose(id),
					compact: isCompact,
				}) ?? null;
			break;
		case 'forge-item':
			content =
				home.renderForgeItem?.(descriptor, {
					setTitle: host.setTitle,
				}) ?? null;
			break;
		case 'server-desktop':
			content =
				home.renderServerDesktop?.(descriptor, {
					isVisible: onScreen,
					compact: isCompact,
					close: () => forceClose(id),
					setTitle: host.setTitle,
				}) ?? null;
			break;
		case 'automation-terminal':
			content = (
				<AutomationTerminalPanel
					data={data}
					host={host}
					serverId={descriptor.serverId}
					panelId={descriptor.panelId}
				/>
			);
			break;
	}

	return (
		<div
			className="home-tab-panel"
			role="tabpanel"
			aria-label={api.title ?? defaultHomeTabTitle(descriptor)}
			data-terminay-home-tab-panel={id}
			data-terminay-home-tab-visible={isVisible ? 'true' : 'false'}
			{...(descriptor.kind === 'section'
				? { 'data-terminay-home-section': descriptor.section }
				: {})}
		>
			{content}
		</div>
	);
}

/** One Home tab's chip in the strip: icon, title, unsaved mark, close. */
function HomeTabChip({
	api,
	params,
}: IDockviewPanelHeaderProps<HomeTabParams>) {
	const home = useHomeTabs();
	const [title, setTitle] = useState(api.title ?? '');
	useEffect(() => {
		setTitle(api.title ?? '');
		const subscription = api.onDidTitleChange((event) => setTitle(event.title));
		return () => subscription.dispose();
	}, [api]);
	const dirty = home.dirtyIds.has(api.id);
	return (
		<div
			className="home-tab"
			data-terminay-home-tab={api.id}
			data-terminay-home-tab-dirty={dirty ? 'true' : 'false'}
			title={title}
			onPointerDown={(event) => {
				// Clicking a bot's tab is asking for it, as clicking a terminal's
				// tab is; the tab coming forward on its own is not.
				const descriptor = params.descriptor;
				if (event.button === 0 && descriptor.kind === 'bot')
					requestBotFocus({
						serverId: descriptor.serverId,
						botId: descriptor.botId,
					});
				else if (event.button === 0 && descriptor.kind === 'bot-settings')
					requestBotFocus({
						serverId: descriptor.serverId,
						botId: descriptor.botId,
						mode: 'configure',
					});
			}}
			onAuxClick={(event) => {
				if (event.button !== 1) return;
				event.preventDefault();
				home.requestClose(api.id);
			}}
		>
			<span className="home-tab__icon">
				{(params.descriptor.kind === 'bot' ||
				params.descriptor.kind === 'bot-settings'
					? home.renderBotIcon?.(params.descriptor)
					: undefined) ?? descriptorIcon(params.descriptor)}
			</span>
			<span className="home-tab__title">{title}</span>
			{dirty ? (
				<span
					className="home-tab__dirty"
					role="img"
					aria-label="Unsaved edits"
					title="Unsaved edits"
				/>
			) : null}
			<button
				type="button"
				className="home-tab__close"
				aria-label={`Close ${title}`}
				data-terminay-home-tab-close={api.id}
				// The strip starts a drag on pointer down; the close button is not
				// a handle.
				onPointerDown={(event) => event.stopPropagation()}
				onMouseDown={(event) => event.stopPropagation()}
				onClick={(event) => {
					event.stopPropagation();
					home.requestClose(api.id);
				}}
			>
				<X size={10} strokeWidth={2.5} aria-hidden="true" />
			</button>
		</div>
	);
}

/** What Home shows with every tab closed. */
function HomeEmptyState() {
	const home = useHomeTabs();
	return (
		<Dark>
			<Launch
				title="Home"
				className="home-empty"
				data={{ 'data-terminay-home-empty': 'true' }}
			>
				<Section>
					<Form card label="Home sections">
						<EmptyState text="Nothing is open in Home." />
						{visibleHomeSections(home.hiddenSections).map((section) => (
							<Row
								key={section}
								mark={HOME_SECTION_ICONS[section]}
								title={HOME_SECTION_LABELS[section]}
								end="next"
								pressLabel={`Open ${HOME_SECTION_LABELS[section]}`}
								pressData={{ 'data-terminay-home-empty-section': section }}
								onPress={() => home.openSection(section)}
							/>
						))}
						<Row
							mark={<Icon of={Search} />}
							title="Search projects, tabs, agents, and automations"
							wrap
							value={
								home.commandBarShortcutLabel ? (
									<Shortcut keys={home.commandBarShortcutLabel} />
								) : undefined
							}
							pressData={{ 'data-terminay-home-empty-command-bar': 'true' }}
							onPress={home.onOpenCommandBar}
						/>
					</Form>
				</Section>
			</Launch>
		</Dark>
	);
}

const COMPONENTS = { [HOME_TAB_COMPONENT]: HomeTabPanel };
const TAB_COMPONENTS = { [HOME_TAB_TAB_COMPONENT]: HomeTabChip };

export type HomeWorkspaceHandle = Readonly<{
	/** Open a tab, or bring it to the front if it is already open. */
	open: (
		target:
			| AutomationTabTarget
			| Readonly<{ kind: 'section'; section: HomeSection }>
			| (BotTabTarget & Readonly<{ kind: 'bot' }>)
			| Readonly<{ kind: 'recording'; serverId: string; recordingId: string }>
			| HomeForgeItemTarget
			| HomeServerDesktopTarget
			| HomeBotAttachmentTarget,
	) => void;
	/**
	 * Close the tab in front as a person would. Returns whether there was one.
	 */
	requestCloseActiveTab: () => boolean;
	/** The section of the tab in front, if any. */
	activeSection: () => HomeSection | undefined;
}>;

/** What Home has in front, as a compact title names it. */
export type HomeFrontTab = Readonly<{ section?: HomeSection; title: string }>;

export type HomeWorkspaceProps = Readonly<{
	automations: AutomationsData;
	/** The Command Bar's shortcut, for the empty state to mention. */
	commandBarShortcutLabel?: string;
	/** False while a project is in front. */
	isActive: boolean;
	/** No tab strip is drawn at this width. */
	isCompact: boolean;
	/** Raised whenever another compact drawer opens; section sheets close. */
	compactDrawerEpoch?: number;
	isSidebarVisible: boolean;
	onDismissSidebar: () => void;
	onOpenCommandBar: () => void;
	/** Open Settings at a category, such as `recording`. */
	onOpenSettings: (categoryId: string) => void;
	onSectionChosenInDrawer?: () => void;
	/** The tab in front changed: its section, when it is one, and its title. */
	onActiveTabChange?: (tab: HomeFrontTab | undefined) => void;
	onSidebarWidthCommit: (width: number) => void;
	/** The Home overview, the Tabs dashboard, Workflows, Pull Requests, and
	 * Issues, which the window composes; told whether the tab is on screen. */
	renderSection: (
		section: HomeComposedSection,
		isVisible: boolean,
	) => ReactNode;
	/** Sections this window does not offer, such as Pull Requests with no forge source. */
	hiddenSections?: ReadonlySet<HomeSection>;
	/** The Bots section and each bot's tab, which the window composes. */
	renderBots: (host: BotTabHost) => ReactNode;
	renderBot: (
		target: Readonly<{ serverId: string; botId: string; view: BotTabView }>,
		host: BotTabHost,
	) => ReactNode;
	sidebarWidth: number;
	/** Counts on the sidebar's section items. */
	sectionBadges?: HomeViewProps['sectionBadges'];
	/** A bot tab's icon: the bot's own avatar. */
	renderBotIcon?: (
		target: Readonly<{ serverId: string; botId: string }>,
	) => ReactNode;
	/** A pull request or issue tab's content, which the window composes. */
	renderForgeItem?: (
		target: HomeForgeItemTarget,
		host: HomeForgeItemHost,
	) => ReactNode;
	/** A server desktop tab's content, which the window composes. */
	renderServerDesktop?: (
		target: HomeServerDesktopTarget,
		host: HomeServerDesktopHost,
	) => ReactNode;
	/** A message attachment's preview tab, which the window composes. */
	renderBotAttachment?: (
		target: HomeBotAttachmentTarget,
		host: HomeBotAttachmentHost,
	) => ReactNode;
	/** The sidebar's bot roster, given the bot tab in front and how to open one. */
	renderSidebarBots?: (args: {
		activeBot: Readonly<{ serverId: string; botId: string }> | undefined;
		openBot: (target: BotTabTarget) => void;
		openBots: () => void;
	}) => ReactNode;
}>;

export const HomeWorkspace = forwardRef<
	HomeWorkspaceHandle,
	HomeWorkspaceProps
>(function HomeWorkspace(
	{
		automations,
		commandBarShortcutLabel,
		isActive,
		isCompact,
		compactDrawerEpoch = 0,
		isSidebarVisible,
		onDismissSidebar,
		onOpenCommandBar,
		onOpenSettings,
		onSectionChosenInDrawer,
		onActiveTabChange,
		onSidebarWidthCommit,
		renderBot,
		renderBots,
		renderSection,
		hiddenSections,
		sidebarWidth,
		renderSidebarBots,
		renderBotIcon,
		renderForgeItem,
		renderServerDesktop,
		renderBotAttachment,
		sectionBadges,
	},
	ref,
) {
	const apiRef = useRef<DockviewApi | null>(null);
	const [activeId, setActiveId] = useState<string>();
	const [dirtyIds, setDirtyIds] = useState<ReadonlySet<string>>(new Set());
	const dirtyRef = useRef(dirtyIds);
	dirtyRef.current = dirtyIds;
	/** The tab a person asked to close while it held unsaved edits. */
	const [confirming, setConfirming] =
		useState<Readonly<{ id: string; title: string }>>();
	const [notice, setNotice] = useState<string>();
	const draftCounterRef = useRef(0);
	/**
	 * The draft New automation opened blank on each server. Pressed again, it
	 * brings that tab forward; Duplicate and starting points always open their
	 * own.
	 */
	const blankDraftIdsRef = useRef(new Map<string, string>());
	const tabsRootRef = useRef<HTMLDivElement>(null);
	const stopWatchingRowsRef = useRef<(() => void) | null>(null);
	// Dockview disposing its panels on unmount or reload is not a person
	// closing them, and must not empty what the device remembers.
	const detachingRef = useRef(false);

	// Asked for before the tab host was ready — Home is mounted the first time
	// it is shown, and something may ask for a tab in that same moment.
	const pendingOpensRef = useRef<(() => void)[]>([]);

	const openDescriptor = useCallback(
		(
			descriptor: HomeTabDescriptor,
			options: Readonly<{ from?: string; form?: Partial<AutomationForm> }> = {},
		) => {
			const api = apiRef.current;
			if (api === null) {
				pendingOpensRef.current.push(() => openDescriptor(descriptor, options));
				return;
			}
			const id = homeTabId(descriptor);
			const existing = api.getPanel(id);
			if (existing !== undefined) {
				existing.api.setActive();
				return;
			}
			const reference =
				(options.from === undefined ? undefined : api.getPanel(options.from)) ??
				api.activePanel;
			api.addPanel<HomeTabParams>({
				component: HOME_TAB_COMPONENT,
				id,
				params: {
					descriptor,
					...(options.form === undefined ? {} : { form: options.form }),
				},
				// Kept rendered while another tab is in front, so nothing typed
				// into it is lost.
				renderer: 'always',
				tabComponent: HOME_TAB_TAB_COMPONENT,
				title: defaultHomeTabTitle(descriptor),
				...(reference === undefined
					? {}
					: { position: { referencePanel: reference.id } }),
			});
		},
		[],
	);

	const openTarget = useCallback(
		(target: AutomationTabTarget, from?: string) => {
			const options = from === undefined ? {} : { from };
			switch (target.kind) {
				case 'list':
					openDescriptor({ kind: 'section', section: 'automations' }, options);
					return;
				case 'automation':
					openDescriptor(
						{
							kind: 'automation',
							serverId: target.serverId,
							automationId: target.automationId,
						},
						options,
					);
					return;
				case 'edit':
					openDescriptor(
						{
							kind: 'automation-edit',
							serverId: target.serverId,
							automationId: target.automationId,
						},
						options,
					);
					return;
				case 'new': {
					const blank = target.form === undefined;
					const openDraft = blank
						? blankDraftIdsRef.current.get(target.serverId)
						: undefined;
					// Before the tab host is ready, a draft asked for is still queued.
					if (openDraft !== undefined && apiRef.current === null) return;
					const draftPanel =
						openDraft === undefined
							? undefined
							: apiRef.current?.getPanel(openDraft);
					if (draftPanel !== undefined) {
						draftPanel.api.setActive();
						return;
					}
					draftCounterRef.current += 1;
					const descriptor: HomeTabDescriptor = {
						kind: 'automation-new',
						serverId: target.serverId,
						draftId: String(draftCounterRef.current),
					};
					if (blank)
						blankDraftIdsRef.current.set(
							target.serverId,
							homeTabId(descriptor),
						);
					openDescriptor(descriptor, {
						...options,
						...(target.form === undefined ? {} : { form: target.form }),
					});
					return;
				}
				case 'run':
					openDescriptor(
						{
							kind: 'run',
							serverId: target.serverId,
							automationId: target.automationId,
							runId: target.runId,
						},
						options,
					);
					return;
				case 'terminal':
					openDescriptor(
						{
							kind: 'automation-terminal',
							serverId: target.serverId,
							panelId: target.panelId,
						},
						options,
					);
					return;
			}
		},
		[openDescriptor],
	);

	const openRecording = useCallback(
		(
			target: Readonly<{ serverId: string; recordingId: string }>,
			from?: string,
		) =>
			openDescriptor(
				{
					kind: 'recording',
					serverId: target.serverId,
					recordingId: target.recordingId,
				},
				from === undefined ? {} : { from },
			),
		[openDescriptor],
	);

	const openSection = useCallback(
		(section: HomeSection) => openDescriptor({ kind: 'section', section }),
		[openDescriptor],
	);

	const openBot = useCallback(
		(target: BotTabTarget, from?: string) => {
			openDescriptor(
				{
					kind: botTabView(target) === 'chat' ? 'bot' : 'bot-settings',
					serverId: target.serverId,
					botId: target.botId,
				},
				from === undefined ? {} : { from },
			);
			// Every open is the user asking for this bot, which the tab counts
			// as interaction.
			requestBotFocus(target);
		},
		[openDescriptor],
	);

	const openAttachment = useCallback(
		(target: BotAttachmentTabTarget, from?: string) =>
			openDescriptor(
				{ kind: 'bot-attachment', ...target },
				from === undefined ? {} : { from },
			),
		[openDescriptor],
	);

	const setDirty = useCallback((id: string, dirty: boolean) => {
		setDirtyIds((current) => {
			if (current.has(id) === dirty) return current;
			const next = new Set(current);
			if (dirty) next.add(id);
			else next.delete(id);
			return next;
		});
	}, []);

	const forceClose = useCallback((id: string, why?: string) => {
		const panel = apiRef.current?.getPanel(id);
		if (panel === undefined) return;
		if (why !== undefined && dirtyRef.current.has(id))
			setNotice(
				`Unsaved edits in “${panel.title ?? 'a tab'}” were dropped because ${why}.`,
			);
		setConfirming((current) => (current?.id === id ? undefined : current));
		panel.api.close();
	}, []);

	const requestClose = useCallback(
		(id: string) => {
			const panel = apiRef.current?.getPanel(id);
			if (panel === undefined) return;
			if (dirtyRef.current.has(id)) {
				panel.api.setActive();
				setConfirming({ id, title: panel.title ?? 'This tab' });
				return;
			}
			forceClose(id);
		},
		[forceClose],
	);

	useImperativeHandle(
		ref,
		() => ({
			open: (target) => {
				if (
					target.kind === 'section' ||
					target.kind === 'recording' ||
					target.kind === 'forge-item' ||
					target.kind === 'server-desktop' ||
					target.kind === 'bot-attachment'
				)
					openDescriptor(target);
				else if (target.kind === 'bot') openBot(target);
				else openTarget(target);
			},
			requestCloseActiveTab: () => {
				const active = apiRef.current?.activePanel;
				if (active === undefined) return false;
				requestClose(active.id);
				return true;
			},
			activeSection: () => {
				const descriptor = parseHomeTabId(apiRef.current?.activePanel?.id);
				return descriptor === undefined
					? undefined
					: homeTabSection(descriptor);
			},
		}),
		[openBot, openDescriptor, openTarget, requestClose],
	);

	const handleReady = useCallback(
		(event: DockviewReadyEvent) => {
			const api = event.api;
			apiRef.current = api;
			stopWatchingRowsRef.current?.();
			stopWatchingRowsRef.current =
				tabsRootRef.current === null
					? null
					: watchHomeTabRows(tabsRootRef.current, api);
			const remembered = recallHomeLayout();
			if (remembered !== undefined) {
				try {
					// What a device remembers is a hint; a document this build
					// cannot load is simply no arrangement.
					api.fromJSON(remembered as never);
				} catch {
					api.clear();
				}
			}
			if (api.panels.length === 0) openDescriptor(recallDefaultHomeTab());
			for (const open of pendingOpensRef.current.splice(0)) open();
			setActiveId(api.activePanel?.id);

			let saveFrame: number | undefined;
			const remember = () => {
				if (detachingRef.current || saveFrame !== undefined) return;
				saveFrame = window.requestAnimationFrame(() => {
					saveFrame = undefined;
					if (!detachingRef.current) rememberHomeLayout(api.toJSON());
				});
			};
			api.onDidLayoutChange(remember);
			api.onDidActivePanelChange(({ panel }) => {
				setActiveId(panel?.id);
				// Which tab is in front is part of what the device remembers.
				remember();
			});
			api.onDidRemovePanel((panel) => {
				setDirtyIds((current) => {
					if (!current.has(panel.id)) return current;
					const next = new Set(current);
					next.delete(panel.id);
					return next;
				});
			});
		},
		[openDescriptor],
	);

	const onActiveTabChangeRef = useRef(onActiveTabChange);
	onActiveTabChangeRef.current = onActiveTabChange;
	useEffect(() => {
		const panel =
			activeId === undefined ? undefined : apiRef.current?.getPanel(activeId);
		if (activeId === undefined || panel === undefined) {
			onActiveTabChangeRef.current?.(undefined);
			return;
		}
		const descriptor = parseHomeTabId(activeId);
		const section =
			descriptor === undefined ? undefined : homeTabSection(descriptor);
		onActiveTabChangeRef.current?.({
			...(section === undefined ? {} : { section }),
			title:
				panel.title ??
				(section === undefined ? 'Home' : HOME_SECTION_LABELS[section]),
		});
	}, [activeId]);

	useEffect(() => {
		const markDetaching = () => {
			detachingRef.current = true;
		};
		window.addEventListener('beforeunload', markDetaching);
		window.addEventListener('pagehide', markDetaching);
		return () => {
			detachingRef.current = true;
			stopWatchingRowsRef.current?.();
			stopWatchingRowsRef.current = null;
			window.removeEventListener('beforeunload', markDetaching);
			window.removeEventListener('pagehide', markDetaching);
		};
	}, []);

	// Where no tab strip is drawn there is room for one tab: the one in front
	// fills Home, whatever arrangement the device remembers.
	useEffect(() => {
		const api = apiRef.current;
		if (api === null) return;
		const active = api.activePanel;
		if (isCompact && active !== undefined) {
			if (!active.api.isMaximized()) api.maximizeGroup(active);
			return;
		}
		if (!isCompact && api.hasMaximizedGroup()) api.exitMaximizedGroup();
	}, [activeId, isCompact]);

	const activeDescriptor = parseHomeTabId(activeId);
	const currentSection =
		activeDescriptor === undefined
			? undefined
			: homeTabSection(activeDescriptor);

	const context = useMemo<HomeTabsContextValue>(
		() => ({
			automations,
			dirtyIds,
			forceClose,
			isActive,
			isCompact,
			onOpenCommandBar,
			onOpenSettings,
			openBot,
			openRecording,
			openSection,
			openTarget,
			renderBot,
			renderBotIcon,
			renderBots,
			renderSection,
			requestClose,
			setDirty,
			...(renderForgeItem === undefined ? {} : { renderForgeItem }),
			...(renderServerDesktop === undefined ? {} : { renderServerDesktop }),
			...(renderBotAttachment === undefined ? {} : { renderBotAttachment }),
			openAttachment,
			...(hiddenSections === undefined ? {} : { hiddenSections }),
			...(commandBarShortcutLabel === undefined
				? {}
				: { commandBarShortcutLabel }),
		}),
		[
			automations,
			commandBarShortcutLabel,
			dirtyIds,
			forceClose,
			isActive,
			isCompact,
			onOpenCommandBar,
			onOpenSettings,
			openBot,
			openRecording,
			openSection,
			openTarget,
			renderBot,
			renderBotIcon,
			renderBots,
			renderForgeItem,
			renderServerDesktop,
			renderBotAttachment,
			openAttachment,
			renderSection,
			hiddenSections,
			requestClose,
			setDirty,
		],
	);

	return (
		<HomeView
			currentSection={currentSection}
			isActive={isActive}
			isSidebarVisible={isSidebarVisible}
			onDismissSidebar={onDismissSidebar}
			onOpenSection={openSection}
			onSidebarWidthCommit={onSidebarWidthCommit}
			sidebarWidth={sidebarWidth}
			{...(sectionBadges === undefined ? {} : { sectionBadges })}
			{...(hiddenSections === undefined ? {} : { hiddenSections })}
			sidebarExtra={renderSidebarBots?.({
				activeBot:
					activeDescriptor?.kind === 'bot' ||
					activeDescriptor?.kind === 'bot-settings'
						? {
								serverId: activeDescriptor.serverId,
								botId: activeDescriptor.botId,
							}
						: undefined,
				openBot: (target) => openBot(target),
				openBots: () => openSection('bots'),
			})}
			{...(onSectionChosenInDrawer === undefined
				? {}
				: { onSectionChosenInDrawer })}
		>
			<HomeTabsContext.Provider value={context}>
				<CompactHomeContext.Provider value={isCompact}>
					<CompactDrawerEpochContext.Provider value={compactDrawerEpoch}>
						{notice === undefined ? null : (
							<Dark>
								<div className="home-notice">
									<Banner
										title={notice}
										action={{
											label: 'Dismiss',
											onPress: () => setNotice(undefined),
										}}
										data={{ 'data-terminay-home-notice': 'true' }}
									/>
								</div>
							</Dark>
						)}
						<div
							ref={tabsRootRef}
							className={`home-tabs workspace dockview-theme-dark${isCompact ? ' workspace--compact-chrome' : ''}`}
							data-terminay-home-tabs="true"
						>
							<DockviewReact
								components={COMPONENTS}
								tabComponents={TAB_COMPONENTS}
								watermarkComponent={HomeEmptyState}
								disableFloatingGroups
								onReady={handleReady}
							/>
						</div>
						<Dark>
							<Confirm
								open={confirming !== undefined}
								title={`Discard unsaved edits to “${confirming?.title ?? ''}”?`}
								body="Closing the tab discards them. Cancel keeps the tab open with what you typed."
								verb="Discard edits"
								data={{
									'data-terminay-home-discard-dialog': confirming?.id ?? '',
								}}
								onAnswer={(yes) => {
									if (yes && confirming !== undefined) forceClose(confirming.id);
									else setConfirming(undefined);
								}}
							/>
						</Dark>
					</CompactDrawerEpochContext.Provider>
				</CompactHomeContext.Provider>
			</HomeTabsContext.Provider>
		</HomeView>
	);
});
