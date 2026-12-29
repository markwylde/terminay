import { MacroServiceError } from './errors.js';
import {
	MACRO_SCHEMA_VERSION,
	MAX_MACRO_CATEGORIES,
	MAX_MACRO_CATEGORY_LENGTH,
	MAX_UNSUPPORTED_STEP_TYPE_LENGTH,
	type MacroDefinition,
	type MacroFieldDefinition,
	type MacroFieldOption,
	type MacroFieldType,
	type MacroFieldValue,
	type MacroLimits,
	type MacroState,
	type MacroStep,
} from './types.js';

export const DEFAULT_MACRO_LIMITS: Required<MacroLimits> = Object.freeze({
	maxSteps: 256,
	// Existing persisted macro documents can contain more than the original
	// conservative default. Keep the default bounded, but do not reject those
	// otherwise-valid documents during workspace hydration.
	maxFields: 128,
	maxStringBytes: 16_384,
	maxOutputBytes: 131_072,
	maxDelayMs: 300_000,
	maxConcurrentRuns: 4,
});

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
// Every template pattern gives each character exactly one way to match, so
// matching is linear in the template's length. Whitespace is trimmed in code:
// optional whitespace on both sides of a lazy capture lets a regex backtrack
// cubically on an unclosed brace or tag. A type step marks a field with a
// double brace only; a single brace is a placeholder only in a wait duration.
const DOUBLE_BRACE_PLACEHOLDER_PATTERN = /{{([^{}]*)}}/g;
const SINGLE_BRACE_PLACEHOLDER_PATTERN = /{([^{}]*)}/g;
const ETA_TAG_PATTERN = /<%([\s\S]*?)%>/g;

export function normalizeLimits(
	input: MacroLimits = {},
): Required<MacroLimits> {
	return {
		maxSteps: boundedLimit(
			input.maxSteps,
			DEFAULT_MACRO_LIMITS.maxSteps,
			1,
			4096,
		),
		maxFields: boundedLimit(
			input.maxFields,
			DEFAULT_MACRO_LIMITS.maxFields,
			1,
			256,
		),
		maxStringBytes: boundedLimit(
			input.maxStringBytes,
			DEFAULT_MACRO_LIMITS.maxStringBytes,
			256,
			1_048_576,
		),
		maxOutputBytes: boundedLimit(
			input.maxOutputBytes,
			DEFAULT_MACRO_LIMITS.maxOutputBytes,
			1024,
			16_777_216,
		),
		maxDelayMs: boundedLimit(
			input.maxDelayMs,
			DEFAULT_MACRO_LIMITS.maxDelayMs,
			0,
			86_400_000,
		),
		maxConcurrentRuns: boundedLimit(
			input.maxConcurrentRuns,
			DEFAULT_MACRO_LIMITS.maxConcurrentRuns,
			1,
			64,
		),
	};
}

export function normalizeMacroState(
	input: unknown,
	limits: MacroLimits = {},
): MacroState {
	const normalizedLimits = normalizeLimits(limits);
	const record = asRecord(input);
	const revision = safeRevision(record?.revision);
	const rawMacros = Array.isArray(record?.macros)
		? record.macros
		: Array.isArray(input)
			? input
			: [];
	const listed = normalizeMacroList(rawMacros, normalizedLimits);
	// State written before categories existed carries none. Seed them once from
	// the `prefix:` naming convention so an existing library does not open as
	// one flat list; state at the current version is never re-derived.
	const predatesCategories =
		typeof record?.schemaVersion !== 'number' ||
		record.schemaVersion < MACRO_SCHEMA_VERSION;
	const seeded =
		predatesCategories && record?.categories === undefined
			? seedCategoriesFromPrefixes(listed)
			: { categories: normalizeCategories(record?.categories), macros: listed };
	return {
		schemaVersion: MACRO_SCHEMA_VERSION,
		revision,
		cursor: String(revision),
		categories: seeded.categories,
		macros: reconcileMacroCategories(seeded.macros, seeded.categories),
	};
}

