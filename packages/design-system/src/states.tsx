import { ChevronRight } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Button, type ButtonKind, IconButton } from './buttons.tsx';
import { Icon } from './icons.tsx';

/** The eight status words, and no others (rule 39). */
export const STATUSES = {
	working: 'Working',
	'needs-you': 'Needs you',
	queued: 'Queued',
	done: 'Done',
	failed: 'Failed',
	stopped: 'Stopped',
	idle: 'Idle',
	offline: 'Offline',
} as const;

export type StatusName = keyof typeof STATUSES;

/** The mark alone. Use it only where the word is beside it. */
export function StatusDot({ status, solid }: { status: StatusName; solid?: boolean }) {
	return <span className="tds-dot" aria-hidden="true" data-status={status} data-solid={solid ? '' : undefined} />;
}

/** The mark and its word, then when or why. */
export function Status({ status, detail }: { status: StatusName; detail?: ReactNode }) {
	return (
		<span className="tds-status">
			<StatusDot status={status} />
			<span>
				{STATUSES[status]}
				{detail ? <>, {detail}</> : null}
			</span>
		</span>
	);
}

/** 28px, whoever it is, so its side is on the ruler (rule 4). */
export function Avatar({ name, image, status }: { name: string; image?: ReactNode; status?: StatusName }) {
	return (
		<span className="tds-avatar" aria-hidden="true">
			{image ?? name.trim().charAt(0).toUpperCase()}
			{status ? <StatusDot status={status} /> : null}
		</span>
	);
}

type Action = { label: string; onPress: () => void; kind?: ButtonKind };

type Data = Record<`data-${string}`, string>;

type BannerBase = {
	mark?: ReactNode;
	/** What happened. */
	title: ReactNode;
	data?: Data;
};

/** A banner that says what happened, with its ways out as buttons. */
type BannerSays = BannerBase & {
	/** What is safe, and what to do. */
	detail?: ReactNode;
	action?: Action;
	/** The other way out, when there are two: keep mine, or take theirs. */
	second?: Action;
	/** The technical text, one press away. */
	technical?: string;
	/** A transfer under way: its bar sits between the words and the action. */
	progress?: { value: number; max: number; label: string };
	/** `alert` interrupts a screen reader; `status` waits. */
	role?: 'alert' | 'status';
	onPress?: undefined;
	pressData?: undefined;
	onDismiss?: undefined;
	dismissData?: undefined;
};

/** A banner that opens what it tells of: one line, pressed anywhere on its band. */
type BannerOpens = BannerBase & {
	onPress: () => void;
	pressData?: Data;
	/** Adds a Dismiss control, pressed apart from the band. */
	onDismiss?: () => void;
	dismissData?: Data;
	/** Left out, it is not read aloud when it changes: it is a control first. */
	role?: 'alert' | 'status';
	detail?: undefined;
	action?: undefined;
	second?: undefined;
	technical?: undefined;
	progress?: undefined;
};

export type BannerProps = BannerSays | BannerOpens;

/** A page's notice, under its header and as wide as the page (rules 20, 43 and 44). */
export function Banner(props: BannerProps) {
	return props.onPress ? <OpeningBanner {...props} /> : <SayingBanner {...props} />;
}

function OpeningBanner({ mark, title, onPress, pressData, onDismiss, dismissData, role, data }: BannerOpens) {
	return (
		<div className="tds-banner" data-press="" role={role} {...data}>
			{mark ? <span className="tds-slot">{mark}</span> : null}
			<span className="tds-banner-text">
				<button type="button" className="tds-row-title tds-row-press" {...pressData} onClick={onPress}>
					{title}
				</button>
			</span>
			{onDismiss ? (
				<span className="tds-row-action">
					<IconButton icon="close" label="Dismiss" {...dismissData} onClick={onDismiss} />
				</span>
			) : null}
			<Icon of={ChevronRight} className="tds-end-next" />
		</div>
	);
}

