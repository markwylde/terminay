import { encodeCanonicalJson, type JsonValue } from '@terminay/protocol';

/** The longest query id the protocol allows, so a probe is an upper bound. */
const PROBE_QUERY_ID = 'g'.repeat(128);

/**
 * The byte length of the `query_result` header that would carry `result` in
 * the header, measured with the longest possible query id. Operations that
 * bound their own answers measure against this, so the bound holds for every
 * real frame.
 */
export function queryResultHeaderBytes(result: JsonValue): number {
	return encodeCanonicalJson({
		type: 'query_result',
		queryId: PROBE_QUERY_ID,
		ok: true,
		result,
	}).byteLength;
}
