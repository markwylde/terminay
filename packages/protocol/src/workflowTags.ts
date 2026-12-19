/**
 * A workflow shown in a bot's message (bot-workflows): `<workflow id="…">`.
 * The tag is found here, before Markdown is drawn, so no other HTML in a
 * message ever is.
 */

/** Workflows drawn in one message; a later tag is left out. */
export const MESSAGE_WORKFLOW_LIMIT = 20;

export type MessagePart =
	| { readonly kind: 'text'; readonly text: string }
	| { readonly kind: 'workflow'; readonly id: string };

const TAG =
	/<workflow\s+id\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)')\s*\/?>(?:\s*<\/workflow\s*>)?/giu;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;

/** The ranges of code blocks and code spans, whose text is shown as written. */
function codeRanges(text: string): (readonly [number, number])[] {
	const ranges: (readonly [number, number])[] = [];
	let fence: { mark: string; from: number } | undefined;
	let at = 0;
	let open = 0;
	const spans = (from: number, to: number) => {
		const runs = [...text.slice(from, to).matchAll(/`+/gu)];
		for (let index = 0; index < runs.length; index += 1) {
			const start = runs[index] as RegExpMatchArray;
			const close = runs.findIndex(
				(run, other) => other > index && run[0].length === start[0].length,
			);
			if (close < 0) continue;
			const end = runs[close] as RegExpMatchArray;
			ranges.push([
				from + (start.index ?? 0),
				from + (end.index ?? 0) + end[0].length,
			]);
			index = close;
		}
	};
	for (const line of text.split('\n')) {
		const mark = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
		const end = at + line.length;
		if (fence === undefined) {
			if (mark !== undefined) {
				spans(open, at);
				fence = { mark, from: at };
			} else if (line.trim() === '') {
				// A code span never crosses a blank line.
				spans(open, at);
				open = end;
			}
		} else if (
			mark !== undefined &&
			mark[0] === fence.mark[0] &&
			mark.length >= fence.mark.length &&
			line.trim() === mark
		) {
			ranges.push([fence.from, end]);
			fence = undefined;
			open = end;
		}
		at = end + 1;
	}
	if (fence === undefined) spans(open, text.length);
	else ranges.push([fence.from, text.length]);
	return ranges;
}

/** A message's text in order: the words, and the workflows among them. */
export function messageParts(text: string): readonly MessagePart[] {
	if (!/<workflow\s/iu.test(text)) return [{ kind: 'text', text }];
	const code = codeRanges(text);
	const parts: MessagePart[] = [];
	let from = 0;
	let shown = 0;
	const words = (to: number) => {
		const slice = text.slice(from, to);
		if (slice.trim() !== '') parts.push({ kind: 'text', text: slice });
	};
	for (const match of text.matchAll(TAG)) {
		const at = match.index;
		if (code.some(([start, end]) => at >= start && at < end)) continue;
		words(at);
		from = at + match[0].length;
		const id = match[1] ?? match[2] ?? '';
		if (shown >= MESSAGE_WORKFLOW_LIMIT) continue;
		shown += 1;
		// An id no workflow can have is still drawn, as one that is not available.
		parts.push({ kind: 'workflow', id: ID.test(id) ? id : '' });
	}
	words(text.length);
	return parts;
}

/** A message in words only, for a notification, an excerpt or a summary. */
export function messageWords(text: string): string {
	const parts = messageParts(text);
	if (parts.every((part) => part.kind === 'text')) return text;
	const words = parts
		.flatMap((part) => (part.kind === 'text' ? [part.text.trim()] : []))
		.join('\n');
	return words === '' ? 'Workflow progress' : words;
}
