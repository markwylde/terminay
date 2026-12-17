/**
 * Typing on a remote desktop with a touch device's own keyboard.
 *
 * The desktop is a canvas, and a touch device raises its keyboard only for an
 * editable element. A hidden text field in the desktop's layer is that
 * element. The device edits the field as it would any other, corrections
 * included, and each edit is sent to the desktop as the key presses that make
 * the same change there.
 *
 * Nothing typed is kept: the field is cleared when the keyboard is lowered.
 */

const XK = {
	BackSpace: 0xff08,
	Tab: 0xff09,
	Return: 0xff0d,
	Escape: 0xff1b,
	Left: 0xff51,
	Up: 0xff52,
	Right: 0xff53,
	Down: 0xff54,
} as const;

/** Keys that are not text, by their `KeyboardEvent.key`. */
const KEYS: Readonly<Record<string, number>> = {
	Tab: XK.Tab,
	Escape: XK.Escape,
	ArrowLeft: XK.Left,
	ArrowUp: XK.Up,
	ArrowRight: XK.Right,
	ArrowDown: XK.Down,
};

/**
 * What the field starts with. Backspace in an empty field changes nothing and
 * so says nothing; these spaces give it something to remove.
 */
const RUN_LENGTH = 64;
const RUN_LOW = 16;
const FIELD_LIMIT = 2_000;
const FRESH_TEXT = ' '.repeat(RUN_LENGTH);

/** The field's text, and how much of its start is still the run of spaces. */
export type FieldText = Readonly<{ text: string; run: number }>;

export const FRESH_FIELD: FieldText = { text: FRESH_TEXT, run: RUN_LENGTH };

/** The keysym that types a character, or undefined for one that types none. */
export function characterKeysym(character: string): number | undefined {
	const code = character.codePointAt(0);
	if (code === undefined) return undefined;
	if (code === 0x0a || code === 0x0d) return XK.Return;
	if (code === 0x09) return XK.Tab;
	if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return undefined;
	return code <= 0xff ? code : 0x01000000 + code;
}

/** The key presses that make the desktop's text change as the field's did. */
export function editKeys(
	before: FieldText,
	after: string,
): { readonly keys: readonly number[]; readonly field: FieldText } {
	// By code point, so that an emoji is one character and one Backspace.
	const was = Array.from(before.text);
	const now = Array.from(after);
	let same = 0;
	while (same < was.length && same < now.length && was[same] === now[same])
		same++;
	const run = Math.min(before.run, same);
	const typed = now.slice(same);
	let backspaces = was.length - Math.max(same, before.run);
	// Past the user's own text a deletion reaches the run. How much of the run
	// went means nothing: a held Backspace takes a word at a time. An edit that
	// also inserts is the device tidying up, not a Backspace.
	if (run < before.run && typed.length === 0) backspaces++;
	const keys: number[] = new Array(backspaces).fill(XK.BackSpace);
	for (const character of typed) {
		const keysym = characterKeysym(character);
		if (keysym !== undefined) keys.push(keysym);
	}
	return { keys, field: { text: after, run } };
}

/** Whether the field should start again, once no composition is under way. */
export function fieldIsSpent(field: FieldText): boolean {
	return (
		field.run < RUN_LOW ||
		field.text.length > FIELD_LIMIT ||
		field.text.includes('\n')
	);
}

export type ViewportSize = Readonly<{
	width: number;
	height: number;
	scale: number;
}>;

/** How much the viewport must grow for its keyboard to have gone. */
const KEYBOARD_HEIGHT = 150;
const WIDTH_CHANGE = 80;

/**
 * Tells when the keyboard went away without taking focus, as Android's Back
 * does. Returns a function to call with each size of the visual viewport; it
 * says true when the viewport has grown by a keyboard's height from the
 * smallest it has been. Zooming does not count, and turning the device starts
 * again.
 */
export function watchKeyboardGone(
	start: ViewportSize,
): (size: ViewportSize) => boolean {
	let width = start.width * start.scale;
	let lowest = start.height * start.scale;
	return (size) => {
		const nextWidth = size.width * size.scale;
		const height = size.height * size.scale;
		if (Math.abs(nextWidth - width) > WIDTH_CHANGE) {
			width = nextWidth;
			lowest = height;
			return false;
		}
		lowest = Math.min(lowest, height);
		return height - lowest > KEYBOARD_HEIGHT;
	};
}

/**
 * `unavailable`: no connected desktop this window controls is on screen.
 * `raised`: the field has focus, so the device shows its keyboard.
 */
export type SoftKeyboardState = 'unavailable' | 'lowered' | 'raised';

/** The noVNC surface this module drives. */
export interface SoftKeyboardRfb {
	focusOnClick: boolean;
	focus(options?: FocusOptions): void;
	sendKey(keysym: number, code: string | null, down?: boolean): void;
}

