import { BotError } from './store.js';

const MAX_NAMES = 8;
const MAX_NAME_LENGTH = 64;

/** Agent-supplied names: quoted, cut and counted, so a refusal stays bounded.
 * Cut after escaping, so the accepted list still fits the bridge's error limit. */
function names(values: readonly string[]): string {
	const shown = values
		.slice(0, MAX_NAMES)
		.map(
			(value) =>
				`"${JSON.stringify(value.slice(0, MAX_NAME_LENGTH))
					.slice(1, -1)
					.slice(0, MAX_NAME_LENGTH)}"`,
		);
	const rest = values.length - shown.length;
	return shown.join(', ') + (rest > 0 ? ` and ${rest} more` : '');
}

/**
 * Refuses a value whose fields do not fit a listed schema, naming every
 * unexpected and missing field and the accepted ones, so the agent can correct
 * the call from the refusal alone.
 */
export function checkFields(
	label: string,
	value: unknown,
	accepted: readonly string[],
	required: readonly string[],
): Record<string, unknown> {
	const accepts = `Accepted: ${accepted.join(', ') || 'none'}. Required: ${required.join(', ') || 'none'}.`;
	if (!value || typeof value !== 'object' || Array.isArray(value))
		throw new BotError(
			'validation',
			`Invalid ${label}: it must be an object, not ${
				Array.isArray(value)
					? 'an array'
					: value === null
						? 'null'
						: `a ${typeof value}`
			}. ${accepts}`,
		);
	const fields = value as Record<string, unknown>;
	const unexpected = Object.keys(fields).filter((k) => !accepted.includes(k));
	const missing = required.filter(
		(k) => !Object.hasOwn(fields, k) || fields[k] === undefined,
	);
	if (unexpected.length || missing.length)
		throw new BotError(
			'validation',
			`Invalid ${label}: ${[
				...(unexpected.length ? [`unexpected ${names(unexpected)}`] : []),
				...(missing.length ? [`missing ${names(missing)}`] : []),
			].join('; ')}. ${accepts}`,
		);
	return fields;
}
