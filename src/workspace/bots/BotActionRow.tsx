import type { BotActionTarget } from '@terminay/protocol';
import {
	Brain,
	Check,
	ChevronDown,
	Clock,
	Folder,
	LayoutTemplate,
	ListChecks,
	type LucideIcon,
	MessageSquare,
	Settings,
	SquareTerminal,
	Wrench,
	X,
	Zap,
} from 'lucide-react';
import { useId, useState } from 'react';
import { messageTime } from './BotTranscript';
import {
	actionGroupKey,
	actionRevealNotice,
	type BotActionItem,
	type BotActionReveal,
	collapseActions,
	expandActionGroup,
	isActionGroupExpanded,
	summarizeActions,
} from './botActions';

const ICONS: Record<BotActionTarget['kind'], LucideIcon> = {
	project: Folder,
	terminal: SquareTerminal,
	workflow: ListChecks,
	automation: Zap,
	workflowTemplate: LayoutTemplate,
	trigger: Clock,
	settings: Settings,
	memory: Brain,
	botMessage: MessageSquare,
};

const iconFor = (item: BotActionItem): LucideIcon =>
	item.activity.target ? ICONS[item.activity.target.kind] : Wrench;

export type RevealAction = (
	target: BotActionTarget,
) => Promise<BotActionReveal>;

/** A run of consecutive Terminay actions in Chat (ADR-0134). */
export function BotActionGroup({
	botId,
	items,
	onReveal,
}: Readonly<{
	botId: string;
	items: readonly BotActionItem[];
	onReveal?: RevealAction;
}>) {
	const key = actionGroupKey(items);
	const [expanded, setExpanded] = useState(() =>
		isActionGroupExpanded(botId, key),
	);
	// Where Chat is narrow, a group of more than one row folds to one summary
	// row that opens the whole list in place; wide Chat never shows it.
	const [open, setOpen] = useState(false);
	const listId = useId();
	const summary = items.length > 1 ? summarizeActions(items) : undefined;
	const { shown, hidden } = collapseActions(items, expanded || open);
	return (
		<div
			className="bots-actions"
			data-terminay-bot-actions={items.length}
			data-summary={summary ? 'true' : undefined}
			data-open={open ? 'true' : undefined}
		>
			{summary?.latest ? (
				<ActionSummary
					count={summary.count}
					failed={summary.failed}
					latest={summary.latest}
					open={open}
					listId={listId}
					onToggle={() => setOpen((value) => !value)}
				/>
			) : null}
			{hidden > 0 ? (
				<button
					type="button"
					className="bots-actions__more"
					onClick={() => {
						expandActionGroup(botId, key);
						setExpanded(true);
					}}
				>
					Show {hidden} earlier action{hidden === 1 ? '' : 's'}
				</button>
			) : null}
			<ul
				id={listId}
				className="bots-actions__list"
				aria-label="Terminay actions"
			>
				{shown.map((item) => (
					<BotActionRow key={item.key} item={item} onReveal={onReveal} />
				))}
			</ul>
		</div>
	);
}

/** A folded group's one line: how many, the latest, and any failures. */
function ActionSummary({
	count,
	failed,
	latest,
	open,
	listId,
	onToggle,
}: Readonly<{
	count: number;
	failed: number;
	latest: BotActionItem;
	open: boolean;
	listId: string;
	onToggle: () => void;
}>) {
	const Icon = iconFor(latest);
	const latestFailed = latest.activity.outcome === 'failed';
	return (
		<button
			type="button"
			className="bots-actions__summary"
			aria-expanded={open}
			aria-controls={listId}
			data-terminay-bot-actions-summary={count}
			onClick={onToggle}
		>
			<Icon className="bots-action__icon" size={14} aria-hidden="true" />
			<span className="bots-action__text">
				{count} actions · {latest.text}
			</span>
			{latestFailed ? (
				<X
					className="bots-action__mark bots-action__mark--failed"
					size={13}
					aria-label="Failed"
				/>
			) : (
				<Check
					className="bots-action__mark bots-action__mark--done"
					size={13}
					aria-label="Done"
				/>
			)}
			{failed > 0 ? (
				<span
					className="bots-actions__failed"
					data-terminay-bot-actions-failed={failed}
				>
					{failed} failed
				</span>
			) : null}
			<ChevronDown
				className="bots-actions__chevron"
				size={14}
				aria-hidden="true"
			/>
		</button>
	);
}

function BotActionRow({
	item,
	onReveal,
}: Readonly<{ item: BotActionItem; onReveal?: RevealAction }>) {
	const { activity } = item;
	const [notice, setNotice] = useState<string>();
	const [busy, setBusy] = useState(false);
	const Icon = iconFor(item);
	const failed = activity.outcome === 'failed';
	const when = new Date(item.at);
	const reveal = async () => {
		const target = activity.target;
		if (!target || !onReveal || busy) return;
		setBusy(true);
		try {
			setNotice(actionRevealNotice(target, await onReveal(target)));
		} catch {
			setNotice('Could not open it');
		} finally {
			setBusy(false);
		}
	};
	const linkable = activity.target !== undefined && onReveal !== undefined;
	const content = (
		<>
			<Icon className="bots-action__icon" size={14} aria-hidden="true" />
			<span className="bots-action__text">
				{item.text}
				{failed && activity.reason ? (
					<span className="bots-action__reason">
						{' · '}
						{activity.reason}
					</span>
				) : null}
			</span>
			{failed ? (
				<X
					className="bots-action__mark bots-action__mark--failed"
					size={13}
					aria-label="Failed"
				/>
			) : (
				<Check
					className="bots-action__mark bots-action__mark--done"
					size={13}
					aria-label="Done"
				/>
			)}
			{activity.count > 1 ? (
				<span
					className="bots-action__count"
					data-terminay-bot-action-count={activity.count}
				>
					×{activity.count}
				</span>
			) : null}
			<time className="bots-action__time" dateTime={when.toISOString()}>
				{messageTime(item.at)}
			</time>
		</>
	);
	return (
		<li
			className={`bots-action${failed ? ' bots-action--failed' : ''}${linkable ? ' bots-action--link' : ''}`}
			data-terminay-bot-action={activity.tool}
			data-terminay-bot-action-outcome={activity.outcome}
			title={`${item.text} · ${when.toLocaleString(undefined, {
				dateStyle: 'full',
				timeStyle: 'medium',
			})}`}
		>
			{linkable ? (
				<button
					type="button"
					className="bots-action__open"
					onClick={() => void reveal()}
					disabled={busy}
				>
					{content}
				</button>
			) : (
				content
			)}
			{notice ? (
				<span className="bots-action__notice" role="status">
					{notice}
				</span>
			) : null}
		</li>
	);
}