function SayingBanner({ mark, title, detail, action, second, technical, progress, role = 'status', data }: BannerSays) {
	const [open, setOpen] = useState(false);
	return (
		<div className="tds-banner" role={role} {...data}>
			{mark ? <span className="tds-slot">{mark}</span> : null}
			<span className="tds-banner-text">
				<b>{title}</b>
				{detail ? <span>{detail}</span> : null}
			</span>
			{progress ? <Progress {...progress} /> : null}
			{technical ? (
				<Button kind="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
					Details
				</Button>
			) : null}
			{action ? (
				<Button kind={action.kind ?? 'outlined'} onClick={action.onPress}>
					{action.label}
				</Button>
			) : null}
			{second ? (
				<Button kind={second.kind ?? 'outlined'} onClick={second.onPress}>
					{second.label}
				</Button>
			) : null}
			{technical && open ? (
				<>
					<pre>{technical}</pre>
					<Button kind="quiet" onClick={() => void navigator.clipboard?.writeText(technical)}>
						Copy
					</Button>
				</>
			) : null}
		</div>
	);
}

/**
 * How far a transfer of known size has got. The bar alone: the words beside it
 * say the sizes (rule 45), and `label` names it for a screen reader.
 */
export function Progress({ value, max, label }: { value: number; max: number; label: string }) {
	const done = max > 0 ? Math.min(1, Math.max(0, value / max)) : 1;
	return <progress className="tds-progress" aria-label={label} max={1} value={done} />;
}

/** One sentence on the ruler, then one action (rule 41). */
export function EmptyState({ text, action }: { text: string; action?: Action }) {
	return (
		<div className="tds-empty">
			<p>{text}</p>
			{action ? (
				<Button kind={action.kind ?? 'primary'} onClick={action.onPress}>
					{action.label}
				</Button>
			) : null}
		</div>
	);
}

const QUIET = 300;
const LONG = 10_000;

/** Nothing for 300ms, then rows where the real ones will be, then what is awaited (rule 40). */
export function Placeholder({
	rows = 4,
	two,
	mark,
	waitingFor,
}: {
	rows?: number;
	two?: boolean;
	mark?: boolean;
	waitingFor?: string;
}) {
	const [stage, setStage] = useState(0);
	useEffect(() => {
		const first = setTimeout(() => setStage(1), QUIET);
		const second = setTimeout(() => setStage(2), LONG);
		return () => {
			clearTimeout(first);
			clearTimeout(second);
		};
	}, []);
	return (
		<div aria-busy="true" role="status" aria-label={waitingFor ?? 'Loading'}>
			{stage > 0
				? Array.from({ length: rows }, (_, index) => (
						<div className="tds-row" data-two={two ? '' : undefined} key={index}>
							{mark ? (
								<span className="tds-slot">
									<span className="tds-bone" />
								</span>
							) : null}
							<span className="tds-row-text">
								<span className="tds-bone" />
								{two ? <span className="tds-bone" style={{ width: '60%' }} /> : null}
							</span>
						</div>
					))
				: null}
			{stage > 1 && waitingFor ? <div className="tds-help">{waitingFor}</div> : null}
		</div>
	);
}

/**
 * Over a terminal's last line when nothing typed would arrive (rule 57).
 * `detail` is why the last try failed, in a sentence, when that is known.
 */
export function LostStrip({ since, onRetry, detail }: { since: string; onRetry?: () => void; detail?: ReactNode }) {
	return (
		<div className="tds-lost" role="status">
			<span className="tds-slot">
				<StatusDot status="offline" />
			</span>
			<span>
				Offline since {since}. Reconnecting.{detail ? <> {detail}</> : null}
			</span>
			{onRetry ? (
				<Button kind="quiet" onClick={onRetry}>
					Try now
				</Button>
			) : null}
		</div>
	);
}
