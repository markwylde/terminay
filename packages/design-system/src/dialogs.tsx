import {
	createContext,
	type KeyboardEvent,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useId,
	useRef,
	useState,
} from 'react';
import { Button } from './buttons.tsx';
import { Layer, SchemeContext, useFocusReturn, useOnlyOverlay, useRoot } from './root.tsx';

const FOCUSABLE =
	'button:not([tabindex="-1"]), [href], summary, input, textarea, select, [tabindex]:not([tabindex="-1"])';

/** Keeps Tab inside `element`. */
export function trapTab(event: KeyboardEvent, element: HTMLElement | null) {
	if (event.key !== 'Tab' || !element) return;
	const all = [...element.querySelectorAll<HTMLElement>(FOCUSABLE)];
	const first = all[0];
	const last = all.at(-1);
	const active = element.ownerDocument.activeElement;
	if (event.shiftKey && active === first) {
		event.preventDefault();
		last?.focus();
	} else if (!event.shiftKey && active === last) {
		event.preventDefault();
		first?.focus();
	}
}

/**
 * A dialog's buttons, at its trailing edge (rule 30). Give them in the order
 * they read: any others, then the way back, then the primary or filled danger
 * button last. They wrap at the trailing edge when they do not fit.
 * `inset` is for a dialog whose body is a page or form: the row takes the
 * page's inset, as `Actions` does, so it ends where the cards end.
 */
export function DialogActions({ children, inset }: { children: ReactNode; inset?: boolean }) {
	return (
		<div className="tds-dialog-actions" data-inset={inset ? '' : undefined}>
			{children}
		</div>
	);
}

export type ConfirmProps = {
	open: boolean;
	/** Names the thing: "Delete Nightly build?" */
	title: string;
	/** What is lost. Left out when nothing is, such as a question that only has a choice. */
	body?: ReactNode;
	/** The verb: "Delete". */
	verb: string;
	/** Deletes or loses something. Left out, the button is primary. */
	danger?: boolean;
	onAnswer: (yes: boolean) => void;
	/** Names the answer that changes nothing, where "Cancel" would not say it. */
	cancel?: string;
	/** Escape or a press outside. Left out, they answer no. */
	onDismiss?: () => void;
	/** A second answer that loses something: "Discard". It reads before Cancel. */
	other?: string;
	onOther?: () => void;
	data?: Record<`data-${string}`, string>;
	/** One control the answer depends on, such as a `Choice`, between the body and the buttons. */
	children?: ReactNode;
};

/** Asks before something that cannot be undone, starting on Cancel (rule 31). */
export function Confirm({
	open,
	title,
	body,
	verb,
	danger = true,
	onAnswer,
	cancel: cancelLabel = 'Cancel',
	onDismiss,
	other,
	onOther,
	data,
	children,
}: ConfirmProps) {
	const dismiss = onDismiss ?? (() => onAnswer(false));
	const { narrow } = useRoot();
	const id = useId();
	const box = useRef<HTMLDivElement>(null);
	const cancel = useRef<HTMLButtonElement>(null);
	useOnlyOverlay(open, dismiss);
	useFocusReturn(open, () => cancel.current);
	if (!open) return null;
	const says = body !== undefined && body !== null && body !== '';
	return (
		<Layer>
			<div className="tds-scrim" data-dim="" onPointerDown={dismiss} />
			<div
				ref={box}
				className="tds-dialog"
				role="alertdialog"
				aria-modal="true"
				aria-labelledby={`${id}-title`}
				aria-describedby={says ? `${id}-body` : undefined}
				data-wide={narrow ? undefined : ''}
				{...data}
				onKeyDown={(event) => {
					trapTab(event, box.current);
					if (event.key === 'Escape') {
						event.preventDefault();
						dismiss();
					}
					event.stopPropagation();
				}}
			>
				<h2 id={`${id}-title`}>{title}</h2>
				{says ? <p id={`${id}-body`}>{body}</p> : null}
				{children === undefined ? null : (
					<div className="tds-dialog-control">
						{children}
					</div>
				)}
				<DialogActions>
					{other === undefined ? null : (
						<Button kind="danger" onClick={onOther}>
							{other}
						</Button>
					)}
					<Button ref={cancel} onClick={() => onAnswer(false)}>
						{cancelLabel}
					</Button>
					<Button kind={danger ? 'danger-filled' : 'primary'} onClick={() => onAnswer(true)}>
						{verb}
					</Button>
				</DialogActions>
			</div>
		</Layer>
	);
}

export type ConfirmQuestion = Pick<ConfirmProps, 'title' | 'body' | 'verb' | 'danger'>;
/** A question, and the colours of the place that asked it. */
type Question = ConfirmQuestion & { other?: string; scheme?: 'dark' | null };
/** Which button answered: the verb, the second answer, or Cancel. */
export type ConfirmAnswer = 'verb' | 'other' | 'cancel';
type Ask = (question: Question) => Promise<ConfirmAnswer>;

/** The mounted provider's `ask`, for code that is not a component. */
let mountedAsk: Ask | null = null;

/**
 * Asks from outside a component. With no `ConfirmProvider` mounted there is
 * nowhere to ask, so the answer is no: nothing destructive goes ahead unasked.
 */
export async function askConfirm(question: Question): Promise<boolean> {
	return (await mountedAsk?.(question)) === 'verb';
}

/** Asks a question with a second answer beside the verb, as `askConfirm` asks. */
export function askChoice(question: Question & { other: string }): Promise<ConfirmAnswer> {
	return mountedAsk ? mountedAsk(question) : Promise.resolve('cancel');
}

const ConfirmContext = createContext<Ask | null>(null);

/** Lets any component below ask with `useConfirm`. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
	const [question, setQuestion] = useState<Question | null>(null);
	const answer = useRef<((given: ConfirmAnswer) => void) | null>(null);
	const ask = useCallback((next: Question) => {
		answer.current?.('cancel');
		setQuestion(next);
		return new Promise<ConfirmAnswer>((resolve) => {
			answer.current = resolve;
		});
	}, []);
	useEffect(() => {
		mountedAsk = ask;
		return () => {
			if (mountedAsk === ask) mountedAsk = null;
		};
	}, [ask]);
	const settle = (given: ConfirmAnswer) => {
		setQuestion(null);
		answer.current?.(given);
		answer.current = null;
	};
	return (
		<ConfirmContext.Provider value={ask}>
			{children}
			<SchemeContext.Provider value={question?.scheme ?? null}>
				<Confirm
					title=""
					body=""
					verb=""
					{...question}
					open={question !== null}
					onAnswer={(yes) => settle(yes ? 'verb' : 'cancel')}
					onOther={() => settle('other')}
				/>
			</SchemeContext.Provider>
		</ConfirmContext.Provider>
	);
}

export function useConfirm(): (question: ConfirmQuestion) => Promise<boolean> {
	const ask = useContext(ConfirmContext);
	const scheme = useContext(SchemeContext);
	if (!ask) throw new Error('useConfirm needs a ConfirmProvider above it.');
	return useCallback(
		async (question: ConfirmQuestion) => (await ask({ ...question, scheme })) === 'verb',
		[ask, scheme],
	);
}