/** Normalize a bare list of macro definitions and require unique ids. */
export function normalizeMacroList(
	rawMacros: readonly unknown[],
	limits: MacroLimits = {},
): readonly MacroDefinition[] {
	const normalizedLimits = normalizeLimits(limits);
	if (rawMacros.length > 4096)
		throw new MacroServiceError(
			'limit',
			'macro definition count exceeds the limit',
		);
	const macros = rawMacros.map((value, index) =>
		normalizeMacro(value, index, normalizedLimits),
	);
	const ids = new Set<string>();
	for (const macro of macros) {
		if (ids.has(macro.id))
			throw new MacroServiceError('invalid_macro', 'macro ids must be unique', {
				id: macro.id,
			});
		ids.add(macro.id);
	}
	return macros;
}

/**
 * Category names are trimmed, bounded, free of control characters, and unique
 * ignoring case. Anything else is dropped rather than rejected, so one bad
 * name cannot make the library unloadable.
 */
export function normalizeCategories(input: unknown): readonly string[] {
	if (!Array.isArray(input)) return [];
	const categories: string[] = [];
	const seen = new Set<string>();
	for (const value of input) {
		const name = normalizeCategoryName(value);
		if (name === '' || seen.has(name.toLowerCase())) continue;
		if (categories.length >= MAX_MACRO_CATEGORIES) break;
		seen.add(name.toLowerCase());
		categories.push(name);
	}
	return categories;
}

/** Point every macro at a listed category by its canonical name, or at none. */
export function reconcileMacroCategories(
	macros: readonly MacroDefinition[],
	categories: readonly string[],
): readonly MacroDefinition[] {
	const canonical = new Map(
		categories.map((name) => [name.toLowerCase(), name]),
	);
	return macros.map((macro) => {
		const category = canonical.get(macro.category.toLowerCase()) ?? '';
		return category === macro.category ? macro : { ...macro, category };
	});
}

function seedCategoriesFromPrefixes(macros: readonly MacroDefinition[]): {
	readonly categories: readonly string[];
	readonly macros: readonly MacroDefinition[];
} {
	const prefixOf = (macro: MacroDefinition): string => {
		const separator = macro.title.indexOf(':');
		return separator > 0
			? normalizeCategoryName(macro.title.slice(0, separator))
			: '';
	};
	const counts = new Map<string, number>();
	for (const macro of macros) {
		const prefix = prefixOf(macro).toLowerCase();
		if (prefix !== '') counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
	}
	const categories = normalizeCategories(
		macros
			.map(prefixOf)
			.filter((prefix) => (counts.get(prefix.toLowerCase()) ?? 0) > 1),
	);
	const listed = new Set(categories.map((name) => name.toLowerCase()));
	return {
		categories,
		macros: macros.map((macro) => {
			const prefix = prefixOf(macro);
			return listed.has(prefix.toLowerCase())
				? { ...macro, category: prefix }
				: macro;
		}),
	};
}

function normalizeCategoryName(value: unknown): string {
	if (typeof value !== 'string') return '';
	const name = value.trim().replace(/\s+/g, ' ');
	if (name.length > MAX_MACRO_CATEGORY_LENGTH || hasControlCharacter(name))
		return '';
	return name;
}

function hasControlCharacter(value: string): boolean {
	for (let index = 0; index < value.length; index += 1) {
		const code = value.charCodeAt(index);
		if (code < 0x20 || code === 0x7f) return true;
	}
	return false;
}

export function normalizeMacro(
	input: unknown,
	index = 0,
	limits: MacroLimits = {},
): MacroDefinition {
	const normalizedLimits = normalizeLimits(limits);
	const record = asRecord(input) ?? {};
	const id = normalizeId(record.id, `macro-${index + 1}`);
	const title = boundedString(
		record.title,
		`Macro ${index + 1}`,
		normalizedLimits.maxStringBytes,
	);
	const description = boundedString(
		record.description,
		'',
		normalizedLimits.maxStringBytes,
	);
	const rawSteps = Array.isArray(record.steps)
		? record.steps
		: typeof record.template === 'string'
			? [{ type: 'type', content: record.template }]
			: [];
	if (rawSteps.length > normalizedLimits.maxSteps)
		throw new MacroServiceError('limit', 'macro step count exceeds the limit', {
			id,
		});
	const steps = rawSteps.map((step, stepIndex) =>
		normalizeStep(step, stepIndex, normalizedLimits),
	);
	const explicitFields = Array.isArray(record.fields)
		? uniqueFieldsByName(
				record.fields.map((field, fieldIndex) =>
					normalizeField(field, fieldIndex, normalizedLimits),
				),
			)
		: [];
	if (explicitFields.length > normalizedLimits.maxFields)
		throw new MacroServiceError(
			'limit',
			'macro field count exceeds the limit',
			{ id },
		);
	const fields = mergeFieldsWithSteps(
		steps,
		explicitFields,
		normalizedLimits.maxFields,
	);
	return {
		id,
		title,
		description,
		category: normalizeCategoryName(record.category),
		fields,
		steps,
	};
}

