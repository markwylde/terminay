/**
 * Reads raw HTML `<img>` tags as CommonMark reads an open tag: the name `img`
 * in any case, attributes with double-quoted, single-quoted or unquoted
 * values, and an optional self-closing `/`. Shared by the Markdown preview
 * and the Document view, so both accept exactly the same tags.
 */

const ATTRIBUTE_NAME = '[A-Za-z_:][A-Za-z0-9_.:-]*';
// An unquoted value never holds `{` or `}`, so an MDX expression such as
// `src={logo}` is never read as HTML. A `/` that ends the tag (`width=40/>`)
// closes it rather than ending the value.
const ATTRIBUTE_VALUE = `(?:"[^"]*"|'[^']*'|[^\\s"'=<>\`{}]+?(?=\\s|/?>))`;
const ATTRIBUTE = `\\s+${ATTRIBUTE_NAME}(?:\\s*=\\s*${ATTRIBUTE_VALUE})?`;
const TAG = `<img(?:${ATTRIBUTE})*\\s*/?>`;

/** One `<img>` tag at the start of the text. */
export const IMG_TAG_AT_START = new RegExp(`^${TAG}`, 'iu');
/** Exactly one `<img>` tag. */
export const ONE_IMG_TAG = new RegExp(`^${TAG}$`, 'iu');
/** Text made only of `<img>` tags and whitespace, with at least one tag. */
export const ONLY_IMG_TAGS = new RegExp(`^\\s*(?:${TAG}\\s*)+$`, 'iu');
const ALL_TAGS = new RegExp(TAG, 'giu');
const ATTRIBUTES = new RegExp(
	`\\s+(${ATTRIBUTE_NAME})(?:\\s*=\\s*(${ATTRIBUTE_VALUE}))?`,
	'gu',
);

export type HtmlImageAttribute = {
	/** Lower-cased name. */
	name: string;
	/** The value with quotes removed and character references decoded. */
	value: string;
	/** Where the whole attribute, with its leading space, starts and ends. */
	start: number;
	end: number;
};

const NAMED_REFERENCES: Readonly<Record<string, string>> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' ',
};

/** Decodes the character references an attribute value commonly holds. */
export function decodeAttributeValue(value: string): string {
	return value.replace(
		/&(?:#(\d{1,7})|#[xX]([\dA-Fa-f]{1,6})|([A-Za-z]+));/gu,
		(reference, decimal?: string, hex?: string, name?: string) => {
			if (name !== undefined)
				return NAMED_REFERENCES[name.toLowerCase()] ?? reference;
			const code = Number.parseInt(decimal ?? hex ?? '', decimal ? 10 : 16);
			return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
				? String.fromCodePoint(code)
				: '�';
		},
	);
}

function unquote(raw: string | undefined): string {
	if (raw === undefined) return '';
	const quoted = raw.startsWith('"') || raw.startsWith("'");
	return decodeAttributeValue(quoted ? raw.slice(1, -1) : raw);
}

/** The attributes of one `<img>` tag, in source order. */
export function readImgAttributes(tag: string): HtmlImageAttribute[] {
	const attributes: HtmlImageAttribute[] = [];
	// Skip `<img`; the pattern needs leading whitespace, which the name lacks.
	ATTRIBUTES.lastIndex = 4;
	for (
		let match = ATTRIBUTES.exec(tag);
		match !== null;
		match = ATTRIBUTES.exec(tag)
	)
		attributes.push({
			name: match[1].toLowerCase(),
			value: unquote(match[2]),
			start: match.index,
			end: match.index + match[0].length,
		});
	return attributes;
}

/** Splits text made only of tags and whitespace into its pieces, in order. */
export function splitImgTags(
	text: string,
): Array<{ tag: string } | { space: string }> {
	const pieces: Array<{ tag: string } | { space: string }> = [];
	let last = 0;
	for (const match of text.matchAll(ALL_TAGS)) {
		if (match.index > last) pieces.push({ space: text.slice(last, match.index) });
		pieces.push({ tag: match[0] });
		last = match.index + match[0].length;
	}
	if (last < text.length) pieces.push({ space: text.slice(last) });
	return pieces;
}

/** Longer than any real tag; a scan never runs away on a stray `<img`. */
export const MAX_TAG_LENGTH = 4096;

/** A width or height an image may keep: whole pixels or a percentage. */
export const IMAGE_DIMENSION = /^\d{1,6}%?$/u;