export interface SoftKeyboard {
	/** Say the desktop is on screen, so the keyboard can be raised. */
	offer(): void;
	/** Call from the user's own tap: iOS raises a keyboard for nothing else. */
	raise(): void;
	/** With `focusDesktop`, the desktop takes the keys of a real keyboard. */
	lower(focusDesktop?: boolean): void;
	/** Let another element hold focus for an instant without lowering. */
	lend(): void;
	/** End a loan. `back` is whether focus is still there to take back;
	 * returns whether the field took it. */
	endLoan(back: boolean): boolean;
	detach(): void;
}

/** Put a text field for the device's keyboard in a control-mode layer. */
export function attachSoftKeyboard(
	layer: HTMLElement,
	rfb: SoftKeyboardRfb,
	options: Readonly<{
		className: string;
		onState: (state: SoftKeyboardState) => void;
	}>,
): SoftKeyboard {
	const field = document.createElement('textarea');
	field.className = options.className;
	field.tabIndex = -1;
	field.autocomplete = 'off';
	field.setAttribute('autocapitalize', 'off');
	field.setAttribute('aria-hidden', 'true');
	layer.appendChild(field);

	let state: SoftKeyboardState = 'unavailable';
	let held = FRESH_FIELD;
	let lent = false;
	let detached = false;
	let keyboardGone: ((size: ViewportSize) => boolean) | undefined;
	const viewport = window.visualViewport;

	const report = (next: SoftKeyboardState) => {
		if (state === next) return;
		state = next;
		options.onState(next);
	};
	const startAgain = () => {
		held = FRESH_FIELD;
		field.value = held.text;
		field.setSelectionRange(held.text.length, held.text.length);
	};
	const press = (keysym: number) => rfb.sendKey(keysym, null);
	const sendEdit = (composing: boolean) => {
		if (state !== 'raised') return;
		const edit = editKeys(held, field.value);
		held = edit.field;
		for (const keysym of edit.keys) press(keysym);
		if (!composing && fieldIsSpent(held)) startAgain();
	};
	const lowered = () => {
		if (state !== 'raised') return;
		lent = false;
		keyboardGone = undefined;
		rfb.focusOnClick = true;
		field.setAttribute('aria-hidden', 'true');
		field.removeAttribute('aria-label');
		report('lowered');
		field.value = '';
		held = FRESH_FIELD;
		// The device may have put the keyboard away and left focus here, where
		// a later tap could not raise it again.
		if (document.activeElement === field) field.blur();
	};

	const onFocus = () => {
		if (state !== 'lowered') return;
		field.removeAttribute('aria-hidden');
		field.setAttribute('aria-label', 'Type on the desktop');
		// The desktop must not take focus from the field when it is tapped.
		rfb.focusOnClick = false;
		if (viewport) keyboardGone = watchKeyboardGone(viewport);
		startAgain();
		report('raised');
	};
	const onBlur = () => {
		if (!lent) lowered();
	};
	const onInput = (event: Event) =>
		sendEdit((event as InputEvent).isComposing === true);
	const onCompositionEnd = () => sendEdit(false);
	const onKeyDown = (event: KeyboardEvent) => {
		event.stopPropagation();
		// 229: the device's keyboard is handling this key itself.
		if (event.isComposing || event.keyCode === 229) return;
		if (event.ctrlKey || event.altKey || event.metaKey) return;
		const keysym = KEYS[event.key];
		if (keysym === undefined) return;
		event.preventDefault();
		press(keysym);
		// The desktop's caret moved, so the field's text is not before it.
		startAgain();
	};
	const onKeyUp = (event: Event) => event.stopPropagation();
	// Capture: noVNC stops these before they reach the layer.
	const onPointerDown = () => {
		if (state === 'raised') startAgain();
	};
	const onMouseDown = (event: Event) => {
		if (state === 'raised') event.preventDefault();
	};
	const onViewport = () => {
		if (viewport && keyboardGone?.(viewport)) lowered();
	};

	field.addEventListener('focus', onFocus);
	field.addEventListener('blur', onBlur);
	field.addEventListener('input', onInput);
	field.addEventListener('compositionend', onCompositionEnd);
	field.addEventListener('keydown', onKeyDown);
	field.addEventListener('keyup', onKeyUp);
	layer.addEventListener('pointerdown', onPointerDown, { capture: true });
	layer.addEventListener('mousedown', onMouseDown, { capture: true });
	viewport?.addEventListener('resize', onViewport);

	return {
		offer: () => {
			if (!detached && state === 'unavailable') report('lowered');
		},
		raise: () => {
			if (state === 'lowered') field.focus({ preventScroll: true });
		},
		lower: (focusDesktop = false) => {
			if (state !== 'raised') return;
			lowered();
			if (focusDesktop) rfb.focus({ preventScroll: true });
		},
		lend: () => {
			lent = state === 'raised';
		},
		endLoan: (back) => {
			if (!lent) return false;
			lent = false;
			if (back) field.focus({ preventScroll: true });
			else if (document.activeElement !== field) lowered();
			return back;
		},
		detach: () => {
			if (detached) return;
			detached = true;
			lowered();
			report('unavailable');
			layer.removeEventListener('pointerdown', onPointerDown, {
				capture: true,
			});
			layer.removeEventListener('mousedown', onMouseDown, { capture: true });
			viewport?.removeEventListener('resize', onViewport);
			field.remove();
		},
	};
}
