import { createContext, useContext } from 'react';

/** How a compact page's content leaves it: the parent's name, and the step back to it. */
export type InPageWindowPage = Readonly<{ label: string; leave: () => void }>;

export const InPageWindowPageContext = createContext<InPageWindowPage | null>(
	null,
);

/**
 * Set while the content is the whole of a compact page and draws its header:
 * the header's Back at the top level is this (rule 12). Null in a window, a
 * dialog, or outside a frame.
 */
export function useInPageWindowPage(): InPageWindowPage | null {
	return useContext(InPageWindowPageContext);
}
