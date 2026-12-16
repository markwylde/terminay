import type {
	AppWindowCsp,
	MAX_APP_WINDOW_TITLE_CHARS as ServerMaxTitleChars,
} from '@terminay/server-core';
import type { JsonValue } from '@terminay/protocol';
import type { ControlError, ControlRequestContext } from './controlEndpoint.js';

/**
 * The MCP tools that show app windows (ADR-0037): the agent's own HTML through
 * `show_window`, and the views of connected MCP servers' tools. Every window
 * is opened in the calling terminal, which the capability fixes; no parameter
 * names a terminal.
 */

// Type-only imports keep the stdio entry, which reaches this module through
// the dispatcher, free of server-core at runtime; `satisfies` pins the literal
// to its source. The binding to the window store lives in appWindowAdapter.ts.
export const MAX_WINDOW_TITLE_CHARS = 80 as const satisfies typeof ServerMaxTitleChars;
/**
 * A window's document and data have no size limit (ADR-0213). Content longer
 * than this many UTF-16 code units travels from the adapter to the server as
 * parts of at most this length, one control request each.
 */
export const MAX_WINDOW_CONTENT_PART_CHARS = 256 * 1024;

/** A connected server's result larger than this is replaced by an error. */
export const MAX_CONNECTED_TOOL_RESULT_BYTES = 1024 * 1024;
export const MCP_APP_RESOURCE_MIME_TYPE = 'text/html;profile=mcp-app';

export interface ShowWindowParams {
	readonly title: string;
	/** The document, or `htmlUpload`: one of the two. */
	readonly html?: string;
	/** Parts of the document this terminal sent with `stage_window_content`. */
	readonly htmlUpload?: string;
	/** A JSON value the document reads as `window.terminay.data`. */
	readonly data?: JsonValue;
	/** Parts of the serialised data, sent as `htmlUpload` is. */
	readonly dataUpload?: string;
	/** Handle of an agent-authored window of this terminal to replace. */
	readonly window?: string;
}
export interface StageWindowContentParams {
	/** The upload to add to; absent to start one. */
	readonly upload?: string;
	readonly text: string;
}
export interface CloseWindowParams {
	readonly window: string;
}
export interface CallConnectedToolParams {
	readonly name: string;
	readonly arguments: Readonly<Record<string, JsonValue>>;
}

/** A connected server's tool as the agent sees it. */
export interface ConnectedTool {
	/** `<entry>__<tool>`. */
	readonly name: string;
	readonly description?: string;
	readonly inputSchema: JsonValue;
	readonly title?: string;
	readonly annotations?: JsonValue;
}

/** The UI a connected tool declares. */
export interface ConnectedToolUi {
	readonly entry: string;
	readonly tool: string;
	readonly resourceUri: string;
	readonly title: string;
	/** The upstream tool definition, given to the view as host context. */
	readonly definition: JsonValue;
}

export interface ConnectedUiResource {
	readonly html: string;
	readonly mimeType?: string;
	readonly csp?: AppWindowCsp;
	readonly permissions?: Readonly<Record<string, unknown>>;
}

/**
 * Terminay's client side of the user's connected MCP servers. Every method is
 * scoped to one project: a local server runs once per project, in its root.
 */
export interface ConnectedToolGateway {
	/** Model-visible tools of every connected entry, named `<entry>__<tool>`. */
	listTools(projectId: string, signal: AbortSignal): Promise<readonly ConnectedTool[]>;
	/** The UI a model-visible tool declares, if any. Throws for an unknown tool. */
	toolUi(
		projectId: string,
		name: string,
		signal: AbortSignal,
	): Promise<ConnectedToolUi | undefined>;
	callTool(
		projectId: string,
		name: string,
		args: Readonly<Record<string, JsonValue>>,
		signal: AbortSignal,
	): Promise<JsonValue>;
	readUiResource(
		projectId: string,
		ui: ConnectedToolUi,
		signal: AbortSignal,
	): Promise<ConnectedUiResource>;
	/** Changes whenever the set of tools offered to a project may have. */
	revision(projectId: string): string;
	onChanged(listener: () => void): () => void;
}

export function parseListConnectedTools(
	params: Record<string, unknown>,
): Parsed<{ readonly after?: string }> {
	if (params.after === undefined) return {};
	if (typeof params.after !== 'string' || params.after.length > 128)
		return badRequest('after must be a revision');
	return { after: params.after };
}

type Failure = { readonly ok: false; readonly error: ControlError };
type Parsed<T> = T | Failure;

type Handler<P> = (
	params: P,
	context: ControlRequestContext,
	signal: AbortSignal,
) => unknown | Promise<unknown>;

/** Host binding for the window tools; each method is already past the MCP
 * permission gate for its own group when it is called. */
