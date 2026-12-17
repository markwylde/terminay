import type { McpApprovalDetail } from '@terminay/server-core';
import type { ControlError, ControlRequestContext } from './controlEndpoint.js';

/**
 * The server desktop tools (ADR-0215): `desktop_screenshot`,
 * `desktop_windows` and `desktop_act`. They act on the server desktop that
 * `open_desktop` shows, through the bot desktop's control program run once
 * per call. Parameters are checked here, before anyone is asked to allow the
 * call; what needs the live screen (bounds, current window ids) is checked by
 * the program before any input.
 */

export const DESKTOP_CONTROL_OPERATIONS = [
	'desktop_screenshot',
	'desktop_windows',
	'desktop_act',
] as const;
export type DesktopControlOperation = (typeof DESKTOP_CONTROL_OPERATIONS)[number];

export function isDesktopControlOperation(op: string): op is DesktopControlOperation {
	return (DESKTOP_CONTROL_OPERATIONS as readonly string[]).includes(op);
}

/** The refusal where the server has no desktop at all. */
export const NO_DESKTOP_ENVIRONMENT = 'There is no desktop environment on this server.';

export const MAX_DESKTOP_ACTIONS = 50;
export const MAX_DESKTOP_TYPE_CHARS = 5000;
export const MAX_DESKTOP_WAIT_MS = 10_000;
export const MAX_DESKTOP_TOTAL_WAIT_MS = 30_000;
const MAX_COORDINATE = 65_535;
const MAX_KEY_TOKENS = 20;

export const DESKTOP_ACTION_TYPES = [
	'move',
	'click',
	'double_click',
	'right_click',
	'drag',
	'scroll',
	'type',
	'key',
	'wait',
] as const;
export const DESKTOP_WINDOW_ACTIONS = [
	'list',
	'focus',
	'close',
	'move',
	'maximize',
	'restore',
] as const;
const BUTTONS = ['left', 'middle', 'right'] as const;
const DIRECTIONS = ['up', 'down', 'left', 'right'] as const;
const WINDOW_ID = /^0x[0-9a-fA-F]{1,8}$/u;
const KEY_TOKEN = /^[A-Za-z0-9_]+(\+[A-Za-z0-9_]+)*$/u;

export interface DesktopRegion {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}
export interface DesktopScreenshotParams {
	readonly window?: string;
	readonly region?: DesktopRegion;
}
export interface DesktopWindowsParams {
	readonly action: (typeof DESKTOP_WINDOW_ACTIONS)[number];
	readonly windowId?: string;
	readonly x?: number;
	readonly y?: number;
	readonly width?: number;
	readonly height?: number;
}
export type DesktopAction = Readonly<Record<string, unknown>> & {
	readonly type: (typeof DESKTOP_ACTION_TYPES)[number];
};
export interface DesktopActParams {
	readonly actions: readonly DesktopAction[];
	readonly screenshot: boolean;
}

type Failure = { readonly ok: false; readonly error: ControlError };
type Parsed<T> = T | Failure;
type Handler<P> = (
	params: P,
	context: ControlRequestContext,
	signal: AbortSignal,
) => unknown | Promise<unknown>;

/** Host binding for the desktop tools; each method is already past the
 * permission gate when it is called. */
export interface DesktopControlAdapter {
	readonly screenshot: Handler<DesktopScreenshotParams>;
	readonly windows: Handler<DesktopWindowsParams>;
	readonly act: Handler<DesktopActParams>;
	/** Whether a desktop runs now. Never starts or examines one. */
	readonly available: () => boolean;
	/** Why the tools cannot run now, for the refusal; names only the state. */
	readonly unavailableReason: () => string;
}

/** What a desktop tool call returns to the stdio adapter: text, an image to
 * show the agent, and whether a batch stopped partway. */
export interface DesktopToolResult {
	readonly text: string;
	readonly image?: { readonly data: string; readonly mimeType: 'image/png' };
	readonly failed?: true;
}

export function isDesktopParamFailure(value: unknown): value is Failure {
	return (
		typeof value === 'object' &&
		value !== null &&
		(value as { ok?: unknown }).ok === false &&
		typeof (value as { error?: unknown }).error === 'object'
	);
}

