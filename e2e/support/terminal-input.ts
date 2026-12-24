import { expect, type Locator, type Page } from '@playwright/test';

/** Drive terminal input through the same focused xterm control a user uses. */
export async function typeInVisibleTerminal(
	page: Page,
	data: string,
	sessionId?: string,
): Promise<void> {
	const sessionSelector = sessionId
		? `[data-terminay-terminal-session-id="${sessionId}"]`
		: '.project-workspace--active .terminal-panel:visible';
	const panel = page.locator(`${sessionSelector}:visible`).first();
	await typeInTerminal(data, panel);
}

const SENT_WHOLE_FROM = 24;

/** Hand the terminal a whole command, by the event a macro sends its text with.
 * Desktop answers a paste from the system clipboard, which tests share. */
async function sendToTerminal(input: Locator, text: string): Promise<void> {
	await input.evaluate((element, data) => {
		const sessionId = element
			.closest('[data-terminay-terminal-session-id]')
			?.getAttribute('data-terminay-terminal-session-id');
		if (!sessionId) throw new Error('the terminal has no session to send to');
		window.dispatchEvent(
			new CustomEvent('terminay-terminal-panel-input', {
				detail: { sessionId, data },
			}),
		);
	}, text);
}

/** Type into a specific presentation after attachment and focus have settled. */
export async function typeInTerminal(
	data: string,
	panel: Locator,
): Promise<void> {
	const input = await focusTerminalInput(panel);
	const command = data.replace(/[\r\n]+$/u, '');
	// xterm receives terminal bytes from keyboard events.  `insertText` only
	// dispatches a DOM text-input event, which can leave punctuation-heavy shell
	// commands half-rendered but never delivered to the PTY. Pace synthetic
	// keystrokes so xterm's event handler and the asynchronous server-input queue
	// observe each byte before the next one (and, crucially, before Enter).
	// A long command is sent whole: at the pace of keys a test spends most of a
	// second on each. What a test types to see it typed is short, and stays keys.
	if (command.length > SENT_WHOLE_FROM) await sendToTerminal(input, command);
	else if (command.length > 0) await input.pressSequentially(command, { delay: 2 });
	if (command.length !== data.length) await input.press('Enter');
}

/** Press a key (e.g. Control+C) in a terminal once its input owns focus. */
export async function pressInTerminal(
	key: string,
	panel: Locator,
): Promise<void> {
	const input = await focusTerminalInput(panel);
	await input.press(key);
}

/** Wait until the panel is the interactive, hydrated presentation and its input owns window focus. */
async function focusTerminalInput(panel: Locator): Promise<Locator> {
	await expect(panel).toBeVisible();
	// Keys typed while the terminal is still attaching are held and delivered
	// once it holds the presentation, but a terminal that another attachment
	// controls refuses them: it is a read-only observer, and its control bar
	// says so. Which of the two this panel is is known once it has hydrated,
	// so begin only when it has and it is the interactive presentation.
	await expect(panel.locator('.terminal-panel-loading')).toHaveCount(0);
	await expect(panel.locator('.terminal-presentation-control')).toHaveCount(0);
	const input = panel.locator('.xterm-helper-textarea');
	await input.focus();
	await expectStableInputFocus(input);
	return input;
}

/** The activated terminal and inline editors can exchange focus across frames. */
export async function expectStableInputFocus(input: Locator): Promise<void> {
	await expect(input).toBeFocused();
	// A textarea can be the DOM active element while a native Settings window
	// is still handing focus back to this BrowserWindow. Do not send CDP keys
	// until Chromium actually owns window focus, or part of the line can vanish.
	await expect.poll(() => input.evaluate(async (element) => {
		if (!document.hasFocus() || document.activeElement !== element) return false;
		// Native focus restoration and the terminal's deferred refocus/fit run
		// across rendering turns. Require focus to survive that handoff too.
		await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
		return document.hasFocus() && document.activeElement === element;
	})).toBe(true);
}

/** Run a command at the shell prompt of the terminal on screen. */
export async function runShellCommand(
	page: Page,
	command: string,
	sessionId?: string,
): Promise<void> {
	await typeInVisibleTerminal(page, `${command}\n`, sessionId);
}
