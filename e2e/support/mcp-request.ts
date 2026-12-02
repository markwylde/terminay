import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect } from '../fixtures';
import { submitTerminalCommand } from './terminal';

/**
 * MCP requests from a real terminal, on that terminal's own control socket
 * and capability, framed exactly as the stdio adapter frames them. Each whole
 * response is saved and returned, so a test checks what an agent is told.
 */

const MCP_SCRIPT = `
import { readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
const [op, paramsFile, outFile] = process.argv.slice(2);
const params = JSON.parse(readFileSync(paramsFile, 'utf8'));
const socket = connect(process.env.TERMINAY_CONTROL_SOCKET);
let buffer = '';
socket.on('connect', () => {
	socket.write(JSON.stringify({ id: 'mcp-1', token: process.env.TERMINAY_CONTROL_TOKEN, version: 1, op, params }) + '\\n');
});
socket.on('data', (chunk) => {
	buffer += chunk;
	const end = buffer.indexOf('\\n');
	if (end < 0) return;
	writeFileSync(outFile, buffer.slice(0, end));
	socket.end();
});
socket.on('error', (error) => {
	writeFileSync(outFile, JSON.stringify({ ok: false, error: { code: 'socket', message: error.message } }));
});
`;

export type Response = { ok: boolean; result?: Record<string, unknown>; error?: { code: string; message: string } };

/** An MCP caller bound to one terminal's capability. */
export function mcpFrom(page: Page, userDataDir: string) {
	let sequence = 0;
	const script = path.join(userDataDir, 'mcp-view-e2e.mjs');
	let written = false;
	return async (
		panel: Locator,
		op: string,
		params: Record<string, unknown> = {},
	): Promise<Response> => {
		if (!written) {
			await writeFile(script, MCP_SCRIPT);
			written = true;
		}
		const n = ++sequence;
		const paramsFile = path.join(userDataDir, `mcp-view-${n}.json`);
		const outFile = path.join(userDataDir, `mcp-view-${n}.out`);
		await writeFile(paramsFile, JSON.stringify(params));
		await submitTerminalCommand(
			page,
			`'${process.execPath}' '${script}' ${op} '${paramsFile}' '${outFile}'`,
			panel,
		);
		await expect.poll(() => existsSync(outFile), { timeout: 30_000 }).toBe(true);
		return JSON.parse(await readFile(outFile, 'utf8')) as Response;
	};
}
