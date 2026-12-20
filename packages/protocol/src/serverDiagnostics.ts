/**
 * Server diagnostics (the `server-diagnostics.v1` capability, ADR-0224).
 *
 * One server setting, off by default, decides whether a server records
 * diagnostics and whether its browser clients report their layout. A report
 * is a closed shape of bounded numbers, booleans and fixed names: there is no
 * field that could carry text, so nothing typed, shown or named can be in it.
 */

export const SERVER_DIAGNOSTICS_CAPABILITY = 'server-diagnostics.v1' as const;

export const SERVER_DIAGNOSTICS_OPERATIONS = Object.freeze({
	/** Whether recording is on, and the folder the server writes to. */
	status: 'server-diagnostics.status',
	report: 'server-diagnostics.report',
} as const);

/** What made a client report. */
export const LAYOUT_REPORT_REASONS = Object.freeze([
	'start',
	'viewport',
	'resize',
	'orientation',
	'visible',
	'hidden',
	'page-show',
	'editing',
	'reconnected',
	'tap',
	'manager',
	'manager-tap',
] as const);
export type LayoutReportReason = (typeof LAYOUT_REPORT_REASONS)[number];

/** Numbers describing one document, in CSS pixels. `manager` fields describe
 * the page that frames the session, and its `frame` is where the session is. */
export const LAYOUT_REPORT_NUMBERS = Object.freeze([
	'innerWidth',
	'innerHeight',
	'clientHeight',
	'viewportWidth',
	'viewportHeight',
	'viewportTop',
	'viewportLeft',
	'viewportPageTop',
	'viewportScale',
	'scrollTop',
	'documentHeight',
	'screenHeight',
	'safeAreaTop',
	'frameTop',
	'frameLeft',
	'frameWidth',
	'frameHeight',
	/** The `top` the manager last gave the frame, beside where it measures. */
	'frameStyleTop',
	/** The session's own top row, to compare a tap against. */
	'headerTop',
	'headerHeight',
] as const);
export type LayoutReportNumber = (typeof LAYOUT_REPORT_NUMBERS)[number];
export type LayoutGeometry = Readonly<Partial<Record<LayoutReportNumber, number>>>;

/** A tap: where it was, and whether it landed on a control. Never which. */
export type LayoutTap = Readonly<{
	clientX: number;
	clientY: number;
	screenY?: number;
	onControl?: boolean;
	/** For a tap that reached the manager: whether it was over the frame. */
	insideFrame?: boolean;
}>;

export type LayoutReport = Readonly<{
	reason: LayoutReportReason;
	/** The session's own document. */
	session?: LayoutGeometry;
	/** The framing manager's document. */
	manager?: LayoutGeometry;
	editing?: boolean;
	framed?: boolean;
	/** Running as an installed app rather than in a browser tab. */
	standalone?: boolean;
	/** The page came back from the browser's page cache. */
	restored?: boolean;
	tap?: LayoutTap;
}>;

const MAX_ABSOLUTE = 100_000;

function record(value: unknown): Record<string, unknown> | undefined {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

function bounded(value: unknown): number | undefined {
	if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
	if (Math.abs(value) > MAX_ABSOLUTE) return undefined;
	return Math.round(value * 100) / 100;
}

/** The known numbers of a geometry; undefined when it holds none. */
export function normalizeLayoutGeometry(
	value: unknown,
): LayoutGeometry | undefined {
	const input = record(value);
	if (input === undefined) return undefined;
	const result: Partial<Record<LayoutReportNumber, number>> = {};
	for (const name of LAYOUT_REPORT_NUMBERS) {
		const number = bounded(input[name]);
		if (number !== undefined) result[name] = number;
	}
	return Object.keys(result).length === 0 ? undefined : Object.freeze(result);
}

function normalizeTap(value: unknown): LayoutTap | undefined {
	const input = record(value);
	const clientX = bounded(input?.clientX);
	const clientY = bounded(input?.clientY);
	if (input === undefined || clientX === undefined || clientY === undefined)
		return undefined;
	const screenY = bounded(input.screenY);
	return Object.freeze({
		clientX,
		clientY,
		...(screenY === undefined ? {} : { screenY }),
		...(typeof input.onControl === 'boolean'
			? { onControl: input.onControl }
			: {}),
		...(typeof input.insideFrame === 'boolean'
			? { insideFrame: input.insideFrame }
			: {}),
	});
}

/**
 * An untrusted report reduced to the closed shape, or undefined when it has
 * no known reason or nothing to say.
 */
export function normalizeLayoutReport(value: unknown): LayoutReport | undefined {
	const input = record(value);
	if (input === undefined) return undefined;
	const reason = LAYOUT_REPORT_REASONS.find((name) => name === input.reason);
	if (reason === undefined) return undefined;
	const session = normalizeLayoutGeometry(input.session);
	const manager = normalizeLayoutGeometry(input.manager);
	const tap = normalizeTap(input.tap);
	if (session === undefined && manager === undefined && tap === undefined)
		return undefined;
	return Object.freeze({
		reason,
		...(session === undefined ? {} : { session }),
		...(manager === undefined ? {} : { manager }),
		...(typeof input.editing === 'boolean' ? { editing: input.editing } : {}),
		...(typeof input.framed === 'boolean' ? { framed: input.framed } : {}),
		...(typeof input.standalone === 'boolean'
			? { standalone: input.standalone }
			: {}),
		...(typeof input.restored === 'boolean'
			? { restored: input.restored }
			: {}),
		...(tap === undefined ? {} : { tap }),
	});
}
