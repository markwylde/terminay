/**
 * When a server UI document may read the host clipboard (ADR-0162).
 *
 * The document is code its server supplied, so it cannot be the one to say a
 * read is a paste. The main process watches the window's trusted input and
 * arms one short-lived grant per paste gesture; a read consumes it. Nothing
 * here imports Electron, so the rules are testable on their own.
 */

/** How long after a paste gesture its read may arrive. */
export const PASTE_GRANT_MS = 2_000;
/** How long a context menu opened by trusted input waits for its choice. */
export const CONTEXT_MENU_PENDING_MS = 30_000;

/** The fields of Electron's `Input` this module reads. */
export type GestureKeyInput = Readonly<{
	type: string;
	key: string;
	code?: string;
	control?: boolean;
	meta?: boolean;
	shift?: boolean;
	alt?: boolean;
}>;

/** The fields of Electron's `MouseInputEvent` this module reads. */
export type GestureMouseInput = Readonly<{
	type: string;
	button?: string;
	modifiers?: readonly string[];
}>;

/**
 * The platform's paste chords, as the terminal and the remote desktop viewer
 * handle them: Cmd+V (Shift optional) and Ctrl+Shift+V on macOS; elsewhere
 * Ctrl+V, Ctrl+Shift+V, Meta+V and Shift+Insert. Plain Ctrl+V on macOS is not
 * a paste and grants nothing.
 */
export function isPasteShortcutInput(
	input: GestureKeyInput,
	isMac: boolean,
): boolean {
	if (input.type !== 'keyDown' || input.alt) return false;
	const control = input.control === true;
	const meta = input.meta === true;
	const isV = input.code === 'KeyV' || input.key.toLowerCase() === 'v';
	// The terminal also pastes with Ctrl+Shift+V on macOS.
	if (isMac)
		return (
			isV && ((meta && !control) || (control && input.shift === true && !meta))
		);
	if (isV) return control !== meta;
	const isInsert = input.code === 'Insert' || input.key === 'Insert';
	return isInsert && input.shift === true && !control && !meta;
}

function opensContextMenu(input: GestureMouseInput, isMac: boolean): boolean {
	if (input.type === 'contextMenu') return true;
	if (input.type !== 'mouseDown') return false;
	if (input.button === 'right') return true;
	// macOS opens the context menu on Control-click.
	return (
		isMac &&
		input.button === 'left' &&
		(input.modifiers ?? []).includes('control')
	);
}

function choosesMenuItem(input: GestureMouseInput): boolean {
	return input.type === 'mouseUp' && input.button === 'left';
}

/** One document's paste grant. */
export class ClipboardReadGate {
	private grantedAt: number | undefined;
	private contextMenuOpenedAt: number | undefined;
	/** A left button went down on the open menu, so its release chooses. */
	private choosing = false;
	private readonly isMac: boolean;
	private readonly now: () => number;

	constructor(isMac: boolean, now: () => number = Date.now) {
		this.isMac = isMac;
		this.now = now;
	}

	/** A paste gesture the host itself observed, such as Edit › Paste. */
	grant(): void {
		this.grantedAt = this.now();
	}

	observeKey(input: GestureKeyInput): void {
		if (isPasteShortcutInput(input, this.isMac)) this.grant();
		else if (input.type === 'keyDown' && input.key === 'Escape') {
			this.contextMenuOpenedAt = undefined;
			this.choosing = false;
		}
	}

	/**
	 * A context menu opened by trusted input, then the next left click: the
	 * one that chooses its Paste. That click may instead dismiss the menu; it
	 * still permits only one read, and only after the person opened a menu.
	 */
	observeMouse(input: GestureMouseInput): void {
		if (opensContextMenu(input, this.isMac)) {
			this.contextMenuOpenedAt = this.now();
			this.choosing = false;
			return;
		}
		if (input.type === 'mouseDown' && input.button === 'left') {
			this.choosing = this.contextMenuOpenedAt !== undefined;
			return;
		}
		// Only the release of a press made after the menu opened chooses: the
		// release of the Control-click that opened it does not.
		if (!choosesMenuItem(input) || !this.choosing) return;
		this.choosing = false;
		const openedAt = this.contextMenuOpenedAt;
		this.contextMenuOpenedAt = undefined;
		if (openedAt === undefined) return;
		const age = this.now() - openedAt;
		if (age >= 0 && age <= CONTEXT_MENU_PENDING_MS) this.grant();
	}

	/** Desktop drew the context menu, so no click in the page chooses from it. */
	forgetContextMenu(): void {
		this.contextMenuOpenedAt = undefined;
		this.choosing = false;
	}

	/** Spend the grant. True only once per gesture, and only while fresh. */
	consume(): boolean {
		const grantedAt = this.grantedAt;
		this.grantedAt = undefined;
		if (grantedAt === undefined) return false;
		const age = this.now() - grantedAt;
		return age >= 0 && age <= PASTE_GRANT_MS;
	}

	/** Forget every gesture: the window lost focus or the document changed. */
	clear(): void {
		this.grantedAt = undefined;
		this.forgetContextMenu();
	}
}
