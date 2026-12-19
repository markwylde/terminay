import {
	Bot,
	CircleArrowUp,
	CircleCheck,
	CircleX,
	FileDown,
	Info,
	MessageSquare,
	SquareTerminal,
	TriangleAlert,
	Workflow,
} from 'lucide-react';
import { type HTMLAttributes, type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react';
import { IconButton } from './buttons.tsx';
import { Icon, type LucideIcon } from './icons.tsx';
import { MenuButton, type MenuItem } from './menus.tsx';

export type NotificationOutcome = 'done' | 'needs-you' | 'failed' | 'warning' | 'news';

/** What a notification can be about, each with its icon and what its colour says by default (rule 65). */
export const NOTIFICATION_CATEGORIES = {
	agent: { label: 'Agent', icon: Bot },
	bot: { label: 'Bot', icon: MessageSquare, outcome: 'news' },
	terminal: { label: 'Terminal', icon: SquareTerminal },
	run: { label: 'Run', icon: Workflow },
	update: { label: 'Update', icon: CircleArrowUp },
	file: { label: 'File', icon: FileDown },
	info: { label: 'Info', icon: Info, outcome: 'news' },
	success: { label: 'Success', icon: CircleCheck, outcome: 'done' },
	warning: { label: 'Warning', icon: TriangleAlert, outcome: 'warning' },
	error: { label: 'Error', icon: CircleX, outcome: 'failed' },
} as const satisfies Record<string, { label: string; icon: LucideIcon; outcome?: NotificationOutcome }>;

export type NotificationRowCategory = keyof typeof NOTIFICATION_CATEGORIES;

/** Said after the category, so colour alone never tells two rows apart (rule 7). */
const OUTCOME_WORDS: Record<NotificationOutcome, string> = {
	done: 'done',
	'needs-you': 'needs you',
	failed: 'failed',
	warning: 'warning',
	news: 'new',
};

export type NotificationRowProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
	category: NotificationRowCategory;
	/** How it went. Left out, what the category says by itself, if anything. */
	outcome?: NotificationOutcome;
	/** What happened. */
	headline: ReactNode;
	/** How long ago, already in words. */
	age?: string | null;
	/** Who it is from. */
	source?: ReactNode;
	/** What was said, after the source on the second line. */
	message?: ReactNode;
	/** An action that was refused. Starts the second line, so it is never what is cut. */
	problem?: string;
	/** Names the row's own controls, as in "Dismiss Terminal 1". */
	name?: string;
	/** Goes to what it is about. Left out when there is nowhere to go. */
	onPress?: () => void;
	onDismiss: () => void;
	/** The row's own actions, held in **More**. */
	actions?: MenuItem[];
	/** Says the row as it arrives. */
	announce?: 'status' | 'alert';
	dismissData?: Record<`data-${string}`, string>;
};

/** The width a line's words need, whether or not they are cut. */
function wordsWidth(line: Element): number {
	const range = line.ownerDocument.createRange();
	range.selectNodeContents(line);
	return range.getBoundingClientRect().width;
}

/** The one shape of a notification (rule 65): two lines, a category icon, More and Dismiss. */
export function NotificationRow({
	category,
	outcome,
	headline,
	age,
	source,
	message,
	problem,
	name,
	onPress,
	onDismiss,
	actions = [],
	announce,
	dismissData,
	className,
	...rest
}: NotificationRowProps) {
	const { label, icon, ...own } = NOTIFICATION_CATEGORIES[category];
	const byItself: NotificationOutcome | undefined = 'outcome' in own ? own.outcome : undefined;
	const tone = outcome ?? byItself;
	const said = outcome !== undefined && outcome !== byItself ? OUTCOME_WORDS[outcome] : undefined;
	const [cut, setCut] = useState(false);
	const [all, setAll] = useState(false);
	const text = useRef<HTMLDivElement>(null);
	// A row keeps its place when what it says is replaced, as when a bot posts
	// again. The new words start cut like any other row's.
	const words = `${headline}\n${message}`;
	const [shown, setShown] = useState(words);
	if (shown !== words) {
		setShown(words);
		setAll(false);
	}
	const detail = useId();

	useLayoutEffect(() => {
		const box = text.current;
		if (!box || all) return;
		const measure = () => {
			const [first, second] = box.children;
			const title = first?.firstElementChild;
			const said = title?.lastElementChild;
			const after = box.nextElementSibling;
			const dismiss = box.parentElement?.lastElementChild;
			if (!first || !title || !said || !second || !after || !dismiss) return;
			// Measured as if More were not there: showing it must not be what
			// makes it needed, or the row would flicker between the two.
			const extra =
				actions.length === 0 ? dismiss.getBoundingClientRect().left - after.getBoundingClientRect().left : 0;
			const width = box.getBoundingClientRect().width + extra;
			const aside = first.getBoundingClientRect().width - title.getBoundingClientRect().width;
			setCut(wordsWidth(said) > width - aside + 0.5 || wordsWidth(second) > width + 0.5);
		};
		measure();
		const resized = new ResizeObserver(measure);
		resized.observe(box);
		// A terminal's live title changes inside the row without drawing it again.
		const reworded = new MutationObserver(measure);
		reworded.observe(box, { characterData: true, childList: true, subtree: true });
		return () => {
			resized.disconnect();
			reworded.disconnect();
		};
	}, [all, actions.length]);

	const items: MenuItem[] = [
		...actions,
		...(cut || all
			? [
					{
						id: 'text',
						label: all ? 'Show less' : 'Show all text',
						line: actions.length > 0,
						onSelect: () => setAll(!all),
					},
				]
			: []),
	];
	const kind = (
		<span className="tds-sr">
			{label}
			{said ? `, ${said}` : ''}:{' '}
		</span>
	);
	const parts = [source, message].filter((part) => part !== undefined && part !== null && part !== '');
	return (
		<div
			{...rest}
			className={`tds-notification${className ? ` ${className}` : ''}`}
			data-notification-category={category}
			data-outcome={tone}
			data-all={all ? '' : undefined}
		>
			<span className="tds-slot">
				<Icon of={icon} />
			</span>
			<div className="tds-notification-text" ref={text} role={announce}>
				<div className="tds-notification-first">
					{onPress ? (
						<button
							type="button"
							className="tds-notification-title tds-row-press"
							aria-describedby={detail}
							onClick={onPress}
						>
							{kind}
							<span>{headline}</span>
						</button>
					) : (
						<span className="tds-notification-title">
							{kind}
							<span>{headline}</span>
						</span>
					)}
					{age ? <span className="tds-notification-age">{age}</span> : null}
				</div>
				<div className="tds-notification-detail" id={detail}>
					{problem ? (
						<span className="tds-error" role="status">
							{problem}
						</span>
					) : null}
					{parts.map((part, index) => (
						// The parts never change order.
						<span key={index === 0 ? 'first' : 'second'}>
							{index > 0 || problem ? ' · ' : ''}
							{part}
						</span>
					))}
				</div>
			</div>
			{items.length > 0 ? (
				<span className="tds-notification-more">
					<MenuButton icon="more" label={name ? `More for ${name}` : 'More'} items={items} />
				</span>
			) : null}
			<IconButton icon="close" label={name ? `Dismiss ${name}` : 'Dismiss'} onClick={onDismiss} {...dismissData} />
		</div>
	);
}
