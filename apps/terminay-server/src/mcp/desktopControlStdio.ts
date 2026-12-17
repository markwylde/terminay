import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { ControlOperation } from './controlEndpoint.js';
import {
	DESKTOP_ACTION_TYPES,
	DESKTOP_WINDOW_ACTIONS,
	MAX_DESKTOP_ACTIONS,
	MAX_DESKTOP_TYPE_CHARS,
	MAX_DESKTOP_WAIT_MS,
} from './desktopControlTools.js';

/** As stdio's read-only tools: a screenshot changes nothing. */
const READ_ONLY_TOOL_ANNOTATIONS = Object.freeze({
	readOnlyHint: true,
	destructiveHint: false,
	openWorldHint: false,
});

type Call = (
	operation: ControlOperation,
	params: Record<string, unknown>,
	signal?: AbortSignal,
) => Promise<CallToolResult>;

const SHARED_NOTE =
	"This is the server's one shared desktop, the one open_desktop shows: it holds every project's windows and any browser signed in there, and the user may be using it at the same time. Fails with unsupported_op when the server has no desktop or it is not running; you cannot start it, so tell the user what the message says.";

const windowId = z
	.string()
	.regex(/^0x[0-9a-fA-F]{1,8}$/u)
	.describe('A window id from desktop_windows, for example 0x01800003.');

/** The server desktop tools (ADR-0216), with the bot desktop tools' inputs
 * less what the server desktop has no use for: no savePath, no launch. */
export function registerDesktopControlTools(server: McpServer, call: Call): void {
	server.registerTool(
		'desktop_screenshot',
		{
			description: [
				'Take a screenshot of the server desktop: every window on it, dialogs, popups and the panel. Returns the image with the screen size, pointer position and active window title. Coordinates for desktop_act are screen pixels.',
				'Pass window (an id from desktop_windows) to capture only that window, or region {x,y,width,height} in screen pixels to zoom in on a small area: it is enlarged up to 4x so small text is readable. When the image is cropped or scaled the text gives its origin and scale; the screen point for image pixel (px,py) is (origin.x + px/scale, origin.y + py/scale). A very large screen comes back at a scale below 1.',
				`The image is returned to you and never written to a file. ${SHARED_NOTE}`,
			].join('\n\n'),
			annotations: READ_ONLY_TOOL_ANNOTATIONS,
			// Loose, so an argument the tool does not take (such as a file path)
			// reaches the server and is refused there, after the policy.
			inputSchema: z.looseObject({
				window: windowId.optional(),
				region: z
					.object({
						x: z.number().int().min(0),
						y: z.number().int().min(0),
						width: z.number().int().min(1),
						height: z.number().int().min(1),
					})
					.optional()
					.describe('Capture and enlarge this area of the screen, in screen pixels.'),
			}),
		},
		async (params, extra) => call('desktop_screenshot', params, extra.signal),
	);
	server.registerTool(
		'desktop_windows',
		{
			description: [
				"List the app windows on the server desktop, or manage one. action list (the default) returns each window's id, title, position and size in screen pixels, owning process id, and which one has keyboard focus.",
				'focus raises a window and gives it keyboard focus (do this before typing into it); close asks it to close the way its close button would; move {x?,y?,width?,height?} moves and/or resizes it; maximize and restore toggle full-screen size. Each returns the list afterwards.',
				`Window ids change when apps restart, so list again rather than reusing old ids. ${SHARED_NOTE}`,
			].join('\n\n'),
			inputSchema: z.looseObject({
				action: z.enum(DESKTOP_WINDOW_ACTIONS).optional(),
				windowId: windowId.optional(),
				x: z.number().int().min(0).optional(),
				y: z.number().int().min(0).optional(),
				width: z.number().int().min(1).optional(),
				height: z.number().int().min(1).optional(),
			}),
		},
		async (params, extra) => call('desktop_windows', params, extra.signal),
	);
	server.registerTool(
		'desktop_act',
		{
			description: [
				'Control the server desktop with the mouse and keyboard, then get a fresh screenshot. Use it for what a terminal cannot do: browser tabs and menus, dialogs, and other graphical apps. To start a program on the desktop, run it from your terminal with the desktop display.',
				'Actions run in order. x/y are screen pixels (top-left is 0,0). Always look at the returned screenshot before acting again; the user can use the same desktop at the same time, so things may have moved. To find, focus, move or close windows, use desktop_windows instead of guessing at title bars.',
				`Action types: move {x,y}; click {x?,y?,button?: left|middle|right, count?: 1-3}; double_click {x,y}; right_click {x,y}; drag {fromX,fromY,toX,toY}; scroll {x?,y?,direction: up|down|left|right, amount?: 1-25}; type {text} (at most ${MAX_DESKTOP_TYPE_CHARS} characters; \\n presses Enter); key {keys} using xdotool key names joined with + and separated by spaces, e.g. "ctrl+t", "ctrl+l", "Return", "Escape", "alt+Tab"; wait {ms <= ${MAX_DESKTOP_WAIT_MS}}, 30000 in all. The whole batch is checked before any action runs. If an action fails, the batch stops and the result is an error saying how many completed.`,
				`If you need the user, for example to enter a password, ask them instead of guessing. ${SHARED_NOTE}`,
			].join('\n\n'),
			inputSchema: z.looseObject({
				actions: z
					.array(
						z.looseObject({
							type: z.enum(DESKTOP_ACTION_TYPES),
							x: z.number().optional(),
							y: z.number().optional(),
							fromX: z.number().optional(),
							fromY: z.number().optional(),
							toX: z.number().optional(),
							toY: z.number().optional(),
							button: z.enum(['left', 'middle', 'right']).optional(),
							count: z.number().int().min(1).max(3).optional(),
							direction: z.enum(['up', 'down', 'left', 'right']).optional(),
							amount: z.number().int().min(1).max(25).optional(),
							text: z.string().max(MAX_DESKTOP_TYPE_CHARS * 2).optional(),
							keys: z.string().max(512).optional(),
							ms: z.number().int().min(0).max(MAX_DESKTOP_WAIT_MS).optional(),
						}),
					)
					.min(1)
					.max(MAX_DESKTOP_ACTIONS),
				screenshot: z
					.boolean()
					.optional()
					.describe('Return a screenshot after the actions (default true).'),
			}),
		},
		async (params, extra) => call('desktop_act', params, extra.signal),
	);
}
