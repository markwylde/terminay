/**
 * Gives a compact section page the design system's toast (rule 32).
 *
 * A compact section page draws its own header, tabs and list, so it is not a
 * `Page`. This wraps it in one that adds nothing but the toast: a removal's
 * Undo sits along the bottom of the phone's page, on the ruler, as it does on
 * a wide page.
 */

import { Page } from '@terminay/design-system';
import type { ReactNode } from 'react';
import './compactSection.css';

export function CompactToastPage({
	label,
	children,
}: Readonly<{ label: string; children: ReactNode }>) {
	return (
		<Page panes label={label} className="cpage-toast">
			{children}
		</Page>
	);
}