export function normalizeFieldValue(
	value: unknown,
	type: MacroFieldType,
): MacroFieldValue {
	switch (type) {
		case 'number':
			return typeof value === 'number' && Number.isFinite(value) ? value : 0;
		case 'checkbox':
			return typeof value === 'boolean' ? value : false;
		default:
			return typeof value === 'string' ? value : '';
	}
}

/** Check every Eta tag without resolving fields or producing output. */
export function validateMacroTemplate(template: string): void {
	walkSafeEtaTemplate(template);
}

export function renderMacroTemplate(
	template: string,
	values: Readonly<Record<string, MacroFieldValue>>,
	maxBytes = DEFAULT_MACRO_LIMITS.maxStringBytes,
): string {
	// Placeholders are resolved on the literal text between Eta tags, so a value
	// inserted by a placeholder or a tag is appended verbatim and never scanned
	// again.
	const rendered = walkSafeEtaTemplate(template, {
		values,
		renderLiteral: (literal) => renderDoubleBracePlaceholders(literal, values),
	});
	return assertRenderedWithinLimit(rendered, maxBytes);
}

/**
 * Render a wait duration. A duration keeps the single-brace field the macros
 * spec reserves for wait steps, on top of the double-brace placeholders and Eta
 * tags a `type` step supports. Kept in step with the Macros window's
 * `renderMacroDurationMs`.
 */
export function renderMacroDuration(
	template: string,
	values: Readonly<Record<string, MacroFieldValue>>,
	maxBytes = DEFAULT_MACRO_LIMITS.maxStringBytes,
): string {
	const etaRendered = walkSafeEtaTemplate(template, {
		values,
		renderLiteral: (literal) => renderDoubleBracePlaceholders(literal, values),
	});
	const rendered = etaRendered.replace(
		SINGLE_BRACE_PLACEHOLDER_PATTERN,
		(match: string, token: string | undefined, index: number) => {
			if (
				token === undefined ||
				token.length === 0 ||
				!isSingleBracePlaceholderMatch(etaRendered, match, index)
			)
				return match;
			return substitutePlaceholder(values, token.trim());
		},
	);
	return assertRenderedWithinLimit(rendered, maxBytes);
}

function renderDoubleBracePlaceholders(
	text: string,
	values: Readonly<Record<string, MacroFieldValue>>,
): string {
	return text.replace(
		DOUBLE_BRACE_PLACEHOLDER_PATTERN,
		(match: string, token: string) => {
			if (token.length === 0) return match;
			return substitutePlaceholder(values, token.trim());
		},
	);
}

function substitutePlaceholder(
	values: Readonly<Record<string, MacroFieldValue>>,
	key: string,
): string {
	const value = values[key];
	if (value === undefined) return '';
	return typeof value === 'string' ? value : String(value);
}

/** A single brace touched by another brace is not a placeholder, as in the window. */
function isSingleBracePlaceholderMatch(
	template: string,
	match: string,
	index: number,
): boolean {
	return template[index - 1] !== '{' && template[index + match.length] !== '}';
}

function assertRenderedWithinLimit(rendered: string, maxBytes: number): string {
	if (new TextEncoder().encode(rendered).byteLength > maxBytes)
		throw new MacroServiceError(
			'limit',
			'rendered macro step exceeds the string limit',
		);
	return rendered;
}

/**
 * Interpret the small, data-only Eta subset used by macro previews.  General
 * JavaScript in a server-side template would be an arbitrary-code execution
 * boundary, so expressions are limited to field reads and literal equality
 * conditions.  Unsupported tags fail closed instead of being evaluated.
 * `renderLiteral` rewrites the literal text between tags; a value a tag itself
 * produces is never passed back through it. Without rendering options, the
 * walk checks macro syntax in every branch.
 */
