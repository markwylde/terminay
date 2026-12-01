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
	'button:not([tabindex="-1"]), [href], input, textarea, select, [tabindex]:not([tabindex="-1"])';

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

export type ConfirmProps = {
	open: boolean;
	/** Names the thing: "Delete Nightly build?" */
	title: string;
	/** What is lost. */
	body: ReactNode;
	/** The verb: "Delete". */
	verb: string;
	/** Deletes or loses something. Left out, the button is primary. */
	danger?: boolean;
	onAnswer: (yes: boolean) => void;
	data?: Record<`data-${string}`, string>;
};

/** Asks before something that cannot be undone, starting on Cancel (rule 31). */
export function Confirm({ open, title, body, verb, danger = true, onAnswer, data }: ConfirmProps) {
	const { narrow } = useRoot();
	const id = useId();
	const box = useRef<HTMLDivElement>(null);
	const cancel = useRef<HTMLButtonElement>(null);
	useOnlyOverlay(open, () => onAnswer(false));
	useFocusReturn(open, () => cancel.current);
	if (!open) return null;
	return (
		<Layer>
			<div className="tds-scrim" data-dim="" onPointerDown={() => onAnswer(false)} />
			<div
				ref={box}
				className="tds-dialog"
				role="alertdialog"
				aria-modal="true"
				aria-labelledby={`${id}-title`}
				aria-describedby={`${id}-body`}
				data-wide={narrow ? undefined : ''}
				{...data}
				onKeyDown={(event) => {
					trapTab(event, box.current);
					if (event.key === 'Escape') {
						event.preventDefault();
						onAnswer(false);
					}
					event.stopPropagation();
				}}
			>
				<h2 id={`${id}-title`}>{title}</h2>
				<p id={`${id}-body`}>{body}</p>
				<div className="tds-dialog-actions">
					<Button kind={danger ? 'danger-filled' : 'primary'} onClick={() => onAnswer(true)}>
						{verb}
					</Button>
					<Button ref={cancel} onClick={() => onAnswer(false)}>
						Cancel
					</Button>
				</div>
			</div>
		</Layer>
	);
}

export type ConfirmQuestion = Pick<ConfirmProps, 'title' | 'body' | 'verb' | 'danger'>;
/** A question, and the colours of the place that asked it. */
type Question = ConfirmQuestion & { scheme?: 'dark' | null };
type Ask = (question: Question) => Promise<boolean>;

/** The mounted provider's `ask`, for code that is not a component. */
let mountedAsk: Ask | null = null;

/**
 * Asks from outside a component. With no `ConfirmProvider` mounted there is
 * nowhere to ask, so the answer is no: nothing destructive goes ahead unasked.
 */
export function askConfirm(question: Question): Promise<boolean> {
	return mountedAsk ? mountedAsk(question) : Promise.resolve(false);
}

const ConfirmContext = createContext<((question: Question) => Promise<boolean>) | null>(null);

/** Lets any component below ask with `useConfirm`. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
	const [question, setQuestion] = useState<Question | null>(null);
	const answer = useRef<((yes: boolean) => void) | null>(null);
	const ask = useCallback((next: Question) => {
		answer.current?.(false);
		setQuestion(next);
		return new Promise<boolean>((resolve) => {
			answer.current = resolve;
		});
	}, []);
	useEffect(() => {
		mountedAsk = ask;
		return () => {
			if (mountedAsk === ask) mountedAsk = null;
		};
	}, [ask]);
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
					onAnswer={(yes) => {
						setQuestion(null);
						answer.current?.(yes);
						answer.current = null;
					}}
				/>
			</SchemeContext.Provider>
		</ConfirmContext.Provider>
	);
}

export function useConfirm(): (question: ConfirmQuestion) => Promise<boolean> {
	const ask = useContext(ConfirmContext);
	const scheme = useContext(SchemeContext);
	if (!ask) throw new Error('useConfirm needs a ConfirmProvider above it.');
	return useCallback((question: ConfirmQuestion) => ask({ ...question, scheme }), [ask, scheme]);
}
