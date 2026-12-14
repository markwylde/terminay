const VOID_ELEMENTS =
	'area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr';

// `[^>]*?` also matches quoted attribute values; a `>` inside quotes is rare
// enough in documentation that the simple form is the right trade-off.
const OPEN_VOID_TAG = new RegExp(
	`<(${VOID_ELEMENTS})(\\s[^>]*?)?\\s*(?<!/)>`,
	'giu',
);
const HAS_VOID_TAG = new RegExp(`<(?:${VOID_ELEMENTS})\\b`, 'iu');
// CommonMark autolinks: `<scheme:anything-but-space-or-angle>` and `<user@host>`.
const URI_AUTOLINK = /<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*)>/gu;
const EMAIL_AUTOLINK =
	/<([A-Za-z0-9.!#$%&'*+/=?^_{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*)>/gu;
const HAS_AUTOLINK =
	/<(?:[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*|[^\s<>@]+@[^\s<>]+)>/u;
const FENCE = /^ {0,3}(`{3,}|~{3,})/u;

const escapeLinkText = (text: string) => text.replace(/[\\[\]*_`]/gu, '\\$&');

const toInlineLink = (text: string, url: string) =>
	`[${escapeLinkText(text)}](<${url}>)`;

function rewriteProse(part: string): string {
	return part
		.replace(
			OPEN_VOID_TAG,
			(_, name: string, attributes = '') =>
				`<${name}${attributes.trimEnd()} />`,
		)
		.replace(URI_AUTOLINK, (_, url: string) => toInlineLink(url, url))
		.replace(EMAIL_AUTOLINK, (_, email: string) =>
			toInlineLink(email, `mailto:${email}`),
		);
}

// Raw markup whose inside is not Markdown: a comment, CDATA section,
// processing instruction or declaration. The first three may span lines.
const MARKUP_CLOSE = {
	'<!--': '-->',
	'<![CDATA[': ']]>',
	'<?': '?>',
} as const;
type MarkupOpen = keyof typeof MARKUP_CLOSE;
// One left-to-right pass, so whichever of a code span or markup starts first
// wins, as it does for the CommonMark parser: `` `<!--` `` is code, and a
// backtick inside a comment is comment text. `<!-->` and `<!--->` are whole
// comments, as CommonMark reads them.
const OPAQUE =
	/(`+)[^`]*?\1|<!--(?:-?>|[\s\S]*?(?:-->|$))|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<\?[\s\S]*?(?:\?>|$)|<![A-Za-z][^>]*>/gu;

function openMarkup(part: string): MarkupOpen | undefined {
	for (const open of Object.keys(MARKUP_CLOSE) as MarkupOpen[])
		if (part.startsWith(open) && !part.endsWith(MARKUP_CLOSE[open]))
			return open;
	return undefined;
}

/**
 * The editor parses Markdown as MDX, where some plain GitHub-style Markdown is
 * invalid JSX and fails the whole document. Outside code and raw markup such
 * as `<!-- comments -->`, whose text is kept exactly as written:
 *
 * - an HTML void element such as `<img src="a.svg">` is an unclosed JSX tag,
 *   so self-close it;
 * - an autolink such as `<http://localhost:8080>` or `<me@example.com>` is an
 *   invalid JSX tag name, so rewrite it as the equivalent inline link. The
 *   serializer writes a link whose text is its URL back as an autolink.
 */
export function prepareMarkdownForMdx(markdown: string): string {
	if (!HAS_VOID_TAG.test(markdown) && !HAS_AUTOLINK.test(markdown))
		return markdown;
	let fence: string | undefined;
	let markup: MarkupOpen | undefined;
	// An unclosed opener that starts a line (after at most three spaces) opens
	// an HTML block that runs to its closer, so it is carried to later lines.
	// Anywhere else CommonMark reads it as text, so only the opener itself is
	// left alone and the rest of the line is rewritten as usual.
	const rewriteLine = (line: string, lineStart: boolean): string => {
		let output = '';
		let last = 0;
		OPAQUE.lastIndex = 0;
		for (
			let match = OPAQUE.exec(line);
			match !== null;
			match = OPAQUE.exec(line)
		) {
			let opaque = match[0];
			const open = openMarkup(opaque);
			if (open !== undefined) {
				if (lineStart && /^ {0,3}$/u.test(line.slice(0, match.index)))
					markup = open;
				else opaque = open;
			}
			output += rewriteProse(line.slice(last, match.index)) + opaque;
			last = match.index + opaque.length;
			OPAQUE.lastIndex = last;
		}
		return output + rewriteProse(line.slice(last));
	};
	return markdown
		.split('\n')
		.map((line) => {
			if (markup !== undefined) {
				const closer = MARKUP_CLOSE[markup];
				const close = line.indexOf(closer);
				if (close === -1) return line;
				markup = undefined;
				const end = close + closer.length;
				return line.slice(0, end) + rewriteLine(line.slice(end), false);
			}
			const marker = FENCE.exec(line)?.[1];
			if (fence !== undefined) {
				if (
					marker !== undefined &&
					marker[0] === fence[0] &&
					marker.length >= fence.length &&
					line.trim() === marker
				)
					fence = undefined;
				return line;
			}
			if (marker !== undefined) {
				fence = marker;
				return line;
			}
			return rewriteLine(line, true);
		})
		.join('\n');
}

/**
 * A single newline inside a Markdown paragraph is a soft line break: it renders
 * as a space, and only a blank line starts a new paragraph. Collapse it to the
 * space it stands for.
 *
 * This runs on an mdast `text` node's value, never on raw source, so the parser
 * has already decided what is prose: code, tables, hard breaks, and list and
 * quote markers are other node types and never reach here. Surrounding spaces
 * and tabs go with the newline, because the wrap itself is the only thing the
 * author meant by them.
 */
export function collapseSoftLineBreaks(text: string): string {
	return text.replace(/[ \t]*\n[ \t]*/gu, ' ');
}