function walkSafeEtaTemplate(
	template: string,
	render?: {
		readonly values: Readonly<Record<string, MacroFieldValue>>;
		readonly renderLiteral: (text: string) => string;
	},
): string {
	const stack: Array<{
		readonly parentActive: boolean;
		readonly condition: boolean;
		hasElse: boolean;
	}> = [];
	let active = render !== undefined;
	let cursor = 0;
	let output = '';
	for (const match of template.matchAll(ETA_TAG_PATTERN)) {
		const index = match.index ?? 0;
		if (active && render)
			output += render.renderLiteral(template.slice(cursor, index));
		const { marker, code } = parseEtaTag(match[1] ?? '');
		const elseTag = /^(?:\}\s*)?else\s*\{/u.exec(code)?.[0];
		if (marker === '=' || marker === '~') {
			if (active || render === undefined) {
				const name = safeEtaInterpolationName(code);
				if (render) output += substitutePlaceholder(render.values, name);
			}
		} else if (/^if\s*\(/u.test(code)) {
			const condition = evaluateSafeEtaCondition(code, render?.values);
			stack.push({ parentActive: active, condition, hasElse: false });
			active = active && condition;
		} else if (elseTag !== undefined) {
			const branch = stack.at(-1);
			if (branch === undefined)
				throw new MacroServiceError(
					'invalid_macro',
					'template has an unmatched else branch',
				);
			if (render === undefined && (branch.hasElse || elseTag !== code))
				throw new MacroServiceError(
					'invalid_macro',
					'template has an invalid else branch',
				);
			branch.hasElse = true;
			active = branch.parentActive && !branch.condition;
		} else if (/^\}\s*$/u.test(code)) {
			const branch = stack.pop();
			if (branch === undefined)
				throw new MacroServiceError(
					'invalid_macro',
					'template has an unmatched closing branch',
				);
			active = branch.parentActive;
		} else if (code.length > 0) {
			throw new MacroServiceError(
				'invalid_macro',
				'template expression is not allowed on the server',
			);
		}
		cursor = index + match[0].length;
	}
	if (active && render) output += render.renderLiteral(template.slice(cursor));
	if (stack.length > 0)
		throw new MacroServiceError(
			'invalid_macro',
			'template has an unterminated branch',
		);
	return output;
}

/**
 * Read a tag's inner text as `[-_]? \s* [=~]? code \s* [-_]?`: optional
 * whitespace-control markers at both ends and an optional output marker.
 */
function parseEtaTag(inner: string): { marker: string; code: string } {
	let start = inner.startsWith('-') || inner.startsWith('_') ? 1 : 0;
	while (start < inner.length && /\s/u.test(inner.charAt(start))) start += 1;
	const first = inner.charAt(start);
	const marker = first === '=' || first === '~' ? first : '';
	if (marker) start += 1;
	let end = inner.length;
	if (end > start && /[-_]/u.test(inner.charAt(end - 1))) end -= 1;
	return { marker, code: inner.slice(start, end).trim() };
}

function safeEtaInterpolationName(expression: string): string {
	const name = safeEtaName(expression);
	if (name === undefined)
		throw new MacroServiceError(
			'invalid_macro',
			'template interpolation is not allowed on the server',
		);
	return name;
}