export interface AppWindowControlAdapter {
	readonly showWindow: Handler<ShowWindowParams>;
	/** Keep part of a large document or data for this terminal's next `show_window` (ADR-0213). */
	readonly stageWindowContent?: Handler<StageWindowContentParams>;
	/**
	 * Keep the uploads a `show_window` request names from expiring while it is
	 * dispatched, a wait on the user's approval included. Returns the release.
	 */
	readonly holdStagedContent?: (
		params: Readonly<Record<string, unknown>>,
		context: ControlRequestContext,
	) => () => void;
	readonly closeWindow: Handler<CloseWindowParams>;
	readonly listWindows: (
		context: ControlRequestContext,
		signal: AbortSignal,
	) => unknown | Promise<unknown>;
	/**
	 * With `after`, answers only once the offered set's revision differs from
	 * it: one held request per change, which is how the stdio adapter learns to
	 * tell its agent the tool list changed.
	 */
	readonly listConnectedTools: (
		context: ControlRequestContext,
		signal: AbortSignal,
		after?: string,
	) => unknown | Promise<unknown>;
	readonly callConnectedTool: (
		params: CallConnectedToolParams,
		context: ControlRequestContext,
		signal: AbortSignal,
		/** Whether App Windows permits a view for this call. May wait on a user. */
		mayShowWindow: () => Promise<boolean>,
	) => unknown | Promise<unknown>;
}

export function isAppWindowParamFailure(value: unknown): value is Failure {
	return (
		typeof value === 'object' &&
		value !== null &&
		(value as { ok?: unknown }).ok === false &&
		typeof (value as { error?: unknown }).error === 'object'
	);
}

const HANDLE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const CONNECTED_TOOL_NAME = /^[a-z0-9][a-z0-9-]{0,62}__[A-Za-z0-9_.-]{1,128}$/u;

export function parseShowWindow(
	params: Record<string, unknown>,
): Parsed<ShowWindowParams> {
	if (typeof params.title !== 'string' || params.title.trim().length === 0)
		return badRequest('title must be a non-empty string');
	if ([...params.title.trim()].length > MAX_WINDOW_TITLE_CHARS)
		return badRequest(
			`title must be at most ${MAX_WINDOW_TITLE_CHARS} characters`,
		);
	if ((params.html === undefined) === (params.html_upload === undefined))
		return badRequest('give exactly one of html and html_upload');
	if (
		params.html !== undefined &&
		(typeof params.html !== 'string' || params.html.length === 0)
	)
		return badRequest('html must be a non-empty string');
	if (params.html_upload !== undefined && !isHandle(params.html_upload))
		return badRequest('html_upload must be an upload handle');
	if (params.data !== undefined && params.data_upload !== undefined)
		return badRequest('give at most one of data and data_upload');
	if (params.data_upload !== undefined && !isHandle(params.data_upload))
		return badRequest('data_upload must be an upload handle');
	if (params.window !== undefined && !isHandle(params.window))
		return badRequest('window must be a window handle');
	if (params.data !== undefined && !isJsonValue(params.data))
		return badRequest('data must be a JSON value');
	return {
		title: params.title,
		...(params.html === undefined ? {} : { html: params.html as string }),
		...(params.html_upload === undefined
			? {}
			: { htmlUpload: params.html_upload as string }),
		...(params.data === undefined ? {} : { data: params.data as JsonValue }),
		...(params.data_upload === undefined
			? {}
			: { dataUpload: params.data_upload as string }),
		...(params.window === undefined ? {} : { window: params.window as string }),
	};
}

export function parseStageWindowContent(
	params: Record<string, unknown>,
): Parsed<StageWindowContentParams> {
	if (params.upload !== undefined && !isHandle(params.upload))
		return badRequest('upload must be an upload handle');
	if (
		typeof params.text !== 'string' ||
		params.text.length === 0 ||
		params.text.length > MAX_WINDOW_CONTENT_PART_CHARS
	)
		return badRequest(
			`text must be 1 to ${MAX_WINDOW_CONTENT_PART_CHARS} characters`,
		);
	return {
		text: params.text,
		...(params.upload === undefined ? {} : { upload: params.upload as string }),
	};
}

/** Whether a value serialises to JSON. Window data has no size limit (ADR-0213). */
export function isJsonValue(value: unknown): boolean {
	try {
		return JSON.stringify(value) !== undefined;
	} catch {
		return false;
	}
}

export function parseCloseWindow(
	params: Record<string, unknown>,
): Parsed<CloseWindowParams> {
	if (!isHandle(params.window))
		return badRequest('window must be a window handle');
	return { window: params.window };
}

export function parseCallConnectedTool(
	params: Record<string, unknown>,
): Parsed<CallConnectedToolParams> {
	if (typeof params.name !== 'string' || !CONNECTED_TOOL_NAME.test(params.name))
		return badRequest('name must be a connected tool name');
	const args = params.arguments ?? {};
	if (typeof args !== 'object' || args === null || Array.isArray(args))
		return badRequest('arguments must be an object');
	return {
		name: params.name,
		arguments: args as Readonly<Record<string, JsonValue>>,
	};
}

export function appWindowFailure(
	code: ControlError['code'],
	message: string,
): Failure {
	return failure(code, message);
}

function isHandle(value: unknown): value is string {
	return typeof value === 'string' && HANDLE_PATTERN.test(value);
}

function badRequest(message: string): Failure {
	return failure('bad_request', message);
}

function failure(code: ControlError['code'], message: string): Failure {
	return { ok: false, error: { code, message } };
}