function badRequest(message: string): Failure {
	return { ok: false, error: { code: 'bad_request', message } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unknownField(
	params: Readonly<Record<string, unknown>>,
	allowed: readonly string[],
): string | undefined {
	return Object.keys(params).find((key) => !allowed.includes(key));
}

function integer(value: unknown, low: number, high: number): number | undefined {
	return typeof value === 'number' &&
		Number.isInteger(value) &&
		value >= low &&
		value <= high
		? value
		: undefined;
}

/** A coordinate: any finite number in range, rounded by the program as the
 * bot tools' schema allows. */
function coordinate(value: unknown): boolean {
	return (
		typeof value === 'number' &&
		Number.isFinite(value) &&
		value >= 0 &&
		value <= MAX_COORDINATE
	);
}

export function parseDesktopScreenshot(
	params: Record<string, unknown>,
): Parsed<DesktopScreenshotParams> {
	const extra = unknownField(params, ['window', 'region']);
	if (extra !== undefined)
		return badRequest(
			`${extra} is not a desktop_screenshot parameter; the image is returned to you and never written to a file`,
		);
	if (params.window !== undefined && params.region !== undefined)
		return badRequest('pass either window or region, not both');
	if (params.window !== undefined) {
		if (typeof params.window !== 'string' || !WINDOW_ID.test(params.window))
			return badRequest('window must be a window id from desktop_windows, such as 0x01800003');
		return { window: params.window.toLowerCase() };
	}
	if (params.region !== undefined) {
		const region = params.region;
		if (!isRecord(region) || unknownField(region, ['x', 'y', 'width', 'height']) !== undefined)
			return badRequest('region must be {x, y, width, height}');
		const x = integer(region.x, 0, MAX_COORDINATE);
		const y = integer(region.y, 0, MAX_COORDINATE);
		const width = integer(region.width, 1, MAX_COORDINATE);
		const height = integer(region.height, 1, MAX_COORDINATE);
		if (x === undefined || y === undefined)
			return badRequest('region x and y must be whole numbers of at least 0');
		if (width === undefined || height === undefined)
			return badRequest('region width and height must be whole numbers of at least 1');
		return { region: { x, y, width, height } };
	}
	return {};
}

export function parseDesktopWindows(
	params: Record<string, unknown>,
): Parsed<DesktopWindowsParams> {
	const extra = unknownField(params, ['action', 'windowId', 'x', 'y', 'width', 'height']);
	if (extra !== undefined) return badRequest(`${extra} is not a desktop_windows parameter`);
	const action = params.action ?? 'list';
	if (!(DESKTOP_WINDOW_ACTIONS as readonly unknown[]).includes(action))
		return badRequest(`action must be one of ${DESKTOP_WINDOW_ACTIONS.join(', ')}`);
	const geometry = ['x', 'y', 'width', 'height'] as const;
	if (action === 'list') {
		if (params.windowId !== undefined || geometry.some((key) => params[key] !== undefined))
			return badRequest('list takes no window or geometry');
		return { action: 'list' };
	}
	if (typeof params.windowId !== 'string' || !WINDOW_ID.test(params.windowId))
		return badRequest(`${action} needs windowId, a window id from desktop_windows`);
	const values: Partial<Record<(typeof geometry)[number], number>> = {};
	for (const key of geometry) {
		if (params[key] === undefined) continue;
		if (action !== 'move') return badRequest(`${key} is only for move`);
		const value = integer(params[key], key === 'x' || key === 'y' ? 0 : 1, MAX_COORDINATE);
		if (value === undefined)
			return badRequest(
				`${key} must be a whole number of at least ${key === 'x' || key === 'y' ? 0 : 1}`,
			);
		values[key] = value;
	}
	if (action === 'move' && Object.keys(values).length === 0)
		return badRequest('move needs at least one of x, y, width or height');
	return {
		action: action as DesktopWindowsParams['action'],
		windowId: params.windowId.toLowerCase(),
		...values,
	};
}

const ACTION_FIELDS: Readonly<Record<(typeof DESKTOP_ACTION_TYPES)[number], readonly string[]>> = {
	move: ['x', 'y'],
	click: ['x', 'y', 'button', 'count'],
	double_click: ['x', 'y'],
	right_click: ['x', 'y'],
	drag: ['fromX', 'fromY', 'toX', 'toY', 'button'],
	scroll: ['x', 'y', 'direction', 'amount'],
	type: ['text'],
	key: ['keys'],
	wait: ['ms'],
};
const REQUIRED_FIELDS: Readonly<Record<(typeof DESKTOP_ACTION_TYPES)[number], readonly string[]>> = {
	move: ['x', 'y'],
	click: [],
	double_click: ['x', 'y'],
	right_click: ['x', 'y'],
	drag: ['fromX', 'fromY', 'toX', 'toY'],
	scroll: ['direction'],
	type: ['text'],
	key: ['keys'],
	wait: ['ms'],
};

function actionProblem(action: unknown): string | undefined {
	if (!isRecord(action)) return 'must be an object';
	const type = action.type;
	if (type === 'launch')
		return 'launch is not available on the server desktop; start programs from your terminal';
	if (!(DESKTOP_ACTION_TYPES as readonly unknown[]).includes(type))
		return `type must be one of ${DESKTOP_ACTION_TYPES.join(', ')}`;
	const kind = type as (typeof DESKTOP_ACTION_TYPES)[number];
	const extra = unknownField(action, ['type', ...ACTION_FIELDS[kind]]);
	if (extra !== undefined) return `${extra} is not a field of ${kind}`;
	const missing = REQUIRED_FIELDS[kind].find((field) => action[field] === undefined);
	if (missing !== undefined) return `${kind} needs ${missing}`;
	if ((action.x === undefined) !== (action.y === undefined)) return 'x and y go together';
	for (const field of ['x', 'y', 'fromX', 'fromY', 'toX', 'toY'])
		if (action[field] !== undefined && !coordinate(action[field]))
			return `${field} must be a screen coordinate of at least 0`;
	if (action.button !== undefined && !(BUTTONS as readonly unknown[]).includes(action.button))
		return 'button must be left, middle or right';
	if (action.count !== undefined && integer(action.count, 1, 3) === undefined)
		return 'count must be 1, 2 or 3';
	if (action.direction !== undefined && !(DIRECTIONS as readonly unknown[]).includes(action.direction))
		return 'direction must be up, down, left or right';
	if (action.amount !== undefined && integer(action.amount, 1, 25) === undefined)
		return 'amount must be a whole number from 1 to 25';
	if (kind === 'type') {
		if (typeof action.text !== 'string' || action.text.length === 0)
			return 'text must be a non-empty string';
		if ([...action.text].length > MAX_DESKTOP_TYPE_CHARS)
			return `text must be at most ${MAX_DESKTOP_TYPE_CHARS} characters`;
		if (action.text.includes('\0')) return 'text must not contain NUL';
	}
	if (kind === 'key') {
		const tokens = typeof action.keys === 'string' ? action.keys.trim().split(/\s+/u) : [];
		if (
			tokens.length === 0 ||
			tokens[0] === '' ||
			tokens.length > MAX_KEY_TOKENS ||
			!tokens.every((token) => KEY_TOKEN.test(token))
		)
			return 'keys must be xdotool key names joined with + (for example ctrl+shift+t), separated by spaces';
	}
	if (kind === 'wait' && integer(action.ms, 0, MAX_DESKTOP_WAIT_MS) === undefined)
		return `ms must be a whole number from 0 to ${MAX_DESKTOP_WAIT_MS}`;
	return undefined;
}

export function parseDesktopAct(params: Record<string, unknown>): Parsed<DesktopActParams> {
	const extra = unknownField(params, ['actions', 'screenshot']);
	if (extra !== undefined) return badRequest(`${extra} is not a desktop_act parameter`);
	const actions = params.actions;
	if (!Array.isArray(actions) || actions.length === 0)
		return badRequest('actions must be a non-empty list');
	if (actions.length > MAX_DESKTOP_ACTIONS)
		return badRequest(`at most ${MAX_DESKTOP_ACTIONS} actions per batch`);
	if (params.screenshot !== undefined && typeof params.screenshot !== 'boolean')
		return badRequest('screenshot must be true or false');
	let waited = 0;
	for (const [index, action] of actions.entries()) {
		const problem = actionProblem(action);
		if (problem !== undefined) return badRequest(`actions[${index}]: ${problem}`);
		if ((action as DesktopAction).type === 'wait') waited += (action as { ms: number }).ms;
		if (waited > MAX_DESKTOP_TOTAL_WAIT_MS)
			return badRequest(
				`actions[${index}]: waits may total at most ${MAX_DESKTOP_TOTAL_WAIT_MS} ms per batch`,
			);
	}
	return {
		actions: actions as readonly DesktopAction[],
		screenshot: params.screenshot !== false,
	};
}

/** Refuse a malformed desktop call before anyone is asked to allow it. */
export function validateDesktopRequest(
	op: DesktopControlOperation,
	params: Record<string, unknown>,
): Failure | undefined {
	const parsed =
		op === 'desktop_screenshot'
			? parseDesktopScreenshot(params)
			: op === 'desktop_windows'
				? parseDesktopWindows(params)
				: parseDesktopAct(params);
	return isDesktopParamFailure(parsed) ? parsed : undefined;
}

// --- Approval wording --------------------------------------------------------

/** Typed text as it acts: a line break named as the Enter it presses, a tab
 * as Tab, a C0 control by its picture, and any character that is invisible or
 * reorders the text around it (C1 controls, format characters such as bidi
 * overrides and zero-width joiners, line and paragraph separators) by its code
 * point, so the prompt never reads differently from what is typed. */
function visible(text: string): string {
	return [...text.replace(/\r\n/gu, '\n')]
		.map((character) => {
			const code = character.codePointAt(0) ?? 0;
			if (character === '\n' || character === '\r') return '[Enter]\n';
			if (character === '\t') return '[Tab]';
			if (code < 0x20) return String.fromCharCode(0x2400 + code);
			if (code === 0x7f) return '\u2421';
			if (/^[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cn}]$/u.test(character))
				return `[U+${code.toString(16).toUpperCase().padStart(4, '0')}]`;
			return character;
		})
		.join('');
}

function point(action: Readonly<Record<string, unknown>>): string {
	return action.x === undefined ? 'where the pointer is' : `at ${action.x},${action.y}`;
}

/** One line per action, as it would run. */
export function describeDesktopAction(action: Readonly<Record<string, unknown>>): string {
	switch (action.type) {
		case 'move':
			return `Move the pointer to ${action.x},${action.y}`;
		case 'click': {
			const button = typeof action.button === 'string' ? action.button : 'left';
			const count = action.count === 2 ? 'Double-click' : action.count === 3 ? 'Triple-click' : 'Click';
			return `${count} ${button === 'left' ? '' : `${button} `}${point(action)}`.replace('  ', ' ');
		}
		case 'double_click':
			return `Double-click at ${action.x},${action.y}`;
		case 'right_click':
			return `Right-click at ${action.x},${action.y}`;
		case 'drag': {
			const button =
				typeof action.button === 'string' && action.button !== 'left'
					? ` with the ${action.button} button`
					: '';
			return `Drag from ${action.fromX},${action.fromY} to ${action.toX},${action.toY}${button}`;
		}
		case 'scroll':
			return `Scroll ${action.direction} ${typeof action.amount === 'number' ? action.amount : 3} ${point(action)}`;
		case 'type': {
			const text = typeof action.text === 'string' ? action.text : '';
			return `Type:\n${visible(text)}`;
		}
		case 'key':
			return `Press ${String(action.keys)}`;
		case 'wait':
			return `Wait ${action.ms} ms`;
		default:
			return `Unknown action ${String(action.type)}`;
	}
}

/** The approval prompt for a desktop call: what would be seen or done. */
export function describeDesktopRequest(
	op: DesktopControlOperation,
	params: Readonly<Record<string, unknown>>,
): { readonly summary: string; readonly details: readonly McpApprovalDetail[] } {
	if (op === 'desktop_screenshot') {
		const region = isRecord(params.region) ? params.region : undefined;
		return {
			summary:
				typeof params.window === 'string'
					? `take a screenshot of window ${params.window} on the server desktop`
					: region !== undefined
						? `take a screenshot of part of the server desktop`
						: 'take a screenshot of the server desktop',
			details: [
				{
					label: 'Captures',
					value:
						typeof params.window === 'string'
							? `Window ${params.window}`
							: region !== undefined
								? `Region ${region.width}x${region.height} at ${region.x},${region.y}`
								: 'The whole screen',
				},
			],
		};
	}
	if (op === 'desktop_windows') {
		const action = typeof params.action === 'string' ? params.action : 'list';
		if (action === 'list')
			return { summary: 'list the windows on the server desktop', details: [] };
		const geometry = ['x', 'y', 'width', 'height']
			.filter((key) => params[key] !== undefined)
			.map((key) => `${key} ${params[key]}`)
			.join(', ');
		return {
			summary: `${action} window ${String(params.windowId)} on the server desktop`,
			details: [
				{ label: 'Window', value: String(params.windowId) },
				{ label: 'Action', value: geometry === '' ? action : `${action} (${geometry})` },
			],
		};
	}
	const actions = Array.isArray(params.actions) ? params.actions.filter(isRecord) : [];
	const typed = actions.some((action) => action.type === 'type');
	return {
		summary: `use the mouse and keyboard on the server desktop (${actions.length} ${actions.length === 1 ? 'action' : 'actions'}${typed ? ', including typing' : ''})`,
		details: [
			{
				label: 'Actions',
				value: actions
					.map((action, index) => `${index + 1}. ${describeDesktopAction(action)}`)
					.join('\n'),
				code: true,
			},
			{ label: 'Screenshot after', value: params.screenshot === false ? 'No' : 'Yes' },
		],
	};
}

// --- Result wording -----------------------------------------------------------

interface Shot {
	readonly width: number;
	readonly height: number;
	readonly screenWidth: number;
	readonly screenHeight: number;
	readonly origin?: { readonly x: number; readonly y: number };
	readonly scale?: number;
	readonly window?: { readonly id: string; readonly title: string };
	readonly cursor?: { readonly x: number; readonly y: number } | null;
	readonly activeWindow?: string | null;
	readonly png: string;
}

function isShot(value: unknown): value is Shot {
	return (
		isRecord(value) &&
		typeof value.png === 'string' &&
		typeof value.width === 'number' &&
		typeof value.height === 'number'
	);
}

/** The text beside a screenshot: what it shows and how its pixels map back
 * to the screen, for any scale above or below 1. */
export function describeShot(shot: Shot): string {
	const parts: string[] = [];
	if (shot.origin !== undefined) {
		const scale = typeof shot.scale === 'number' && shot.scale > 0 ? shot.scale : 1;
		const what = shot.window
			? `Window ${shot.window.id} "${shot.window.title}"`
			: shot.origin.x === 0 &&
					shot.origin.y === 0 &&
					scale < 1 &&
					Math.round(shot.width / scale) >= shot.screenWidth - 1 &&
					Math.round(shot.height / scale) >= shot.screenHeight - 1
				? 'Whole screen'
				: 'Region';
		parts.push(`${what} at ${shot.origin.x},${shot.origin.y} of the ${shot.screenWidth}x${shot.screenHeight} screen`);
		parts.push(
			scale === 1
				? `image ${shot.width}x${shot.height}, so screen x = ${shot.origin.x} + px, screen y = ${shot.origin.y} + py`
				: `image ${shot.width}x${shot.height} is ${scale > 1 ? 'enlarged' : 'reduced'} to scale ${scale}, so screen x = ${shot.origin.x} + px/${scale}, screen y = ${shot.origin.y} + py/${scale}`,
		);
	} else parts.push(`Screen ${shot.width}x${shot.height}`);
	if (shot.cursor) parts.push(`pointer at ${shot.cursor.x},${shot.cursor.y}`);
	if (shot.activeWindow) parts.push(`active window "${shot.activeWindow}"`);
	return `${parts.join(', ')}.`;
}

export function screenshotResult(payload: unknown): DesktopToolResult {
	if (!isShot(payload)) throw new TypeError('The desktop returned no screenshot.');
	return { text: describeShot(payload), image: { data: payload.png, mimeType: 'image/png' } };
}

interface WindowEntry {
	readonly id: string;
	readonly title: string;
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
	readonly pid?: number | null;
	readonly focused?: boolean;
}

export function windowLines(windows: readonly WindowEntry[]): string {
	if (windows.length === 0) return 'No app windows are open.';
	return windows
		.map((window) =>
			[
				`${window.id}${window.focused ? ' (focused)' : ''}`,
				`"${window.title}"`,
				`at ${window.x},${window.y} size ${window.width}x${window.height}`,
				window.pid ? `pid ${window.pid}` : null,
			]
				.filter(Boolean)
				.join('  '),
		)
		.join('\n');
}

export function windowsResult(params: DesktopWindowsParams, payload: unknown): DesktopToolResult {
	const windows = isRecord(payload) && Array.isArray(payload.windows) ? (payload.windows as WindowEntry[]) : [];
	const prefix = params.action === 'list' ? '' : `Done: ${params.action} ${params.windowId}.\n`;
	return { text: `${prefix}${windowLines(windows)}` };
}

export function actResult(payload: unknown): DesktopToolResult {
	const result = isRecord(payload) ? payload : {};
	const ok = result.ok === true;
	const summary = ok
		? `Completed ${result.completed} of ${result.total} actions.`
		: `Stopped after ${result.completed} of ${result.total} actions: ${String(result.error)}. Check the screenshot before continuing.`;
	const shot = isShot(result.screenshot) ? result.screenshot : undefined;
	return {
		text: shot === undefined ? summary : `${summary}\n${describeShot(shot)}`,
		...(shot === undefined ? {} : { image: { data: shot.png, mimeType: 'image/png' as const } }),
		...(ok ? {} : { failed: true as const }),
	};
}