function evaluateSafeEtaCondition(
	code: string,
	values: Readonly<Record<string, MacroFieldValue>> | undefined,
): boolean {
	const match =
		/^if\s*\(\s*([A-Za-z_$][\w$]*|it\.[A-Za-z_$][\w$]*)\s*(===|!==|==|!=)\s*(true|false|null|-?\d+(?:\.\d+)?|'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*")\s*\)\s*\{?$/u.exec(
			code,
		);
	if (match === null)
		throw new MacroServiceError(
			'invalid_macro',
			'template condition is not allowed on the server',
		);
	const name = safeEtaName(match[1] as string);
	if (name === undefined)
		throw new MacroServiceError(
			'invalid_macro',
			'template condition field is invalid',
		);
	if (values === undefined) return false;
	const actual = values[name];
	const expectedToken = match[3] as string;
	const expected: MacroFieldValue | null =
		expectedToken === 'true'
			? true
			: expectedToken === 'false'
				? false
				: expectedToken === 'null'
					? null
					: expectedToken.startsWith("'") || expectedToken.startsWith('"')
						? expectedToken.slice(1, -1).replace(/\\(['"])/g, '$1')
						: Number(expectedToken);
	const equal = actual === expected;
	return match[2] === '!==' || match[2] === '!=' ? !equal : equal;
}

function safeEtaName(expression: string): string | undefined {
	const normalized = expression.trim().replace(/^it\./u, '');
	return /^[A-Za-z_$][\w$]*$/u.test(normalized) ? normalized : undefined;
}

export function extractPlaceholders(step: MacroStep): readonly string[] {
	if (
		step.type !== 'type' &&
		step.type !== 'wait_time' &&
		step.type !== 'wait_inactivity'
	)
		return [];
	const source = step.type === 'type' ? step.content : step.durationSeconds;
	const names: string[] = [];
	const seen = new Set<string>();
	const collect = (
		literal: string,
		pattern: RegExp,
		skipBraceTouching: boolean,
	): void => {
		for (const match of literal.matchAll(pattern)) {
			if (
				skipBraceTouching &&
				!isSingleBracePlaceholderMatch(
					literal,
					match[0],
					match.index ?? 0,
				)
			)
				continue;
			const name = (match[1] ?? '').trim();
			if (name && !seen.has(name)) {
				names.push(name);
				seen.add(name);
			}
		}
	};
	if (step.type === 'type') {
		collect(source, DOUBLE_BRACE_PLACEHOLDER_PATTERN, false);
	} else {
		// split includes captured tag contents at odd indices. Only the
		// literal parts of a duration contain brace placeholders.
		const literals = source
			.split(ETA_TAG_PATTERN)
			.filter((_part, index) => index % 2 === 0);
		for (const literal of literals) {
			collect(literal, DOUBLE_BRACE_PLACEHOLDER_PATTERN, false);
			collect(literal, SINGLE_BRACE_PLACEHOLDER_PATTERN, true);
		}
	}
	return names;
}

function normalizeStep(
	input: unknown,
	index: number,
	limits: Required<MacroLimits>,
): MacroStep {
	const record = asRecord(input) ?? {};
	const id = normalizeId(record.id, `step-${index + 1}`);
	const type = typeof record.type === 'string' ? record.type : 'type';
	switch (type) {
		case 'type':
			return {
				id,
				type,
				content: boundedString(record.content, '', limits.maxStringBytes),
			};
		case 'key':
			return {
				id,
				type,
				key: boundedString(record.key, 'Enter', limits.maxStringBytes),
			};
		case 'wait_time':
		case 'wait_inactivity': {
			const fallback = type === 'wait_time' ? '1' : '3';
			const rawSeconds = record.durationSeconds;
			const rawMilliseconds = record.durationMs;
			const durationSeconds =
				rawSeconds !== undefined
					? normalizeDuration(rawSeconds, fallback, limits.maxStringBytes)
					: normalizeDuration(
							rawMilliseconds,
							fallback,
							limits.maxStringBytes,
							true,
						);
			return { id, type, durationSeconds };
		}
		case 'select_line':
			return { id, type };
		case 'paste':
			return { id, type };
		default:
			// Kept, never executed: dropping it would silently change what the
			// macro does, and throwing would make the whole library unloadable.
			// Only the type name survives; no other field of the step is carried.
			return {
				id,
				type: 'unsupported',
				sourceType: (type === 'unsupported' &&
				typeof record.sourceType === 'string'
					? record.sourceType
					: type
				).slice(0, MAX_UNSUPPORTED_STEP_TYPE_LENGTH),
			};
	}
}

function normalizeField(
	input: unknown,
	index: number,
	limits: Required<MacroLimits>,
): MacroFieldDefinition {
	const record = asRecord(input) ?? {};
	const type = normalizeFieldType(record.type);
	const name = normalizeName(record.name, `field_${index + 1}`);
	const rawOptions = Array.isArray(record.options) ? record.options : [];
	const options = rawOptions
		.slice(0, 256)
		.flatMap((option, optionIndex): MacroFieldOption[] => {
			const value = asRecord(option);
			if (value === undefined) return [];
			const optionValue = boundedString(
				value.value,
				boundedString(
					value.label,
					`option-${optionIndex + 1}`,
					limits.maxStringBytes,
				),
				limits.maxStringBytes,
			).trim();
			if (!optionValue) return [];
			return [
				{
					label: boundedString(value.label, optionValue, limits.maxStringBytes),
					value: optionValue,
				},
			];
		});
	const defaultValue = normalizeFieldValue(record.defaultValue, type);
	const normalizedDefault =
		type === 'select' &&
		options.length > 0 &&
		(typeof defaultValue !== 'string' ||
			!options.some((option) => option.value === defaultValue))
			? (options[0]?.value ?? '')
			: defaultValue;
	return {
		id: normalizeId(record.id, `field-${index + 1}`),
		name,
		label: boundedString(record.label, name, limits.maxStringBytes),
		type,
		required: record.required !== false,
		description: boundedString(record.description, '', limits.maxStringBytes),
		placeholder: boundedString(record.placeholder, '', limits.maxStringBytes),
		defaultValue: normalizedDefault,
		options,
	};
}

function mergeFieldsWithSteps(
	steps: readonly MacroStep[],
	explicit: readonly MacroFieldDefinition[],
	maxFields: number,
): readonly MacroFieldDefinition[] {
	const fields = [...explicit];
	const names = new Set(fields.map((field) => field.name));
	for (const step of steps) {
		for (const name of extractPlaceholders(step)) {
			if (names.has(name)) continue;
			if (fields.length >= maxFields)
				throw new MacroServiceError(
					'limit',
					'macro field count exceeds the limit',
				);
			fields.push({
				id: `field-${fields.length + 1}`,
				name,
				label: name,
				type: 'text',
				required: true,
				description: '',
				placeholder: '',
				defaultValue: '',
				options: [],
			});
			names.add(name);
		}
	}
	return fields;
}

function uniqueFieldsByName(
	fields: readonly MacroFieldDefinition[],
): readonly MacroFieldDefinition[] {
	const names = new Set<string>();
	return fields.filter((field) => {
		if (names.has(field.name)) return false;
		names.add(field.name);
		return true;
	});
}

function normalizeFieldType(value: unknown): MacroFieldType {
	return value === 'textarea' ||
		value === 'select' ||
		value === 'number' ||
		value === 'checkbox' ||
		value === 'emoji' ||
		value === 'file'
		? value
		: 'text';
}

function normalizeDuration(
	value: unknown,
	fallback: string,
	maxBytes: number,
	fromMilliseconds = false,
): string {
	const number =
		typeof value === 'number' && Number.isFinite(value)
			? value / (fromMilliseconds ? 1000 : 1)
			: undefined;
	const stringValue =
		typeof value === 'string' && fromMilliseconds
			? Number(value) / 1000
			: value;
	const result =
		typeof stringValue === 'string'
			? stringValue
			: number === undefined
				? fallback
				: String(number);
	const bounded = boundedString(result, fallback, maxBytes);
	// The runner validates Eta syntax before any step and renders the duration
	// when scheduling the wait.
	if (bounded.search(ETA_TAG_PATTERN) !== -1) return bounded;
	if (!/^\s*(?:\d+(?:\.\d+)?|\{[^{}]+\}|{{[^{}]+}})\s*$/.test(bounded))
		return fallback;
	return bounded;
}

function normalizeId(value: unknown, fallback: string): string {
	const candidate = typeof value === 'string' ? value.trim() : '';
	if (ID_PATTERN.test(candidate)) return candidate;
	return fallback;
}

function normalizeName(value: unknown, fallback: string): string {
	const candidate =
		typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
	return candidate.length > 0 && candidate.length <= 256 ? candidate : fallback;
}

function boundedString(
	value: unknown,
	fallback: string,
	maxBytes: number,
): string {
	const candidate = typeof value === 'string' ? value : fallback;
	const bytes = new TextEncoder().encode(candidate);
	if (bytes.byteLength <= maxBytes) return candidate;
	return new TextDecoder().decode(bytes.slice(0, maxBytes));
}

function boundedLimit(
	value: number | undefined,
	fallback: number,
	minimum: number,
	maximum: number,
): number {
	if (!Number.isSafeInteger(value) || value === undefined) return fallback;
	return Math.min(maximum, Math.max(minimum, value));
}

function safeRevision(value: unknown): number {
	return Number.isSafeInteger(value) && (value as number) >= 0
		? (value as number)
		: 0;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}
