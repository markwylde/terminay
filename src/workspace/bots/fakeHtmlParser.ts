import type { SummaryNode } from './botBannerSummary.ts';

/**
 * A stand-in for the browser's `DOMParser`, enough for the markup these tests
 * use: elements with attributes, void elements and text. Like the real one, it
 * builds nodes and runs nothing.
 */
const VOID = new Set(['img', 'br', 'hr', 'input', 'meta', 'link']);
type FakeNode = SummaryNode & { childNodes: FakeNode[] };

function element(name: string, attributes: Map<string, string>): FakeNode {
	return {
		nodeType: 1,
		nodeName: name.toUpperCase(),
		nodeValue: null,
		childNodes: [],
		getAttribute: (attribute) => attributes.get(attribute) ?? null,
	};
}

export const fakeParser = {
	parseFromString(text: string): { body: FakeNode } {
		const body = element('body', new Map());
		const stack: FakeNode[] = [body];
		const token = /<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>|([^<]+)/gu;
		for (const match of text.matchAll(token)) {
			const top = stack.at(-1)!;
			if (match[3] !== undefined) {
				top.childNodes.push({
					nodeType: 3,
					nodeName: '#text',
					nodeValue: match[3].replaceAll('&amp;', '&').replaceAll('&lt;', '<'),
					childNodes: [],
				});
				continue;
			}
			const name = match[1]!.toLowerCase();
			if (match[0].startsWith('</')) {
				let at = stack.length - 1;
				while (at > 0 && stack[at]!.nodeName !== name.toUpperCase()) at -= 1;
				if (at > 0) stack.length = at;
				continue;
			}
			const attributes = new Map<string, string>();
			for (const pair of match[2]!.matchAll(/([a-zA-Z-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/gu))
				attributes.set(pair[1]!.toLowerCase(), pair[2] ?? pair[3] ?? pair[4] ?? '');
			const node = element(name, attributes);
			top.childNodes.push(node);
			if (!VOID.has(name)) stack.push(node);
		}
		return { body };
	},
};
