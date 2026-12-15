/** The key code browsers report for a keydown an input method editor holds. */
const IME_KEY_CODE = 229;

type KeyEventLike = Readonly<{ isComposing?: boolean; keyCode?: number }>;

/**
 * Whether a keydown belongs to an input method editor's composition. While
 * an IME composes text, Enter commits the candidate, Escape cancels the
 * conversion and the arrows move between candidates: a field must leave them
 * to the IME and not act on them, nor prevent their default action. Browsers
 * mark such a key with `isComposing`, and some IMEs report only the 229 key
 * code instead, so either is enough. Takes a DOM `KeyboardEvent` or a React
 * keyboard event, whose native event carries the flag.
 */
export function isImeComposing(
	event: KeyEventLike & Readonly<{ nativeEvent?: KeyEventLike }>,
): boolean {
	const native = event.nativeEvent ?? event;
	return native.isComposing === true || native.keyCode === IME_KEY_CODE;
}
