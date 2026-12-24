import type { TestInfo } from '@playwright/test';

export async function withDeadline<T>(
	work: Promise<T>,
	timeoutMs: number,
	operation: string,
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			work,
			new Promise<never>((_, reject) => {
				timer = setTimeout(
					() => reject(new Error(`${operation} took over ${timeoutMs}ms`)),
					timeoutMs,
				);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

/** Diagnostics are best-effort. The app must be released even when a renderer
 * stops answering or an auxiliary window has no workspace to inspect. */
export async function finishDesktopTest({
	status,
	expectedStatus,
	diagnostics,
	dispose,
	report = console.log,
	diagnosticTimeoutMs = 5_000,
}: Pick<TestInfo, 'status' | 'expectedStatus'> & {
	diagnostics: (lines: string[], signal: AbortSignal) => Promise<void>;
	dispose: () => Promise<void>;
	report?: (message: string) => void;
	diagnosticTimeoutMs?: number;
}): Promise<void> {
	try {
		if (status === undefined || status === 'skipped' || status === expectedStatus)
			return;
		const lines: string[] = [];
		const controller = new AbortController();
		try {
			await withDeadline(
				diagnostics(lines, controller.signal),
				diagnosticTimeoutMs,
				'Collecting failure diagnostics',
			);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			lines.push(message.split('\n')[0]);
		} finally {
			controller.abort();
		}
		if (lines.length > 0)
			report(`\n[failure diagnostics]\n${lines.join('\n')}\n[end failure diagnostics]`);
	} finally {
		await dispose();
	}
}
