import type { ElectronApplication } from '@playwright/test';

type Modifier = 'control' | 'shift' | 'meta' | 'alt';

/**
 * Press a key as the operating system would. Playwright's keyboard reaches the
 * page through DevTools and never passes Electron's `before-input-event`,
 * which is where the host sees a paste shortcut (ADR-0162).
 */
export async function pressAsTheSystem(
	electronApp: ElectronApplication,
	keyCode: string,
	modifiers: Modifier[],
): Promise<void> {
	await electronApp.evaluate(
		({ BrowserWindow }, { keyCode, modifiers }) => {
			const window = BrowserWindow.getAllWindows().find(
				(candidate) => !candidate.isDestroyed() && candidate.isVisible(),
			);
			if (!window) throw new Error('Main Terminay window is unavailable.');
			window.webContents.sendInputEvent({
				type: 'keyDown',
				keyCode,
				modifiers,
			});
			window.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
		},
		{ keyCode, modifiers },
	);
}

/** Choose Edit › Paste from the application menu for the visible window. */
export async function chooseEditPaste(
	electronApp: ElectronApplication,
): Promise<void> {
	await electronApp.evaluate(({ BrowserWindow, Menu }) => {
		const window = BrowserWindow.getAllWindows().find(
			(candidate) => !candidate.isDestroyed() && candidate.isVisible(),
		);
		const edit = Menu.getApplicationMenu()?.items.find(
			(item) => item.label === 'Edit',
		);
		const paste = edit?.submenu?.items.find((item) => item.label === 'Paste');
		if (!window || !paste) throw new Error('Edit › Paste is unavailable.');
		paste.click(undefined, window, window.webContents);
	});
}
