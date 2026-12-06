import { ChevronLeft } from 'lucide-react';
import {
	createContext,
	type KeyboardEvent,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from 'react';
import { Button, IconButton } from './buttons.tsx';
import { Icon } from './icons.tsx';
import { useWide, WIDE } from './root.tsx';
import { Row } from './rows.tsx';

type Data = Record<`data-${string}`, string | undefined>;

export type ToastContent = {
	text: string;
	undo?: () => void;
	/** Called once when the toast leaves without Undo: its time ran out, it was closed, another took its place, or its page went away. */
	done?: () => void;
};
type PageValue = { wide: boolean; toast: (toast: ToastContent) => void };
const PageContext = createContext<PageValue | null>(null);

function usePage(): PageValue {
	const page = useContext(PageContext);
	if (!page) throw new Error('This component needs a Page above it.');
	return page;
}

/** Whether the page is at least 600px wide. */
export function usePageWide(): boolean {
	return usePage().wide;
}

/** Shows a toast on this page, and only this page. Never for an error (rule 32). */
export function useToast(): (toast: ToastContent) => void {
	return usePage().toast;
}

const TOAST = 10_000;

function Toast({ toast, onDone }: { toast: ToastContent; onDone: () => void }) {
	const [held, setHeld] = useState(false);
	const left = useRef(TOAST);
	const done = useRef(onDone);
	done.current = onDone;
	const undone = useRef(false);
	const gone = useRef(false);
	const leaving = useRef(toast.done);
	leaving.current = toast.done;
	useEffect(() => {
		gone.current = false;
		return () => {
			gone.current = true;
			// Strict mode unmounts and mounts again at once; only a toast that stays gone has left.
			queueMicrotask(() => {
				if (gone.current && !undone.current) leaving.current?.();
			});
		};
	}, []);
	useEffect(() => {
		if (held) return;
		const from = Date.now();
		const timer = setTimeout(() => done.current(), left.current);
		return () => {
			clearTimeout(timer);
			left.current -= Date.now() - from;
		};
	}, [held]);
	return (
		<div
			className="tds-toast"
			role="status"
			onPointerEnter={() => setHeld(true)}
			onPointerLeave={() => setHeld(false)}
			onFocus={() => setHeld(true)}
			onBlur={() => setHeld(false)}
		>
			<span>{toast.text}</span>
			{toast.undo ? (
				<Button
					kind="quiet"
					onClick={() => {
						undone.current = true;
						toast.undo?.();
						onDone();
					}}
				>
					Undo
				</Button>
			) : null}
			<IconButton icon="close" label="Close" onClick={onDone} />
		</div>
	);
}

export type PageProps = {
	children: ReactNode;
	/** Stays at the top as the page scrolls. */
	header?: ReactNode;
	/** Its own panes scroll, so the page does not. */
	panes?: boolean;
	label?: string;
	data?: Data;
	className?: string;
};

/** The pane everything else measures itself against (rule 26). Never put one in another. */
export function Page({ children, header, panes, label, data, className }: PageProps) {
	const [ref, wide] = useWide(WIDE);
	const [toast, setToast] = useState<(ToastContent & { id: number }) | null>(null);
	const id = useRef(0);
	const show = useCallback((next: ToastContent) => {
		id.current += 1;
		setToast({ ...next, id: id.current });
	}, []);
	const value = useMemo(() => ({ wide, toast: show }), [wide, show]);
	return (
		<PageContext.Provider value={value}>
			<main
				className={`tds-page${className ? ` ${className}` : ''}`}
				ref={ref}
				aria-label={label}
				{...data}
			>
				<div className={`tds-page-in${panes ? ' tds-fixed' : ''}`}>
					{header ? <div className="tds-header">{header}</div> : null}
					{children}
				</div>
				{toast ? <Toast key={toast.id} toast={toast} onDone={() => setToast(null)} /> : null}
			</main>
		</PageContext.Provider>
	);
}

export type LaunchProps = {
	/** What is being started: a project, Home, a folder. */
	title: string;
	/** A line under the title, such as the server it is on. */
	aside?: ReactNode;
	label?: string;
	data?: Data;
	className?: string;
	/** Cards: what the page says, then its starts as rows, then anything else it offers. */
	children: ReactNode;
};

/**
 * A place a person lands on before anything is open (rule 20): one column at
 * most 640px wide, centred in its pane from 600px and the pane itself below,
 * a heading, then cards. Inside the column, the column is the ruler.
 */
export function Launch({ title, aside, label, data, className, children }: LaunchProps) {
	return (
		<Page label={label ?? title} data={data} className={`tds-launch${className ? ` ${className}` : ''}`}>
			<div className="tds-launch-column" data-tds-launch-column="">
				<div className="tds-launch-head">
					<h2 className="tds-launch-title" title={title}>
						{title}
					</h2>
					{aside ? <p className="tds-launch-aside">{aside}</p> : null}
				</div>
				{children}
			</div>
		</Page>
	);
}

export type PageHeaderProps = {
	title: ReactNode;
	/** One step: the parent, by name (rule 12). */
	back?: { label: string; onPress: () => void };
	actions?: ReactNode;
	/** A count or a short word beside the title, such as how many it shows. */
	note?: ReactNode;
	data?: Data;
};

export function PageHeader({ title, back, actions, note, data }: PageHeaderProps) {
	return (
		<div className="tds-hd" {...data}>
			{back ? (
				<>
					<button type="button" className="tds-back" onClick={back.onPress}>
						<Icon of={ChevronLeft} />
						<span className="tds-cut">{back.label}</span>
					</button>
					<span className="tds-back-sep" aria-hidden="true">
						/
					</span>
				</>
			) : null}
			{note !== undefined && note !== null ? (
				<h2 className="tds-hd-title" data-note="">
					<span className="tds-cut">{title}</span>
					<span className="tds-hd-note">{note}</span>
				</h2>
			) : (
				<h2 className="tds-hd-title tds-cut">{title}</h2>
			)}
			{actions ? <div className="tds-hd-actions">{actions}</div> : null}
		</div>
	);
}

export type EntityHeaderProps = {
	name: ReactNode;
	avatar: ReactNode;
	status?: ReactNode;
	actions?: ReactNode;
};

/** Who this is, kept on screen at every depth (rule 11). */
export function EntityHeader({ name, avatar, status, actions }: EntityHeaderProps) {
	return (
		<div className="tds-hd tds-entity">
			{avatar}
			<h1 className="tds-hd-title tds-cut">{name}</h1>
			{status ? <span className="tds-entity-status">{status}</span> : null}
			{actions ? <div className="tds-hd-actions">{actions}</div> : null}
		</div>
	);
}

export type Place = {
	id: string;
	label: string;
	icon?: ReactNode;
	detail?: ReactNode;
	value?: ReactNode;
	/** Heads a group of rows, in a sidebar or on a phone. */
	group?: string;
	/** How many things it holds. Ends its row, in a sidebar too, and follows its tab. */
	count?: number;
	data?: Data;
};

function moveTab(event: KeyboardEvent<HTMLElement>) {
	const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
	const now = tabs.indexOf(event.target as HTMLElement);
	const next =
		event.key === 'ArrowRight'
			? now + 1
			: event.key === 'ArrowLeft'
				? now - 1
				: event.key === 'Home'
					? 0
					: event.key === 'End'
						? tabs.length - 1
						: null;
	if (now === -1 || next === null) return;
	event.preventDefault();
	const tab = tabs[(next + tabs.length) % tabs.length];
	tab?.focus();
	tab?.click();
}

/** One line of places from 600px. Never scrolls, wraps or shrinks (rule 13). */
export function Tabs({
	places,
	place,
	onPlace,
	label,
}: {
	places: Place[];
	place: string;
	onPlace: (id: string) => void;
	label: string;
}) {
	return (
		<div className="tds-tabs" role="tablist" aria-label={label} onKeyDown={moveTab}>
			{places.map((each) => (
				<button
					type="button"
					role="tab"
					className="tds-tab"
					key={each.id}
					aria-selected={each.id === place}
					tabIndex={each.id === place ? 0 : -1}
					{...each.data}
					onClick={() => onPlace(each.id)}
				>
					{each.label}
					{each.count === undefined ? null : (
						<span className="tds-tab-count">
							{each.count}
							<span className="tds-sr"> items</span>
						</span>
					)}
				</button>
			))}
		</div>
	);
}

/** Places as rows: a phone's index, or a sidebar. */
export function PlaceRows({
	places,
	place,
	onPlace,
	sidebar,
}: {
	places: Place[];
	place?: string | null;
	onPlace: (id: string) => void;
	sidebar?: boolean;
}) {
	let group: string | undefined;
	return (
		<nav>
			{places.map((each) => {
				const heading = each.group && each.group !== group ? each.group : null;
				group = each.group;
				return (
					<div key={each.id}>
						{heading ? <h3 className="tds-sec">{heading}</h3> : null}
						<Row
							title={each.label}
							detail={sidebar ? undefined : each.detail}
							value={
								each.count === undefined ? (
									sidebar ? undefined : each.value
								) : (
									<>
										{each.count}
										<span className="tds-sr"> items</span>
									</>
								)
							}
							mark={each.icon}
							end="next"
							selected={sidebar && each.id === place}
							onPress={() => onPlace(each.id)}
							pressData={each.data}
						/>
					</div>
				);
			})}
		</nav>
	);
}

export type EntityPageProps = {
	/** Who, as plain text, for the back link. */
	name: string;
	avatar: ReactNode;
	status?: ReactNode;
	actions?: ReactNode;
	places: Place[];
	/** Null is the phone's index. From 600px the first place shows instead. */
	place: string | null;
	onPlace: (id: string | null) => void;
	/** Leaves the entity altogether, from its index on a phone. */
	onLeave?: { label: string; onPress: () => void };
	/** Something opened inside a place. Takes the place of the tabs. */
	inside?: { title: ReactNode; onBack: () => void };
	/** For the second row, beside the title. */
	placeActions?: ReactNode;
	panes?: boolean;
	children: (place: string) => ReactNode;
	data?: Data;
};

/** A bot, person or project: its header, its places, and the place you are in. */
export function EntityPage(props: EntityPageProps) {
	return (
		<Page panes={props.panes} label={props.name} data={{ 'data-entity': '', ...props.data }}>
			<EntityPageBody {...props} />
		</Page>
	);
}

function EntityPageBody({
	name,
	avatar,
	status,
	actions,
	places,
	place,
	onPlace,
	onLeave,
	inside,
	placeActions,
	children,
}: EntityPageProps) {
	const wide = usePageWide();
	const shown = places.find((each) => each.id === place) ?? (wide ? places[0] : undefined);
	return (
		<>
			<div className="tds-header">
				<EntityHeader name={name} avatar={avatar} status={status} actions={actions} />
				{inside && shown ? (
					<PageHeader
						title={inside.title}
						back={{ label: shown.label, onPress: inside.onBack }}
						actions={placeActions}
					/>
				) : wide && shown ? (
					<Tabs places={places} place={shown.id} onPlace={onPlace} label={`${name} places`} />
				) : shown ? (
					<PageHeader
						title={shown.label}
						back={{ label: name, onPress: () => onPlace(null) }}
						actions={placeActions}
					/>
				) : onLeave ? (
					<PageHeader title={name} back={onLeave} />
				) : null}
			</div>
			{shown ? children(shown.id) : <PlaceRows places={places} onPlace={onPlace} />}
		</>
	);
}

export type SidebarPageProps = {
	title: string;
	places: Place[];
	place: string | null;
	onPlace: (id: string | null) => void;
	/** Above the places. */
	search?: ReactNode;
	inside?: { title: ReactNode; onBack: () => void };
	/**
	 * Shown in the pane in place of any place: what a search found, or why no
	 * place can be shown. On a phone it shows once `place` is not null.
	 */
	instead?: { title: ReactNode; content: ReactNode };
	onLeave?: { label: string; onPress: () => void };
	actions?: ReactNode;
	children: (place: string) => ReactNode;
	data?: Data;
};

/** For more places than fit as tabs (rule 22). */
export function SidebarPage(props: SidebarPageProps) {
	return (
		<Page panes label={props.title} data={props.data}>
			<SidebarPageBody {...props} />
		</Page>
	);
}

function SidebarPageBody({
	title,
	places,
	place,
	onPlace,
	search,
	inside,
	instead,
	onLeave,
	actions,
	children,
}: SidebarPageProps) {
	const wide = usePageWide();
	const shown = places.find((each) => each.id === place) ?? (wide ? places[0] : undefined);
	const toPlaces = wide ? undefined : { label: title, onPress: () => onPlace(null) };
	const back = inside ? { label: shown?.label ?? title, onPress: inside.onBack } : toPlaces;
	const other = instead && (wide || place !== null) ? instead : null;
	return (
		<div className="tds-panes" data-kind="sidebar">
			<div className="tds-pane" data-away={shown || other ? '' : undefined}>
				<div className="tds-header">
					<PageHeader title={title} back={wide ? undefined : onLeave} />
				</div>
				{search}
				<PlaceRows places={places} place={shown?.id} onPlace={onPlace} sidebar={wide} />
			</div>
			{other ? (
				<div className="tds-pane" key="instead">
					<div className="tds-header">
						<PageHeader title={other.title} back={toPlaces} actions={actions} />
					</div>
					{other.content}
				</div>
			) : shown ? (
				<div className="tds-pane" key={shown.id}>
					<div className="tds-header">
						<PageHeader title={inside?.title ?? shown.label} back={back} actions={actions} />
					</div>
					{children(shown.id)}
				</div>
			) : null}
		</div>
	);
}

export type ListDetailProps = {
	list: ReactNode;
	/** Null when nothing is open. */
	detail: ReactNode | null;
	/** Shown in place of both panes when there is nothing to list (rule 42). */
	empty?: ReactNode;
};

/** Side by side from 600px, one at a time below it (rule 10). Never a third pane. */
export function ListDetail({ list, detail, empty }: ListDetailProps) {
	if (empty) return <div className="tds-body">{empty}</div>;
	return (
		<div className="tds-panes" data-kind="detail">
			<div className="tds-pane" data-away={detail !== null ? '' : undefined}>
				{list}
			</div>
			{detail !== null ? <div className="tds-pane">{detail}</div> : null}
		</div>
	);
}

/** One pane that its rows measure, for a list with columns. */
export function Body({ children }: { children: ReactNode }) {
	return <div className="tds-body tds-pane">{children}</div>;
}

/**
 * Fields and settings, up to 640px, on the left ruler (rule 20). `card` groups
 * them on one ground: a band from edge to edge under 600px, and a bordered
 * card with each control at its end above.
 */
export function Form({
	children,
	onSubmit,
	submit,
	busy,
	label,
	card,
}: {
	children: ReactNode;
	card?: boolean;
	/** Returns the name of the first field in error, to focus it. */
	onSubmit?: () => undefined | string | Promise<undefined | string>;
	/** Names what it makes. Never disabled (rule 34). */
	submit?: string;
	busy?: boolean;
	label?: string;
}) {
	const form = useRef<HTMLFormElement>(null);
	return (
		<form
			ref={form}
			className="tds-form"
			aria-label={label}
			noValidate
			onSubmit={async (event) => {
				event.preventDefault();
				const wrong = await onSubmit?.();
				if (wrong) form.current?.querySelector<HTMLElement>(`[name="${CSS.escape(wrong)}"]`)?.focus();
			}}
		>
			{card ? <div className="tds-card">{children}</div> : children}
			{submit ? (
				<div className="tds-actions">
					<Button kind="primary" type="submit" busy={busy}>
						{submit}
					</Button>
				</div>
			) : null}
		</form>
	);
}

/** Prose on the ruler, up to 640px. `reading` is for long text. */
export function Text({ children, reading }: { children: ReactNode; reading?: boolean }) {
	return (
		<div className="tds-text" data-reading={reading ? '' : undefined}>
			{children}
		</div>
	);
}

/** Buttons that belong to a page or section. The primary comes first. A dialog uses `DialogActions`. */
export function Actions({ children }: { children: ReactNode }) {
	return <div className="tds-actions">{children}</div>;
}

export type CardPartProps = {
	/** Names what it holds, on the card's ground. */
	label?: string;
	help?: ReactNode;
	children?: ReactNode;
	className?: string;
	data?: Data;
};

/**
 * Something of the product's own in a `Form card`: an editor, a table, a
 * note. It gets the card's line, edge and ground, so nothing sits on the page.
 */
export function CardPart({ label, help, children, className, data }: CardPartProps) {
	const id = useId();
	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset draws its own frame inside the card.
		<div
			className={`tds-card-part${className ? ` ${className}` : ''}`}
			role="group"
			aria-labelledby={label ? id : undefined}
			{...data}
		>
			{label ? (
				<div className="tds-label" id={id}>
					{label}
				</div>
			) : null}
			{children}
			{help ? <div className="tds-help">{help}</div> : null}
		</div>
	);
}
