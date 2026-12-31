/**
 * The Command Bar: one box for running a command or going somewhere.
 *
 * It lists built-in commands and saved macros, and — once something is typed —
 * places: Home's sections and every project, tab, agent, bot, and automation the
 * window can reach. A project draws it with that project's commands; with Home
 * in front, or no project at all, the workspace view draws it with the commands
 * that are its own. Both draw the same dialog and move through it the same way.
 */

import { Button, isImeComposing } from '@terminay/design-system';
import { AnimatePresence, motion } from 'framer-motion';
import {
	Bookmark,
	Bot,
	BotMessageSquare,
	FolderClosed,
	House,
	LayoutList,
	Search,
	SquareTerminal,
	Workflow,
} from 'lucide-react';
import {
	type ReactNode,
	type RefObject,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import {
	HOME_SEARCH_KIND_LABELS,
	HOME_SEARCH_KIND_ORDER,
	type HomeSearchResult,
	type HomeSearchResultKind,
} from './homeSearchModel.ts';
import {
	MESSAGES_GROUP,
	SEARCHING_MESSAGES,
	useCommandBarMessages,
} from './commandBarMessages';

export type CommandBarItem = {
	description: string;
	/** The heading the item is listed under. */
	group: string;
	/** Identity of the group when its heading alone is not one: a macro category
	 * may be named like a built-in group and must not merge with it. */
	groupKey?: string;
	/** Position of a macro group among the macro groups. */
	groupOrder?: number;
	icon: ReactNode;
	id: string;
	onSelect: () => void;
	searchText: string;
	shortcutLabel?: string;
	title: string;
	/** Drawn in place of `title`, such as a message snippet with its match
	 * highlighted; `title` stays the plain text. */
	titleContent?: ReactNode;
};

/** Commands and macros first, then places by kind, then bot messages. */
const GROUP_ORDER: readonly string[] = [
	'Terminal',
	'Workspace',
	'Macros',
	'Workflows',
	...HOME_SEARCH_KIND_ORDER.map((kind) => HOME_SEARCH_KIND_LABELS[kind]),
	MESSAGES_GROUP,
];

export type CommandBarGroup = Readonly<{
	group: string;
	key: string;
	items: readonly Readonly<{ index: number; item: CommandBarItem }>[];
}>;

const MACRO_GROUP_KEY_PREFIX = 'macro-category:';
const UNCATEGORISED_MACROS_GROUP = 'Macros';

/** A workflow group: Resume, a template category, or uncategorised templates. */
function isWorkflowGroupKey(key: string): boolean {
	return (
		key === 'Workflows' ||
		key === 'workflow-resume' ||
		key.startsWith('workflow-category:')
	);
}

/** Groups whose items keep their saved order when a search matches them. */
function keepsSavedOrder(key: string): boolean {
	return isMacroGroupKey(key) || isWorkflowGroupKey(key);
}

function isMacroGroupKey(key: string): boolean {
	return (
		key === UNCATEGORISED_MACROS_GROUP || key.startsWith(MACRO_GROUP_KEY_PREFIX)
	);
}

/**
 * The Command Bar group of a macro: its category, in category order, or
 * "Macros" after every category when it has none.
 */
export function macroCommandGroup(
	category: string,
	categories: readonly string[],
): Pick<CommandBarItem, 'group' | 'groupKey' | 'groupOrder'> {
	const position = categories.indexOf(category);
	return position === -1
		? {
				group: UNCATEGORISED_MACROS_GROUP,
				groupKey: UNCATEGORISED_MACROS_GROUP,
				groupOrder: categories.length,
			}
		: {
				group: category,
				groupKey: `${MACRO_GROUP_KEY_PREFIX}${category}`,
				groupOrder: position,
			};
}

/** Macros in category order, keeping their saved order within a category, so
 * each macro group is one contiguous run of the flat list. */
export function orderMacrosByCategory<Macro extends { category: string }>(
	macros: readonly Macro[],
	categories: readonly string[],
): Macro[] {
	const rank = (macro: Macro) => {
		const position = categories.indexOf(macro.category);
		return position === -1 ? categories.length : position;
	};
	return macros
		.map((macro, index) => ({ macro, index }))
		.sort(
			(left, right) =>
				rank(left.macro) - rank(right.macro) || left.index - right.index,
		)
		.map(({ macro }) => macro);
}

/** Items under their group headings, each keeping its place in the flat list
 * that the keyboard moves through. Items must already be ordered by group. */
export function groupCommandBarItems(
	items: readonly CommandBarItem[],
): readonly CommandBarGroup[] {
	const groups = new Map<
		string,
		{
			group: string;
			order: number;
			items: { index: number; item: CommandBarItem }[];
		}
	>();
	items.forEach((item, index) => {
		const key = item.groupKey ?? item.group;
		const entry = groups.get(key) ?? {
			group: item.group,
			order: item.groupOrder ?? 0,
			items: [],
		};
		entry.items.push({ index, item });
		groups.set(key, entry);
	});
	// Every macro group sits where "Macros" does and every workflow group where
	// "Workflows" does, ahead of places.
	const rank = (key: string) => {
		const at = GROUP_ORDER.indexOf(
			isMacroGroupKey(key)
				? UNCATEGORISED_MACROS_GROUP
				: isWorkflowGroupKey(key)
					? 'Workflows'
					: key,
		);
		return at === -1 ? GROUP_ORDER.length : at;
	};
	return [...groups.entries()]
		.sort(
			([leftKey, left], [rightKey, right]) =>
				rank(leftKey) - rank(rightKey) || left.order - right.order,
		)
		.map(([key, entry]) => ({ group: entry.group, key, items: entry.items }));
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function getCommandSearchScore(
	item: {
		title: string;
		description: string;
		searchText: string;
	},
	query: string,
): number {
	const normalizedQuery = query.trim().toLowerCase();
	if (!normalizedQuery) {
		return 0;
	}

	const title = item.title.toLowerCase();
	const description = item.description.toLowerCase();
	const searchText = item.searchText.toLowerCase();
	const boundaryQueryPattern = new RegExp(
		`\\b${escapeRegExp(normalizedQuery)}`,
	);
	const queryWords = normalizedQuery.split(/\s+/).filter(Boolean);
	const titleWords = title.split(/[^a-z0-9]+/).filter(Boolean);
	let score = 0;

	if (title === normalizedQuery) {
		score += 1_000;
	}
	if (title.startsWith(normalizedQuery)) {
		score += 700;
	}
	if (boundaryQueryPattern.test(title)) {
		score += 500;
	}
	if (title.includes(normalizedQuery)) {
		score += 300;
	}
	if (
		queryWords.length > 0 &&
		queryWords.every((word) =>
			titleWords.some((titleWord) => titleWord.startsWith(word)),
		)
	) {
		score += 250;
	}
	if (boundaryQueryPattern.test(description)) {
		score += 120;
	}
	if (description.includes(normalizedQuery)) {
		score += 80;
	}
	if (boundaryQueryPattern.test(searchText)) {
		score += 40;
	}
	if (searchText.includes(normalizedQuery)) {
		score += 20;
	}

	return score;
}

/**
 * The commands and macros that match `query`, best first. Macros keep the
 * order they were saved in. An empty query lists everything.
 */
export function filterCommandBarItems(
	items: readonly CommandBarItem[],
	query: string,
): CommandBarItem[] {
	const normalizedQuery = query.trim().toLowerCase();
	const matched = !normalizedQuery
		? [...items]
		: items
				.map((item, index) => ({
					item,
					index,
					score: getCommandSearchScore(item, normalizedQuery),
				}))
				.filter(({ score }) => score > 0)
				.sort((left, right) => {
					const leftKey = left.item.groupKey ?? left.item.group;
					const rightKey = right.item.groupKey ?? right.item.group;
					if (
						keepsSavedOrder(leftKey) &&
						keepsSavedOrder(rightKey) &&
						isMacroGroupKey(leftKey) === isMacroGroupKey(rightKey)
					) {
						return left.index - right.index;
					}
					if (right.score !== left.score) {
						return right.score - left.score;
					}
					return left.index - right.index;
				})
				.map(({ item }) => item);
	return matched;
}

const PLACE_ICONS: Readonly<Record<HomeSearchResultKind, ReactNode>> = {
	agent: <Bot size={18} strokeWidth={2.1} />,
	automation: <Workflow size={18} strokeWidth={2.1} />,
	bot: <BotMessageSquare size={18} strokeWidth={2.1} />,
	bookmark: <Bookmark size={18} strokeWidth={2.1} />,
	panel: <SquareTerminal size={18} strokeWidth={2.1} />,
	project: <FolderClosed size={18} strokeWidth={2.1} />,
	section: <House size={18} strokeWidth={2.1} />,
};

/**
 * Search results as Command Bar items. With more than one server attached,
 * each place says which server it is on.
 */
export function commandBarPlaceItems(
	results: readonly HomeSearchResult[],
	onChoose: (result: HomeSearchResult) => void,
	serverLabels: ReadonlyMap<string, string>,
): CommandBarItem[] {
	const namesServers = serverLabels.size > 1;
	return results.map((result) => {
		const detail = 'detail' in result ? result.detail : undefined;
		const server =
			namesServers && result.kind !== 'section'
				? serverLabels.get(result.serverId)
				: undefined;
		const description = [
			detail,
			server !== undefined && server !== detail ? server : undefined,
		]
			.filter((part) => part !== undefined && part.length > 0)
			.join(' · ');
		return {
			group: HOME_SEARCH_KIND_LABELS[result.kind],
			icon:
				result.kind === 'section' && result.section !== 'home' ? (
					result.section === 'tabs' ? (
						<LayoutList size={18} strokeWidth={2.1} />
					) : (
						<Workflow size={18} strokeWidth={2.1} />
					)
				) : (
					PLACE_ICONS[result.kind]
				),
			id: `place:${result.key}`,
			title: result.title,
			description:
				description || (result.kind === 'section' ? 'Open in Home' : ''),
			searchText: '',
			onSelect: () => onChoose(result),
		};
	});
}

type CommandBarNavigationOptions = Readonly<{
	isOpen: boolean;
	items: readonly CommandBarItem[];
	selectedIndex: number;
	setSelectedIndex: (next: number | ((current: number) => number)) => void;
	onClose: () => void;
	inputRef: RefObject<HTMLInputElement | null>;
	listRef: RefObject<HTMLDivElement | null>;
	itemRefs: RefObject<Map<string, HTMLButtonElement | null>>;
}>;

/** Focus, arrow keys, Enter, Escape, and keeping the highlighted item in view. */
export function useCommandBarNavigation({
	inputRef,
	isOpen,
	itemRefs,
	items,
	listRef,
	onClose,
	selectedIndex,
	setSelectedIndex,
}: CommandBarNavigationOptions) {
	const activeId = items[selectedIndex]?.id ?? null;

	useEffect(() => {
		if (!isOpen) {
			return;
		}

		window.requestAnimationFrame(() => {
			inputRef.current?.focus();
			inputRef.current?.select();
		});
	}, [inputRef, isOpen]);

	useEffect(() => {
		if (items.length === 0) {
			setSelectedIndex(0);
			return;
		}

		setSelectedIndex((current) => Math.min(current, items.length - 1));
	}, [items.length, setSelectedIndex]);

	useEffect(() => {
		if (!isOpen) {
			return;
		}

		const onKeyDown = (event: KeyboardEvent) => {
			// An input method editor owns these keys while it is composing text:
			// Enter and Escape commit or cancel the composition, and the arrows
			// move within it. Keep the key from the Command Bar's actions and
			// from the layers behind it, but leave its default action to the
			// input so the composition can finish.
			if (isImeComposing(event)) {
				event.stopImmediatePropagation();
				return;
			}

			if (event.key === 'Escape') {
				// The Command Bar is over everything else, so Escape closes it
				// and nothing behind it — a drawer, say — as well.
				event.preventDefault();
				event.stopImmediatePropagation();
				onClose();
				return;
			}

			if (event.key === 'ArrowDown') {
				event.preventDefault();
				setSelectedIndex((current) =>
					items.length === 0 ? 0 : (current + 1) % items.length,
				);
				return;
			}

			if (event.key === 'ArrowUp') {
				event.preventDefault();
				setSelectedIndex((current) =>
					items.length === 0 ? 0 : (current - 1 + items.length) % items.length,
				);
				return;
			}

			if (event.key === 'Enter') {
				event.preventDefault();
				items[selectedIndex]?.onSelect();
			}
		};

		window.addEventListener('keydown', onKeyDown, true);
		return () => {
			window.removeEventListener('keydown', onKeyDown, true);
		};
	}, [isOpen, items, onClose, selectedIndex, setSelectedIndex]);

	useEffect(() => {
		if (!isOpen) {
			return;
		}

		const list = listRef.current;
		const activeItem = activeId ? itemRefs.current?.get(activeId) : null;
		if (!list || !activeItem) {
			return;
		}

		const animationFrameId = window.requestAnimationFrame(() => {
			const listRect = list.getBoundingClientRect();
			const activeRect = activeItem.getBoundingClientRect();
			const padding = 12;
			if (activeRect.top < listRect.top + padding) {
				list.scrollTop = Math.max(
					0,
					list.scrollTop + activeRect.top - listRect.top - padding,
				);
			} else if (activeRect.bottom > listRect.bottom - padding) {
				list.scrollTop =
					list.scrollTop + activeRect.bottom - listRect.bottom + padding;
			}
		});

		return () => {
			window.cancelAnimationFrame(animationFrameId);
		};
	}, [activeId, isOpen, itemRefs, listRef]);
}

export type CommandBarDialogProps = Readonly<{
	isOpen: boolean;
	items: readonly CommandBarItem[];
	query: string;
	selectedIndex: number;
	/** Said instead of "Nothing matches your search." while a search that
	 * could still find something is outstanding. */
	pendingMessage?: string;
	onClose: () => void;
	onQueryChange: (query: string) => void;
	onSelectIndex: (index: number) => void;
	inputRef: RefObject<HTMLInputElement | null>;
	listRef: RefObject<HTMLDivElement | null>;
	itemRefs: RefObject<Map<string, HTMLButtonElement | null>>;
}>;

export function CommandBarDialog({
	inputRef,
	isOpen,
	itemRefs,
	items,
	listRef,
	onClose,
	onQueryChange,
	onSelectIndex,
	pendingMessage,
	query,
	selectedIndex,
}: CommandBarDialogProps) {
	const groups = useMemo(() => groupCommandBarItems(items), [items]);
	return (
		<AnimatePresence>
			{isOpen && (
				<div className="macro-launcher-overlay" onClick={onClose}>
					<motion.div
						initial={{ opacity: 0, scale: 0.98, y: -20 }}
						animate={{ opacity: 1, scale: 1, y: 0 }}
						exit={{ opacity: 0, scale: 0.98, y: -10 }}
						transition={{ duration: 0.15, ease: 'easeOut' }}
						className="macro-launcher"
						role="dialog"
						aria-modal="true"
						aria-label="Command bar"
						onClick={(e) => e.stopPropagation()}
					>
						<div className="macro-launcher-search-container">
							<div className="macro-launcher-search-icon">
								<Search size={20} strokeWidth={2.5} aria-hidden="true" />
							</div>
							<input
								ref={inputRef}
								type="search"
								className="macro-launcher-input"
								value={query}
								onChange={(event) => {
									onQueryChange(event.target.value);
									onSelectIndex(0);
								}}
								aria-label="Search commands"
								placeholder="Search commands…"
								spellCheck={false}
								autoComplete="off"
							/>
							<Button
								kind="quiet"
								className="macro-launcher-close"
								onClick={onClose}
								aria-label="Close command bar"
								title="Close command bar"
								data-terminay-command-bar-close="true"
							>
								<span className="macro-launcher-shortcut" aria-hidden="true">
									ESC
								</span>
								<span className="macro-launcher-close-label" aria-hidden="true">
									Close
								</span>
							</Button>
						</div>

						<div ref={listRef} className="macro-launcher-list">
							{items.length === 0 ? (
								<div className="macro-launcher-empty">
									<p>{pendingMessage ?? 'Nothing matches your search.'}</p>
								</div>
							) : (
								groups.map(({ group, key, items: groupItems }) => (
									<section
										className="macro-launcher-group"
										key={key}
										data-terminay-command-bar-group={group}
									>
										<div className="macro-launcher-group-label">{group}</div>
										<div className="macro-launcher-group-items">
											{groupItems.map(({ item, index }) => (
												<button
													key={item.id}
													type="button"
													ref={(element) => {
														if (element) {
															itemRefs.current?.set(item.id, element);
															return;
														}

														itemRefs.current?.delete(item.id);
													}}
													className={`macro-launcher-item ${index === selectedIndex ? 'macro-launcher-item--active' : ''}`}
													data-terminay-command-bar-item={item.id}
													onMouseEnter={() => onSelectIndex(index)}
													onClick={() => item.onSelect()}
												>
													<span className="macro-launcher-item-icon">
														{item.icon}
													</span>
													<div className="macro-launcher-item-content">
														<span className="macro-launcher-item-title">
															{item.titleContent ?? item.title}
														</span>
														<span className="macro-launcher-item-description">
															{item.description}
														</span>
													</div>
													<div className="macro-launcher-item-actions">
														{item.shortcutLabel ? (
															<span className="macro-launcher-command-shortcut">
																{item.shortcutLabel}
															</span>
														) : null}
														{index === selectedIndex && (
															<div className="macro-launcher-item-hint">
																<span>⏎</span>
															</div>
														)}
													</div>
												</button>
											))}
										</div>
									</section>
								))
							)}
						</div>

						<div className="macro-launcher-footer">
							<div className="macro-launcher-footer-hint">
								<span className="macro-launcher-key">↑↓</span> to navigate
							</div>
							<div className="macro-launcher-footer-hint">
								<span className="macro-launcher-key">⏎</span> to run
							</div>
						</div>
					</motion.div>
				</div>
			)}
		</AnimatePresence>
	);
}

export type ViewCommandBarProps = Readonly<{
	isOpen: boolean;
	/** The commands that belong to the workspace view rather than a project. */
	commands: readonly CommandBarItem[];
	searchPlaces: (query: string) => readonly CommandBarItem[];
	onClose: () => void;
}>;

/**
 * The Command Bar as the workspace view draws it: with Home in front, or with
 * no project in the window. It lists no command that needs a project.
 */
export function ViewCommandBar({
	commands,
	isOpen,
	onClose,
	searchPlaces,
}: ViewCommandBarProps) {
	const [query, setQuery] = useState('');
	const [selectedIndex, setSelectedIndex] = useState(0);
	const inputRef = useRef<HTMLInputElement | null>(null);
	const listRef = useRef<HTMLDivElement | null>(null);
	const itemRefs = useRef(new Map<string, HTMLButtonElement | null>());

	useEffect(() => {
		if (!isOpen) return;
		setQuery('');
		setSelectedIndex(0);
	}, [isOpen]);

	const messages = useCommandBarMessages(query, isOpen, onClose);
	const items = useMemo(
		() => [
			...filterCommandBarItems(commands, query),
			...searchPlaces(query),
			...messages.items,
		],
		[commands, query, searchPlaces, messages.items],
	);

	useCommandBarNavigation({
		inputRef,
		isOpen,
		itemRefs,
		items,
		listRef,
		onClose,
		selectedIndex,
		setSelectedIndex,
	});

	return (
		<CommandBarDialog
			inputRef={inputRef}
			isOpen={isOpen}
			itemRefs={itemRefs}
			items={items}
			listRef={listRef}
			onClose={onClose}
			onQueryChange={setQuery}
			onSelectIndex={setSelectedIndex}
			pendingMessage={messages.searching ? SEARCHING_MESSAGES : undefined}
			query={query}
			selectedIndex={selectedIndex}
		/>
	);
}
