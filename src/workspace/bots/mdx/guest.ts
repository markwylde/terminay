/**
 * Runs inside the sandboxed frame of a bot message's MDX (ADR-0229), never in
 * the workspace. `scripts/build-message-mdx-guest.mjs` bundles it with React
 * into `guest.generated.ts`, because a document assembled as text cannot load
 * a chunk.
 *
 * It gives the compiled content the React it was compiled for, and draws it,
 * or one short line saying why it could not.
 */

import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';

type Props = Record<string, unknown> | null | undefined;
type Create = (type: unknown, props: Props, ...rest: unknown[]) => unknown;

/** Bots write HTML: a string `style`, which React refuses, is set as the attribute it is. */
function withStyle(type: unknown, props: Props): Props {
	if (typeof type !== 'string' || typeof props?.style !== 'string')
		return props;
	const { style, ref, ...rest } = props;
	return {
		...rest,
		ref: (node: Element) => {
			const give = (value: Element | null): unknown => {
				if (typeof ref === 'function') return ref(value);
				if (ref && typeof ref === 'object')
					(ref as { current: unknown }).current = value;
				return undefined;
			};
			node.setAttribute('style', style as string);
			const undo = give(node);
			return () => {
				node.removeAttribute('style');
				if (typeof undo === 'function') undo();
				else give(null);
			};
		},
	};
}
const styled =
	(create: Create): Create =>
	(type, props, ...rest) =>
		create(type, withStyle(type, props), ...rest);

function failure(error: unknown) {
	const why = error instanceof Error ? error.message : String(error);
	return jsx('p', {
		className: 't-meta',
		'data-terminay-mdx-error': 'true',
		children: `This content could not be shown: ${why.slice(0, 300)}`,
	});
}

class Boundary extends React.Component<
	{ children?: React.ReactNode },
	{ error?: { value: unknown } }
> {
	override state: { error?: { value: unknown } } = {};
	static getDerivedStateFromError(value: unknown) {
		return { error: { value } };
	}
	override render() {
		return this.state.error === undefined
			? this.props.children
			: failure(this.state.error.value);
	}
}

/** Compiled code as a function, through a script element: the frame's policy has no `eval`. */
function load(code: string): (runtime: unknown) => Promise<{ default: React.ComponentType }> {
	const scope = window as unknown as Record<string, unknown>;
	let problem: unknown;
	const onError = (event: ErrorEvent) => {
		problem = event.error ?? event.message;
	};
	window.addEventListener('error', onError);
	const script = document.createElement('script');
	script.textContent = `window.terminayContent=async function(){${code}\n}`;
	document.head.append(script);
	script.remove();
	window.removeEventListener('error', onError);
	const content = scope.terminayContent;
	delete scope.terminayContent;
	if (typeof content !== 'function')
		throw problem ?? new Error('it is not valid');
	return content as ReturnType<typeof load>;
}

async function show(code: string): Promise<void> {
	const root = createRoot(document.getElementById('terminay-mdx') as HTMLElement);
	try {
		const { default: Content } = await load(code)({
			Fragment,
			jsx: styled(jsx as Create),
			jsxs: styled(jsxs as Create),
		});
		root.render(React.createElement(Boundary, null, React.createElement(Content)));
	} catch (error) {
		root.render(failure(error));
	}
}

Object.assign(window, {
	terminayReact: {
		...React,
		createElement: styled(React.createElement as unknown as Create),
	},
	terminayShow: show,
});
